import { supabaseServer } from '@/lib/supabase/server';
import { errorResponse, mapDbError } from '@/lib/errors';
import { normalizeHash } from '@/lib/receipt';

// GET /api/receipts/:hash → 200 { found: true, ... } | 404 { found: false }
// Confirms a receipt exists. Never returns voter or candidate information.
export async function GET(_request: Request, ctx: RouteContext<'/api/receipts/[hash]'>) {
  const { hash } = await ctx.params;
  const h = normalizeHash(decodeURIComponent(hash));
  if (!h) return errorResponse({ status: 400, code: 'invalid_hash', message: 'A receipt hash is 64 hexadecimal characters.' });
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc('verify_receipt', { p_hash: h }).maybeSingle<{
    election_id: string; election_title: string; recorded_at: string; ledger_position: number; ledger_size: number;
  }>();
  if (error) return errorResponse(mapDbError(error));
  if (!data) return Response.json({ found: false }, { status: 404 });
  return Response.json({
    found: true,
    electionId: data.election_id,
    electionTitle: data.election_title,
    recordedAt: data.recorded_at,
    ledgerPosition: data.ledger_position,
    ledgerSize: Number(data.ledger_size),
  });
}
