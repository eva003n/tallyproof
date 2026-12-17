// Shared helpers for scripts that talk to a real Supabase project.
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';

/** The env file this script was started with (node --env-file=…), for messages. */
export const envFile = () =>
  process.execArgv.map((a) => a.match(/^--env-file(?:-if-exists)?=(.+)$/)?.[1]).filter(Boolean).at(-1) ?? 'your env file';

export function env(name, { optional = false } = {}) {
  const v = process.env[name];
  if (!v && !optional) {
    console.error(`Missing ${name}. Add it to ${envFile()} (see .env.example).`);
    process.exit(1);
  }
  return v;
}

export const url = () => env('NEXT_PUBLIC_SUPABASE_URL');
export const publishableKey = () => process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? env('NEXT_PUBLIC_SUPABASE_ANON_KEY');

/** Service-role client: ONLY for test setup (creating users). Never shipped to the browser. */
export const admin = () =>
  createClient(url(), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });

/** A fresh, isolated client for one user (its own auth state). */
export const userClient = () =>
  createClient(url(), publishableKey(), { auth: { persistSession: false, autoRefreshToken: false } });

/** Create a confirmed email+password user and return a signed-in client + token. */
export async function makeUser(label) {
  const email = `${label}-${randomBytes(4).toString('hex')}@tallyproof.test`;
  const password = randomBytes(18).toString('base64url');
  const { data, error } = await admin().auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  const client = userClient();
  const { data: s, error: e2 } = await client.auth.signInWithPassword({ email, password });
  if (e2) throw e2;
  return { id: data.user.id, email, password, client, token: s.session.access_token };
}

export const nonce = () => randomBytes(32).toString('hex');

/** Build a published election owned by `org` (through RLS, like the console does). */
export async function makeElection(org, { title, startsOffsetMin, endsOffsetMin, sealed = false, positions }) {
  const now = Date.now();
  // Drafts may have any window; publish_election refuses windows that already ended,
  // so elections that must be "expired" are published first and then time-shifted.
  const { data: e, error } = await org.client.from('elections').insert({
    title, sealed,
    starts_at: new Date(now + Math.min(startsOffsetMin, -1) * 60_000).toISOString(),
    ends_at: new Date(now + Math.max(endsOffsetMin, 1) * 60_000).toISOString(),
  }).select('id').single();
  if (error) throw error;
  const selections = {};
  for (const [i, p] of positions.entries()) {
    const { data: pos, error: pe } = await org.client.from('positions').insert({ election_id: e.id, title: p.title, sort: i }).select('id').single();
    if (pe) throw pe;
    const { data: cands, error: ce } = await org.client.from('candidates')
      .insert(p.candidates.map(([name, manifesto], j) => ({ position_id: pos.id, election_id: e.id, name, manifesto, sort: j })))
      .select('id');
    if (ce) throw ce;
    selections[pos.id] = cands[0].id;
  }
  const { error: pubErr } = await org.client.rpc('publish_election', { p_election: e.id });
  if (pubErr) throw pubErr;
  return { id: e.id, selections };
}
