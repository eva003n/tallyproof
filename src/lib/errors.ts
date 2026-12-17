// Maps Postgres / PostgREST error codes raised by the database layer to HTTP
// responses. See the SQLSTATE table at the top of the migration.

export type ApiError = { status: number; code: string; message: string };

const TABLE: Record<string, { status: number; code: string; message: string }> = {
  TPA01: { status: 401, code: 'not_signed_in', message: 'Sign in to continue.' },
  TPN01: { status: 404, code: 'election_not_found', message: 'This election does not exist or is not published.' },
  TPW01: { status: 403, code: 'outside_voting_window', message: 'Voting is not open for this election right now.' },
  TPE01: { status: 403, code: 'not_eligible', message: 'You are not on the voter list for this election.' },
  TPE02: { status: 400, code: 'invalid_invite_code', message: 'That invite code is invalid or has already been used.' },
  TPV01: { status: 400, code: 'invalid_request', message: 'The request was not valid.' },
  TPS01: { status: 403, code: 'results_sealed', message: 'Results are sealed until voting closes.' },
  TPO01: { status: 403, code: 'not_organizer', message: 'Only the election organizer can do that.' },
  '23505': { status: 409, code: 'already_voted', message: 'A ballot from you has already been recorded.' },
  '42501': { status: 403, code: 'forbidden', message: 'You do not have permission to do that.' },
};

export function mapDbError(err: { code?: string; message?: string } | null | undefined): ApiError {
  const hit = err?.code ? TABLE[err.code] : undefined;
  if (!hit) return { status: 500, code: 'server_error', message: 'Something went wrong. Please try again.' };
  // Validation messages from the DB are written for people; surface them.
  if (err?.code === 'TPV01' && err.message) return { ...hit, message: err.message };
  return hit;
}

export function errorResponse(e: ApiError): Response {
  return Response.json({ error: e.code, message: e.message }, { status: e.status });
}
