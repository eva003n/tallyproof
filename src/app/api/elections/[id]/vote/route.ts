import { supabaseServer } from '@/lib/supabase/server';
import { errorResponse, mapDbError } from '@/lib/errors';

// POST /api/elections/:id/vote  { selections: { [positionId]: candidateId }, nonce: string }
// Every rule (window, eligibility, one ballot per voter) is enforced inside
// the cast_ballot() Postgres function; this handler only translates errors.
export async function POST(request: Request, ctx: RouteContext<'/api/elections/[id]/vote'>) {
  const { id } = await ctx.params;
  let body: { selections?: unknown; nonce?: unknown };
  try {
    body = await request.json();
  } catch {
    return errorResponse({ status: 400, code: 'invalid_json', message: 'Body must be JSON.' });
  }
  if (typeof body.nonce !== 'string' || typeof body.selections !== 'object' || body.selections === null) {
    return errorResponse({ status: 400, code: 'invalid_request', message: 'selections and nonce are required.' });
  }

  const supabase = await supabaseServer();
  const { data, error } = await supabase
    .rpc('cast_ballot', { p_election: id, p_selections: body.selections, p_nonce: body.nonce })
    .single<{ receipt_hash: string; server_salt: string; recorded_at: string; ledger_position: number }>();

  if (error) return errorResponse(mapDbError(error));
  return Response.json(
    {
      receiptHash: data.receipt_hash,
      serverSalt: data.server_salt,
      recordedAt: data.recorded_at,
      ledgerPosition: data.ledger_position,
    },
    { status: 201 },
  );
}
