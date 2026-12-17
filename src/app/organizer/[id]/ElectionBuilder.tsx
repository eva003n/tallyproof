'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/browser';
import { isoToLocalInput, localInputToIso } from '@/lib/datetime';
import { formatDateTime, windowState, type Candidate, type Election, type EligibilityMode, type PositionWithCandidates } from '@/lib/election';
import { StatusChip } from '@/components/StatusChip';
import { TimeZoneSelect } from '@/components/TimeZoneSelect';
import { DEFAULT_TIME_ZONE, timeZoneAbbr } from '@/lib/timezones';
import { Pagination } from '@/components/Pagination';
import type { Paginated } from '@/lib/pagination';
import type { InviteCode } from '@/lib/lists';

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');

export function ElectionBuilder({ initial, elections }: { initial: Election; elections: Paginated<Election> }) {
  const router = useRouter();
  const supabase = supabaseBrowser();
  const [election, setElection] = useState(initial);
  const savedTz = election.timezone || DEFAULT_TIME_ZONE;
  const [details, setDetails] = useState({
    title: initial.title,
    description: initial.description,
    timezone: initial.timezone || DEFAULT_TIME_ZONE,
    startsAt: isoToLocalInput(initial.starts_at, initial.timezone || DEFAULT_TIME_ZONE),
    endsAt: isoToLocalInput(initial.ends_at, initial.timezone || DEFAULT_TIME_ZONE),
    mode: initial.eligibility_mode as EligibilityMode,
    sealed: initial.sealed,
  });
  // Times in the inputs are wall-clock times in the selected zone; changing the zone keeps them.
  const tz = details.timezone;
  const [positions, setPositions] = useState<PositionWithCandidates[]>([]);
  const [allowlist, setAllowlist] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const isDraft = election.status === 'draft';
  const dirty =
    details.title !== election.title ||
    details.description !== election.description ||
    details.timezone !== savedTz ||
    localInputToIso(details.startsAt, tz) !== new Date(election.starts_at).toISOString() ||
    localInputToIso(details.endsAt, tz) !== new Date(election.ends_at).toISOString() ||
    details.mode !== election.eligibility_mode ||
    details.sealed !== election.sealed;

  const fetchAll = useCallback(async () => {
    const [{ data: pos }, { data: cands }, { data: allow }] = await Promise.all([
      supabase.from('positions').select('*').eq('election_id', initial.id).order('sort').order('created_at'),
      supabase.from('candidates').select('*').eq('election_id', initial.id).order('sort').order('created_at'),
      supabase.from('allowlist').select('email').eq('election_id', initial.id).order('email'),
    ]);
    return {
      positions: (pos ?? []).map((p) => ({ ...p, candidates: (cands ?? []).filter((c: Candidate) => c.position_id === p.id) })) as PositionWithCandidates[],
      allowlist: (allow ?? []).map((a: { email: string }) => a.email).join('\n'),
    };
  }, [supabase, initial.id]);

  const apply = useCallback((d: Awaited<ReturnType<typeof fetchAll>>) => {
    setPositions(d.positions);
    setAllowlist(d.allowlist);
  }, []);

  const load = useCallback(async () => apply(await fetchAll()), [fetchAll, apply]);

  useEffect(() => {
    let live = true;
    fetchAll().then((d) => { if (live) apply(d); });
    return () => { live = false; };
  }, [fetchAll, apply]);

  async function run(label: string, fn: () => Promise<{ error: { message: string } | null } | void>, ok?: string) {
    setBusy(label);
    setFlash(null);
    const res = await fn();
    setBusy(null);
    if (res && res.error) { setFlash({ kind: 'error', text: res.error.message }); return false; }
    if (ok) setFlash({ kind: 'ok', text: ok });
    return true;
  }

  async function saveDetails() {
    await run('save', async () => {
      const { data, error } = await supabase.from('elections').update({
        title: details.title,
        description: details.description,
        starts_at: localInputToIso(details.startsAt, tz),
        ends_at: localInputToIso(details.endsAt, tz),
        timezone: tz,
        eligibility_mode: details.mode,
        sealed: details.sealed,
      }).eq('id', election.id).select('*').single();
      if (data) setElection(data as Election);
      return { error };
    }, 'Draft saved.');
  }

  async function publish() {
    if (dirty) await saveDetails();
    if (!confirm('Publish this election? The window, ballot and settings are locked once published.')) return;
    const okay = await run('publish', async () => {
      const { error } = await supabase.rpc('publish_election', { p_election: election.id });
      if (!error) {
        const { data } = await supabase.from('elections').select('*').eq('id', election.id).single();
        if (data) setElection(data as Election);
      }
      return { error };
    }, 'Published. Share the ballot link with voters.');
    if (okay) router.refresh();
  }

  const voterLink = typeof window === 'undefined' ? `/e/${election.id}` : `${window.location.origin}/e/${election.id}`;
  const state = windowState(election);
  const sidebarQuery = elections.page > 1 ? `?page=${elections.page}` : ''; // keep the sidebar on its page

  return (
    <main className="page">
      <div className="split">
        <aside>
          <h2 className="section-label">Your elections</h2>
          <Link href="/organizer" className="btn btn-dashed">+ New election</Link>
          {elections.items.map((e) => (
            <Link key={e.id} href={`/organizer/${e.id}${sidebarQuery}`} className="election-link" aria-current={e.id === election.id ? 'page' : undefined}>
              <div className="title">{e.id === election.id ? election.title : e.title}</div>
              <div className="meta"><StatusChip election={e.id === election.id ? election : e} state={windowState(e)} /></div>
            </Link>
          ))}
          <Pagination compact page={elections.page} totalPages={elections.totalPages} label="Your election pages"
            hrefFor={(p) => `/organizer/${election.id}${p === 1 ? '' : `?page=${p}`}`} />
        </aside>

        <section>
          <div className="row between" style={{ alignItems: 'flex-end', gap: 16 }}>
            <div style={{ minWidth: 0 }}>
              <p className="eyebrow">Elections / {isDraft ? 'Draft' : 'Published'}</p>
              <h1 className="page-title">{election.title}</h1>
            </div>
            <div className="row">
              {isDraft ? (
                <>
                  <button className="btn" onClick={saveDetails} disabled={!dirty || busy !== null}>{busy === 'save' ? 'Saving…' : 'Save draft'}</button>
                  <button className="btn btn-primary" onClick={publish} disabled={busy !== null}>{busy === 'publish' ? 'Publishing…' : 'Publish election'}</button>
                </>
              ) : (
                <>
                  <Link className="btn" href={`/e/${election.id}`}>Open ballot</Link>
                  <Link className="btn btn-primary" href={`/e/${election.id}/live`}>{state === 'closed' ? 'Results' : 'Live results'}</Link>
                </>
              )}
            </div>
          </div>

          {flash ? <p role="status" className={`alert ${flash.kind}`}>{flash.text}</p> : null}

          {!isDraft ? (
            <div className="card tight">
              <h2>Voter link</h2>
              <p className="card-sub">Share this with eligible voters. {details.mode === 'invite_code' ? 'They will also need one invite code each.' : 'They sign in with an allowlisted email.'}</p>
              <div className="row">
                <input className="input mono" readOnly value={voterLink} style={{ flex: '1 1 280px' }} aria-label="Voter link" />
                <button className="btn" onClick={() => navigator.clipboard.writeText(voterLink)}>Copy link</button>
              </div>
            </div>
          ) : null}

          <div className="card">
            <div>
              <h2>1. Details &amp; voting window</h2>
              <p className="card-sub">Ballots are rejected by the database outside this window, whatever the browser shows.</p>
            </div>
            <label className="field">Title
              <input className="input" value={details.title} disabled={!isDraft} onChange={(e) => setDetails({ ...details, title: e.target.value })} />
            </label>
            <label className="field">Description (optional)
              <textarea className="input" value={details.description} disabled={!isDraft} onChange={(e) => setDetails({ ...details, description: e.target.value })} />
            </label>
            <div className="grid-auto">
              <label className="field">Opens ({timeZoneAbbr(tz)})
                <input className="input" type="datetime-local" value={details.startsAt} disabled={!isDraft} onChange={(e) => setDetails({ ...details, startsAt: e.target.value })} />
              </label>
              <label className="field">Closes ({timeZoneAbbr(tz)})
                <input className="input" type="datetime-local" value={details.endsAt} disabled={!isDraft} onChange={(e) => setDetails({ ...details, endsAt: e.target.value })} />
              </label>
              <label className="field">Time zone
                <TimeZoneSelect value={tz} disabled={!isDraft} onChange={(timezone) => setDetails({ ...details, timezone })} />
              </label>
            </div>
          </div>

          <PositionsCard electionId={election.id} positions={positions} editable={isDraft} reload={load} run={run} />

          <div className="card">
            <div>
              <h2>3. Who can vote</h2>
              <p className="card-sub">Row-level security only lets an eligible voter cast a ballot.</p>
            </div>
            <div className="segmented" role="group" aria-label="Eligibility method">
              <button type="button" aria-pressed={details.mode === 'invite_code'} disabled={!isDraft} onClick={() => setDetails({ ...details, mode: 'invite_code' })}>Single-use invite codes</button>
              <button type="button" aria-pressed={details.mode === 'allowlist'} disabled={!isDraft} onClick={() => setDetails({ ...details, mode: 'allowlist' })}>Email allowlist</button>
            </div>
            {details.mode === 'invite_code' ? (
              <InviteCodes electionId={election.id} run={run} busy={busy} timeZone={savedTz} />
            ) : (
              <div className="stack">
                <label className="field">Approved emails (one per line)
                  <textarea className="input mono" rows={6} value={allowlist} onChange={(e) => setAllowlist(e.target.value)} placeholder="voter01@campus.example" />
                </label>
                <div className="row">
                  <button className="btn btn-dark" disabled={busy !== null} onClick={() => run('allow', async () => {
                    const emails = [...new Set(allowlist.split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter((s) => s.includes('@')))];
                    const del = await supabase.from('allowlist').delete().eq('election_id', election.id);
                    if (del.error) return del;
                    if (emails.length === 0) return { error: null };
                    const ins = await supabase.from('allowlist').insert(emails.map((email) => ({ election_id: election.id, email })));
                    await load();
                    return ins;
                  }, 'Allowlist saved.')}>Save allowlist</button>
                  <span className="muted" style={{ fontSize: 13 }}>Voters sign in with a magic link sent to an allowlisted address.</span>
                </div>
              </div>
            )}
          </div>

          <div className="card">
            <h2>4. Results visibility</h2>
            <button type="button" role="switch" className="switch" aria-checked={details.sealed} disabled={!isDraft} onClick={() => setDetails({ ...details, sealed: !details.sealed })}>
              <span className="switch-track" />
              <span>
                <span style={{ display: 'block', fontWeight: 600 }}>Sealed until closed</span>
                <span className="muted" style={{ display: 'block', fontSize: 14 }}>
                  {details.sealed
                    ? 'Tallies stay hidden — the database refuses tally reads until the window closes. Turnout stays live.'
                    : 'Results stream to everyone in real time while voting is open.'}
                </span>
              </span>
            </button>
          </div>

          {!isDraft ? (
            <p className="muted" style={{ fontSize: 13 }}>
              Published {election.published_at ? formatDateTime(election.published_at, savedTz) : ''}. Published elections are frozen: the window, ballot and settings can no longer change.
            </p>
          ) : null}
        </section>
      </div>
    </main>
  );
}

type Runner = (label: string, fn: () => Promise<{ error: { message: string } | null } | void>, ok?: string) => Promise<boolean>;

function PositionsCard({ electionId, positions, editable, reload, run }: {
  electionId: string; positions: PositionWithCandidates[]; editable: boolean; reload: () => Promise<void>; run: Runner;
}) {
  const supabase = supabaseBrowser();
  const [newPosition, setNewPosition] = useState('');
  const [adding, setAdding] = useState<string | null>(null);
  const [cand, setCand] = useState({ name: '', manifesto: '' });

  async function addPosition(e: FormEvent) {
    e.preventDefault();
    if (!newPosition.trim()) return;
    await run('pos', async () => {
      const res = await supabase.from('positions').insert({ election_id: electionId, title: newPosition.trim(), sort: positions.length });
      if (!res.error) { setNewPosition(''); await reload(); }
      return res;
    });
  }

  async function addCandidate(e: FormEvent, positionId: string, count: number) {
    e.preventDefault();
    await run('cand', async () => {
      const res = await supabase.from('candidates').insert({ position_id: positionId, election_id: electionId, name: cand.name.trim(), manifesto: cand.manifesto.trim(), sort: count });
      if (!res.error) { setCand({ name: '', manifesto: '' }); setAdding(null); await reload(); }
      return res;
    });
  }

  return (
    <div className="card">
      <div>
        <h2>2. Positions &amp; candidates</h2>
        <p className="card-sub">One vote per position per voter — a primary key on (election, position, voter).</p>
      </div>
      {positions.length === 0 ? <p className="muted" style={{ fontSize: 14 }}>No positions yet. Each needs at least two candidates before you can publish.</p> : null}
      {positions.map((p) => (
        <div key={p.id} className="position">
          <div className="position-head">
            <div style={{ fontWeight: 600 }}>{p.title} <span className="count">· choose 1 · {p.candidates.length} candidate{p.candidates.length === 1 ? '' : 's'}</span></div>
            {editable ? (
              <div className="row">
                <button className="btn" style={{ minHeight: 36 }} onClick={() => { setAdding(adding === p.id ? null : p.id); setCand({ name: '', manifesto: '' }); }}>+ Add candidate</button>
                <button className="btn btn-danger" style={{ minHeight: 36 }} aria-label={`Delete position ${p.title}`}
                  onClick={() => confirm(`Delete “${p.title}” and its candidates?`) && run('del', async () => { const r = await supabase.from('positions').delete().eq('id', p.id); await reload(); return r; })}>Delete</button>
              </div>
            ) : null}
          </div>
          {p.candidates.map((c, i) => (
            <div key={c.id} className="cand-row">
              <span className={`initials tone-${i % 4}`} aria-hidden="true">{initials(c.name)}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{c.name}</div>
                {c.manifesto ? <div className="muted" style={{ fontSize: 14, marginTop: 2 }}>“{c.manifesto}”</div> : null}
              </div>
              {editable ? (
                <button className="btn btn-icon" aria-label={`Remove ${c.name}`}
                  onClick={() => run('delc', async () => { const r = await supabase.from('candidates').delete().eq('id', c.id); await reload(); return r; })}>
                  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="#2E3A4B" strokeWidth="1.6" strokeLinecap="round" /></svg>
                </button>
              ) : null}
            </div>
          ))}
          {adding === p.id ? (
            <form className="inline-form" onSubmit={(e) => addCandidate(e, p.id, p.candidates.length)}>
              <label className="field">Candidate name
                <input className="input" required maxLength={120} value={cand.name} onChange={(e) => setCand({ ...cand, name: e.target.value })} autoFocus />
              </label>
              <label className="field">Manifesto (short)
                <input className="input" maxLength={2000} value={cand.manifesto} onChange={(e) => setCand({ ...cand, manifesto: e.target.value })} />
              </label>
              <div className="row"><button className="btn btn-primary">Add</button><button type="button" className="btn" onClick={() => setAdding(null)}>Cancel</button></div>
            </form>
          ) : null}
        </div>
      ))}
      {editable ? (
        <form className="row" onSubmit={addPosition}>
          <label className="sr-only" htmlFor="new-position">New position title</label>
          <input id="new-position" className="input" style={{ flex: '1 1 240px', width: 'auto' }} placeholder="New position, e.g. Treasurer" value={newPosition} onChange={(e) => setNewPosition(e.target.value)} />
          <button className="btn">+ Add position</button>
        </form>
      ) : null}
    </div>
  );
}

type CodePage = Paginated<InviteCode> & { redeemed: number };

function InviteCodes({ electionId, run, busy, timeZone }: {
  electionId: string; run: Runner; busy: string | null; timeZone: string;
}) {
  const supabase = supabaseBrowser();
  const [count, setCount] = useState(50);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<CodePage | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [version, setVersion] = useState(0); // bump to refetch the current page

  const fetchPage = useCallback(async (p: number): Promise<CodePage> => {
    const res = await fetch(`/api/elections/${electionId}/invite-codes?page=${p}`, { cache: 'no-store' });
    const body = await res.json();
    if (!res.ok) throw new Error(body.message ?? 'Could not load invite codes.');
    return body as CodePage;
  }, [electionId]);

  useEffect(() => {
    let live = true;
    fetchPage(page)
      .then((d) => { if (!live) return; setData(d); setLoadError(null); if (d.page !== page) setPage(d.page); })
      .catch((e: Error) => { if (live) setLoadError(e.message); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [fetchPage, page, version]);

  function goTo(p: number) { setLoading(true); setPage(p); }
  function refresh(p = page) { setLoading(true); if (p !== page) setPage(p); else setVersion((v) => v + 1); }

  const total = data?.total ?? 0;
  const codes = data?.items ?? [];

  return (
    <div className="stack">
      <div className="row">
        <label className="row" style={{ fontSize: 14, gap: 8 }}>Generate
          <input className="input" type="number" min={1} max={5000} value={count} onChange={(e) => setCount(Number(e.target.value))} style={{ width: 100 }} />
        </label>
        <button className="btn btn-dark" disabled={busy !== null} onClick={() => run('gen', async () => {
          const r = await supabase.rpc('generate_invite_codes', { p_election: electionId, p_count: count });
          refresh(1); // newest codes are listed first
          return r;
        }, `Generated ${count} codes.`)}>{busy === 'gen' ? 'Generating…' : 'Generate codes'}</button>
        {total > 0
          ? <a className="btn" href={`/api/elections/${electionId}/invite-codes?format=csv`} download>Export CSV</a>
          : <button className="btn" disabled>Export CSV</button>}
        <span className="muted" style={{ fontSize: 13 }}>{total} codes · {data?.redeemed ?? 0} redeemed</span>
      </div>
      {loadError ? <p role="alert" className="alert error">{loadError}</p> : null}
      {data && codes.length > 0 ? (
        <div className="table-wrap" aria-busy={loading}>
          <table className="table">
            <thead><tr><th scope="col" style={{ width: '38%' }}>Code</th><th scope="col" style={{ width: '22%' }}>Status</th><th scope="col" style={{ width: '25%' }}>Redeemed</th><th scope="col" style={{ width: '15%' }}><span className="sr-only">Action</span></th></tr></thead>
            <tbody style={{ opacity: loading ? 0.6 : 1 }}>
              {codes.map((c) => (
                <tr key={c.id}>
                  <td className="mono">{c.code}</td>
                  <td>{c.revoked ? <span className="chip chip-danger">Revoked</span> : c.redeemed_at ? <span className="chip chip-closed">Used</span> : <span className="chip chip-live">Unused</span>}</td>
                  <td className="muted">{c.redeemed_at ? formatDateTime(c.redeemed_at, timeZone) : '—'}</td>
                  <td>{!c.revoked ? (
                    <button className="btn btn-danger" style={{ minHeight: 34, padding: '0 10px', fontSize: 13 }}
                      onClick={() => run('rev', async () => { const r = await supabase.from('invite_codes').update({ revoked: true }).eq('id', c.id); refresh(); return r; })}>Revoke</button>
                  ) : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted" style={{ fontSize: 13, marginTop: 8 }}>
            Showing {(data.page - 1) * data.pageSize + 1}–{(data.page - 1) * data.pageSize + codes.length} of {total}. Export CSV for every code.
          </p>
          <Pagination page={data.page} totalPages={data.totalPages} label="Invite code pages" onPage={goTo} disabled={loading} />
        </div>
      ) : null}
    </div>
  );
}
