import type { Metadata } from 'next';
import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { SiteHeader } from '@/components/SiteHeader';
import { NotConfigured } from '@/components/NotConfigured';
import { PageSkeleton } from '@/components/Skeleton';
import { isConfigured } from '@/lib/env';
import { loadBallot } from '@/lib/load-election';
import { BallotForm } from './BallotForm';

export const metadata: Metadata = { title: 'Ballot' };

export default function BallotPage({ params }: PageProps<'/e/[id]'>) {
  return (
    <>
      <SiteHeader />
      <Suspense fallback={<PageSkeleton narrow />}>
        <Ballot params={params} />
      </Suspense>
    </>
  );
}

async function Ballot({ params }: { params: PageProps<'/e/[id]'>['params'] }) {
  const { id } = await params;
  if (!isConfigured) return <main className="page narrow"><NotConfigured /></main>;
  const data = await loadBallot(id);
  if (!data) notFound();
  return <BallotForm election={data.election} positions={data.positions} />;
}
