import type { Metadata } from 'next';
import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { SiteHeader } from '@/components/SiteHeader';
import { NotConfigured } from '@/components/NotConfigured';
import { PageSkeleton } from '@/components/Skeleton';
import { isConfigured } from '@/lib/env';
import { loadBallot } from '@/lib/load-election';
import { LiveDashboard } from './LiveDashboard';

export const metadata: Metadata = { title: 'Live turnout & results' };

export default function LivePage({ params }: PageProps<'/e/[id]/live'>) {
  return (
    <>
      <SiteHeader active="elections" />
      <Suspense fallback={<PageSkeleton />}>
        <Live params={params} />
      </Suspense>
    </>
  );
}

async function Live({ params }: { params: PageProps<'/e/[id]/live'>['params'] }) {
  const { id } = await params;
  if (!isConfigured) return <main className="page"><NotConfigured /></main>;
  const data = await loadBallot(id);
  if (!data) notFound();
  return <LiveDashboard election={data.election} />;
}
