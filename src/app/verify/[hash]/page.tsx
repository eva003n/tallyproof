import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { SiteFooter, SiteHeader } from '@/components/SiteHeader';
import { NotConfigured } from '@/components/NotConfigured';
import { CheckIcon } from '@/components/Icons';
import { isConfigured } from '@/lib/env';
import { normalizeHash } from '@/lib/receipt';
import { formatDateTime } from '@/lib/election';
import { timeZoneAbbr } from '@/lib/timezones';
import { supabaseServer } from '@/lib/supabase/server';
import { VerifyForm } from '../VerifyForm';
import { VerifyExplainer } from '../Explainer';

export const metadata: Metadata = { title: 'Receipt verification' };

type Found = { election_id: string; election_title: string; recorded_at: string; ledger_position: number; ledger_size: number };

export default function VerifyHashPage({ params }: PageProps<'/verify/[hash]'>) {
  return (
    <>
      <SiteHeader active="verify" aside={<span>Public verification · no sign-in needed</span>} />
      <main className="page narrow" style={{ paddingTop: 48 }}>
        <div>
          <h1 className="page-title xl">Check that your vote was counted</h1>
          <p className="muted" style={{ marginTop: 8, fontSize: 17, maxWidth: 620 }}>Paste the SHA-256 hash from your receipt. We confirm it is in the election ledger — never who you voted for.</p>
        </div>
        <Suspense fallback={<div className="card" aria-busy="true" style={{ minHeight: 240 }} />}>
          <Lookup params={params} />
        </Suspense>
        <VerifyExplainer />
      </main>
      <SiteFooter />
    </>
  );
}

async function Lookup({ params }: { params: PageProps<'/verify/[hash]'>['params'] }) {
  const { hash: raw } = await params;
  const hash = normalizeHash(decodeURIComponent(raw));
  let found: Found | null = null;
  let timeZone = 'UTC';
  if (hash && isConfigured) {
    const supabase = await supabaseServer();
    const { data } = await supabase.rpc('verify_receipt', { p_hash: hash }).maybeSingle<Found>();
    found = data ?? null;
    if (found) {
      // Show the time in the election's own zone (published elections are publicly readable).
      const { data: e } = await supabase.from('elections').select('timezone').eq('id', found.election_id).maybeSingle<{ timezone: string }>();
      timeZone = e?.timezone || 'UTC';
    }
  }
  return (
    <>
      <VerifyForm initial={hash ?? raw} />
      {!isConfigured ? <NotConfigured /> : found ? (
        <section role="status" className="card tight" style={{ border: '2px solid var(--accent)' }}>
          <div className="row" style={{ gap: 12, flexWrap: 'nowrap' }}>
            <span style={{ flex: 'none', width: 36, height: 36, borderRadius: '50%', background: 'var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><CheckIcon /></span>
            <h2 style={{ fontSize: 20 }}>Receipt found — this vote is in the count</h2>
          </div>
          <div className="grid-auto">
            <div className="kv"><div className="k">Election</div><div className="v">{found.election_title}</div></div>
            <div className="kv"><div className="k">Recorded</div><div className="v">{formatDateTime(found.recorded_at, timeZone)} {timeZoneAbbr(timeZone, new Date(found.recorded_at))}</div></div>
            <div className="kv"><div className="k">Ledger position</div><div className="v">#{found.ledger_position} of {Number(found.ledger_size)}</div></div>
          </div>
          <Link href={`/e/${found.election_id}/live`} style={{ fontSize: 14 }}>See live turnout for this election</Link>
        </section>
      ) : (
        <section role="status" className="card tight" style={{ border: '2px solid var(--danger)' }}>
          <h2 style={{ fontSize: 20, color: 'var(--danger-fg)' }}>{hash ? 'No receipt with this hash' : 'That is not a valid receipt hash'}</h2>
          <p className="muted" style={{ fontSize: 14 }}>Check for a typing mistake. If you copied it straight from your receipt, contact the election officer.</p>
        </section>
      )}
    </>
  );
}
