import { supabaseServer } from '@/lib/supabase/server';
import { isConfigured } from '@/lib/env';
import { UserBadge } from './UserBadge';

export async function OrganizerUser() {
  if (!isConfigured) return null;
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || user.is_anonymous) return null;
  return <UserBadge email={user.email ?? ''} />;
}
