// In-process Postgres (PGlite) with a minimal stand-in for Supabase's auth
// layer, so the real migration — constraints, RLS policies and functions —
// can be exercised in CI without a Supabase project.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema if not exists extensions;
  create schema auth;
  create table auth.users (id uuid primary key, email text, is_anonymous boolean default false);
  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
  grant usage on schema auth, extensions, public to anon, authenticated;
  grant execute on all functions in schema auth to anon, authenticated;
  create publication supabase_realtime;
`;

const GRANTS = `
  grant select, insert, update, delete on all tables in schema public to anon, authenticated;
`;

export type Actor = { id: string; email?: string; anonymous?: boolean } | null;

export async function createDb() {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(SUPABASE_STUB);
  // Supabase grants table privileges to anon/authenticated by default; the
  // migration then revokes what it must. Mirror that order.
  const dir = resolve(__dirname, '../../supabase/migrations');
  const [first, ...rest] = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const [beforeGrants, afterGrants] = splitAtRls(readFileSync(resolve(dir, first), 'utf8'));
  await db.exec(beforeGrants);
  await db.exec(GRANTS);
  await db.exec(afterGrants);
  // Later migrations apply in filename order, as `supabase db push` does.
  for (const file of rest) await db.exec(readFileSync(resolve(dir, file), 'utf8'));
  return db;
}

// Insert table-level grants right before the RLS section so later REVOKEs apply.
function splitAtRls(sql: string): [string, string] {
  const marker = '-- Row-Level Security';
  const i = sql.indexOf(marker);
  if (i < 0) throw new Error('RLS marker not found in migration');
  return [sql.slice(0, i), sql.slice(i)];
}

export async function addUser(db: PGlite, id: string, email?: string, anonymous = false) {
  await db.query('insert into auth.users (id, email, is_anonymous) values ($1, $2, $3)', [id, email ?? null, anonymous]);
}

/** Run `fn` inside a transaction as the given actor (null = anon). */
export async function as<T>(db: PGlite, actor: Actor, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    const claims = actor
      ? { sub: actor.id, role: 'authenticated', email: actor.email, is_anonymous: !!actor.anonymous }
      : { role: 'anon' };
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    await tx.exec(`set local role ${actor ? 'authenticated' : 'anon'}`);
    return fn(tx);
  });
}

export type Tx = Parameters<Parameters<PGlite['transaction']>[0]>[0];

/** Run `fn` as the database owner (like the service role / SQL editor). */
export async function asAdmin<T>(db: PGlite, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(fn);
}

/** Await a promise and return the Postgres SQLSTATE it failed with, or null. */
export async function sqlState(p: Promise<unknown>): Promise<string | null> {
  try { await p; return null; } catch (e) { return (e as { code?: string }).code ?? 'unknown'; }
}
