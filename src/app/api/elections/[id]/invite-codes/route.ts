import type { NextRequest } from 'next/server';
import { currentUser, supabaseServer } from '@/lib/supabase/server';
import { errorResponse, mapDbError } from '@/lib/errors';
import { allInviteCodes, countRedeemedCodes, listInviteCodes } from '@/lib/lists';
import { parsePage } from '@/lib/pagination';

// GET /api/elections/:id/invite-codes?page=1  → { items, page, pageSize, total, totalPages, redeemed }
// GET /api/elections/:id/invite-codes?format=csv → every code as a CSV download
// Organizer only. RLS already hides other organizers' codes; the ownership
// check turns "no rows" into a clear 403 instead of an empty list.
export async function GET(request: NextRequest, ctx: RouteContext<'/api/elections/[id]/invite-codes'>) {
  const { id } = await ctx.params;
  const supabase = await supabaseServer();
  const user = await currentUser(supabase);
  if (!user || user.is_anonymous) return errorResponse(mapDbError({ code: 'TPA01' }));

  const { data: owned, error: ownErr } = await supabase.from('elections').select('id')
    .eq('id', id).eq('organizer_id', user.id).maybeSingle();
  if (ownErr && ownErr.code !== '22P02') return errorResponse(mapDbError(ownErr)); // 22P02: not a uuid
  if (!owned) return errorResponse(mapDbError({ code: 'TPO01' }));

  const noStore = { 'Cache-Control': 'no-store' };
  const params = request.nextUrl.searchParams;

  if (params.get('format') === 'csv') {
    const { data, error } = await allInviteCodes(supabase, id);
    if (error) return errorResponse(mapDbError(error));
    const rows = ['code,status,redeemed_at', ...data.map((c) =>
      `${c.code},${c.revoked ? 'revoked' : c.redeemed_at ? 'used' : 'unused'},${c.redeemed_at ?? ''}`)];
    return new Response(rows.join('\n') + '\n', {
      headers: {
        ...noStore,
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="invite-codes-${id.slice(0, 8)}.csv"`,
      },
    });
  }

  const [page, redeemed] = await Promise.all([
    listInviteCodes(supabase, id, parsePage(params.get('page'))),
    countRedeemedCodes(supabase, id),
  ]);
  if (page.error) return errorResponse(mapDbError(page.error));
  if (redeemed.error) return errorResponse(mapDbError(redeemed.error));
  return Response.json({ ...page.data, redeemed: redeemed.count }, { headers: noStore });
}
