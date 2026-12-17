'use client';
import { useEffect, useState } from 'react';

/** Current time, refreshed every `ms` (client only; null until mounted). */
export function useNow(ms = 15_000): Date | null {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, ms);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [ms]);
  return now;
}
