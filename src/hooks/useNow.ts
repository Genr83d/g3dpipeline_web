import { useEffect, useState } from 'react';

/** The current time, refreshed every `intervalMs`. For figures that grow while
 *  the page is open — a machine that is down right now accrues downtime. */
export function useNow(intervalMs: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}
