// IANA time zone helpers for the election window picker and labels.

/** Used when an election has no zone stored (matches the column default). */
export const DEFAULT_TIME_ZONE = 'Asia/Karachi';

/** Short names Intl doesn't produce on its own (it would say "GMT+5"). */
const ABBREVIATIONS: Record<string, string> = { 'Asia/Karachi': 'PKT' };

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** All IANA zones this runtime knows, with UTC first. */
export function listTimeZones(): string[] {
  const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [DEFAULT_TIME_ZONE];
  return ['UTC', ...zones.filter((z) => z !== 'UTC')];
}

/** The viewer's own zone, or UTC if the runtime can't tell. */
export function detectTimeZone(): string {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return tz && isValidTimeZone(tz) ? tz : 'UTC';
}

/** "UTC+05:00" for `tz` at `at` (offsets change with daylight saving). */
export function utcOffset(tz: string, at: Date = new Date()): string {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' })
    .formatToParts(at)
    .find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
  return name === 'GMT' ? 'UTC+00:00' : name.replace('GMT', 'UTC');
}

/** Compact label shown next to times, e.g. "PKT", "EST", "GMT+3". */
export function timeZoneAbbr(tz: string, at: Date = new Date()): string {
  if (ABBREVIATIONS[tz]) return ABBREVIATIONS[tz];
  if (tz === 'UTC' || tz === 'Etc/UTC') return 'UTC';
  return new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'short' })
    .formatToParts(at)
    .find((p) => p.type === 'timeZoneName')?.value ?? tz;
}

/** Option text for the picker, e.g. "Asia/Karachi (UTC+05:00)". */
export function timeZoneOptionLabel(tz: string, at: Date = new Date()): string {
  return `${tz.replace(/_/g, ' ')} (${utcOffset(tz, at)})`;
}
