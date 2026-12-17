// Paginated list queries. RLS still decides which rows each caller can see;
// these only page through what the database returns.
import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js';
import type { Election } from './election';
import { PAGE_SIZE, pageBounds, totalPages, type Paginated } from './pagination';

export type InviteCode = { id: string; code: string; redeemed_at: string | null; revoked: boolean; redeemed_by: string | null };

type PageResult<T> = { data: T[] | null; error: PostgrestError | null; count: number | null };
export type PageFetcher<T> = (from: number, to: number) => PromiseLike<PageResult<T>>;
export type ListResult<T> = { data: Paginated<T>; error: null } | { data: null; error: PostgrestError };

/**
 * Fetch one page with an exact total. A page past the end is clamped to the
 * last page, so a stale `?page=` link still shows something.
 */
export async function paginate<T>(fetchPage: PageFetcher<T>, page: number): Promise<ListResult<T>> {
  const { from, to } = pageBounds(page);
  const res = await fetchPage(from, to);
  if (res.error && res.error.code !== 'PGRST103') return { data: null, error: res.error };

  let total = res.count;
  if (res.error || total === null) {
    // PGRST103 = range not satisfiable (offset past the last row): count, then clamp.
    const probe = await fetchPage(0, 0);
    if (probe.error) return { data: null, error: probe.error };
    total = probe.count ?? 0;
  }
  const pages = totalPages(total);
  if (page > pages) return paginate(fetchPage, pages);
  return { data: { items: res.data ?? [], page, pageSize: PAGE_SIZE, total, totalPages: pages }, error: null };
}

/** Published elections, newest window first (public). */
export function listPublishedElections(supabase: SupabaseClient, page: number) {
  return paginate<Election>((from, to) => supabase.from('elections').select('*', { count: 'exact' })
    .eq('status', 'published').order('starts_at', { ascending: false }).order('id').range(from, to), page);
}

/** One organizer's elections, newest first. */
export function listOrganizerElections(supabase: SupabaseClient, organizerId: string, page: number) {
  return paginate<Election>((from, to) => supabase.from('elections').select('*', { count: 'exact' })
    .eq('organizer_id', organizerId).order('created_at', { ascending: false }).order('id').range(from, to), page);
}

const CODE_COLUMNS = 'id,code,redeemed_at,revoked,redeemed_by';

/** An election's invite codes, newest batch first (organizer only, via RLS). */
export function listInviteCodes(supabase: SupabaseClient, electionId: string, page: number) {
  return paginate<InviteCode>((from, to) => supabase.from('invite_codes').select(CODE_COLUMNS, { count: 'exact' })
    .eq('election_id', electionId).order('created_at', { ascending: false }).order('code').range(from, to), page);
}

/** How many of an election's codes have been redeemed. */
export async function countRedeemedCodes(supabase: SupabaseClient, electionId: string) {
  const { count, error } = await supabase.from('invite_codes').select('id', { count: 'exact', head: true })
    .eq('election_id', electionId).not('redeemed_at', 'is', null);
  return { count: count ?? 0, error };
}

/** Every code for the CSV export, read in batches (PostgREST caps a response at 1,000 rows). */
export async function allInviteCodes(supabase: SupabaseClient, electionId: string) {
  const batch = 1000;
  const rows: InviteCode[] = [];
  for (let from = 0; ; from += batch) {
    const { data, error } = await supabase.from('invite_codes').select(CODE_COLUMNS)
      .eq('election_id', electionId).order('created_at').order('code').range(from, from + batch - 1);
    if (error) return { data: null, error };
    rows.push(...((data ?? []) as InviteCode[]));
    if (!data || data.length < batch) return { data: rows, error: null };
  }
}
