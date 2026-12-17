import { describe, it, expect } from 'vitest';
import { PostgrestError } from '@supabase/supabase-js';
import { PAGE_SIZE, pageBounds, pageWindow, parsePage, totalPages } from '@/lib/pagination';
import { paginate, type PageFetcher } from '@/lib/lists';

describe('pagination helpers', () => {
  it('uses 10 items per page', () => {
    expect(PAGE_SIZE).toBe(10);
    expect(pageBounds(1)).toEqual({ from: 0, to: 9 });
    expect(pageBounds(3)).toEqual({ from: 20, to: 29 });
  });

  it('parses ?page= defensively', () => {
    for (const bad of [undefined, null, '', '0', '-2', 'abc', '1.5', '1e3', '99999999999999999999']) expect(parsePage(bad)).toBe(1);
    expect(parsePage('4')).toBe(4);
    expect(parsePage(['2', '9'])).toBe(2);
  });

  it('counts pages, with one page for an empty list', () => {
    expect(totalPages(0)).toBe(1);
    expect(totalPages(10)).toBe(1);
    expect(totalPages(11)).toBe(2);
    expect(totalPages(5000)).toBe(500);
  });

  it('shows a compact window of page numbers', () => {
    expect(pageWindow(1, 1)).toEqual([1]);
    expect(pageWindow(2, 4)).toEqual([1, 2, 3, 4]);
    expect(pageWindow(6, 20)).toEqual([1, 'gap', 5, 6, 7, 'gap', 20]);
    expect(pageWindow(1, 20)).toEqual([1, 2, 'gap', 20]);
    expect(pageWindow(3, 20)).toEqual([1, 2, 3, 4, 'gap', 20]);
  });
});

const pgError = (code: string, message: string) => new PostgrestError({ code, message, details: '', hint: '' });

/** Fake PostgREST: `rows` items, answering 416 (PGRST103) past the end like the real API. */
function fakeTable(rows: number): PageFetcher<number> {
  const all = Array.from({ length: rows }, (_, i) => i);
  return async (from, to) => from > 0 && from >= rows
    ? { data: null, count: null, error: pgError('PGRST103', 'Requested range not satisfiable') }
    : { data: all.slice(from, to + 1), count: rows, error: null };
}

describe('paginate()', () => {
  it('returns one page of 10 with totals', async () => {
    const { data } = await paginate(fakeTable(25), 2);
    expect(data).toEqual({ items: [10, 11, 12, 13, 14, 15, 16, 17, 18, 19], page: 2, pageSize: 10, total: 25, totalPages: 3 });
  });

  it('returns a short last page', async () => {
    const { data } = await paginate(fakeTable(25), 3);
    expect(data?.items).toEqual([20, 21, 22, 23, 24]);
  });

  it('clamps a page past the end to the last page', async () => {
    const { data } = await paginate(fakeTable(25), 9);
    expect(data?.page).toBe(3);
    expect(data?.items).toEqual([20, 21, 22, 23, 24]);
  });

  it('handles an empty list', async () => {
    expect((await paginate(fakeTable(0), 1)).data).toEqual({ items: [], page: 1, pageSize: 10, total: 0, totalPages: 1 });
    expect((await paginate(fakeTable(0), 4)).data?.page).toBe(1);
  });

  it('passes other database errors through', async () => {
    const failing: PageFetcher<number> = async () => ({ data: null, count: null, error: pgError('42501', 'denied') });
    const res = await paginate(failing, 1);
    expect(res.data).toBeNull();
    expect(res.error?.code).toBe('42501');
  });
});
