import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { computeReceiptHash, groupHash, newNonce, normalizeHash, receiptPreimage } from '@/lib/receipt';
import { mapDbError } from '@/lib/errors';
import { formatDuration, formatWindow, groupResults, hourlyBuckets, windowState } from '@/lib/election';
import { isoToLocalInput, localInputToIso } from '@/lib/datetime';
import { isValidTimeZone, listTimeZones, timeZoneAbbr, timeZoneOptionLabel, utcOffset } from '@/lib/timezones';

describe('receipt (Web Crypto)', () => {
  it('matches Node SHA-256 for the documented preimage', async () => {
    const r = { electionId: '5b6f2f3e-0000-4000-8000-000000000001', serverSalt: 'ab'.repeat(16), nonce: 'cd'.repeat(32), recordedAt: '2027-02-10T06:42:07.123456Z' };
    const expected = createHash('sha256').update(receiptPreimage(r)).digest('hex');
    expect(await computeReceiptHash(r)).toBe(expected);
  });
  it('generates 64-hex nonces that differ', () => {
    const a = newNonce();
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(newNonce()).not.toBe(a);
  });
  it('normalizes pasted hashes', () => {
    const h = 'a'.repeat(64);
    expect(normalizeHash(groupHash(h).toUpperCase())).toBe(h);
    expect(normalizeHash('xyz')).toBeNull();
    expect(groupHash('9f3a61c2')).toBe('9f3a 61c2');
  });
});

describe('error mapping', () => {
  it.each([
    ['TPW01', 403], ['TPE01', 403], ['TPS01', 403], ['23505', 409], ['TPE02', 400], ['TPV01', 400], ['TPA01', 401], ['TPN01', 404], ['XX000', 500],
  ])('%s → %i', (code, status) => expect(mapDbError({ code }).status).toBe(status));
  it('duplicate vote reads as already voted', () => expect(mapDbError({ code: '23505' }).code).toBe('already_voted'));
});

describe('election helpers', () => {
  const e = { starts_at: '2027-02-10T04:00:00Z', ends_at: '2027-02-10T12:00:00Z', timezone: 'Asia/Karachi' };
  it('computes window state', () => {
    expect(windowState(e, new Date('2027-02-10T03:59:59Z'))).toBe('upcoming');
    expect(windowState(e, new Date('2027-02-10T04:00:00Z'))).toBe('open');
    expect(windowState(e, new Date('2027-02-10T12:00:00Z'))).toBe('closed');
  });
  it('formats durations', () => {
    expect(formatDuration(4 * 3_600_000 + 12 * 60_000)).toBe('4h 12m');
    expect(formatDuration(30 * 3_600_000)).toBe('1d 6h');
    expect(formatDuration(-5)).toBe('0m');
  });
  it('buckets receipts per hour in PKT', () => {
    const b = hourlyBuckets(e, ['2027-02-10T04:10:00Z', '2027-02-10T04:50:00Z', '2027-02-10T06:00:00Z', '2027-02-11T00:00:00Z']);
    expect(b).toHaveLength(8);
    expect(b[0]).toEqual({ label: '09', count: 2 });
    expect(b[2].count).toBe(1);
  });
  it('groups and orders results', () => {
    const g = groupResults([
      { position_id: 'p', position_title: 'President', position_sort: 0, candidate_id: 'a', candidate_name: 'A', votes: 3 },
      { position_id: 'p', position_title: 'President', position_sort: 0, candidate_id: 'b', candidate_name: 'B', votes: 7 },
    ]);
    expect(g[0].total).toBe(10);
    expect(g[0].rows[0].candidate_name).toBe('B');
  });
});

describe('time zone conversion', () => {
  it('round-trips PKT (UTC+5) datetime-local values', () => {
    const iso = localInputToIso('2027-02-10T09:00', 'Asia/Karachi');
    expect(iso).toBe('2027-02-10T04:00:00.000Z');
    expect(isoToLocalInput(iso, 'Asia/Karachi')).toBe('2027-02-10T09:00');
  });

  it('converts in any selected zone, including daylight saving', () => {
    expect(localInputToIso('2027-01-15T09:00', 'America/New_York')).toBe('2027-01-15T14:00:00.000Z'); // EST, UTC-5
    expect(localInputToIso('2027-07-15T09:00', 'America/New_York')).toBe('2027-07-15T13:00:00.000Z'); // EDT, UTC-4
    expect(localInputToIso('2027-02-10T09:00', 'UTC')).toBe('2027-02-10T09:00:00.000Z');
    expect(isoToLocalInput('2027-02-10T06:00:00.000Z', 'Africa/Nairobi')).toBe('2027-02-10T09:00');
  });
});

describe('time zone labels', () => {
  it('lists zones with UTC first and validates names', () => {
    const zones = listTimeZones();
    expect(zones[0]).toBe('UTC');
    expect(zones).toContain('Asia/Karachi');
    expect(isValidTimeZone('Europe/Berlin')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
  });

  it('labels offsets and abbreviations for the selected zone', () => {
    const jan = new Date('2027-01-15T12:00:00Z');
    expect(utcOffset('Asia/Karachi', jan)).toBe('UTC+05:00');
    expect(utcOffset('UTC', jan)).toBe('UTC+00:00');
    expect(timeZoneOptionLabel('America/New_York', jan)).toBe('America/New York (UTC-05:00)');
    expect(timeZoneAbbr('Asia/Karachi', jan)).toBe('PKT');
    expect(timeZoneAbbr('America/New_York', jan)).toBe('EST');
    expect(formatWindow({ starts_at: '2027-01-15T14:00:00Z', ends_at: '2027-01-15T22:00:00Z', timezone: 'America/New_York' }))
      .toBe('15 Jan 2027 · 09:00–17:00 EST');
  });
});
