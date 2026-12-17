'use client';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/browser';
import { computeReceiptHash, newNonce } from '@/lib/receipt';
import { saveReceipt } from '@/lib/receipt-store';
import { formatDuration, formatWindow, windowState, type Election, type PositionWithCandidates } from '@/lib/election';
import { ClockIcon } from '@/components/Icons';
import { useNow } from '@/components/useNow';

type Access = 'checking' | 'need-code' | 'need-email' | 'email-sent' | 'not-eligible' | 'eligible' | 'voted';

export function BallotForm({ election, positions }: { election: Election; positions: PositionWithCandidates[] }) {
  const router = useRouter();
  const supabase = supabaseBrowser();
  const now = useNow(10_000);
  const state = now ? windowState(election, now) : 'open';
  const locked = state !== 'open' || election.status !== 'published';

  const [access, setAccess] = useState<Access>('checking');
  const [who, setWho] = useState<string>('');
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (cancelled) return;
      if (!user) return setAccess(election.eligibility_mode === 'invite_code' ? 'need-code' : 'need-email');
      const [{ data: eligible }, { data: voted }] = await Promise.all([
        supabase.rpc('is_eligible', { p_election: election.id }),
        supabase.rpc('has_voted', { p_election: election.id }),
      ]);
      if (cancelled) return;
      setWho(user.email ?? 'invite code');
      if (voted) return setAccess('voted');
      if (eligible) return setAccess('eligible');
      if (election.eligibility_mode === 'invite_code') return setAccess('need-code');
      setAccess(user.email ? 'not-eligible' : 'need-email');
    })();
    return () => { cancelled = true; };
  }, [supabase, election.id, election.eligibility_mode]);

  async function redeem(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      const { error } = await supabase.auth.signInAnonymously();
      if (error) { setBusy(false); return setError(`Could not start a voter session: ${error.message}`); }
    }
    const res = await fetch(`/api/elections/${election.id}/redeem`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: input }),
    });
    setBusy(false);
    if (!res.ok) return setError((await res.json()).message ?? 'That code did not work.');
    setWho(`invite code ${input.trim().toUpperCase().slice(0, 8)}••••`);
    const { data: voted } = await supabase.rpc('has_voted', { p_election: election.id });
    setAccess(voted ? 'voted' : 'eligible');
  }

  async function sendLink(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { data: { user } } = await supabase.auth.getUser();
    if (user?.is_anonymous) await supabase.auth.signOut();
    const { error } = await supabase.auth.signInWithOtp({
      email: input.trim().toLowerCase(),
      options: { emailRedirectTo: `${location.origin}/auth/callback?next=/e/${election.id}`, shouldCreateUser: true },
    });
    setBusy(false);
    if (error) return setError(error.message);
    setAccess('email-sent');
  }

  async function cast() {
    setBusy(true);
    setError(null);
    const nonce = newNonce();
    const res = await fetch(`/api/elections/${election.id}/vote`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ selections: picks, nonce }),
    });
    const body = await res.json();
    if (!res.ok) {
      setBusy(false);
      if (res.status === 409) setAccess('voted');
      return setError(body.message ?? 'Your ballot was not accepted.');
    }
    // Recompute the receipt hash in the browser with Web Crypto.
    const local = await computeReceiptHash({ electionId: election.id, serverSalt: body.serverSalt, nonce, recordedAt: body.recordedAt });
    saveReceipt({
      electionId: election.id, serverSalt: body.serverSalt, nonce, recordedAt: body.recordedAt,
      hash: body.receiptHash, ledgerPosition: body.ledgerPosition, electionTitle: election.title,
      positions: positions.length, timezone: election.timezone, locallyVerified: local === body.receiptHash,
    });
    router.push(`/e/${election.id}/receipt`);
  }

  const chosen = Object.keys(picks).length;
  const complete = chosen === positions.length && positions.length > 0;
  const banner = election.status !== 'published'
    ? { cls: 'upcoming', title: 'Preview only.', text: 'This election is still a draft; ballots are not accepted.' }
    : state === 'open'
      ? { cls: 'open', title: 'Voting is open.', text: `Closes in ${now ? formatDuration(new Date(election.ends_at).getTime() - now.getTime()) : '…'}. One vote per position.` }
      : state === 'upcoming'
        ? { cls: 'upcoming', title: 'Voting has not opened yet.', text: `Ballots unlock in ${now ? formatDuration(new Date(election.starts_at).getTime() - now.getTime()) : '…'}.` }
        : { cls: 'closed', title: 'Voting has closed.', text: 'Ballots are no longer accepted.' };

  return (
    <main className="page narrow" style={{ gap: 20 }}>
      <div>
        <p className="eyebrow" style={{ fontSize: 14 }}>Official ballot{access === 'eligible' && who ? <> · signed in with <span className="mono" style={{ color: 'var(--ink)' }}>{who}</span></> : null}</p>
        <h1 className="page-title" style={{ fontSize: 'clamp(24px, 5.5vw, 32px)' }}>{election.title}</h1>
        {election.description ? <p className="muted" style={{ marginTop: 6 }}>{election.description}</p> : null}
      </div>

      <div className={`banner ${banner.cls}`} role="status">
        <ClockIcon />
        <div style={{ flex: '1 1 300px' }}><strong>{banner.title}</strong> <span>{banner.text}</span></div>
        <span className="mono" style={{ fontSize: 14 }}>{formatWindow(election)}</span>
      </div>

      {error ? <p role="alert" className="alert error">{error}</p> : null}

      {access === 'voted' ? (
        <div className="card">
          <h2>You have already voted in this election</h2>
          <p className="muted">Only one ballot per voter is accepted. If you saved your receipt, you can check it on the verification page.</p>
          <div className="row"><Link className="btn btn-primary" href="/verify">Verify a receipt</Link><Link className="btn" href={`/e/${election.id}/live`}>Live turnout</Link></div>
        </div>
      ) : null}

      {!locked && access === 'need-code' ? (
        <form className="card" onSubmit={redeem}>
          <div><h2>Enter your invite code</h2><p className="card-sub">Each code works once. It is not stored with your vote.</p></div>
          <div className="row">
            <label className="sr-only" htmlFor="code">Invite code</label>
            <input id="code" className="input mono" style={{ flex: '1 1 220px', width: 'auto', textTransform: 'uppercase' }} placeholder="TQ-XXXX-XXXX" required value={input} onChange={(e) => setInput(e.target.value)} autoComplete="one-time-code" />
            <button className="btn btn-primary" disabled={busy}>{busy ? 'Checking…' : 'Continue'}</button>
          </div>
        </form>
      ) : null}

      {!locked && (access === 'need-email' || access === 'not-eligible') ? (
        <form className="card" onSubmit={sendLink}>
          <div>
            <h2>{access === 'not-eligible' ? 'This email is not on the voter list' : 'Sign in with your email'}</h2>
            <p className="card-sub">{access === 'not-eligible' ? `You are signed in as ${who}. Use the address your organizer approved.` : 'We’ll email you a one-time sign-in link. Only approved addresses can vote.'}</p>
          </div>
          <div className="row">
            <label className="sr-only" htmlFor="email">Email</label>
            <input id="email" type="email" className="input" style={{ flex: '1 1 240px', width: 'auto' }} required value={input} onChange={(e) => setInput(e.target.value)} autoComplete="email" />
            <button className="btn btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Email me a link'}</button>
          </div>
        </form>
      ) : null}

      {access === 'email-sent' ? (
        <div className="card"><h2>Check your inbox</h2><p className="muted">Open the link we sent to {input} on this device to continue to your ballot.</p></div>
      ) : null}

      {access !== 'voted' ? positions.map((p) => {
        const sel = picks[p.id];
        const disabled = locked || access !== 'eligible' || busy;
        return (
          <section key={p.id} className="card tight" style={{ opacity: locked ? 0.55 : 1 }} aria-labelledby={`pos-${p.id}`}>
            <div className="row between" style={{ alignItems: 'baseline' }}>
              <h2 id={`pos-${p.id}`} style={{ fontSize: 20 }}>{p.title}</h2>
              <span style={{ fontSize: 13, fontWeight: 600, color: sel ? 'var(--accent)' : 'var(--amber)' }}>{sel ? 'Selected ✓' : 'Choose 1'}</span>
            </div>
            <div role="radiogroup" aria-labelledby={`pos-${p.id}`} className="stack" style={{ gap: 10 }}>
              {p.candidates.map((c) => (
                <button key={c.id} type="button" role="radio" aria-checked={sel === c.id} className="choice" disabled={disabled}
                  onClick={() => setPicks({ ...picks, [p.id]: c.id })}>
                  <span className="radio" />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span className="name">{c.name}</span>
                    {c.manifesto ? <span className="manifesto">{c.manifesto}</span> : null}
                  </span>
                </button>
              ))}
            </div>
          </section>
        );
      }) : null}

      {access !== 'voted' ? (
        <section className="card dark tight" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '16px 24px' }}>
          <div style={{ flex: '1 1 360px' }}>
            <div style={{ fontWeight: 600, fontSize: 18 }}>{locked ? 'Ballot locked' : `${chosen} of ${positions.length} positions selected`}</div>
            <p className="muted" style={{ marginTop: 6, fontSize: 14 }}>Your ballot is saved in one transaction. A second submission from you is rejected by the database, even if two arrive at the same moment.</p>
          </div>
          {!locked && complete && access === 'eligible' ? (
            <button className="btn btn-mint" onClick={cast} disabled={busy}>{busy ? 'Casting…' : 'Cast my vote'}</button>
          ) : (
            <span className="btn btn-ghost-dark" aria-disabled="true">{locked ? 'Ballot locked' : access !== 'eligible' ? 'Verify eligibility first' : 'Choose every position'}</span>
          )}
        </section>
      ) : null}
    </main>
  );
}
