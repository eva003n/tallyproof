import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SiteHeader } from '@/components/SiteHeader';
import { PageSkeleton } from '@/components/Skeleton';
import { ReceiptView } from './ReceiptView';

export const metadata: Metadata = { title: 'Your vote receipt' };

export default function ReceiptPage({ params }: PageProps<'/e/[id]/receipt'>) {
  return (
    <>
      <SiteHeader />
      <Suspense fallback={<PageSkeleton narrow />}>
        <Receipt params={params} />
      </Suspense>
    </>
  );
}

async function Receipt({ params }: { params: PageProps<'/e/[id]/receipt'>['params'] }) {
  const { id } = await params;
  return <ReceiptView electionId={id} />;
}
