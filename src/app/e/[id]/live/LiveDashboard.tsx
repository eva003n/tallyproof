'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/browser';
import { formatDuration, formatWindow, groupResults, hourlyBuckets, windowState, type Election, type ResultRow } from '@/lib/election';
import { downloadCertifiedResultsPdf } from '@/lib/pdf';
import { DEFAULT_TIME_ZONE, timeZoneAbbr } from '@/lib/timezones';
import { DownloadIcon, LockIcon } from '@/components/Icons';
import { useNow } from '@/components/useNow';

type Results = { kind: 'loading' } | { kind: 'sealed' } | { kind: 'error'; message: string } | { kind: 'ok'; rows: ResultRow[] };

export function LiveDashboard({ election }: { election: Election }) {
  const supabase = supabaseBrowser();
  const now = useNow(15_000);
  const state = now ? windowState(election, now) : windowState(election);
  const [times, setTimes] = useState<string[]>([]);
  const [eligible, setEligible] = useState(0);
  const [results, setResults] = useState<Results>({ kind: 'loading' });
  const [live, setLive] = useState<'connecting' | 'live' | 'offline'>('connecting');
  const refetchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchResults = useCallback(async (): Promise<Results> => {
    const res = await fetch(`/api/elections/${election.id}/results`, { cache: 'no-store' });
    if (res.status === 403) return { kind: 'sealed' };
    const body = await res.json();
    if (!res.ok) return { kind: 'error', message: body.message ?? 'Could not load results.' };
    return { kind: 'ok', rows: body.results as ResultRow[] };
  }, [election.id]);

  const loadResults = useCallback(() => fetchResults().then(setResults), [fetchResults]);

  // Initial turnout + receipt times, and results; re-checked when the window closes.
  useEffect(() => {
    let live = true;
    Promise.all([
      supabase.rpc('get_turnout', { p_election: election.id }).maybeSingle<{ ballots: number; eligible: number }>(),
      supabase.from('receipts').select('recorded_at').eq('election_id', election.id).order('recorded_at').limit(10000),
    ]).then(([{ data: t }, { data: r }]) => {
      if (!live) return;
      if (t) setEligible(Number(t.eligible));
      setTimes((r ?? []).map((x: { recorded_at: string }) => x.recorded_at));
    });
    return () => { live = false; };
  }, [supabase, election.id]);

  useEffect(() => {
    let live = true;
    fetchResults().then((r) => { if (live) setResults(r); });
    return () => { live = false; };
  }, [fetchResults, state]);

  // Supabase Realtime: every new receipt bumps turnout; results refresh (debounced).
  useEffect(() => {
    const channel = supabase
      .channel(`receipts:${election.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'receipts', filter: `election_id=eq.${election.id}` }, (payload) => {
        const at = (payload.new as { recorded_at: string }).recorded_at;
        setTimes((prev) => [...prev, at]);
        if (refetchTimer.current) clearTimeout(refetchTimer.current);
        refetchTimer.current = setTimeout(() => void loadResults(), 800);
      })
      .subscribe((status) => setLive(status === 'SUBSCRIBED' ? 'live' : status === 'CLOSED' || status === 'CHANNEL_ERROR' ? 'offline' : 'connecting'));
    return () => { void supabase.removeChannel(channel); };
  }, [supabase, election.id, loadResults]);

  const ballots = times.length;
  const pct = eligible ? (ballots / eligible) * 100 : 0;
  const last10 = now ? times.filter((t) => now.getTime() - new Date(t).getTime() < 600_000).length : 0;
  const buckets = useMemo(() => hourlyBuckets(election, times), [election, times]);
  const max = Math.max(1, ...buckets.map((b) => b.count));
  const currentBucket = now && state === 'open' ? Math.floor((now.getTime() - new Date(election.starts_at).getTime()) / 3_600_000) : -1;
  const groups = results.kind === 'ok' ? groupResults(results.rows) : [];

  const chip = state === 'closed'
    ? <span className="chip chip-closed" style={{ fontSize: 13 }}>Closed{results.kind === 'ok' ? ' · certified' : ''}</span>
    : state === 'upcoming'
      ? <span className="chip chip-warn" style={{ fontSize: 13 }}>Opens soon</span>
      : <span className="chip chip-live" style={{ fontSize: 13 }}>● Live{election.sealed ? ' · sealed' : ''}</span>;

  return (
    <main className="page">
      <div className="row between" style={{ alignItems: 'flex-end', gap: 16 }}>
        <div style={{ minWidth: 0 }}>
          <div className="row" style={{ marginBottom: 6 }}>
            {chip}
            <span className="muted" style={{ fontSize: 14 }}>{formatWindow(election)}</span>
            <span className="row muted" style={{ fontSize: 13, gap: 6 }}><span className={`dot ${live === 'live' ? '' : 'off'}`} />{live === 'live' ? 'Realtime connected' : live === 'connecting' ? 'Connecting…' : 'Realtime offline'}</span>
          </div>
          <h1 className="page-title">{election.title}</h1>
        </div>
        {state === 'closed' && results.kind === 'ok' ? (
          <button className="btn btn-primary" style={{ minHeight: 48 }} onClick={() => downloadCertifiedResultsPdf(election, results.rows, { ballots, eligible })}>
            <DownloadIcon />Download certified results (PDF)
          </button>
        ) : state === 'open' ? <Link className="btn" href={`/e/${election.id}`}>Go to ballot</Link> : null}
      </div>

      <section aria-label="Turnout" className="grid-tiles">
        <div className="tile">
          <div className="label">Turnout</div>
          <div className="value">{pct.toFixed(1)}%</div>
          <div className="meter" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label="Turnout"><div style={{ width: `${Math.min(100, pct)}%` }} /></div>
        </div>
        <div className="tile"><div className="label">Ballots cast</div><div className="value">{ballots.toLocaleString()}</div><div className="note">of {eligible.toLocaleString()} eligible voters</div></div>
        <div className="tile"><div className="label">Last 10 minutes</div><div className="value">+{last10}</div><div className="note">Updates live via Supabase Realtime</div></div>
        <div className="tile">
          <div className="label">{state === 'closed' ? 'Closed at' : state === 'upcoming' ? 'Opens in' : 'Closes in'}</div>
          <div className="value">{state === 'closed'
            ? new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: election.timezone }).format(new Date(election.ends_at))
            : now ? formatDuration(new Date(state === 'upcoming' ? election.starts_at : election.ends_at).getTime() - now.getTime()) : '…'}</div>
          <div className="note">{state === 'closed' ? 'Final tally computed by the database' : 'Ballots lock automatically'}</div>
        </div>
      </section>

      <section className="card tight" style={{ gap: 16 }}>
        <h2 style={{ fontSize: 18 }}>Ballots cast per hour <span className="muted" style={{ fontWeight: 400, fontSize: 14 }}>({timeZoneAbbr(election.timezone || DEFAULT_TIME_ZONE, new Date(election.starts_at))})</span></h2>
        <div>
          <div className="bars" role="img" aria-label={`Ballots per hour: ${buckets.map((b) => `${b.label}:00 ${b.count}`).join(', ')}`}>
            {buckets.map((b, i) => (
              <div className="col" key={i}>
                <span className="num">{b.count || ''}</span>
                <div className={`bar ${i === currentBucket ? 'now' : ''}`} style={{ height: `${Math.round((b.count / max) * 130)}px` }} />
              </div>
            ))}
          </div>
          <div className="bar-labels" aria-hidden="true">{buckets.map((b, i) => <span key={i}>{b.label}</span>)}</div>
        </div>
      </section>

      {results.kind === 'sealed' ? (
        <section className="card dark" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 20, padding: 32 }}>
          <LockIcon />
          <div style={{ flex: '1 1 400px' }}>
            <h2 style={{ fontSize: 20 }}>Results are sealed until voting closes at {new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: election.timezone }).format(new Date(election.ends_at))}</h2>
            <p className="muted" style={{ marginTop: 6, fontSize: 14 }}>The database refuses every tally read before then, for organizers too (403). Turnout above stays live.</p>
          </div>
        </section>
      ) : results.kind === 'error' ? (
        <p className="alert error">{results.message}</p>
      ) : results.kind === 'ok' ? (
        <section className="grid-auto">
          {groups.map((g) => (
            <div key={g.id} className="card tight" style={{ gap: 14 }}>
              <h2 style={{ fontSize: 17 }}>{g.title}</h2>
              {g.rows.map((r, i) => {
                const share = g.total ? (r.votes / g.total) * 100 : 0;
                const lead = i === 0 && r.votes > 0;
                return (
                  <div className="result-row" key={r.candidate_id}>
                    <div className="top">
                      <span style={{ fontWeight: 600 }}>{r.candidate_name}{lead && state === 'closed' ? <span className="elected">ELECTED</span> : null}</span>
                      <span className="mono">{r.votes} · {share.toFixed(1)}%</span>
                    </div>
                    <div className="result-track"><div className={lead ? 'lead' : ''} style={{ width: `${share}%` }} /></div>
                  </div>
                );
              })}
            </div>
          ))}
        </section>
      ) : null}
    </main>
  );
}
