<p align="center"><img src="public/icon.svg" width="72" alt="Tallyproof logo"></p>

# Tallyproof

**Every vote counted. Every count provable.**

Tallyproof is a verifiable, real-time e-voting platform. Organizers configure timed, multi-position elections with restricted voter access; eligible voters cast one atomic ballot, get a SHA-256 receipt, and can prove in public that their vote was counted — without anyone learning how they voted.

| | |
|---|---|
| **Stack** | Next.js 16 (App Router, TypeScript) · Supabase Postgres + RLS · Supabase Realtime · Web Crypto (SHA-256) · jsPDF |
| **Live demo** | https://tallyproof-amber.vercel.app/ |
| **Schema + RLS** | [`supabase/migrations/`](supabase/migrations/) (`0001_tallyproof_schema.sql`, `0002_election_timezone.sql`) |
| **Test evidence** | [`docs/evidence/`](docs/evidence/) |

---

## The problem

Online elections usually fail in one of three ways:

1. **Double voting** — the "vote" button is disabled in the browser, but two requests sent at once both get through.
2. **Moving goalposts** — ballots are accepted outside the advertised window, or results leak early.
3. **Blind trust** — voters have no way to check that their vote was counted.

Tallyproof moves every rule into PostgreSQL. The browser is only a convenience.

## What it does (task checklist)

| # | Requirement | How Tallyproof does it |
|---|---|---|
| 1 | **Organizer console**: start/end times, multi-position candidates with manifestos, eligibility controls | `/organizer`: create drafts, set the voting window in a **selectable time zone** (defaults to the organizer's own), add positions and candidates with manifestos, choose **single-use invite codes** (generate, export CSV, revoke) or an **email allowlist** (magic-link sign-in). Publishing validates the ballot and **freezes** the election (RLS allows edits only while a draft). |
| 2 | **Strict one vote per position at the DB layer; locked outside the window** | `cast_ballot()` runs in one transaction: it checks the window against the **database clock**, checks eligibility, then inserts into `ballot_casts` (PK `election_id, voter_id`) and `vote_participation` (PK `election_id, position_id, voter_id`). A concurrent duplicate blocks on the key and fails with `23505` → **HTTP 409**. Outside the window → **HTTP 403**. |
| 3 | **SHA-256 receipt + public verification without revealing choices** | The receipt is `SHA-256("<election_id>:<server_salt>:<nonce>:<recorded_at>")`. The nonce comes from the voter's browser (Web Crypto), the database computes the hash (pgcrypto), and the browser **re-computes it** with Web Crypto to confirm a match. `/verify/<hash>` confirms existence, election, time and ledger position — never a voter or candidate. |
| 4 | **Live turnout and results via Supabase Realtime; sealed-until-closed enforced server-side; certified results PDF** | `/e/<id>/live` subscribes to `receipts` inserts (Realtime) for live turnout and a per-hour chart. Results come from `get_results()`, which **refuses while a sealed election is open — for organizers too** (HTTP 403). Once closed, **Download certified results (PDF)** (jsPDF) adds a SHA-256 fingerprint of the tallies. |
| 5 | **Automated checks: concurrent duplicates, expired ballots, unauthorized tally reads; deploy on Vercel** | `pnpm test` runs 51 checks, including 21 against the real migration in an in-process Postgres (PGlite). `pnpm verify:live` races real concurrent POSTs against your Supabase project or deployed app and writes JSON evidence. See [Deploy to Vercel](#deploy-to-vercel). |

## Screenshots

These are the UI/UX designs the app implements, rendered at **desktop (1280 px)** and **mobile (390 px)** widths. Source files are in [`docs/design/`](docs/design/); regenerate them with `pnpm design:screenshots`.

| Screen | Desktop | Mobile |
|---|---|---|
| Organizer console | ![](docs/screenshots/desktop-01-organizer-console.png) | ![](docs/screenshots/mobile-01-organizer-console.png) |
| Voter ballot | ![](docs/screenshots/desktop-02-voter-ballot.png) | ![](docs/screenshots/mobile-02-voter-ballot.png) |
| Ballot locked (outside window) | ![](docs/screenshots/desktop-02b-voter-ballot-locked.png) | ![](docs/screenshots/mobile-02b-voter-ballot-locked.png) |
| Vote receipt | ![](docs/screenshots/desktop-03-vote-receipt.png) | ![](docs/screenshots/mobile-03-vote-receipt.png) |
| Verify receipt — found | ![](docs/screenshots/desktop-04-verify-receipt-found.png) | ![](docs/screenshots/mobile-04-verify-receipt-found.png) |
| Verify receipt — not found | ![](docs/screenshots/desktop-04b-verify-receipt-not-found.png) | ![](docs/screenshots/mobile-04b-verify-receipt-not-found.png) |
| Live turnout & results | ![](docs/screenshots/desktop-05-live-results.png) | ![](docs/screenshots/mobile-05-live-results.png) |
| Results sealed | ![](docs/screenshots/desktop-05b-live-results-sealed.png) | ![](docs/screenshots/mobile-05b-live-results-sealed.png) |
| Closed & certified | ![](docs/screenshots/desktop-05c-results-closed-certified.png) | ![](docs/screenshots/mobile-05c-results-closed-certified.png) |

---

## Architecture

```
Browser (Next.js client components)                Next.js server (Vercel)                 Supabase
───────────────────────────────────                ───────────────────────                 ─────────────────────────────
Ballot: picks + Web Crypto nonce ── POST /api/elections/:id/vote ──► rpc cast_ballot() ──► Postgres (SECURITY DEFINER)
Receipt: re-hash with Web Crypto ◄── 201 {hash, salt, recordedAt} ◄─────────────────────    window · eligibility · PK checks
Live: Realtime "receipts" INSERT ◄──────────────────────────────────────────────────────── supabase_realtime publication
Live: GET /api/elections/:id/results ──────────────────────────► rpc get_results() ──────► 403 while sealed & open
Verify: /verify/:hash (server) ────────────────────────────────► rpc verify_receipt() ───► hash → election/time/position only
Organizer console ── supabase-js (user JWT) ───────────────────────────────────────────────► tables guarded by RLS
```

### Data model and secrecy

| Table | Holds | Who can read | Who can write |
|---|---|---|---|
| `elections`, `positions`, `candidates` | Ballot definition | Anyone (published); owner (draft) | Owner, **draft only** |
| `invite_codes` | Single-use codes | Owner | Owner may only flip `revoked`; minted and redeemed by functions |
| `allowlist` | Approved emails | Owner | Owner |
| `ballot_casts` | **Who** voted (PK `election_id, voter_id`) | **Nobody** | `cast_ballot()` only |
| `vote_participation` | Who voted per position (PK `election_id, position_id, voter_id`) | **Nobody** | `cast_ballot()` only |
| `votes` | **What** was voted: no voter id, no timestamp, random UUIDs | **Nobody** (tallies via `get_results()`) | `cast_ballot()` only |
| `receipts` | Public ledger: hash, election, position, time | Anyone (published) | `cast_ballot()` only |

"Who" and "what" share no key, so a vote cannot be joined back to a voter, even by the organizer.

### API

| Method & route | Success | Failure codes |
|---|---|---|
| `POST /api/elections/:id/vote` `{selections, nonce}` | `201` receipt | `401` signed out · `403` outside window / not eligible · `409` already voted · `400` invalid ballot · `404` unknown election |
| `POST /api/elections/:id/redeem` `{code}` | `200` | `400` invalid or used code |
| `GET /api/elections/:id/results` | `200` tallies | `403` sealed until close |
| `GET /api/elections/:id/turnout` | `200` `{ballots, eligible}` | `404` |
| `GET /api/receipts/:hash` | `200` `{found:true,…}` | `404` `{found:false}` · `400` malformed |
| `GET /api/elections?page=N` | `200` published elections, 10 per page | — |
| `GET /api/elections?scope=mine&page=N` | `200` your elections (drafts included), 10 per page | `401` signed out · `400` unknown scope |
| `GET /api/elections/:id/invite-codes?page=N` | `200` codes, 10 per page, newest first, plus `redeemed` count | `401` signed out · `403` not your election |
| `GET /api/elections/:id/invite-codes?format=csv` | `200` every code as CSV | `401` · `403` |

List endpoints return `{ items, page, pageSize, total, totalPages }`. `page` starts at 1; a missing or invalid value means page 1, and a page past the end returns the last page. The UI pages the same way: published elections on `/`, your elections on `/organizer` and in the editor sidebar, and invite codes in the editor all show 10 per page.

Route handlers accept the Supabase session cookie or `Authorization: Bearer <access token>` (used by the concurrency script). Custom SQLSTATEs (`TPW01`, `TPS01`, …) map to HTTP codes in [`src/lib/errors.ts`](src/lib/errors.ts).

---

## Setup

### Prerequisites
- Node.js **20.9+** (developed on Node 24)
- **pnpm** (`corepack enable pnpm`, or `npm install -g pnpm`)
- A free [Supabase](https://supabase.com) project. **Do not enable paid billing.**

### 1. Database
1. In your Supabase project, open **SQL Editor** and run each file in [`supabase/migrations/`](supabase/migrations/) in order: paste [`0001_tallyproof_schema.sql`](supabase/migrations/0001_tallyproof_schema.sql), click **Run**, then do the same with [`0002_election_timezone.sql`](supabase/migrations/0002_election_timezone.sql).
   With the Supabase CLI instead: `supabase link --project-ref <ref>` then `supabase db push`.
2. **Authentication → Sign In / Providers**:
   - Enable **Email** (organizers use email + password; allowlisted voters use magic links).
   - Enable **Allow anonymous sign-ins** (invite-code voters get a temporary anonymous session).
3. **Authentication → URL Configuration**: set **Site URL** to your app URL and add `http://localhost:3000/auth/callback` plus `https://<your-app>.vercel.app/auth/callback` to **Redirect URLs**.

### 2. App
```bash
git clone --depth 1 https://github.com/eva003n/tallyproof.git
cd tallyproof
pnpm install
cp .env.example .env.local     # local settings: NEXT_PUBLIC_SITE_URL=http://localhost:3000
cp .env.example .env.prod      # live settings:  NEXT_PUBLIC_SITE_URL=https://<your-app>.vercel.app
pnpm dev                       # http://localhost:3000 (Next.js loads .env.local automatically)
```

Each command loads one env file. Fill in **every** variable in `.env.prod`: Next.js also reads `.env.local`, so anything missing from `.env.prod` would quietly fall back to the local value. `build:live` / `start:live` check for this first and stop if a variable is missing or still points at localhost.

| Command | Env file | Talks to |
|---|---|---|
| `pnpm dev` | `.env.local` | local app at http://localhost:3000 |
| `pnpm build:live`, `pnpm start:live` | `.env.prod` | production build of the app, run on your machine with live settings |
| `pnpm seed:local` / `pnpm seed:live` | `.env.local` / `.env.prod` | creates demo data and prints links for that site |
| `pnpm verify:local` / `pnpm verify:live` | `.env.local` / `.env.prod` | races votes against that site's app |
| `pnpm build`, `pnpm start` | none of these (Vercel's own environment variables) | used by Vercel |

Neither env file is committed or uploaded to Vercel (`.gitignore` and `.vercelignore`). On Vercel, set the variables in the project settings instead.

| Variable | Where it's used |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | App (browser + server). The publishable/anon key is safe to expose because RLS protects every table. |
| `NEXT_PUBLIC_SITE_URL` | The site's own URL: demo links, and the app that `verify:*` targets. `localhost` in `.env.local`, your Vercel URL in `.env.prod` |
| `SUPABASE_SERVICE_ROLE_KEY` | **Local scripts only** (creating test users). Never add it to Vercel or commit it. |

### 3. Demo data (optional)
```bash
pnpm seed:local      # demo data via .env.local
pnpm seed:live       # demo data via .env.prod (writes to the live project)
```
This prints an organizer login, the organizer-console, ballot and live-results links, and 10 invite codes.

## Demo walkthrough

**Organizer**
1. Go to `/login` → **Create account** (or use the seeded login) → you land in the **Organizer console**.
2. **New election**: give it a title, pick its **time zone** (it starts as your browser's), and set an opening/closing time in that zone → **Create draft**.
3. **Positions & candidates**: add positions (e.g. President, Treasurer); add at least two candidates each, with a short manifesto.
4. **Who can vote**: either **Generate codes** (then **Export CSV** to hand them out) or paste an **email allowlist**.
5. **Results visibility**: leave **Sealed until closed** on to hide tallies until the end.
6. **Publish election**, then copy the voter link.

**Voter**
1. Open the voter link `/e/<id>` and enter an invite code (or request an email magic link).
2. Pick one candidate per position → **Cast my vote**.
3. On the receipt page, copy the hash or **Download receipt PDF**; "Checked in your browser" confirms the Web Crypto re-hash matches.
4. Open `/verify` and paste the hash → **Receipt found**. Try casting again: you get **"already voted" (409)**.

**Everyone**: `/e/<id>/live` updates turnout in real time. When the window closes, sealed results unlock and **Download certified results (PDF)** appears.

---

## Tests and verification

### `pnpm test` — no Supabase needed (51 checks)
- [`tests/db/voting.test.ts`](tests/db/voting.test.ts) loads the **real migrations** into an in-process PostgreSQL ([PGlite](https://pglite.dev)), with a small stand-in for Supabase's `auth` schema and the `anon`/`authenticated` roles. It then runs, as each role:
  - duplicate submissions → exactly one accepted, the other `23505`; vote rows never doubled
  - before-window, **expired** and draft ballots rejected (`TPW01` / `TPN01`)
  - ineligible voters, reused invite codes and signed-out callers rejected
  - **direct reads of `votes` / `ballot_casts` refused for voters and organizers** (`42501`); sealed `get_results()` refused while open, even for the organizer (`TPS01`)
  - the receipt hash equals SHA-256 of its published inputs, and lookups expose no voter or candidate ids
  - published elections are immutable; only organizers can mint codes; publish validates the ballot
  - election time zones must be real IANA names (`22023` otherwise) and can only change while a draft
- [`tests/unit/lib.test.ts`](tests/unit/lib.test.ts) covers Web Crypto receipts, error→HTTP mapping, window logic, time-zone conversion (including daylight saving) and labels, and result grouping.
- [`tests/unit/pagination.test.ts`](tests/unit/pagination.test.ts) covers the 10-per-page paging: page parsing, page ranges, the pager's page numbers, and clamping a page past the end.

Latest run: [`docs/evidence/test-results.txt`](docs/evidence/test-results.txt) — **51 / 51 passed**.

### `pnpm verify:local` / `pnpm verify:live` — against your real Supabase project (pre-flight + acceptance)
```bash
pnpm verify:local         # .env.local: races 5 simultaneous HTTP POSTs to the local app (run `pnpm dev` first)
pnpm verify:live          # .env.prod:  races 5 simultaneous HTTP POSTs to the live site
pnpm verify:live --rpc    # skip the app: race RPC calls straight at Supabase (PostgREST)
```
The app URL comes from `NEXT_PUBLIC_SITE_URL` in that env file. Set `BASE_URL` to aim somewhere else.
The script creates throw-away users and elections. It fires **5 identical votes at the same instant** and asserts exactly one `201` and four `409`. It also checks that votes before or after the window get `403`, that sealed and direct tally reads are refused, and that receipt lookups don't leak choices. Results are written to `docs/evidence/verify-live-<timestamp>.json`; commit that file as your concurrency evidence.

### Other checks
```bash
pnpm lint
pnpm typecheck
pnpm build
```

## Deploy to Vercel
1. Push this repository to a **public** GitHub repo.
2. In Vercel: **Add New → Project →** import the repo (framework is detected as Next.js).
3. Add environment variables `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `NEXT_PUBLIC_SITE_URL` (your Vercel URL). **Do not** add the service-role key.
4. Deploy, add `https://<your-app>.vercel.app/auth/callback` to Supabase redirect URLs, then run `pnpm verify:live` (it targets `NEXT_PUBLIC_SITE_URL` from `.env.prod`) and commit the evidence file.

## Project structure
```
src/
  app/                    routes: / · /login · /organizer · /organizer/[id] · /e/[id] · /e/[id]/receipt · /e/[id]/live · /verify · /verify/[hash]
    api/                  route handlers: vote · redeem · results · turnout · receipts
  components/             header, logo, chips, icons, skeletons
  lib/                    receipt (Web Crypto), errors, election helpers, datetime + timezones, pagination + paginated lists, pdf (jsPDF), supabase clients
  proxy.ts                refreshes the Supabase session cookie (Next 16 "proxy", formerly middleware)
supabase/migrations/      schema, constraints, RLS policies, functions, realtime publication
tests/db/                 migration tests on PGlite      tests/unit/   library tests
scripts/                  verify-live.mjs (concurrency evidence) · seed-demo.mjs
docs/design/              UI/UX design source        docs/screenshots/   desktop-* and mobile-* renders
docs/evidence/            test results and live verification JSON
tools/design-snapshots/   renders docs/design → docs/screenshots
```

## Known limits
- **Receipts live in the voting tab.** The server deliberately keeps no voter→receipt link, so a voter who closes the tab without copying the hash or PDF can't recover it.
- **Timing correlation.** Receipts are public and ordered. Someone who can watch a voter at the exact moment they vote could match them to a ledger position, though not to a choice. `votes` rows carry no timestamp, so choices stay unlinkable.
- **Anonymous sessions.** Invite-code voters use Supabase anonymous auth. Clearing browser storage after redeeming a code (but before voting) loses that session, and the organizer must revoke the code and issue a new one.
- **Not a government-grade system.** There is no end-to-end verifiable encryption (e.g. homomorphic tallying), no coercion resistance, and the database operator (service role) is trusted.
- **One choice per position.** Ranked-choice and multi-seat positions are out of scope.
- **Turnout chart** loads at most 10,000 receipt timestamps per election, and displays it in the election's time zone.
- **PGlite tests** run on a single connection, so concurrency there is serialised. True parallel races are covered by `pnpm verify:live` against real Postgres.

## Credits and attribution
- UI/UX and branding are original work for this project (designs in `docs/design/`).
- Fonts: [IBM Plex Sans & Mono](https://github.com/IBM/plex) (SIL Open Font License), via Fontsource.
- [Supabase](https://supabase.com) (Postgres, Auth, Realtime), [Next.js](https://nextjs.org), [jsPDF](https://github.com/parallax/jsPDF), [PGlite](https://pglite.dev) for tests.
- All names, candidates and election data in the designs, seeds and tests are synthetic.
