export function NotConfigured() {
  return (
    <div className="card">
      <h2>Supabase is not configured</h2>
      <p className="muted">
        Copy <code>.env.example</code> to <code>.env.local</code>, add your Supabase project URL and publishable key,
        apply <code>supabase/migrations/0001_tallyproof_schema.sql</code>, then restart the dev server. See the README.
      </p>
    </div>
  );
}
