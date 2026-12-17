import Link from 'next/link';
import { Suspense } from 'react';
import { SiteFooter, SiteHeader } from '@/components/SiteHeader';
import { StatusChip } from '@/components/StatusChip';
import { NotConfigured } from '@/components/NotConfigured';
import { isConfigured } from '@/lib/env';
import { formatWindow, windowState, type Election } from '@/lib/election';
import { supabaseServer } from '@/lib/supabase/server';

export default function Home() {
  return (
    <>
      <SiteHeader active="elections" />
      <section className="hero">
        <div className="hero-inner">
          <h1>Every vote counted. Every count provable.</h1>
          <p>
            Tallyproof runs timed, multi-position elections where the database itself enforces one vote per position,
            locks ballots outside the voting window, and hands every voter a SHA-256 receipt they can check in public.
          </p>
          <div className="row" style={{ marginTop: 8 }}>
            <Link href="/organizer" className="btn btn-mint">Run an election</Link>
            <Link href="/verify" className="btn" style={{ background: 'transparent', color: '#fff', borderColor: '#4A5566' }}>Verify a receipt</Link>
          </div>
        </div>
      </section>
      <main className="page">
        <h2 className="section-label">Published elections</h2>
        <Suspense fallback={<div className="card" aria-busy="true"><p className="muted">Loading elections…</p></div>}>
          <ElectionList />
        </Suspense>
      </main>
      <SiteFooter />
    </>
  );
}

async function ElectionList() {
  if (!isConfigured) return <NotConfigured />;
  const supabase = await supabaseServer();
  const { data } = await supabase.from('elections').select('*').eq('status', 'published').order('starts_at', { ascending: false }).limit(50);
  const elections = (data ?? []) as Election[];
  if (elections.length === 0) {
    return <div className="card"><p className="muted">No published elections yet. Organizers can create one from the console.</p></div>;
  }
  const now = new Date();
  return (
    <div className="grid-2">
      {elections.map((e) => {
        const state = windowState(e, now);
        return (
          <article key={e.id} className="card tight">
            <div className="row between">
              <StatusChip election={e} state={state} />
              <span className="muted mono" style={{ fontSize: 13 }}>{formatWindow(e)}</span>
            </div>
            <h3 style={{ fontSize: 19 }}>{e.title}</h3>
            {e.description ? <p className="muted" style={{ fontSize: 14 }}>{e.description}</p> : null}
            <div className="row">
              {state === 'open' ? <Link href={`/e/${e.id}`} className="btn btn-primary">Open ballot</Link> : null}
              <Link href={`/e/${e.id}/live`} className="btn">{state === 'closed' ? 'Results' : 'Live turnout'}</Link>
            </div>
          </article>
        );
      })}
    </div>
  );
}
