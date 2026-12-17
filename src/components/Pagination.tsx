import Link from 'next/link';
import type { ReactNode } from 'react';
import { pageWindow } from '@/lib/pagination';

type Props = {
  page: number;
  totalPages: number;
  /** Accessible name, e.g. "Invite code pages". */
  label: string;
  /** Link-based paging (server pages): URL for page `p`. */
  hrefFor?: (p: number) => string;
  /** Button-based paging (client state): called with the new page. */
  onPage?: (p: number) => void;
  disabled?: boolean;
  /** Compact pager (prev / "2 of 5" / next) for narrow columns. */
  compact?: boolean;
};

/** Pager shared by every paginated list. Renders nothing for a single page. */
export function Pagination({ page, totalPages, label, hrefFor, onPage, disabled, compact }: Props) {
  if (totalPages <= 1) return null;

  const item = (p: number, text: ReactNode, opts: { current?: boolean; aria?: string } = {}) => {
    const off = disabled || p < 1 || p > totalPages;
    const className = `btn pager-btn${opts.current ? ' current' : ''}`;
    if (opts.current) return <span className={className} aria-current="page">{text}</span>;
    if (off) return <span className={className} aria-disabled="true" aria-label={opts.aria}>{text}</span>;
    if (hrefFor) return <Link className={className} href={hrefFor(p)} aria-label={opts.aria} scroll={false}>{text}</Link>;
    return <button type="button" className={className} onClick={() => onPage?.(p)} aria-label={opts.aria}>{text}</button>;
  };

  return (
    <nav className="pager" aria-label={label}>
      {item(page - 1, '‹ Prev', { aria: 'Previous page' })}
      {compact ? (
        <span className="pager-status">Page {page} of {totalPages}</span>
      ) : (
        pageWindow(page, totalPages).map((p, i) => p === 'gap'
          ? <span key={`gap-${i}`} className="pager-gap" aria-hidden="true">…</span>
          : <span key={p}>{item(p, p, { current: p === page, aria: `Page ${p}` })}</span>)
      )}
      {item(page + 1, 'Next ›', { aria: 'Next page' })}
    </nav>
  );
}
