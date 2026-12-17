// Server-side verification checks against the real migration (PGlite).
// Proves: duplicate votes, out-of-window ballots and unauthorised tally reads
// are rejected by the database itself, and receipts leak nothing.
import { describe, it, expect, beforeAll } from 'vitest';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { createDb, addUser, as, asAdmin, sqlState } from './harness';

const organizer = { id: randomUUID(), email: 'officer@campus.example' };
const voterA = { id: randomUUID(), anonymous: true };
const voterB = { id: randomUUID(), anonymous: true };
const outsider = { id: randomUUID(), anonymous: true };
const listed = { id: randomUUID(), email: 'voter01@campus.example' };
const unlisted = { id: randomUUID(), email: 'stranger@elsewhere.example' };

type Ballot = { election: string; selections: Record<string, string> };

let db: PGlite;
const nonce = () => randomBytes(32).toString('hex');

async function makeElection(opts: { startsIn: string; endsIn: string; sealed?: boolean; mode?: string; publish?: boolean }): Promise<Ballot> {
  return asAdmin(db, async (tx) => {
    const e = await tx.query<{ id: string }>(
      `insert into elections (organizer_id, title, starts_at, ends_at, sealed, eligibility_mode)
       values ($1, 'Test election', now() + $2::interval, now() + $3::interval, $4, $5) returning id`,
      [organizer.id, opts.startsIn, opts.endsIn, opts.sealed ?? false, opts.mode ?? 'invite_code']);
    const election = e.rows[0].id;
    const selections: Record<string, string> = {};
    for (const [i, title] of ['President', 'Treasurer'].entries()) {
      const p = await tx.query<{ id: string }>(`insert into positions (election_id, title, sort) values ($1, $2, $3) returning id`, [election, title, i]);
      const c1 = await tx.query<{ id: string }>(`insert into candidates (position_id, name) values ($1, 'Candidate A') returning id`, [p.rows[0].id]);
      await tx.query(`insert into candidates (position_id, name) values ($1, 'Candidate B')`, [p.rows[0].id]);
      selections[p.rows[0].id] = c1.rows[0].id;
    }
    if (opts.publish ?? true) await tx.query(`update elections set status = 'published' where id = $1`, [election]);
    return { election, selections };
  });
}

async function codesFor(election: string, n: number): Promise<string[]> {
  const r = await as(db, organizer, (tx) => tx.query<{ generate_invite_codes: string }>(
    'select generate_invite_codes($1, $2)', [election, n]));
  return r.rows.map((x) => x.generate_invite_codes);
}

const redeem = (actor: typeof voterA, election: string, code: string) =>
  as(db, actor, (tx) => tx.query('select redeem_invite_code($1, $2)', [election, code]));

const cast = (actor: { id: string; email?: string; anonymous?: boolean }, b: Ballot, n = nonce()) =>
  as(db, actor, (tx) => tx.query<{ receipt_hash: string; server_salt: string; recorded_at: string; ledger_position: number }>(
    'select * from cast_ballot($1, $2::jsonb, $3)', [b.election, JSON.stringify(b.selections), n]));

beforeAll(async () => {
  db = await createDb();
  for (const u of [organizer, voterA, voterB, outsider, listed, unlisted]) {
    await addUser(db, u.id, 'email' in u ? u.email : undefined, 'anonymous' in u);
  }
}, 60_000);

describe('one vote per voter (atomic, DB-level)', () => {
  it('accepts the first ballot and rejects duplicates with unique_violation', async () => {
    const b = await makeElection({ startsIn: '-1 minute', endsIn: '1 hour' });
    const [code] = await codesFor(b.election, 1);
    await redeem(voterA, b.election, code);

    // Fire two submissions at once. PGlite serialises them on one connection;
    // the live Supabase script (scripts/concurrency-test.mjs) races real
    // connections. Either way exactly one must win.
    const results = await Promise.allSettled([cast(voterA, b), cast(voterA, b)]);
    const ok = results.filter((r) => r.status === 'fulfilled');
    const failed = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect((failed[0].reason as { code: string }).code).toBe('23505');

    const counts = await asAdmin(db, (tx) => tx.query<{ n: number }>(
      'select count(*)::int as n from votes where election_id = $1', [b.election]));
    expect(counts.rows[0].n).toBe(2); // one ballot × two positions, never doubled
  });

  it('a single code cannot be redeemed by two voters', async () => {
    const b = await makeElection({ startsIn: '-1 minute', endsIn: '1 hour' });
    const [code] = await codesFor(b.election, 1);
    await redeem(voterA, b.election, code);
    expect(await sqlState(redeem(voterB, b.election, code))).toBe('TPE02');
  });

  it('rejects ballots that skip a position or pick a candidate from another position', async () => {
    const b = await makeElection({ startsIn: '-1 minute', endsIn: '1 hour' });
    const [code] = await codesFor(b.election, 1);
    await redeem(voterB, b.election, code);
    const [p1, p2] = Object.keys(b.selections);
    expect(await sqlState(cast(voterB, { ...b, selections: { [p1]: b.selections[p1] } }))).toBe('TPV01');
    expect(await sqlState(cast(voterB, { ...b, selections: { [p1]: b.selections[p2], [p2]: b.selections[p1] } }))).toBe('TPV01');
  });
});

describe('voting window (enforced by the database clock)', () => {
  it('rejects ballots before the window opens', async () => {
    const b = await makeElection({ startsIn: '1 hour', endsIn: '2 hours' });
    const [code] = await codesFor(b.election, 1);
    await redeem(voterA, b.election, code);
    expect(await sqlState(cast(voterA, b))).toBe('TPW01');
  });

  it('rejects ballots after the window closes (expired ballot)', async () => {
    const b = await makeElection({ startsIn: '-2 hours', endsIn: '-1 minute' });
    const [code] = await codesFor(b.election, 1);
    await redeem(voterA, b.election, code);
    expect(await sqlState(cast(voterA, b))).toBe('TPW01');
  });

  it('rejects ballots for unpublished (draft) elections', async () => {
    const b = await makeElection({ startsIn: '-1 minute', endsIn: '1 hour', publish: false });
    expect(await sqlState(cast(voterA, b))).toBe('TPN01');
  });
});

describe('eligibility', () => {
  it('rejects voters without a redeemed invite code', async () => {
    const b = await makeElection({ startsIn: '-1 minute', endsIn: '1 hour' });
    expect(await sqlState(cast(outsider, b))).toBe('TPE01');
  });

  it('allowlist mode admits listed emails only', async () => {
    const b = await makeElection({ startsIn: '-1 minute', endsIn: '1 hour', mode: 'allowlist' });
    await as(db, organizer, (tx) => tx.query('insert into allowlist (election_id, email) values ($1, $2)', [b.election, listed.email]));
    expect(await sqlState(cast(unlisted, b))).toBe('TPE01');
    expect(await sqlState(cast(listed, b))).toBeNull();
  });

  it('rejects anonymous (signed-out) callers', async () => {
    const b = await makeElection({ startsIn: '-1 minute', endsIn: '1 hour' });
    const err = await sqlState(as(db, null, (tx) => tx.query('select * from cast_ballot($1, $2::jsonb, $3)',
      [b.election, JSON.stringify(b.selections), nonce()])));
    expect(err).toBe('42501'); // anon has no EXECUTE on cast_ballot at all
  });
});

describe('tally secrecy', () => {
  it('nobody can read the votes table directly — not voters, not organizers', async () => {
    for (const actor of [null, voterA, organizer]) {
      expect(await sqlState(as(db, actor, (tx) => tx.query('select * from votes')))).toBe('42501');
      expect(await sqlState(as(db, actor, (tx) => tx.query('select * from ballot_casts')))).toBe('42501');
      expect(await sqlState(as(db, actor, (tx) => tx.query(`insert into receipts (hash, election_id, ledger_position) values (repeat('a', 64), gen_random_uuid(), 1)`)))).toBe('42501');
    }
  });

  it('sealed results are refused while voting is open, even for the organizer', async () => {
    const b = await makeElection({ startsIn: '-1 minute', endsIn: '1 hour', sealed: true });
    for (const actor of [null, voterA, organizer]) {
      expect(await sqlState(as(db, actor, (tx) => tx.query('select * from get_results($1)', [b.election])))).toBe('TPS01');
    }
    // Turnout stays public.
    const t = await as(db, null, (tx) => tx.query<{ ballots: number }>('select * from get_turnout($1)', [b.election]));
    expect(Number(t.rows[0].ballots)).toBe(0);
  });

  it('sealed results unlock once the window has closed', async () => {
    const b = await makeElection({ startsIn: '-2 hours', endsIn: '-1 minute', sealed: true });
    const r = await as(db, null, (tx) => tx.query('select * from get_results($1)', [b.election]));
    expect(r.rows.length).toBe(4);
  });

  it('unsealed results are live', async () => {
    const b = await makeElection({ startsIn: '-1 minute', endsIn: '1 hour', sealed: false });
    const [code] = await codesFor(b.election, 1);
    await redeem(voterB, b.election, code);
    await cast(voterB, b);
    const r = await as(db, null, (tx) => tx.query<{ candidate_id: string; votes: number }>('select * from get_results($1)', [b.election]));
    const chosen = new Set(Object.values(b.selections));
    for (const row of r.rows) expect(Number(row.votes)).toBe(chosen.has(row.candidate_id) ? 1 : 0);
  });

  it('a published election can no longer be edited', async () => {
    const b = await makeElection({ startsIn: '-1 minute', endsIn: '1 hour' });
    const r = await as(db, organizer, (tx) => tx.query(`update elections set ends_at = now() + interval '9 days' where id = $1`, [b.election]));
    expect(r.affectedRows).toBe(0);
  });
});

describe('receipts', () => {
  it('the receipt hash is SHA-256 of its published inputs and verifies without revealing choices', async () => {
    const b = await makeElection({ startsIn: '-1 minute', endsIn: '1 hour' });
    const [code] = await codesFor(b.election, 1);
    await redeem(outsider, b.election, code);
    const n = nonce();
    const res = await cast(outsider, b, n);
    const { receipt_hash, server_salt, recorded_at, ledger_position } = res.rows[0];

    const expected = createHash('sha256').update(`${b.election}:${server_salt}:${n}:${recorded_at}`).digest('hex');
    expect(receipt_hash).toBe(expected);
    expect(ledger_position).toBe(1);

    const v = await as(db, null, (tx) => tx.query<Record<string, unknown>>('select * from verify_receipt($1)', [receipt_hash.toUpperCase()]));
    expect(v.rows).toHaveLength(1);
    expect(Object.keys(v.rows[0]).sort()).toEqual(['election_id', 'election_title', 'ledger_position', 'ledger_size', 'recorded_at']);
    const blob = JSON.stringify(v.rows[0]);
    for (const id of [...Object.values(b.selections), outsider.id]) expect(blob).not.toContain(id);

    const miss = await as(db, null, (tx) => tx.query('select * from verify_receipt($1)', ['0'.repeat(64)]));
    expect(miss.rows).toHaveLength(0);
  });
});

describe('organizer permissions', () => {
  it('anonymous voter sessions cannot create elections', async () => {
    const err = await sqlState(as(db, voterA, (tx) => tx.query(
      `insert into elections (organizer_id, title, starts_at, ends_at) values ($1, 'Mine', now(), now() + interval '1 hour')`, [voterA.id])));
    expect(err).toBe('42501');
  });

  it('only the organizer can mint invite codes', async () => {
    const b = await makeElection({ startsIn: '-1 minute', endsIn: '1 hour' });
    expect(await sqlState(as(db, voterA, (tx) => tx.query('select generate_invite_codes($1, 5)', [b.election])))).toBe('TPO01');
    const codes = await codesFor(b.election, 5);
    expect(codes).toHaveLength(5);
    for (const c of codes) expect(c).toMatch(/^TQ-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  });

  it('publish_election validates the ballot', async () => {
    const b = await makeElection({ startsIn: '1 hour', endsIn: '2 hours', publish: false });
    const empty = await asAdmin(db, (tx) => tx.query<{ id: string }>(
      `insert into elections (organizer_id, title, starts_at, ends_at) values ($1, 'Empty', now() + interval '1 hour', now() + interval '2 hours') returning id`, [organizer.id]));
    expect(await sqlState(as(db, organizer, (tx) => tx.query('select publish_election($1)', [empty.rows[0].id])))).toBe('TPV01');
    expect(await sqlState(as(db, organizer, (tx) => tx.query('select publish_election($1)', [b.election])))).toBeNull();
  });
});

describe('election time zone', () => {
  const create = (tz: string) => as(db, organizer, (tx) => tx.query<{ id: string }>(
    `insert into elections (organizer_id, title, starts_at, ends_at, timezone)
     values ($1, 'Zoned', now() + interval '1 hour', now() + interval '2 hours', $2) returning id`, [organizer.id, tz]));

  it('accepts IANA zones the organizer picks', async () => {
    for (const tz of ['America/New_York', 'Europe/London', 'Asia/Kolkata', 'UTC']) expect(await sqlState(create(tz))).toBeNull();
  });

  it('rejects unknown or non-IANA zone names', async () => {
    for (const tz of ['Mars/Olympus', 'UTC+5', 'posix/Asia/Karachi', '']) expect(await sqlState(create(tz))).toBe('22023');
  });

  it('lets the organizer change the zone of a draft, not a published election', async () => {
    const draft = (await create('Asia/Karachi')).rows[0].id;
    await as(db, organizer, (tx) => tx.query(`update elections set timezone = 'Africa/Nairobi' where id = $1`, [draft]));
    const r = await asAdmin(db, (tx) => tx.query<{ timezone: string }>('select timezone from elections where id = $1', [draft]));
    expect(r.rows[0].timezone).toBe('Africa/Nairobi');

    const pub = await makeElection({ startsIn: '1 hour', endsIn: '2 hours' });
    await as(db, organizer, (tx) => tx.query(`update elections set timezone = 'Africa/Nairobi' where id = $1`, [pub.election]));
    const p = await asAdmin(db, (tx) => tx.query<{ timezone: string }>('select timezone from elections where id = $1', [pub.election]));
    expect(p.rows[0].timezone).toBe('Asia/Karachi');
  });
});
