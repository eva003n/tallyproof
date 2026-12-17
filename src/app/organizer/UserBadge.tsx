'use client';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/browser';

export function UserBadge({ email }: { email: string }) {
  const router = useRouter();
  const initials = email.slice(0, 2).toUpperCase();
  return (
    <>
      <span className="avatar" aria-hidden="true">{initials}</span>
      <span style={{ maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis' }}>{email}</span>
      <button
        className="btn"
        style={{ minHeight: 36, background: 'transparent', color: '#C7D0DC', borderColor: '#4A5566' }}
        onClick={async () => { await supabaseBrowser().auth.signOut(); router.replace('/'); router.refresh(); }}
      >
        Sign out
      </button>
    </>
  );
}
