#!/usr/bin/env node
// Acceptance checks against a REAL Supabase project (and optionally the deployed app).
//
//   pnpm verify:local         # .env.local → races HTTP POSTs to the local app (run `pnpm dev` first)
//   pnpm verify:live          # .env.prod  → races HTTP POSTs to the live site
//   pnpm verify:local --rpc   # skip the app: race RPC calls straight at Supabase (PostgREST)
//
// The app URL is BASE_URL if set, otherwise NEXT_PUBLIC_SITE_URL from the env file.
//
// Proves: (1) two simultaneous duplicate votes → exactly one succeeds, the other is
// rejected atomically by the DB; (2) votes outside the window → 403; (3) sealed /
// direct tally reads are refused; (4) receipt lookup works without leaking choices.
// Writes evidence to docs/evidence/.
import { writeFileSync, mkdirSync } from 'node:fs';
import { admin, env, envFile, makeElection, makeUser, nonce } from './_lib.mjs';

const BASE_URL = process.argv.includes('--rpc')
  ? undefined
  : (env('BASE_URL', { optional: true }) ?? env('NEXT_PUBLIC_SITE_URL', { optional: true }))?.replace(/\/$/, '');
console.log(`Using ${envFile()} → Supabase ${env('NEXT_PUBLIC_SUPABASE_URL')}`);
const results = [];
const check = (name, pass, detail) => {
  results.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${JSON.stringify(detail)}` : ''}`);
};

const POSITIONS = [
  { title: 'President', candidates: [['Ayesha Karim', 'Open budgets'], ['Bilal Rehman', 'Campus shuttle']] },
  { title: 'Treasurer', candidates: [['Usman Farooq', 'Quarterly reports'], ['Mehwish Iqbal', 'Micro-grants']] },
];

async function castHttp(voter, electionId, selections) {
  const res = await fetch(`${BASE_URL}/api/elections/${electionId}/vote`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${voter.token}` },
    body: JSON.stringify({ selections, nonce: nonce() }),
  });
  return { status: res.status, body: await res.json() };
}

async function castRpc(voter, electionId, selections) {
  const { data, error } = await voter.client.rpc('cast_ballot', { p_election: electionId, p_selections: selections, p_nonce: nonce() }).single();
  return error ? { status: error.code, body: { error: error.code, message: error.message } } : { status: 'ok', body: data };
}

const cast = BASE_URL ? castHttp : castRpc;
const OK = BASE_URL ? 201 : 'ok';

console.log(`Target: ${BASE_URL ? `HTTP ${BASE_URL}` : 'Supabase RPC (PostgREST)'}\n`);

const org = await makeUser('organizer');
const voter = await makeUser('voter');
const outsider = await makeUser('outsider');

// ---- 1. Concurrent duplicate votes ----------------------------------------
const open = await makeElection(org, { title: 'Verification — open', startsOffsetMin: -5, endsOffsetMin: 60, positions: POSITIONS });
const [code] = (await org.client.rpc('generate_invite_codes', { p_election: open.id, p_count: 1 })).data;
const red = await voter.client.rpc('redeem_invite_code', { p_election: open.id, p_code: code });
check('voter redeems a single-use invite code', !red.error, red.error?.message);

const burst = await Promise.all(Array.from({ length: 5 }, () => cast(voter, open.id, open.selections)));
const wins = burst.filter((r) => r.status === OK);
const dupes = burst.filter((r) => r.status === (BASE_URL ? 409 : '23505'));
check('5 simultaneous submissions from one voter → exactly 1 accepted', wins.length === 1, burst.map((r) => r.status));
check('…and the other 4 are rejected by the unique constraint (409 / 23505)', dupes.length === 4, burst.map((r) => r.status));

const { count } = await admin().from('votes').select('*', { count: 'exact', head: true }).eq('election_id', open.id);
check('vote rows = 1 ballot × 2 positions (never doubled)', count === 2, { count });

const reuse = await outsider.client.rpc('redeem_invite_code', { p_election: open.id, p_code: code });
check('a used invite code cannot be redeemed again', reuse.error?.code === 'TPE02', reuse.error?.code);

const noCode = await cast(outsider, open.id, open.selections);
check('ineligible voter is rejected (403 / TPE01)', noCode.status === (BASE_URL ? 403 : 'TPE01'), noCode.status);

// ---- 2. Votes outside the window ------------------------------------------
const expired = await makeElection(org, { title: 'Verification — expired', startsOffsetMin: -120, endsOffsetMin: 60, positions: POSITIONS });
const [code2] = (await org.client.rpc('generate_invite_codes', { p_election: expired.id, p_count: 1 })).data;
await voter.client.rpc('redeem_invite_code', { p_election: expired.id, p_code: code2 });
// Close the window (service role, simulating time passing).
await admin().from('elections').update({ ends_at: new Date(Date.now() - 60_000).toISOString() }).eq('id', expired.id);
const late = await cast(voter, expired.id, expired.selections);
check('ballot after the window closed → 403 / TPW01', late.status === (BASE_URL ? 403 : 'TPW01'), late.status);

const early = await makeElection(org, { title: 'Verification — upcoming', startsOffsetMin: -1, endsOffsetMin: 180, positions: POSITIONS });
const [code3] = (await org.client.rpc('generate_invite_codes', { p_election: early.id, p_count: 1 })).data;
await voter.client.rpc('redeem_invite_code', { p_election: early.id, p_code: code3 });
await admin().from('elections').update({ starts_at: new Date(Date.now() + 3_600_000).toISOString() }).eq('id', early.id);
const tooEarly = await cast(voter, early.id, early.selections);
check('ballot before the window opens → 403 / TPW01', tooEarly.status === (BASE_URL ? 403 : 'TPW01'), tooEarly.status);

// ---- 3. Unauthorised tally reads ------------------------------------------
const sealed = await makeElection(org, { title: 'Verification — sealed', startsOffsetMin: -5, endsOffsetMin: 60, sealed: true, positions: POSITIONS });
for (const [who, u] of [['voter', voter], ['organizer', org]]) {
  const r = BASE_URL
    ? (await fetch(`${BASE_URL}/api/elections/${sealed.id}/results`, { headers: { Authorization: `Bearer ${u.token}` } })).status
    : (await u.client.rpc('get_results', { p_election: sealed.id })).error?.code;
  check(`sealed results refused for the ${who} while open (403 / TPS01)`, r === (BASE_URL ? 403 : 'TPS01'), r);
}
for (const table of ['votes', 'ballot_casts', 'vote_participation']) {
  const r = await org.client.from(table).select('*').limit(1);
  check(`organizer cannot read ${table} directly`, Boolean(r.error), r.error?.code ?? `${r.data?.length} rows`);
}

// ---- 4. Receipt verification without leaking choices ----------------------
const second = await makeUser('voter2');
const [code4] = (await org.client.rpc('generate_invite_codes', { p_election: open.id, p_count: 1 })).data;
await second.client.rpc('redeem_invite_code', { p_election: open.id, p_code: code4 });
const cast2 = await cast(second, open.id, open.selections);
const hash = BASE_URL ? cast2.body.receiptHash : cast2.body.receipt_hash;
const lookup = BASE_URL
  ? await (await fetch(`${BASE_URL}/api/receipts/${hash}`)).json()
  : (await second.client.rpc('verify_receipt', { p_hash: hash }).single()).data;
const blob = JSON.stringify(lookup);
const leaks = [...Object.values(open.selections), second.id, second.email].filter((s) => blob.includes(s));
check('receipt hash is found in the public ledger', Boolean(lookup && (lookup.found ?? lookup.election_id)), { hash });
check('receipt lookup reveals no voter or candidate', leaks.length === 0, { fields: Object.keys(lookup ?? {}) });

// ---- Evidence --------------------------------------------------------------
const passed = results.filter((r) => r.pass).length;
console.log(`\n${passed}/${results.length} checks passed`);
mkdirSync('docs/evidence', { recursive: true });
const file = `docs/evidence/verify-live-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
writeFileSync(file, JSON.stringify({ envFile: envFile(), target: BASE_URL ?? 'supabase-rpc', ranAt: new Date().toISOString(), passed, total: results.length, results }, null, 2));
console.log(`Evidence written to ${file}`);
process.exit(passed === results.length ? 0 : 1);
