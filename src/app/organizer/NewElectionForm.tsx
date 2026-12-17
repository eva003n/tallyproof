'use client';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/browser';
import { isoToLocalInput, localInputToIso } from '@/lib/datetime';

const TZ = 'Asia/Karachi';

function tomorrowAt(time: string) {
  return isoToLocalInput(new Date(Date.now() + 24 * 3_600_000).toISOString(), TZ).slice(0, 11) + time;
}

export function NewElectionForm() {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [startsAt, setStartsAt] = useState(() => tomorrowAt('09:00'));
  const [endsAt, setEndsAt] = useState(() => tomorrowAt('17:00'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { data, error } = await supabaseBrowser()
      .from('elections')
      .insert({ title, starts_at: localInputToIso(startsAt, TZ), ends_at: localInputToIso(endsAt, TZ), timezone: TZ })
      .select('id')
      .single();
    setBusy(false);
    if (error) return setError(error.message);
    router.push(`/organizer/${data.id}`);
  }

  return (
    <form className="card tight" onSubmit={create}>
      <h2>New election</h2>
      <label className="field">Title
        <input className="input" required minLength={3} maxLength={140} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Student Council General Election" />
      </label>
      <label className="field">Opens (PKT)
        <input className="input" type="datetime-local" required value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
      </label>
      <label className="field">Closes (PKT)
        <input className="input" type="datetime-local" required value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
      </label>
      {error ? <p role="alert" className="alert error">{error}</p> : null}
      <button className="btn btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create draft'}</button>
    </form>
  );
}
