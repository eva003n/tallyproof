import { supabaseServer } from '@/lib/supabase/server';
import { errorResponse, mapDbError } from '@/lib/errors';

// POST /api/elections/:id/redeem  { code: "TQ-XXXX-XXXX" }
export async function POST(request: Request, ctx: RouteContext<'/api/elections/[id]/redeem'>) {
  const { id } = await ctx.params;
  const { code } = (await request.json().catch(() => ({}))) as { code?: unknown };
  if (typeof code !== 'string' || !code.trim()) {
    return errorResponse({ status: 400, code: 'invalid_request', message: 'Enter your invite code.' });
  }
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc('redeem_invite_code', { p_election: id, p_code: code });
  if (error) return errorResponse(mapDbError(error));
  return Response.json({ ok: true });
}
