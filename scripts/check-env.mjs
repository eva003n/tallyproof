#!/usr/bin/env node
// Pre-flight for `pnpm build:live` / `pnpm start:live`: run with the same
// --env-file as the build. Next.js also reads .env.local, which fills any
// variable the live file leaves out, so a missing value here would silently
// ship the LOCAL one. Prints variable names only, never their values.
//
//   node --env-file=.env.prod scripts/check-env.mjs
import { envFile } from './_lib.mjs';

const file = envFile();
const required = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SITE_URL'];
const problems = required.filter((k) => !process.env[k]).map((k) => `${k} is not set`);
if (!process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY && !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
  problems.push('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or NEXT_PUBLIC_SUPABASE_ANON_KEY) is not set');
}
for (const k of ['NEXT_PUBLIC_SITE_URL', 'NEXT_PUBLIC_SUPABASE_URL']) {
  if (/localhost|127\.0\.0\.1/.test(process.env[k] ?? '')) problems.push(`${k} points at localhost`);
}

if (problems.length) {
  console.error(`${file} is not ready for a live build:\n  - ${problems.join('\n  - ')}`);
  process.exit(1);
}
console.log(`${file}: live settings look complete.`);
