-- =============================================================================
-- Tallyproof — verifiable real-time e-voting
-- Schema, constraints, Row-Level Security policies and server-side functions.
--
-- Design principles
--   * Integrity lives in Postgres, not the browser: one-ballot-per-voter and
--     one-vote-per-position are PRIMARY KEY constraints, the voting window and
--     eligibility are checked inside a SECURITY DEFINER function, and clients
--     have no INSERT/SELECT rights on vote tables at all.
--   * Secrecy: who voted (ballot_casts, vote_participation) and what was voted
--     (votes) live in separate tables with no shared key. Receipts are public
--     but carry only a SHA-256 hash, never a voter id or candidate id.
--   * Sealed mode: tallies are only readable through get_results(), which
--     refuses while a sealed election is still open — for organizers too.
--
-- Custom SQLSTATEs (mapped to HTTP codes in src/lib/errors.ts)
--   TPA01 not signed in                → 401
--   TPN01 election not found/published → 404
--   TPW01 outside the voting window    → 403
--   TPE01 not eligible                 → 403
--   TPE02 invalid / used invite code   → 400
--   TPV01 invalid ballot selections    → 400
--   TPS01 results sealed               → 403
--   TPO01 not the election organizer   → 403
--   23505 unique_violation (duplicate) → 409
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------

create table public.elections (
  id               uuid primary key default gen_random_uuid(),
  organizer_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title            text not null check (char_length(title) between 3 and 140),
  description      text not null default '' check (char_length(description) <= 2000),
  starts_at        timestamptz not null,
  ends_at          timestamptz not null,
  timezone         text not null default 'Asia/Karachi',
  eligibility_mode text not null default 'invite_code' check (eligibility_mode in ('invite_code', 'allowlist')),
  sealed           boolean not null default true,
  status           text not null default 'draft' check (status in ('draft', 'published')),
  published_at     timestamptz,
  created_at       timestamptz not null default now(),
  constraint election_window_valid check (ends_at > starts_at)
);
create index elections_organizer_idx on public.elections (organizer_id);

create table public.positions (
  id          uuid primary key default gen_random_uuid(),
  election_id uuid not null references public.elections (id) on delete cascade,
  title       text not null check (char_length(title) between 1 and 120),
  sort        int not null default 0,
  created_at  timestamptz not null default now()
);
create index positions_election_idx on public.positions (election_id);

create table public.candidates (
  id          uuid primary key default gen_random_uuid(),
  position_id uuid not null references public.positions (id) on delete cascade,
  election_id uuid not null references public.elections (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 120),
  manifesto   text not null default '' check (char_length(manifesto) <= 2000),
  sort        int not null default 0,
  created_at  timestamptz not null default now()
);
create index candidates_position_idx on public.candidates (position_id);

-- Keep candidates.election_id consistent with their position (used by RLS).
create or replace function public.candidates_set_election()
returns trigger language plpgsql set search_path = public as $$
begin
  select election_id into new.election_id from public.positions where id = new.position_id;
  if new.election_id is null then
    raise exception 'position not found' using errcode = 'TPV01';
  end if;
  return new;
end $$;
create trigger candidates_set_election before insert or update of position_id on public.candidates
  for each row execute function public.candidates_set_election();

-- Single-use invite codes. A code can be redeemed once, and a voter can hold
-- at most one code per election.
create table public.invite_codes (
  id          uuid primary key default gen_random_uuid(),
  election_id uuid not null references public.elections (id) on delete cascade,
  code        text not null unique check (code ~ '^TQ-[A-Z0-9]{4}-[A-Z0-9]{4}$'),
  redeemed_by uuid references auth.users (id) on delete set null,
  redeemed_at timestamptz,
  revoked     boolean not null default false,
  created_at  timestamptz not null default now(),
  constraint one_code_per_voter unique (election_id, redeemed_by)
);
create index invite_codes_election_idx on public.invite_codes (election_id);

create table public.allowlist (
  election_id uuid not null references public.elections (id) on delete cascade,
  email       text not null check (email = lower(email) and email like '%@%'),
  primary key (election_id, email)
);

-- WHO voted. One row per voter per election: the pre-flight uniqueness
-- constraint. A concurrent duplicate blocks on this key and then fails with
-- 23505 when the first transaction commits.
create table public.ballot_casts (
  election_id uuid not null references public.elections (id) on delete cascade,
  voter_id    uuid not null references auth.users (id) on delete cascade,
  primary key (election_id, voter_id)
);

-- One vote per position per voter, enforced by the primary key.
create table public.vote_participation (
  election_id uuid not null references public.elections (id) on delete cascade,
  position_id uuid not null references public.positions (id) on delete cascade,
  voter_id    uuid not null references auth.users (id) on delete cascade,
  primary key (election_id, position_id, voter_id)
);

-- WHAT was voted. No voter id, no timestamp, random ids: rows cannot be
-- joined back to ballot_casts or receipts.
create table public.votes (
  id           uuid primary key default gen_random_uuid(),
  election_id  uuid not null references public.elections (id) on delete cascade,
  position_id  uuid not null references public.positions (id) on delete cascade,
  candidate_id uuid not null references public.candidates (id) on delete cascade
);
create index votes_tally_idx on public.votes (election_id, position_id, candidate_id);

-- Public ledger of receipt hashes.
create table public.receipts (
  hash            text primary key check (hash ~ '^[0-9a-f]{64}$'),
  election_id     uuid not null references public.elections (id) on delete cascade,
  ledger_position int not null,
  recorded_at     timestamptz not null default now(),
  constraint receipts_ledger_unique unique (election_id, ledger_position)
);
create index receipts_election_idx on public.receipts (election_id, recorded_at);

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------

create or replace function public.is_election_owner(p_election uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.elections e where e.id = p_election and e.organizer_id = auth.uid());
$$;

create or replace function public.is_election_draft_owner(p_election uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.elections e
                 where e.id = p_election and e.organizer_id = auth.uid() and e.status = 'draft');
$$;

create or replace function public.is_election_visible(p_election uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.elections e
                 where e.id = p_election and (e.status = 'published' or e.organizer_id = auth.uid()));
$$;

create or replace function public.is_real_user()
returns boolean language sql stable as $$
  select auth.uid() is not null and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false;
$$;

-- -----------------------------------------------------------------------------
-- Row-Level Security
-- -----------------------------------------------------------------------------

alter table public.elections          enable row level security;
alter table public.positions          enable row level security;
alter table public.candidates         enable row level security;
alter table public.invite_codes       enable row level security;
alter table public.allowlist          enable row level security;
alter table public.ballot_casts       enable row level security;
alter table public.vote_participation enable row level security;
alter table public.votes              enable row level security;
alter table public.receipts           enable row level security;

-- elections: anyone may read published elections; organizers manage their own
-- drafts. Once published, an election is frozen (no UPDATE/DELETE policy
-- matches), so the window and ballot cannot be changed mid-vote.
create policy elections_read on public.elections for select
  using (status = 'published' or organizer_id = auth.uid());
create policy elections_create on public.elections for insert to authenticated
  with check (organizer_id = auth.uid() and public.is_real_user() and status = 'draft');
create policy elections_edit_draft on public.elections for update to authenticated
  using (organizer_id = auth.uid() and status = 'draft')
  with check (organizer_id = auth.uid() and status = 'draft'); -- publishing goes through publish_election()
create policy elections_delete_draft on public.elections for delete to authenticated
  using (organizer_id = auth.uid() and status = 'draft');

-- positions & candidates: readable with their election; editable only in draft.
create policy positions_read on public.positions for select using (public.is_election_visible(election_id));
create policy positions_write on public.positions for all to authenticated
  using (public.is_election_draft_owner(election_id))
  with check (public.is_election_draft_owner(election_id));

create policy candidates_read on public.candidates for select using (public.is_election_visible(election_id));
create policy candidates_write on public.candidates for all to authenticated
  using (public.is_election_draft_owner(election_id))
  with check (public.is_election_draft_owner(election_id));

-- invite codes: only the organizer sees them; they are created by
-- generate_invite_codes() and redeemed by redeem_invite_code().
create policy invite_codes_owner_read on public.invite_codes for select to authenticated
  using (public.is_election_owner(election_id));
create policy invite_codes_owner_revoke on public.invite_codes for update to authenticated
  using (public.is_election_owner(election_id))
  with check (public.is_election_owner(election_id));

-- allowlist: organizer only.
create policy allowlist_owner on public.allowlist for all to authenticated
  using (public.is_election_owner(election_id))
  with check (public.is_election_owner(election_id));

-- receipts: public ledger for published elections. No write policy.
create policy receipts_public_read on public.receipts for select
  using (exists (select 1 from public.elections e where e.id = election_id and e.status = 'published'));

-- ballot_casts, vote_participation, votes: RLS on with NO policies, plus no
-- table privileges, so neither anon nor authenticated users (organizers
-- included) can read or write them directly. Only the SECURITY DEFINER
-- functions below touch them.
revoke all on public.ballot_casts, public.vote_participation, public.votes from anon, authenticated;
revoke insert, update, delete on public.receipts from anon, authenticated;
-- Organizers may only flip `revoked`; codes are minted and redeemed by functions.
revoke insert, update, delete on public.invite_codes from anon, authenticated;
grant update (revoked) on public.invite_codes to authenticated;

-- -----------------------------------------------------------------------------
-- Organizer functions
-- -----------------------------------------------------------------------------

create or replace function public.generate_invite_codes(p_election uuid, p_count int)
returns setof text
language plpgsql security definer set search_path = public, extensions as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text;
  i int;
  j int;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = 'TPA01'; end if;
  if not public.is_election_owner(p_election) then
    raise exception 'only the organizer can generate codes' using errcode = 'TPO01';
  end if;
  if p_count < 1 or p_count > 5000 then
    raise exception 'count must be between 1 and 5000' using errcode = 'TPV01';
  end if;
  for i in 1..p_count loop
    loop
      v_code := 'TQ-';
      for j in 1..8 loop
        v_code := v_code || substr(alphabet, 1 + (get_byte(gen_random_bytes(1), 0) % 32), 1);
        if j = 4 then v_code := v_code || '-'; end if;
      end loop;
      begin
        insert into public.invite_codes (election_id, code) values (p_election, v_code);
        exit;
      exception when unique_violation then
        -- astronomically rare collision: try another code
      end;
    end loop;
    return next v_code;
  end loop;
end $$;

create or replace function public.publish_election(p_election uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  e public.elections;
  bad_position text;
begin
  select * into e from public.elections where id = p_election for update;
  if not found or e.organizer_id is distinct from auth.uid() then
    raise exception 'only the organizer can publish' using errcode = 'TPO01';
  end if;
  if e.status <> 'draft' then return; end if;
  if e.ends_at <= now() then
    raise exception 'the voting window has already ended' using errcode = 'TPV01';
  end if;
  if not exists (select 1 from public.positions where election_id = p_election) then
    raise exception 'add at least one position' using errcode = 'TPV01';
  end if;
  select p.title into bad_position from public.positions p
   where p.election_id = p_election
     and (select count(*) from public.candidates c where c.position_id = p.id) < 2
   limit 1;
  if bad_position is not null then
    raise exception 'position "%" needs at least two candidates', bad_position using errcode = 'TPV01';
  end if;
  update public.elections set status = 'published', published_at = now() where id = p_election;
end $$;

-- -----------------------------------------------------------------------------
-- Voter functions
-- -----------------------------------------------------------------------------

create or replace function public.redeem_invite_code(p_election uuid, p_code text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g'));
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = 'TPA01'; end if;
  -- Already holding a code for this election? Nothing to do.
  if exists (select 1 from public.invite_codes
             where election_id = p_election and redeemed_by = auth.uid() and not revoked) then
    return;
  end if;
  -- Atomic single use: only an unredeemed, unrevoked code can be claimed.
  update public.invite_codes
     set redeemed_by = auth.uid(), redeemed_at = now()
   where election_id = p_election and code = v_code and redeemed_by is null and not revoked
  returning id into v_id;
  if v_id is null then
    raise exception 'invite code is invalid or already used' using errcode = 'TPE02';
  end if;
end $$;

create or replace function public.is_eligible(p_election uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select case e.eligibility_mode
    when 'invite_code' then exists (
      select 1 from public.invite_codes c
       where c.election_id = e.id and c.redeemed_by = auth.uid() and not c.revoked)
    when 'allowlist' then exists (
      select 1 from public.allowlist a
       where a.election_id = e.id and a.email = lower(coalesce(auth.jwt() ->> 'email', '')))
    else false end
  from public.elections e where e.id = p_election;
$$;

-- Cast a whole ballot atomically.
--   p_selections: {"<position_id>": "<candidate_id>", ...} — exactly one per position
--   p_nonce:      64 hex chars generated in the voter's browser (Web Crypto)
-- Returns the receipt hash and the inputs needed to recompute it client-side:
--   hash = SHA-256("<election_id>:<server_salt>:<nonce>:<recorded_at>")
create or replace function public.cast_ballot(p_election uuid, p_selections jsonb, p_nonce text)
returns table (receipt_hash text, server_salt text, recorded_at text, ledger_position int)
language plpgsql security definer set search_path = public, extensions as $$
declare
  e public.elections;
  v_uid uuid := auth.uid();
  v_positions int;
  v_valid int;
  v_salt text;
  v_at timestamptz;
  v_at_text text;
  v_hash text;
  v_ledger int;
begin
  if v_uid is null then raise exception 'not signed in' using errcode = 'TPA01'; end if;

  select * into e from public.elections where id = p_election;
  if not found or e.status <> 'published' then
    raise exception 'election not found' using errcode = 'TPN01';
  end if;

  -- Voting window, judged by the database clock only.
  if now() < e.starts_at then
    raise exception 'voting has not opened yet' using errcode = 'TPW01';
  end if;
  if now() >= e.ends_at then
    raise exception 'voting has closed' using errcode = 'TPW01';
  end if;

  if not public.is_eligible(p_election) then
    raise exception 'you are not eligible to vote in this election' using errcode = 'TPE01';
  end if;

  if p_nonce is null or p_nonce !~ '^[0-9a-f]{64}$' then
    raise exception 'nonce must be 64 lowercase hex characters' using errcode = 'TPV01';
  end if;
  if p_selections is null or jsonb_typeof(p_selections) <> 'object' then
    raise exception 'selections must be an object' using errcode = 'TPV01';
  end if;

  -- Exactly one valid candidate for every position of this election.
  select count(*) into v_positions from public.positions where election_id = p_election;
  select count(*) into v_valid
    from jsonb_each_text(p_selections) s
    join public.positions p on p.id::text = s.key and p.election_id = p_election
    join public.candidates c on c.id::text = s.value and c.position_id = p.id;
  if v_valid <> v_positions or (select count(*) from jsonb_object_keys(p_selections)) <> v_positions then
    raise exception 'choose exactly one candidate for every position' using errcode = 'TPV01';
  end if;

  -- 1) One ballot per voter. A concurrent duplicate waits here and then fails
  --    with unique_violation (23505); the whole transaction rolls back.
  insert into public.ballot_casts (election_id, voter_id) values (p_election, v_uid);

  -- 2) One vote per position per voter (defence in depth).
  insert into public.vote_participation (election_id, position_id, voter_id)
  select p_election, (s.key)::uuid, v_uid from jsonb_each_text(p_selections) s;

  -- 3) The anonymous votes themselves.
  insert into public.votes (election_id, position_id, candidate_id)
  select p_election, (s.key)::uuid, (s.value)::uuid from jsonb_each_text(p_selections) s;

  -- 4) Receipt. Serialise ledger numbering per election.
  perform pg_advisory_xact_lock(hashtextextended(p_election::text, 0));
  select coalesce(max(r.ledger_position), 0) + 1 into v_ledger
    from public.receipts r where r.election_id = p_election;

  v_salt := encode(gen_random_bytes(16), 'hex');
  v_at := clock_timestamp();
  v_at_text := to_char(v_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"');
  v_hash := encode(digest(p_election::text || ':' || v_salt || ':' || p_nonce || ':' || v_at_text, 'sha256'), 'hex');

  insert into public.receipts (hash, election_id, ledger_position, recorded_at)
  values (v_hash, p_election, v_ledger, v_at);

  return query select v_hash, v_salt, v_at_text, v_ledger;
end $$;

-- Has the signed-in user already voted? (Lets the ballot page show a friendly
-- state; the constraint is still the real guard.)
create or replace function public.has_voted(p_election uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.ballot_casts where election_id = p_election and voter_id = auth.uid());
$$;

-- -----------------------------------------------------------------------------
-- Public read functions
-- -----------------------------------------------------------------------------

-- Tallies. Refuses while a sealed election is still open — for everyone.
create or replace function public.get_results(p_election uuid)
returns table (position_id uuid, position_title text, position_sort int,
               candidate_id uuid, candidate_name text, votes bigint)
language plpgsql stable security definer set search_path = public as $$
declare
  e public.elections;
begin
  select * into e from public.elections where id = p_election;
  if not found or (e.status <> 'published' and e.organizer_id is distinct from auth.uid()) then
    raise exception 'election not found' using errcode = 'TPN01';
  end if;
  if e.sealed and now() < e.ends_at then
    raise exception 'results are sealed until voting closes' using errcode = 'TPS01';
  end if;
  return query
    select p.id, p.title, p.sort, c.id, c.name, count(v.id)
      from public.positions p
      join public.candidates c on c.position_id = p.id
      left join public.votes v on v.candidate_id = c.id and v.position_id = p.id
     where p.election_id = p_election
     group by p.id, p.title, p.sort, c.id, c.name, c.sort
     order by p.sort, p.title, count(v.id) desc, c.sort;
end $$;

-- Turnout is always public (it reveals no choices).
create or replace function public.get_turnout(p_election uuid)
returns table (ballots bigint, eligible bigint)
language sql stable security definer set search_path = public as $$
  select
    (select count(*) from public.receipts r where r.election_id = e.id),
    case e.eligibility_mode
      when 'invite_code' then (select count(*) from public.invite_codes c where c.election_id = e.id and not c.revoked)
      else (select count(*) from public.allowlist a where a.election_id = e.id) end
  from public.elections e
  where e.id = p_election and (e.status = 'published' or e.organizer_id = auth.uid());
$$;

-- Receipt lookup: confirms existence only. Never returns voter or candidate data.
create or replace function public.verify_receipt(p_hash text)
returns table (election_id uuid, election_title text, recorded_at timestamptz,
               ledger_position int, ledger_size bigint)
language sql stable security definer set search_path = public as $$
  select r.election_id, e.title, r.recorded_at, r.ledger_position,
         (select count(*) from public.receipts r2 where r2.election_id = r.election_id)
    from public.receipts r
    join public.elections e on e.id = r.election_id and e.status = 'published'
   where r.hash = lower(regexp_replace(coalesce(p_hash, ''), '\s', '', 'g'));
$$;

-- -----------------------------------------------------------------------------
-- Function privileges
-- -----------------------------------------------------------------------------

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.is_election_owner(uuid), public.is_election_draft_owner(uuid),
  public.is_election_visible(uuid), public.is_real_user(),
  public.get_results(uuid), public.get_turnout(uuid), public.verify_receipt(text)
  to anon, authenticated;
grant execute on function
  public.generate_invite_codes(uuid, int), public.publish_election(uuid),
  public.redeem_invite_code(uuid, text), public.is_eligible(uuid),
  public.cast_ballot(uuid, jsonb, text), public.has_voted(uuid)
  to authenticated;

-- -----------------------------------------------------------------------------
-- Realtime: broadcast new receipts (turnout). Votes are never published.
-- -----------------------------------------------------------------------------
alter publication supabase_realtime add table public.receipts;
