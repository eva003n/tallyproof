import type { NextRequest } from 'next/server';
import { currentUser, supabaseServer } from '@/lib/supabase/server';
import { errorResponse, mapDbError } from '@/lib/errors';
import { listOrganizerElections, listPublishedElections } from '@/lib/lists';
import { parsePage } from '@/lib/pagination';

// GET /api/elections?page=1                → published elections, 10 per page (public)
// GET /api/elections?scope=mine&page=1     → the signed-in organizer's elections, drafts included
// Response: { items, page, pageSize, total, totalPages }
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const page = parsePage(params.get('page'));
  const scope = params.get('scope') ?? 'published';
  if (scope !== 'published' && scope !== 'mine') {
    return errorResponse({ status: 400, code: 'invalid_request', message: 'scope must be "published" or "mine".' });
  }

  const supabase = await supabaseServer();
  let result;
  if (scope === 'mine') {
    const user = await currentUser(supabase);
    if (!user || user.is_anonymous) return errorResponse(mapDbError({ code: 'TPA01' }));
    result = await listOrganizerElections(supabase, user.id, page);
  } else {
    result = await listPublishedElections(supabase, page);
  }
  if (result.error) return errorResponse(mapDbError(result.error));
  return Response.json(result.data, { headers: { 'Cache-Control': 'no-store' } });
}
