'use client';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { normalizeHash } from '@/lib/receipt';

export function VerifyForm({ initial = '' }: { initial?: string }) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const h = normalizeHash(value);
    if (!h) return setError('A receipt hash is 64 hexadecimal characters (0–9, a–f).');
    setError(null);
    router.push(`/verify/${h}`);
  }

  return (
    <form className="card tight" onSubmit={submit} style={{ gap: 10 }}>
      <label htmlFor="hash" style={{ fontSize: 14, fontWeight: 600 }}>Receipt hash</label>
      <div className="row">
        <input id="hash" className="input mono" style={{ flex: '1 1 420px', width: 'auto', minHeight: 48 }} spellCheck={false} autoComplete="off"
          value={value} onChange={(e) => setValue(e.target.value)} placeholder="9f3a 61c2 0be4 …" aria-describedby="hash-help" />
        <button className="btn btn-primary" style={{ minHeight: 48, padding: '0 24px' }}>Verify</button>
      </div>
      <p id="hash-help" className="muted" style={{ fontSize: 13 }}>64 hexadecimal characters. Spaces are ignored.</p>
      {error ? <p role="alert" className="alert error">{error}</p> : null}
    </form>
  );
}
