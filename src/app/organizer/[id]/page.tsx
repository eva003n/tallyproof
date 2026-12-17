import type { Metadata } from 'next';
import { Suspense } from 'react';
import { notFound, redirect } from 'next/navigation';
import { SiteHeader } from '@/components/SiteHeader';
import { NotConfigured } from '@/components/NotConfigured';
import { PageSkeleton } from '@/components/Skeleton';
import { isConfigured } from '@/lib/env';
import { supabaseServer } from '@/lib/supabase/server';
import type { Election } from '@/lib/election';
import { listOrganizerElections } from '@/lib/lists';
import { PAGE_SIZE, parsePage } from '@/lib/pagination';
import { ElectionBuilder } from './ElectionBuilder';
import { OrganizerUser } from '../OrganizerUser';

export const metadata: Metadata = { title: 'Edit election' };

export default function ElectionPage({ params, searchParams }: PageProps<'/organizer/[id]'>) {
  return (
    <>
      <SiteHeader active="organizer" aside={<Suspense fallback={null}><OrganizerUser /></Suspense>} />
      <Suspense fallback={<PageSkeleton />}>
        <Builder params={params} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Builder({ params, searchParams }: Pick<PageProps<'/organizer/[id]'>, 'params' | 'searchParams'>) {
  const { id } = await params;
  if (!isConfigured) return <main className="page"><NotConfigured /></main>;
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || user.is_anonymous) redirect(`/login?next=/organizer/${id}`);

  const { data: election } = await supabase.from('elections').select('*').eq('id', id).eq('organizer_id', user.id).maybeSingle<Election>();
  if (!election) notFound();
  const { data: mine } = await listOrganizerElections(supabase, user.id, parsePage((await searchParams).page));
  const empty = { items: [], page: 1, pageSize: PAGE_SIZE, total: 0, totalPages: 1 };
  return <ElectionBuilder key={election.id} initial={election} elections={mine ?? empty} />;
}
