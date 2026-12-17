import type { Metadata } from 'next';
import { SiteFooter, SiteHeader } from '@/components/SiteHeader';
import { VerifyForm } from './VerifyForm';
import { VerifyExplainer } from './Explainer';

export const metadata: Metadata = { title: 'Verify a receipt' };

export default function VerifyPage() {
  return (
    <>
      <SiteHeader active="verify" aside={<span>Public verification · no sign-in needed</span>} />
      <main className="page narrow" style={{ paddingTop: 48 }}>
        <div>
          <h1 className="page-title xl">Check that your vote was counted</h1>
          <p className="muted" style={{ marginTop: 8, fontSize: 17, maxWidth: 620 }}>Paste the SHA-256 hash from your receipt. We confirm it is in the election ledger — never who you voted for.</p>
        </div>
        <VerifyForm />
        <VerifyExplainer />
      </main>
      <SiteFooter />
    </>
  );
}
