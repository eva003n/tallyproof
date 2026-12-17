import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { SiteHeader } from '@/components/SiteHeader';
import { NotConfigured } from '@/components/NotConfigured';
import { PageSkeleton } from '@/components/Skeleton';
import { isConfigured } from '@/lib/env';
import { supabaseServer } from '@/lib/supabase/server';
import { formatWindow, windowState, type Election } from '@/lib/election';
import { StatusChip } from '@/components/StatusChip';
import { NewElectionForm } from './NewElectionForm';
import { OrganizerUser } from './OrganizerUser';

export const metadata: Metadata = { title: 'Organizer console' };

export default function OrganizerHome() {
  return (
    <>
      <SiteHeader active="organizer" aside={<Suspense fallback={null}><OrganizerUser /></Suspense>} />
      <Suspense fallback={<PageSkeleton />}>
        <OrganizerElections />
      </Suspense>
    </>
  );
}

async function OrganizerElections() {
  if (!isConfigured) return <main className="page"><NotConfigured /></main>;
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || user.is_anonymous) redirect('/login?next=/organizer');

  const { data } = await supabase.from('elections').select('*').eq('organizer_id', user.id).order('created_at', { ascending: false });
  const elections = (data ?? []) as Election[];
  const now = new Date();

  return (
    <main className="page">
      <div>
        <p className="eyebrow">Organizer console</p>
        <h1 className="page-title">Your elections</h1>
      </div>
      <div className="split">
        <section>
          {elections.length === 0 ? (
            <div className="card"><p className="muted">No elections yet. Create your first one.</p></div>
          ) : (
            <div className="grid-2">
              {elections.map((e) => (
                <Link key={e.id} href={`/organizer/${e.id}`} className="election-link">
                  <div className="title">{e.title}</div>
                  <div className="meta">
                    <StatusChip election={e} state={windowState(e, now)} />
                    <span>{formatWindow(e)}</span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
        <aside>
          <NewElectionForm />
        </aside>
      </div>
    </main>
  );
}
