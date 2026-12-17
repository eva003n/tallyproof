import Link from 'next/link';
import type { ReactNode } from 'react';
import { LogoMark } from './Logo';

type NavKey = 'elections' | 'organizer' | 'verify' | 'none';

const LINKS: { key: NavKey; href: string; label: string }[] = [
  { key: 'elections', href: '/', label: 'Elections' },
  { key: 'organizer', href: '/organizer', label: 'Organizer console' },
  { key: 'verify', href: '/verify', label: 'Verify a receipt' },
];

export function SiteHeader({ active = 'none', aside }: { active?: NavKey; aside?: ReactNode }) {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link href="/" className="brand">
          <LogoMark />
          Tallyproof
        </Link>
        <nav aria-label="Primary" className="nav">
          {LINKS.map((l) => (
            <Link key={l.key} href={l.href} aria-current={active === l.key ? 'page' : undefined}>
              {l.label}
            </Link>
          ))}
        </nav>
        {aside ? <div className="topbar-aside">{aside}</div> : null}
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="footer">
      <div className="footer-inner">
        <span>Tallyproof — every vote counted, every count provable.</span>
        <span>Votes are checked by the database, not the browser.</span>
      </div>
    </footer>
  );
}
