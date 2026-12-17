import { supabaseServer } from '@/lib/supabase/server';
import { errorResponse, mapDbError } from '@/lib/errors';

// GET /api/elections/:id/results → 200 tallies, or 403 while sealed.
export async function GET(_request: Request, ctx: RouteContext<'/api/elections/[id]/results'>) {
  const { id } = await ctx.params;
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc('get_results', { p_election: id });
  if (error) return errorResponse(mapDbError(error));
  return Response.json({ results: data }, { headers: { 'Cache-Control': 'no-store' } });
}
