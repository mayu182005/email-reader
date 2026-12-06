'use client';

// Polling inbox dashboard (change 001: US-5 to US-7, FR-11, FR-12, FR-15).
import { useEffect, useMemo, useState } from 'react';
import { useEmailPolling } from '@/hooks/useEmailPolling';
import type { EmailSummary } from '@/lib/mail/types';
import { formatRelative } from '@/lib/time';
import { EmailList } from './EmailList';
import { PollIntervalSelect, intervalOptions, readStoredInterval, storeInterval } from './PollIntervalSelect';

const LAST_CHECKED_REFRESH_MS = 5_000;

/** "just now", "12 s ago", then minutes/hours as in the list ("3m ago"). */
export function formatCheckedAgo(checkedAt: Date, now: Date): string {
  const seconds = Math.floor((now.getTime() - checkedAt.getTime()) / 1000);
  if (seconds < 5) return 'just now';
  if (seconds < 60) return `${seconds} s ago`;
  return formatRelative(checkedAt.toISOString(), now);
}

export function InboxDashboard({
  initialEmails,
  defaultIntervalSeconds,
  maxBackoffSeconds,
}: {
  initialEmails: EmailSummary[];
  defaultIntervalSeconds: number;
  maxBackoffSeconds: number;
}) {
  const options = useMemo(() => intervalOptions(defaultIntervalSeconds), [defaultIntervalSeconds]);
  const [intervalSeconds, setIntervalSeconds] = useState(defaultIntervalSeconds);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [now, setNow] = useState<Date | null>(null);

  // Browser-only state is read after the first render, so server and browser render the same HTML.
  useEffect(() => {
    const stored = readStoredInterval(options);
    if (stored !== null) setIntervalSeconds(stored);
    const start = new Date();
    setLoadedAt(start);
    setNow(start);
    const timer = setInterval(() => setNow(new Date()), LAST_CHECKED_REFRESH_MS);
    return () => clearInterval(timer);
  }, [options]);

  const { emails, newIds, lastChecked, error, refreshNow } = useEmailPolling(
    initialEmails,
    intervalSeconds,
    maxBackoffSeconds,
  );

  // The page load is the first check; after that, the last successful poll.
  const checkedAt = lastChecked ?? loadedAt;
  const checkedText = checkedAt && now ? formatCheckedAgo(checkedAt, now) : 'just now';

  const onIntervalChange = (seconds: number) => {
    setIntervalSeconds(seconds);
    storeInterval(seconds);
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <span role="status" aria-live="polite" className="min-w-[4rem]">
          {newIds.size > 0 && (
            <span className="rounded-full bg-blue-600 px-2 py-0.5 text-sm font-medium text-white" data-testid="new-badge">
              {newIds.size} new
            </span>
          )}
        </span>
        <span className="text-sm text-gray-500" data-testid="last-checked">
          Last checked {checkedText}
        </span>
        <button
          type="button"
          onClick={refreshNow}
          className="rounded border border-gray-300 px-3 py-1 text-sm font-medium hover:bg-gray-50"
        >
          Refresh now
        </button>
        <div className="ml-auto">
          <PollIntervalSelect value={intervalSeconds} options={options} onChange={onIntervalChange} />
        </div>
      </div>
      {error !== null && (
        <p role="status" className="mb-3 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="poll-error">
          {error}
        </p>
      )}
      <EmailList emails={emails} highlightIds={newIds} />
    </div>
  );
}
