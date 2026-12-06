# Change 001: Email polling

| | |
| --- | --- |
| **Status** | Merged into system spec 0.2 (2026-12-07) |
| **Type** | Feature |
| **Target version** | 0.2 |
| **Requirement IDs added** | US-5 to US-7, FR-10 to FR-16, AC-7 to AC-11 |
| **System spec sections touched** | 1, 2, 4, 5, 6, 7, 8 (+ new section "Email polling") |

## Why

Users need new mail to appear on the dashboard without reloading. The check interval must be configurable in seconds. The front end is a React dashboard.

## Summary

The React dashboard polls `GET /api/emails?since=<newest receivedAt>` every `POLL_INTERVAL_SECONDS` (default 30 s). It merges any new mail into the list without a reload. Each poll asks only for mail newer than the newest message already shown, so a quiet mailbox returns an empty list.

## Requirements

**User stories**

- US-5: As a user, I see new emails appear on the dashboard by themselves, without reloading the page.
- US-6: As an admin or developer, I can set how often the mailbox is checked, in seconds.
- US-7: As a user, I can see when the mailbox was last checked and trigger a check myself.

**Functional requirements**

| ID | Requirement |
| --- | --- |
| FR-10 | The dashboard polls `GET /api/emails?since=<newest receivedAt>` every `POLL_INTERVAL_SECONDS` (default 30, allowed 5–3600). |
| FR-11 | The user can override the interval on the dashboard: 10, 30, 60 or 300 s, plus the server default as "Default (N s)" when `POLL_INTERVAL_SECONDS` is not one of those. The choice is kept in the browser; a stored value that is not one of the options, or is below 5 s, is ignored. |
| FR-12 | New messages are merged into the list without duplicates (by `id`), sorted newest first, and highlighted for 10 s with an "N new" badge. |
| FR-13 | Polls never overlap. Polling pauses while the browser tab is hidden and runs at once when it becomes visible again. |
| FR-14 | After a failed poll, the wait doubles on each failure up to `POLL_MAX_BACKOFF_SECONDS` (default 5 minutes), honouring `Retry-After` on 429. The wait resets after the next successful poll. |
| FR-15 | The dashboard shows "Last checked" time and a "Refresh now" button. |
| FR-16 | The mock provider can simulate new mail arriving every `MOCK_NEW_MAIL_EVERY_SECONDS` (0 = off). Arrivals are calculated from the server start time, so every request sees the same arrivals and `getMessage` can open them. |

**Acceptance criteria**

- [ ] AC-7: Given the interval is 5 s and the mock delivers a new message every 3 s, when the next poll runs, then the new message appears at the top of the list with an "N new" badge (N ≥ 1) and no page reload.
- [ ] AC-8: Given `POLL_INTERVAL_SECONDS=2`, when the app starts, then config validation fails with a clear message.
- [ ] AC-9: When the tab is hidden for 2 minutes, then no requests are sent; when it is shown again, one request is sent at once.
- [ ] AC-10: When the API returns 429 with `Retry-After: 60`, then the next poll happens no sooner than 60 s later.
- [ ] AC-11: Polling the same mailbox twice in a row with no new mail adds no rows.

## Design

```mermaid
flowchart LR
  W["Wait N s<br/>default 30 s"] --> V{"Tab visible?"}
  V -- yes --> F["GET /api/emails<br/>?since=newest"]
  V -- no --> P["Pause polling<br/>no requests sent"]
  P -- "visible again: poll now" --> F
  F --> OK{"OK?"}
  OK -- yes --> M["Merge new mail<br/>dedupe, highlight"]
  OK -- no --> BO["Back off<br/>2x wait, max 5 min (default)<br/>honours Retry-After"]
  M -- next cycle --> W
  BO -- next cycle --> W
```

A hidden tab sends nothing; a failure waits longer before the next try; only success merges mail and resets the wait.

**Where polling runs**: in the browser, in a React hook (`useEmailPolling`). The server stays stateless and needs no background job, which suits Next.js deployments that have no long-running process. Each poll is a normal request through the same `MailProvider`, so mock and Graph behave the same.

**Settings**

| Variable | Values | Default | Notes |
| --- | --- | --- | --- |
| `POLL_INTERVAL_SECONDS` | integer, 5–3600 | `30` | Read on the server and passed to the dashboard as a prop; no `NEXT_PUBLIC_` variable needed |
| `POLL_MAX_BACKOFF_SECONDS` | integer, 60–3600 | `300` | Upper limit for the wait after repeated failures |
| `MOCK_NEW_MAIL_EVERY_SECONDS` | integer, 0 = off | `20` | Mock only. See "Simulated arrivals" below. Automated tests set `0`, except the AC-7 e2e test |

**Startup validation**: `src/instrumentation.ts` checks the environment in its `register()` hook with the schema from `src/lib/config-schema.ts` (`config.ts` itself is `server-only` and cannot load there). On an invalid setting it prints the `ConfigError` and exits with code 1, so `next start` and `next dev` stop at once with a clear message (AC-8) instead of failing on the first request. (Next.js on its own only logs an error thrown from `register()` and keeps serving 500s.)

**Interval dropdown** (`PollIntervalSelect`): options are 10, 30, 60 and 300 s, plus "Default (N s)" when the server's `POLL_INTERVAL_SECONDS` is not one of them. The choice is saved in `localStorage`, read inside `try/catch` after the page has loaded (so server and browser render the same first). A stored value that is not one of the options, or is below 5 s, is ignored and the server default is used.

**Simulated arrivals** (mock only, FR-16): the mock records the server start time once. Arrival *i* (*i* = 1, 2, …) has id `mock-new-<i>`, content from a small rotating template pool, and `receivedDateTime` = start + *i* × N seconds. Only arrivals whose time has passed are returned. No state is stored, so every request (and every new `MockMailProvider` instance) sees the same arrivals, `getMessage('mock-new-3')` works, and results are repeatable.

**Since cursor**: the client sends the `receivedAt` of the newest message it holds. The API treats it as inclusive (`receivedDateTime ge since`), and the client drops ids it already has, so two messages with the same timestamp are never lost. Using the message's own time, not the browser clock, avoids errors from clock differences. `since` must be ISO 8601 UTC with a `Z` suffix (the format the API returns), and dates are compared as times, not as strings.

**Polling errors**: when a poll fails, the list stays visible and a small notice above it shows the API's error message (the section 7 UI messages, e.g. "Too many requests, try again shortly"). The notice clears after the next successful poll.

**Highlight and "Last checked"**: new rows are highlighted for 10 s; a new arrival restarts the 10 s, and the "N new" badge counts the rows still highlighted. "Last checked 12 s ago" refreshes every 5 s.

**Polling hook (sketch)**

```tsx
// src/hooks/useEmailPolling.ts
'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { EmailSummary } from '@/lib/mail/types';

const MAX_LIST = 200;
const HIGHLIGHT_MS = 10_000;
const newestFirst = (a: EmailSummary, b: EmailSummary) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt);

export function useEmailPolling(initial: EmailSummary[], intervalSeconds: number, maxBackoffSeconds = 300) {
  const [emails, setEmails] = useState(initial);
  const [newIds, setNewIds] = useState<Set<string>>(new Set());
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
      throw Object.assign(new Error(body?.error?.message ?? 'Mailbox service unavailable'), { retryAfter });
    }
    const { items } = (await res.json()) as { items: EmailSummary[] };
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

    async function tick() {
      if (document.hidden || running) return; // resumed by visibilitychange
      running = true;
      try {
        await poll(ctrl.signal);
        failures = 0;
        schedule(intervalSeconds * 1000);
      } catch (err) {
        if (ctrl.signal.aborted) return;
        failures += 1;
        const retryAfterMs = ((err as { retryAfter?: number }).retryAfter ?? 0) * 1000;
        // Doubles on each failure: 2x, 4x, 8x... the interval, capped at maxBackoffSeconds.
        const backoffMs = Math.min(intervalSeconds * 1000 * 2 ** failures, maxBackoffSeconds * 1000);
        setError((err as Error).message);
        schedule(Math.max(backoffMs, retryAfterMs));
      } finally {
        running = false;
      }
    }

    const onVisible = () => { if (!document.hidden) schedule(0); };
    kick.current = () => schedule(0);
    document.addEventListener('visibilitychange', onVisible);
    schedule(intervalSeconds * 1000);

    return () => {
      ctrl.abort();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [intervalSeconds, maxBackoffSeconds, poll]);

  // The highlight timer must survive interval changes (which restart the effect above): clear it only on unmount.
  useEffect(() => () => clearTimeout(highlightTimer.current), []);

  return { emails, newIds, lastChecked, error, refreshNow: () => kick.current() };
}
```

`setTimeout` is chained after each response instead of `setInterval`, so a slow request can never overlap the next one. Changing the interval restarts the effect with the new value.

**Dashboard wiring**

The `/inbox` page keeps its current shape: the heading renders at once and `InboxContent` streams in behind the `<Suspense>` skeleton. `InboxContent` loads the first page of mail on the server and hands it to the client dashboard.

```tsx
// src/app/inbox/InboxContent.tsx (async Server Component inside the page's <Suspense>)
export async function InboxContent() {
  let initialEmails: EmailSummary[];
  try {
    initialEmails = await getMailProvider().listMessages({ top: 25 });
  } catch (err) {
    const mailError = toMailError(err);
    logMailError(mailError);
    return <ErrorBanner message={mailError.message} />; // no polling until Retry succeeds
  }
  return (
    <InboxDashboard
      initialEmails={initialEmails}
      defaultIntervalSeconds={config.POLL_INTERVAL_SECONDS}
      maxBackoffSeconds={config.POLL_MAX_BACKOFF_SECONDS}
    />
  );
}
```

If the first load fails, the error banner with Retry is shown as before and polling does not start; Retry re-renders the page, and polling starts once the first load succeeds.

`InboxDashboard` is a `'use client'` component. It holds the chosen interval, calls `useEmailPolling`, and renders `EmailList` (with highlighted rows), `PollIntervalSelect`, the "N new" badge, "Last checked 12 s ago", "Refresh now" and the polling error notice.

**E2E setup**: `npm run test:e2e` runs `next build` once, then Playwright starts two servers from that build: port 3100 with `MOCK_NEW_MAIL_EVERY_SECONDS=0` for AC-1 to AC-5, and port 3101 with `MOCK_NEW_MAIL_EVERY_SECONDS=3` and `POLL_INTERVAL_SECONDS=5` for AC-7.

**Scaling note**: each open dashboard polls on its own. That is fine for one mailbox and a few users. For many users or mailboxes, move polling to the server (one poll per mailbox, results cached and pushed to browsers), and use Graph change notifications or delta queries.

## Changes to merge into the system spec

Apply these when the change ships, then set this file's status to **Merged** and bump the system spec to 0.2.

| System spec section | Change |
| --- | --- |
| 1. Overview | "read-only mailbox viewer in Next.js and TypeScript" becomes "read-only mailbox dashboard in Next.js, React and TypeScript. It polls the mailbox at an interval set in seconds and shows new mail without a page reload." First in-scope bullet: "A dashboard listing emails ... refreshed by polling at a configurable interval in seconds". |
| 2. Requirements | Add US-5 to US-7, FR-10 to FR-16, AC-7 to AC-11 from this file. |
| 4. Domain model | `ListOptions` becomes `{ top?: number; since?: string }` (`since` = ISO 8601 UTC, inclusive). |
| 5. Architecture | Tech choices: Framework = "Next.js 15 (App Router, Route Handlers); React 19 client components for the polling dashboard". Folder structure: add `src/instrumentation.ts`, `src/hooks/useEmailPolling.ts`, `src/components/InboxDashboard.tsx`, `src/components/PollIntervalSelect.tsx`. Diagram: browser box becomes "React UI, polls every N s". Mock provider: `listMessages({ top = 25, since })` includes simulated arrivals and keeps messages received at or after `since` (compared as times). |
| 6. API and UI | `GET /api/emails` accepts `since` (ISO 8601 UTC, optional, inclusive); Zod adds `since: z.iso.datetime().optional()`; 400 message "Invalid top or since". `/inbox` row: React dashboard that polls for new mail; states add "N new" badge, highlighted rows for 10 s, "Last checked", interval dropdown, "Refresh now", polling error notice. |
| New section: Email polling | Insert the Design section above (diagram, settings, startup validation, interval dropdown, simulated arrivals, since cursor, polling errors, highlight, hook, wiring, e2e setup, scaling note) after section 6. Renumber later sections and update code comments that cite section numbers. |
| 7. Errors, config, testing | Point to the polling settings. Add polling tests: `useEmailPolling` with Vitest fake timers and mocked `fetch` (interval, no overlap, hidden tab pause, backoff, `Retry-After`, dedupe, highlight timeout); Playwright test on the second server (`MOCK_NEW_MAIL_EVERY_SECONDS=3`, 5 s interval) waiting for a new row. All other tests run with `MOCK_NEW_MAIL_EVERY_SECONDS=0`. |
| 8. Tasks / real Graph | Add T11 to T14 below. Graph step 3: for polling, send `since` as `$filter=receivedDateTime ge {since}`, or switch to the delta query (`/me/mailFolders/inbox/messages/delta`). |
| Change log | Add row: 0.2, date, "Email polling", `changes/001-email-polling.md`. |

## Tasks

- [x] T11: Polling settings in `config.ts` with startup validation (`instrumentation.ts`); `since` in the API, schema and mock provider; simulated arrivals (`MOCK_NEW_MAIL_EVERY_SECONDS`) — FR-10, FR-16, AC-8
- [x] T12: `useEmailPolling` hook with pause, backoff, de-duplication and highlight timeout, plus fake-timer tests — FR-12 to FR-14, AC-9 to AC-11
- [x] T13: `InboxDashboard` client component with interval dropdown, "N new" badge, "Last checked", "Refresh now" and polling error notice — US-5 to US-7, FR-11, FR-15
- [x] T14: Second Playwright server and e2e test for new mail appearing through polling — AC-7
- [x] T15: Merge this change into `system-spec.md` (table above) and update `specs/README.md`

## Revisions

| Date | Change | Why |
| --- | --- | --- |
| 2026-12-07 | FR-16 and "Simulated arrivals": arrivals calculated from server start (ids `mock-new-<i>`); tests run with `MOCK_NEW_MAIL_EVERY_SECONDS=0` except AC-7 | The mock is created per request and kept no state; growing mail broke AC-1 and existing tests; `getMessage` on an arrival was unspecified |
| 2026-12-07 | "Dashboard wiring": fetch in `InboxContent` inside the existing `<Suspense>`; first-load failure shows the banner and polling waits for Retry | The page changed in T9 (skeleton scoped to `/inbox` so `/inbox/[id]` can return 404) |
| 2026-12-07 | FR-11 and "Interval dropdown": "Default (N s)" option; invalid stored values ignored | A server default such as 45 s had no matching option |
| 2026-12-07 | "Startup validation" via `src/instrumentation.ts` | AC-8 says validation fails when the app starts; config was only checked on the first request |
| 2026-12-07 | AC-7: 5 s interval, arrivals every 3 s, "N new" (N ≥ 1); "E2E setup" with two servers from one build | AC-7 said 10 s while the testing plan said 5 s; with arrivals every 3 s a poll can bring more than one message |
| 2026-12-07 | "Polling errors": notice shows the API's section 7 message | "Could not check for new mail" was not one of the section 7 messages |
| 2026-12-07 | FR-14 cites `POLL_MAX_BACKOFF_SECONDS` (default 5 min) | FR-14 said a fixed 5 minutes while the setting is configurable |
| 2026-12-07 | Sketch fixes: Zod 4 `z.iso.datetime()`; `since` and sorting compare times, not strings; highlight clears after 10 s; "Last checked" refreshes every 5 s | Bugs or gaps in the original sketches |
| 2026-12-07 | Hook sketch: the highlight timer is cleared only on unmount, not in the polling effect's cleanup | Changing the interval restarted the effect and cancelled the 10 s highlight timer, so new rows stayed highlighted for good (FR-12). Found by the T14 e2e test; fixed in code (`ce6a54c`) |
| 2026-12-07 | "Startup validation" describes what was built: `instrumentation.ts` uses `config-schema.ts` and exits with code 1 | `config.ts` is `server-only` and cannot load in `instrumentation.ts`; Next.js alone does not stop the server on a `register()` error |
