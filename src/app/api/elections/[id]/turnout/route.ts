import { supabaseServer } from '@/lib/supabase/server';
import { errorResponse, mapDbError } from '@/lib/errors';

// GET /api/elections/:id/turnout → { ballots, eligible }. Always public.
export async function GET(_request: Request, ctx: RouteContext<'/api/elections/[id]/turnout'>) {
  const { id } = await ctx.params;
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc('get_turnout', { p_election: id }).maybeSingle<{ ballots: number; eligible: number }>();
  if (error) return errorResponse(mapDbError(error));
  if (!data) return errorResponse(mapDbError({ code: 'TPN01' }));
  return Response.json({ ballots: Number(data.ballots), eligible: Number(data.eligible) }, { headers: { 'Cache-Control': 'no-store' } });
}
