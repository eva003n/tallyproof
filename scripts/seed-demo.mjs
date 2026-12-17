#!/usr/bin/env node
// Seeds a demo organizer + open election with the candidates from the design.
//   pnpm seed:local   (node --env-file=.env.local scripts/seed-demo.mjs)
//   pnpm seed:live    (node --env-file=.env.prod scripts/seed-demo.mjs) → writes to the LIVE project
// Links are printed with NEXT_PUBLIC_SITE_URL from that file.
// Prints the organizer login, the voter link and 10 invite codes.
import { admin, env, envFile, userClient } from './_lib.mjs';
import { randomBytes } from 'node:crypto';

const email = env('DEMO_ORGANIZER_EMAIL', { optional: true }) ?? 'organizer@tallyproof.test';
const password = env('DEMO_ORGANIZER_PASSWORD', { optional: true }) ?? randomBytes(12).toString('base64url');
const site = (env('NEXT_PUBLIC_SITE_URL', { optional: true }) ?? 'http://localhost:3000').replace(/\/$/, '');

console.log(`Using ${envFile()} → ${env('NEXT_PUBLIC_SUPABASE_URL')} (site ${site})\n`);

const a = admin();
const { data: list } = await a.auth.admin.listUsers({ perPage: 1000 });
let user = list?.users.find((u) => u.email === email);
if (!user) {
  const { data, error } = await a.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  user = data.user;
} else {
  await a.auth.admin.updateUserById(user.id, { password });
}

const org = userClient();
const { error: signErr } = await org.auth.signInWithPassword({ email, password });
if (signErr) throw signErr;

const now = Date.now();
const { data: e, error } = await org.from('elections').insert({
  title: 'Student Council General Election 2027 (demo)',
  description: 'Demo election seeded by scripts/seed-demo.mjs.',
  starts_at: new Date(now - 5 * 60_000).toISOString(),
  ends_at: new Date(now + 8 * 3_600_000).toISOString(),
  sealed: false,
}).select('id').single();
if (error) throw error;

const ballot = [
  ['President', [['Ayesha Karim', 'Open budgets, monthly town halls, and a student-run grievance desk.'], ['Bilal Rehman', 'Late-night library hours and a free shuttle between campuses.'], ['Zara Malik', 'Mental-health first-aid training for every society lead.']]],
  ['General Secretary', [['Hamza Ali', 'Publish every council minute within 48 hours.'], ['Sana Noor', 'One shared events calendar for all societies.']]],
  ['Treasurer', [['Usman Farooq', 'Quarterly spending reports anyone can download.'], ['Mehwish Iqbal', 'A micro-grant fund for first-year projects.']]],
];
for (const [i, [title, cands]] of ballot.entries()) {
  const { data: p, error: pe } = await org.from('positions').insert({ election_id: e.id, title, sort: i }).select('id').single();
  if (pe) throw pe;
  const { error: ce } = await org.from('candidates').insert(cands.map(([name, manifesto], j) => ({ position_id: p.id, election_id: e.id, name, manifesto, sort: j })));
  if (ce) throw ce;
}
const { data: codes, error: ge } = await org.rpc('generate_invite_codes', { p_election: e.id, p_count: 10 });
if (ge) throw ge;
const { error: pubErr } = await org.rpc('publish_election', { p_election: e.id });
if (pubErr) throw pubErr;

console.log(`Organizer login:  ${email}  /  ${password}`);
console.log(`Organizer console: ${site}/organizer/${e.id}`);
console.log(`Voter ballot:      ${site}/e/${e.id}`);
console.log(`Live results:      ${site}/e/${e.id}/live`);
console.log('Invite codes:');
for (const c of codes) console.log(`  ${c}`);
