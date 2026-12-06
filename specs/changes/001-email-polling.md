# Change 001: Email polling

| | |
| --- | --- |
| **Status** | Approved, not built |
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
| FR-11 | The user can override the interval on the dashboard (10, 30, 60 or 300 s). The choice is kept in the browser, and values below 5 s are not allowed. |
| FR-12 | New messages are merged into the list without duplicates (by `id`), sorted newest first, and highlighted for 10 s with an "N new" badge. |
| FR-13 | Polls never overlap. Polling pauses while the browser tab is hidden and runs at once when it becomes visible again. |
| FR-14 | After a failed poll, the wait doubles on each failure up to 5 minutes, honouring `Retry-After` on 429. The wait resets after the next successful poll. |
| FR-15 | The dashboard shows "Last checked" time and a "Refresh now" button. |
| FR-16 | The mock provider can simulate new mail arriving every `MOCK_NEW_MAIL_EVERY_SECONDS`. |

**Acceptance criteria**

- [ ] AC-7: Given the interval is 10 s and the mock delivers a new message, when 10 s pass, then the message appears at the top of the list with a "1 new" badge and no page reload.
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
  OK -- no --> BO["Back off<br/>2x wait, max 5 min<br/>honours Retry-After"]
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
| `MOCK_NEW_MAIL_EVERY_SECONDS` | integer, 0 = off | `20` | Mock only: a new message from a template pool "arrives" every N s with `receivedDateTime` = now |

The user can override the interval from a dropdown on the dashboard (10, 30, 60 or 300 s). The choice is saved in `localStorage` (read inside `try/catch`) and cannot go below 5 s.

**Since cursor**: the client sends the `receivedAt` of the newest message it holds. The API treats it as inclusive (`receivedDateTime ge since`), and the client drops ids it already has, so two messages with the same timestamp are never lost. Using the message's own time, not the browser clock, avoids errors from clock differences.

**Polling hook (sketch)**

```tsx
// src/hooks/useEmailPolling.ts
'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { EmailSummary } from '@/lib/mail/types';

const MAX_LIST = 200;

export function useEmailPolling(initial: EmailSummary[], intervalSeconds: number, maxBackoffSeconds = 300) {
  const [emails, setEmails] = useState(initial);
  const [newIds, setNewIds] = useState<Set<string>>(new Set());
  const [lastChecked, setLastChecked] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);
  const emailsRef = useRef(initial);
  const kick = useRef<() => void>(() => {});

  const poll = useCallback(async (signal: AbortSignal) => {
    const since = emailsRef.current[0]?.receivedAt;
    const qs = new URLSearchParams({ top: '50', ...(since ? { since } : {}) });
    const res = await fetch(`/api/emails?${qs}`, { signal, cache: 'no-store' });
    if (!res.ok) {
      const retryAfter = Number(res.headers.get('Retry-After')) || 0;
      throw Object.assign(new Error(`HTTP ${res.status}`), { retryAfter });
    }
    const { items } = (await res.json()) as { items: EmailSummary[] };
    const known = new Set(emailsRef.current.map((e) => e.id));
    const fresh = items.filter((e) => !known.has(e.id));
    if (fresh.length > 0) {
      const merged = [...fresh, ...emailsRef.current]
        .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
        .slice(0, MAX_LIST);
      emailsRef.current = merged;
      setEmails(merged);
      setNewIds(new Set(fresh.map((e) => e.id)));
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
        const backoffMs = Math.min(intervalSeconds * 1000 * 2 ** failures, maxBackoffSeconds * 1000);
        setError('Could not check for new mail');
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

  return { emails, newIds, lastChecked, error, refreshNow: () => kick.current() };
}
```

`setTimeout` is chained after each response instead of `setInterval`, so a slow request can never overlap the next one. Changing the interval restarts the effect with the new value.

**Dashboard wiring**

```tsx
// src/app/inbox/page.tsx (Server Component: first render, then hands over to React)
export const dynamic = 'force-dynamic';

export default async function InboxPage() {
  const initialEmails = await getMailProvider().listMessages({ top: 25 });
  return (
    <InboxDashboard
      initialEmails={initialEmails}
      defaultIntervalSeconds={config.POLL_INTERVAL_SECONDS}
      maxBackoffSeconds={config.POLL_MAX_BACKOFF_SECONDS}
    />
  );
}
```

`InboxDashboard` is a `'use client'` component. It holds the chosen interval, calls `useEmailPolling`, and renders `EmailList`, `PollIntervalSelect`, the "N new" badge, "Last checked 12 s ago" and "Refresh now".

**Scaling note**: each open dashboard polls on its own. That is fine for one mailbox and a few users. For many users or mailboxes, move polling to the server (one poll per mailbox, results cached and pushed to browsers), and use Graph change notifications or delta queries.

## Changes to merge into the system spec

Apply these when the change ships, then set this file's status to **Merged** and bump the system spec to 0.2.

| System spec section | Change |
| --- | --- |
| 1. Overview | "read-only mailbox viewer in Next.js and TypeScript" becomes "read-only mailbox dashboard in Next.js, React and TypeScript. It polls the mailbox at an interval set in seconds and shows new mail without a page reload." First in-scope bullet: "A dashboard listing emails ... refreshed by polling at a configurable interval in seconds". |
| 2. Requirements | Add US-5 to US-7, FR-10 to FR-16, AC-7 to AC-11 from this file. |
| 4. Domain model | `ListOptions` becomes `{ top?: number; since?: string }` (`since` = ISO 8601, inclusive). |
| 5. Architecture | Tech choices: Framework = "Next.js 15 (App Router, Route Handlers); React 19 client components for the polling dashboard". Folder structure: add `src/hooks/useEmailPolling.ts`, `src/components/InboxDashboard.tsx`, `src/components/PollIntervalSelect.tsx`. Diagram: browser box becomes "React UI, polls every N s". Mock provider: `listMessages({ top = 25, since })` includes simulated arrivals and filters `m.receivedDateTime >= since`. |
| 6. API and UI | `GET /api/emails` accepts `since` (ISO 8601, optional, inclusive); Zod adds `since: z.string().datetime().optional()`; 400 message "Invalid top or since". `/inbox` row: React dashboard that polls for new mail; states add "N new" badge, highlighted rows for 10 s, "Last checked", interval dropdown, "Refresh now". |
| New section: Email polling | Insert the Design section above (diagram, settings, since cursor, hook, wiring, scaling note) after section 6. Renumber later sections. |
| 7. Errors, config, testing | Point to the polling settings. Add polling tests: `useEmailPolling` with Vitest fake timers and mocked `fetch` (interval, no overlap, hidden tab pause, backoff, `Retry-After`, dedupe); Playwright test with `MOCK_NEW_MAIL_EVERY_SECONDS=3` and a 5 s interval waiting for a new row. |
| 8. Tasks / real Graph | Add T11 to T14 below. Graph step 3: for polling, send `since` as `$filter=receivedDateTime ge {since}`, or switch to the delta query (`/me/mailFolders/inbox/messages/delta`). |
| Change log | Add row: 0.2, date, "Email polling", `changes/001-email-polling.md`. |

## Tasks

- [ ] T11: Add `since` to the API, schema and mock provider, plus simulated arrivals (`MOCK_NEW_MAIL_EVERY_SECONDS`) — FR-10, FR-16
- [ ] T12: `useEmailPolling` hook with pause, backoff and de-duplication, plus fake-timer tests — FR-12 to FR-14
- [ ] T13: `InboxDashboard` client component with interval dropdown, "N new" badge, "Last checked" and "Refresh now" — US-5 to US-7, FR-11, FR-15
- [ ] T14: Playwright test for new mail appearing through polling — AC-7
- [ ] T15: Merge this change into `system-spec.md` (table above) and update `specs/README.md`
