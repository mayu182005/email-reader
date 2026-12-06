'use client';

// Polls GET /api/emails?since=<newest receivedAt> and merges new mail into the list
// (change 001: FR-10, FR-12 to FR-14, AC-9 to AC-11).
import { useCallback, useEffect, useRef, useState } from 'react';
import type { EmailSummary } from '@/lib/mail/types';

export const MAX_LIST = 200;
export const HIGHLIGHT_MS = 10_000;
/** Section 8 message for network failures (no HTTP response at all). */
export const NETWORK_ERROR_MESSAGE = 'Mailbox service unavailable';

const newestFirst = (a: EmailSummary, b: EmailSummary) =>
  Date.parse(b.receivedAt) - Date.parse(a.receivedAt) || a.id.localeCompare(b.id);

/** A failed poll: the API's error message and its Retry-After (seconds), if any. */
class PollError extends Error {
  constructor(
    message: string,
    readonly retryAfterSeconds: number,
  ) {
    super(message);
  }
}

export interface EmailPolling {
  emails: EmailSummary[];
  /** Ids highlighted as new; cleared 10 s after the last arrival (FR-12). */
  newIds: Set<string>;
  lastChecked: Date | null;
  /** The API's error message from the last poll, or null after a success. */
  error: string | null;
  /** Poll now (FR-15 "Refresh now"). */
  refreshNow: () => void;
}

export function useEmailPolling(
  initial: EmailSummary[],
  intervalSeconds: number,
  maxBackoffSeconds = 300,
): EmailPolling {
  const [emails, setEmails] = useState(initial);
  const [newIds, setNewIds] = useState<Set<string>>(() => new Set());
  const [lastChecked, setLastChecked] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);
  const emailsRef = useRef(initial);
  const kick = useRef<() => void>(() => {});
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const poll = useCallback(async (signal: AbortSignal) => {
    const since = emailsRef.current[0]?.receivedAt;
    const qs = new URLSearchParams({ top: '50', ...(since ? { since } : {}) });
    const res = await fetch(`/api/emails?${qs}`, { signal, cache: 'no-store' });
    if (!res.ok) {
      const retryAfter = Number(res.headers.get('Retry-After')) || 0;
      const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      throw new PollError(body?.error?.message ?? NETWORK_ERROR_MESSAGE, retryAfter);
    }
    const { items } = (await res.json()) as { items: EmailSummary[] };
    // `since` is inclusive, so the newest message we hold comes back every time: drop known ids (AC-11).
    const known = new Set(emailsRef.current.map((e) => e.id));
    const fresh = items.filter((e) => !known.has(e.id));
    if (fresh.length > 0) {
      const merged = [...fresh, ...emailsRef.current].sort(newestFirst).slice(0, MAX_LIST);
      emailsRef.current = merged;
      setEmails(merged);
      setNewIds((prev) => new Set([...prev, ...fresh.map((e) => e.id)]));
      clearTimeout(highlightTimer.current);
      highlightTimer.current = setTimeout(() => setNewIds(new Set()), HIGHLIGHT_MS);
    }
    setLastChecked(new Date());
    setError(null);
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let running = false;

    const schedule = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(tick, ms);
    };

    // setTimeout is chained after each response (not setInterval), so polls never overlap (FR-13).
    async function tick() {
      if (document.hidden || running) return; // resumed by visibilitychange (FR-13, AC-9)
      running = true;
      try {
        await poll(ctrl.signal);
        failures = 0;
        schedule(intervalSeconds * 1000);
      } catch (err) {
        if (ctrl.signal.aborted) return;
        failures += 1;
        const retryAfterMs = (err instanceof PollError ? err.retryAfterSeconds : 0) * 1000;
        // Doubles on each failure: 2x, 4x, 8x... the interval, capped at maxBackoffSeconds (FR-14).
        const backoffMs = Math.min(intervalSeconds * 1000 * 2 ** failures, maxBackoffSeconds * 1000);
        setError(err instanceof PollError ? err.message : NETWORK_ERROR_MESSAGE);
        schedule(Math.max(backoffMs, retryAfterMs)); // honours Retry-After (AC-10)
      } finally {
        running = false;
      }
    }

    const onVisible = () => {
      if (!document.hidden) schedule(0);
    };
    kick.current = () => schedule(0);
    document.addEventListener('visibilitychange', onVisible);
    schedule(intervalSeconds * 1000);

    return () => {
      ctrl.abort();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [intervalSeconds, maxBackoffSeconds, poll]);

  // The highlight timer outlives interval changes (which restart the effect above);
  // clearing it there left new rows highlighted for good. Clear it only on unmount.
  useEffect(() => () => clearTimeout(highlightTimer.current), []);

  const refreshNow = useCallback(() => kick.current(), []);
  return { emails, newIds, lastChecked, error, refreshNow };
}
