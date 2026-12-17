import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SiteHeader } from '@/components/SiteHeader';
import { LoginForm } from './LoginForm';

export const metadata: Metadata = { title: 'Organizer sign in' };

export default function LoginPage({ searchParams }: PageProps<'/login'>) {
  return (
    <>
      <SiteHeader active="organizer" />
      <main className="page narrow" style={{ maxWidth: 480 }}>
        <div>
          <h1 className="page-title">Organizer sign in</h1>
          <p className="muted" style={{ marginTop: 6 }}>Election officers sign in to create and publish elections. Voters don’t need an account.</p>
        </div>
        <Suspense fallback={<div className="card" aria-busy="true" style={{ minHeight: 300 }} />}>
          <LoginWithNext searchParams={searchParams} />
        </Suspense>
      </main>
    </>
  );
}

async function LoginWithNext({ searchParams }: { searchParams: PageProps<'/login'>['searchParams'] }) {
  const sp = await searchParams;
  const next = typeof sp.next === 'string' && sp.next.startsWith('/') && !sp.next.startsWith('//') ? sp.next : '/organizer';
  return <LoginForm next={next} />;
}
