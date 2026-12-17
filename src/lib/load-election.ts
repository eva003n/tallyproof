import 'server-only';
import { supabaseServer } from '@/lib/supabase/server';
import type { Candidate, Election, Position, PositionWithCandidates } from '@/lib/election';

/** Published election (or the organizer's own draft) with its ballot. RLS decides visibility. */
export async function loadBallot(id: string): Promise<{ election: Election; positions: PositionWithCandidates[] } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = await supabaseServer();
  const { data: election } = await supabase.from('elections').select('*').eq('id', id).maybeSingle<Election>();
  if (!election) return null;
  const [{ data: pos }, { data: cands }] = await Promise.all([
    supabase.from('positions').select('*').eq('election_id', id).order('sort').order('created_at'),
    supabase.from('candidates').select('*').eq('election_id', id).order('sort').order('created_at'),
  ]);
  const positions = ((pos ?? []) as Position[]).map((p) => ({
    ...p,
    candidates: ((cands ?? []) as Candidate[]).filter((c) => c.position_id === p.id),
  }));
  return { election, positions };
}
