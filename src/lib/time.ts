// Date formatting for the inbox (system spec section 6: received time shown relative, e.g. "2h ago").

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const absoluteUtc = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'UTC',
  timeZoneName: 'short',
});

/** Full date in UTC, e.g. "1 Dec 2026, 09:15 UTC". The same on server and browser, so safe to render on the server. */
export function formatAbsoluteUtc(iso: string): string {
  return absoluteUtc.format(new Date(iso));
}

/**
 * Relative time, e.g. "just now", "5m ago", "2h ago", "3d ago"; older than a week shows the date
 * ("28 Nov", or "28 Nov 2025" in another year). Uses the runtime's local time zone for dates.
 */
export function formatRelative(iso: string, now: Date): string {
  const then = new Date(iso);
  const diff = now.getTime() - then.getTime();
  if (diff < MINUTE) return 'just now'; // includes small clock differences (future times)
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)}m ago`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)}h ago`;
  if (diff < 7 * DAY) return `${Math.floor(diff / DAY)}d ago`;
  const sameYear = then.getFullYear() === now.getFullYear();
  return then.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
}
