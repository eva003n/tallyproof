'use client';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/browser';
import { isoToLocalInput, localInputToIso } from '@/lib/datetime';
import { timeZoneAbbr } from '@/lib/timezones';
import { TimeZoneSelect, useBrowserTimeZone } from '@/components/TimeZoneSelect';

// The date part only seeds the inputs; the times are read in the chosen zone on submit.
function tomorrowAt(time: string) {
  return isoToLocalInput(new Date(Date.now() + 24 * 3_600_000).toISOString(), 'UTC').slice(0, 11) + time;
}

export function NewElectionForm() {
  const router = useRouter();
  const browserTz = useBrowserTimeZone();
  const [chosenTz, setChosenTz] = useState<string | null>(null);
  const tz = chosenTz ?? browserTz; // default to the organizer's own zone until they pick one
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
      .insert({ title, starts_at: localInputToIso(startsAt, tz), ends_at: localInputToIso(endsAt, tz), timezone: tz })
      .select('id')
      .single();
    setBusy(false);
    if (error) return setError(error.message);
    router.push(`/organizer/${data.id}`);
  }

  const abbr = timeZoneAbbr(tz);

  return (
    <form className="card tight" onSubmit={create}>
      <h2>New election</h2>
      <label className="field">Title
        <input className="input" required minLength={3} maxLength={140} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Student Council General Election" />
      </label>
      <label className="field">Time zone
        <TimeZoneSelect value={tz} onChange={setChosenTz} />
      </label>
      <label className="field">Opens ({abbr})
        <input className="input" type="datetime-local" required value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
      </label>
      <label className="field">Closes ({abbr})
        <input className="input" type="datetime-local" required value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
      </label>
      {error ? <p role="alert" className="alert error">{error}</p> : null}
      <button className="btn btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create draft'}</button>
    </form>
  );
}
