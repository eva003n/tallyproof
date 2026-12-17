import type { Election, WindowState } from '@/lib/election';

export function StatusChip({ election, state }: { election: Pick<Election, 'status' | 'sealed'>; state: WindowState }) {
  if (election.status === 'draft') return <span className="chip chip-draft">Draft</span>;
  if (state === 'upcoming') return <span className="chip chip-warn">Opens soon</span>;
  if (state === 'closed') return <span className="chip chip-closed">Closed</span>;
  return <span className="chip chip-live">● Live{election.sealed ? ' · sealed' : ''}</span>;
}
