'use client';
import { useSyncExternalStore } from 'react';
import { detectTimeZone, listTimeZones, timeZoneOptionLabel } from '@/lib/timezones';

const noSubscribe = () => () => {};

let cachedZones: string[] | null = null;
const clientZones = () => (cachedZones ??= listTimeZones());
const serverZones = () => null;

/** The browser's zone on the client; `fallback` during server render (avoids hydration mismatch). */
export function useBrowserTimeZone(fallback = 'UTC'): string {
  return useSyncExternalStore(noSubscribe, detectTimeZone, () => fallback);
}

type Props = {
  value: string;
  onChange: (tz: string) => void;
  disabled?: boolean;
  id?: string;
};

/**
 * Native <select> of every IANA zone. The full list is only rendered in the
 * browser (server and browser ICU lists can differ); until then it shows just
 * the current value.
 */
export function TimeZoneSelect({ value, onChange, disabled, id }: Props) {
  const zones = useSyncExternalStore(noSubscribe, clientZones, serverZones);
  const options = zones ? (zones.includes(value) ? zones : [value, ...zones]) : [value];
  return (
    <select id={id} className="input" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      {options.map((tz) => (
        <option key={tz} value={tz}>{timeZoneOptionLabel(tz)}</option>
      ))}
    </select>
  );
}
