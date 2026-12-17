<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Project rules (Tallyproof)

Tallyproof is a verifiable e-voting app: Next.js 16 (App Router, TypeScript) + Supabase Postgres with RLS. These rules apply to every coding agent working in this repo.

### Secrets and env files: never touch

- **Do not read, open, print, search, copy, edit, or commit** any real env file: `.env`, `.env.local`, `.env.prod`, `.env.production`, `.env.development`, `.env.*.local`, or any other `.env*` file, **except `.env.example`**.
- Do not run commands that would reveal their contents (`cat`, `type`, `Get-Content`, `grep`/`rg` without excluding them, `printenv`, `env`, `echo $SUPABASE_SERVICE_ROLE_KEY`, etc.). When searching the repo, exclude `.env*`.
- Also ignore `.history/` (editor local history; it can hold copies of env files), `.next/`, `node_modules/`, and `*.pem`.
- To learn which variables exist, read `.env.example`. If a new variable is needed, add it to `.env.example` with a placeholder value and ask the user to fill in the real one.
- Never hard-code keys, tokens, passwords, or project refs in source, tests, docs, or commit messages. Never paste secrets into external services.
- `scripts/` is committed to git but excluded from Vercel deploys via `.vercelignore`. Keep it listed there, and never import from it in `src/` or `tests/`.
- `SUPABASE_SERVICE_ROLE_KEY` bypasses RLS: it is for local scripts in `scripts/` only. Never import it into `src/`, client components, or anything sent to the browser or Vercel.
- Env files map to commands: `.env.local` → `dev`, `seed:local`, `verify:local`; `.env.prod` → `build:live`, `start:live`, `seed:live`, `verify:live`. Plain `build`/`start` are for Vercel and use its env vars. Keep this mapping when adding scripts: `node --env-file=<file>`, never by reading the file.
- `seed:*` and `verify:*` write to a real Supabase project; `*:live` targets production. Ask before running any of them.

### Database and security

- The rules live in PostgreSQL (`supabase/migrations/`): one vote per position, voting window, sealed results, RLS. Do not move these checks into the browser or weaken them in the app layer.
- Change the schema with a **new** numbered migration; do not edit a migration that may already be applied.
- Do not run SQL or migrations against the remote Supabase project (via CLI or MCP) without asking first.

### Workflow

- Package manager: `pnpm` (see README). Use `pnpm install` / `pnpm <script>`; do not use npm or yarn, and do not add or swap lockfiles without asking.
- Before calling work done, run: `pnpm lint`, `pnpm typecheck`, `pnpm test`.
- Database tests (`pnpm test:db`) run against an in-process PGlite; keep them independent of any real project.
- Do not commit, push, or deploy unless the user asks. Never commit env files or `docs/evidence/` output the user has not chosen to submit.
