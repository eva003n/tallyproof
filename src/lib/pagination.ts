// Page-based pagination shared by the API routes and the UI.

export const PAGE_SIZE = 10;

export type Paginated<T> = {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

/** `?page=` value → a page number ≥ 1 (bad or missing input means page 1). */
export function parsePage(raw: string | string[] | null | undefined): number {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value || !/^\d+$/.test(value.trim())) return 1;
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 1 ? n : 1;
}

/** Inclusive row range for PostgREST's `.range(from, to)`. */
export function pageBounds(page: number, size = PAGE_SIZE): { from: number; to: number } {
  const from = (page - 1) * size;
  return { from, to: from + size - 1 };
}

/** Number of pages for `total` rows; an empty list still has one (empty) page. */
export function totalPages(total: number, size = PAGE_SIZE): number {
  return Math.max(1, Math.ceil(total / size));
}

/**
 * Page numbers to show in a pager, with gaps: e.g. page 6 of 20 →
 * [1, 'gap', 5, 6, 7, 'gap', 20].
 */
export function pageWindow(page: number, pages: number, around = 1): (number | 'gap')[] {
  const keep = new Set([1, pages]);
  for (let p = page - around; p <= page + around; p++) if (p >= 1 && p <= pages) keep.add(p);
  const sorted = [...keep].sort((a, b) => a - b);
  const out: (number | 'gap')[] = [];
  for (const [i, p] of sorted.entries()) {
    if (i > 0) {
      const prev = sorted[i - 1];
      if (p - prev === 2) out.push(prev + 1); // a one-page gap: show the page instead of "…"
      else if (p - prev > 2) out.push('gap');
    }
    out.push(p);
  }
  return out;
}
