'use client';

import { useEffect, useState } from 'react';
import { formatAbsoluteUtc, formatRelative } from '@/lib/time';

/**
 * Received time, relative to the viewer's clock ("2h ago"). The server renders the full UTC date;
 * the browser swaps in the relative time after hydration and refreshes it every minute.
 */
export function RelativeTime({ iso }: { iso: string }) {
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const absolute = formatAbsoluteUtc(iso);
  return (
    <time dateTime={iso} title={absolute}>
      {now ? formatRelative(iso, now) : absolute}
    </time>
  );
}
