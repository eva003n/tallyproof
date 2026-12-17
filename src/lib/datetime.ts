// Convert between <input type="datetime-local"> values and ISO instants in a
// given IANA time zone (e.g. Asia/Karachi), without extra libraries.

function offsetMinutes(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(instant);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return Math.round((asUtc - instant.getTime()) / 60_000);
}

/** "2027-02-10T09:00" in `timeZone` → ISO string. */
export function localInputToIso(value: string, timeZone: string): string {
  const naive = new Date(`${value}:00Z`).getTime();
  let guess = naive - offsetMinutes(new Date(naive), timeZone) * 60_000;
  guess = naive - offsetMinutes(new Date(guess), timeZone) * 60_000; // settle DST edges
  return new Date(guess).toISOString();
}

/** ISO string → "2027-02-10T09:00" as seen in `timeZone`. */
export function isoToLocalInput(iso: string, timeZone: string): string {
  const d = new Date(iso);
  const shifted = new Date(d.getTime() + offsetMinutes(d, timeZone) * 60_000);
  return shifted.toISOString().slice(0, 16);
}
