'use client';
import Link from 'next/link';
import { useMemo, useState, useSyncExternalStore } from 'react';
import { receiptKey, type StoredReceipt } from '@/lib/receipt-store';
import { groupHash } from '@/lib/receipt';
import { formatDateTime } from '@/lib/election';
import { downloadReceiptPdf } from '@/lib/pdf';

export function ReceiptView({ electionId }: { electionId: string }) {
  const raw = useSyncExternalStore(
    () => () => {},
    () => sessionStorage.getItem(receiptKey(electionId)),
    () => undefined,
  );
  const receipt = useMemo<StoredReceipt | null | undefined>(() => {
    if (raw === undefined) return undefined;
    try { return raw ? (JSON.parse(raw) as StoredReceipt) : null; } catch { return null; }
  }, [raw]);
  const [copied, setCopied] = useState(false);

  if (receipt === undefined) return <main className="page narrow" />;
  if (receipt === null) {
    return (
      <main className="page narrow">
        <div className="card">
          <h1 className="page-title">No receipt in this browser</h1>
          <p className="muted">Receipts are only kept in the tab where you voted — Tallyproof never stores which receipt is yours. If you saved the hash or PDF, you can still verify it.</p>
          <div className="row"><Link className="btn btn-primary" href="/verify">Verify a receipt</Link></div>
        </div>
      </main>
    );
  }

  return (
    <main className="page narrow" style={{ paddingTop: 40 }}>
      <div className="row" style={{ gap: 16, flexWrap: 'wrap' }}>
        <span className="success-mark"><svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><path d="M7 14.5l4.5 4.5L21 9" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg></span>
        <div style={{ minWidth: 0 }}>
          <h1 className="page-title" style={{ fontSize: 'clamp(24px, 5.5vw, 32px)' }}>Your vote is recorded</h1>
          <p className="muted" style={{ marginTop: 4, fontSize: 16 }}>{receipt.electionTitle} · {receipt.positions} of {receipt.positions} positions</p>
        </div>
      </div>

      <section className="receipt" aria-label="Verification receipt">
        <div className="receipt-head">
          <span style={{ textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 600 }}>Verification receipt</span>
          <span className="mono">Ledger #{receipt.ledgerPosition}</span>
        </div>
        <div className="receipt-body">
          <div>
            <div className="muted" style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>SHA-256 receipt hash</div>
            <div className="hash-box">{groupHash(receipt.hash)}</div>
          </div>
          <div className="grid-auto">
            <div className="kv"><div className="k">Recorded</div><div className="v">{formatDateTime(receipt.recordedAt, receipt.timezone)}</div></div>
            <div className="kv"><div className="k">Checked in your browser</div><div className="v" style={{ color: receipt.locallyVerified ? 'var(--accent-dark)' : 'var(--danger-fg)' }}>{receipt.locallyVerified ? 'Hash matches (Web Crypto)' : 'Hash mismatch — contact the organizer'}</div></div>
            <div className="kv"><div className="k">Your choices</div><div className="v">Not stored on this receipt</div></div>
          </div>
          <div className="row">
            <button className="btn" onClick={async () => { await navigator.clipboard.writeText(receipt.hash); setCopied(true); }}>{copied ? 'Copied ✓' : 'Copy hash'}</button>
            <button className="btn" onClick={() => downloadReceiptPdf(receipt)}>Download receipt PDF</button>
            <Link className="btn btn-primary" href={`/verify/${receipt.hash}`}>Verify it now</Link>
          </div>
        </div>
      </section>

      <section className="grid-auto">
        <div className="card tight" style={{ gap: 8 }}><div className="step-no">01 · Hashed</div><p style={{ fontSize: 14 }}>A secret nonce from your browser, a random server salt and the time are run through SHA-256 by the database — and re-checked here with Web Crypto.</p></div>
        <div className="card tight" style={{ gap: 8 }}><div className="step-no">02 · Published</div><p style={{ fontSize: 14 }}>Only the hash is added to the public ledger. It can’t be reversed to show a name or a candidate.</p></div>
        <div className="card tight" style={{ gap: 8 }}><div className="step-no">03 · Checkable</div><p style={{ fontSize: 14 }}>Anyone can paste the hash on the verification page to confirm your vote was counted.</p></div>
      </section>
      <p className="muted" style={{ fontSize: 14 }}>Keep this receipt. Tallyproof cannot show you, or anyone else, how you voted.</p>
    </main>
  );
}
