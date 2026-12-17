import { DEFAULT_TIME_ZONE, timeZoneAbbr } from './timezones';

export type EligibilityMode = 'invite_code' | 'allowlist';

export type Election = {
  id: string;
  organizer_id: string;
  title: string;
  description: string;
  starts_at: string;
  ends_at: string;
  timezone: string;
  eligibility_mode: EligibilityMode;
  sealed: boolean;
  status: 'draft' | 'published';
  published_at: string | null;
  created_at: string;
};

export type Position = { id: string; election_id: string; title: string; sort: number };
export type Candidate = { id: string; position_id: string; election_id: string; name: string; manifesto: string; sort: number };
export type PositionWithCandidates = Position & { candidates: Candidate[] };

export type ResultRow = {
  position_id: string;
  position_title: string;
  position_sort: number;
  candidate_id: string;
  candidate_name: string;
  votes: number;
};

export type WindowState = 'upcoming' | 'open' | 'closed';

/** UI hint only — the database decides whether a ballot is accepted. */
export function windowState(e: Pick<Election, 'starts_at' | 'ends_at'>, now = new Date()): WindowState {
  if (now < new Date(e.starts_at)) return 'upcoming';
  if (now >= new Date(e.ends_at)) return 'closed';
  return 'open';
}

export function formatDuration(ms: number): string {
  if (ms <= 0) return '0m';
  const mins = Math.floor(ms / 60_000);
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export function formatDateTime(iso: string, timeZone = DEFAULT_TIME_ZONE): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone,
  }).format(new Date(iso));
}

export function formatWindow(e: Pick<Election, 'starts_at' | 'ends_at' | 'timezone'>): string {
  const tz = e.timezone || DEFAULT_TIME_ZONE;
  const day = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: tz }).format(new Date(iso));
  const time = (iso: string) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz }).format(new Date(iso));
  const label = timeZoneAbbr(tz, new Date(e.starts_at));
  return day(e.starts_at) === day(e.ends_at)
    ? `${day(e.starts_at)} · ${time(e.starts_at)}–${time(e.ends_at)} ${label}`
    : `${day(e.starts_at)} ${time(e.starts_at)} – ${day(e.ends_at)} ${time(e.ends_at)} ${label}`;
}

/** Group flat result rows by position, preserving order. */
export function groupResults(rows: ResultRow[]) {
  const map = new Map<string, { id: string; title: string; total: number; rows: ResultRow[] }>();
  for (const r of rows) {
    const g = map.get(r.position_id) ?? { id: r.position_id, title: r.position_title, total: 0, rows: [] };
    g.rows.push({ ...r, votes: Number(r.votes) });
    g.total += Number(r.votes);
    map.set(r.position_id, g);
  }
  for (const g of map.values()) g.rows.sort((a, b) => b.votes - a.votes);
  return [...map.values()];
}

/** Ballot counts per hour (in the election's time zone) for the turnout chart. */
export function hourlyBuckets(e: Pick<Election, 'starts_at' | 'ends_at' | 'timezone'>, recordedAt: string[]) {
  const start = new Date(e.starts_at).getTime();
  const end = new Date(e.ends_at).getTime();
  const hours = Math.min(48, Math.max(1, Math.ceil((end - start) / 3_600_000)));
  const counts = new Array<number>(hours).fill(0);
  for (const t of recordedAt) {
    const i = Math.floor((new Date(t).getTime() - start) / 3_600_000);
    if (i >= 0 && i < hours) counts[i] += 1;
  }
  const fmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: e.timezone || DEFAULT_TIME_ZONE });
  return counts.map((count, i) => ({ label: fmt.format(new Date(start + i * 3_600_000)), count }));
}
