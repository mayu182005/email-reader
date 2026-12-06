# System Spec: Mailbox Email Reader (Microsoft Graph, mocked)

| | |
| --- | --- |
| **Version** | 0.2 |
| **Status** | Approved, being built |
| **Last updated** | 2026-12-07 |
| **Pending changes** | None |

> This file is the source of truth for how the system behaves **today**.
> Change it before changing the code. New features and significant fixes start as a change spec in
> `specs/changes/`; when that change ships, fold it into this file and bump the version.

---

## 1. Overview

We will build a read-only mailbox dashboard in Next.js, React and TypeScript. It polls the mailbox at an interval set in seconds and shows new mail without a page reload. It shows each email's **from address**, **subject** and **body**. For now, the data comes from a mock of the Microsoft Graph `GET /me/messages` endpoint. The mock uses the same response shape as the real Graph API, so switching to real Graph later should only mean writing a new provider and changing one setting.

**In scope**

- A dashboard listing emails from one mocked mailbox (Inbox), refreshed by polling at a configurable interval in seconds
- Fields read: from address (with display name), subject, body (HTML or text), received date
- A detail view for one email
- A mock layer that returns Graph-shaped JSON from fixture files
- A typed provider interface so the mock and real Graph are interchangeable

**Out of scope (this phase)**

- Real Azure AD / Entra ID authentication and real Graph calls
- Sending, replying, deleting, moving or flagging mail
- Attachments, folders other than Inbox, search, webhooks / change notifications
- Multi-user or multi-tenant support

## 2. Requirements

**User stories**

- US-1: As a user, I can see a list of emails in my mailbox so that I know what has arrived.
- US-2: As a user, I can see each email's sender, subject and received time in the list.
- US-3: As a user, I can open an email and read its full body.
- US-4: As a developer, I can run the app with no Microsoft account, using mocked Graph data.
- US-5: As a user, I see new emails appear on the dashboard by themselves, without reloading the page.
- US-6: As an admin or developer, I can set how often the mailbox is checked, in seconds.
- US-7: As a user, I can see when the mailbox was last checked and trigger a check myself.

**Functional requirements**

| ID | Requirement |
| --- | --- |
| FR-1 | The system fetches messages through a `MailProvider` interface, never by calling Graph directly from UI code. |
| FR-2 | The mock provider returns data in the exact Graph `message` JSON shape (`from.emailAddress.address`, `subject`, `body.content`, `body.contentType`). |
| FR-3 | A mapper converts Graph messages into a flat `Email` domain object: `id`, `fromAddress`, `fromName`, `subject`, `body`, `bodyType`, `receivedAt`. |
| FR-4 | `GET /api/emails` returns a list of email summaries (no body), newest first. |
| FR-5 | `GET /api/emails/[id]` returns one email with its body; an unknown id returns 404. |
| FR-6 | HTML bodies are sanitized before rendering; text bodies render as plain text with line breaks kept. |
| FR-7 | A missing subject shows as "(no subject)"; a missing sender name falls back to the address. |
| FR-8 | The provider is chosen by the `MAIL_PROVIDER` env variable (`mock` now, `graph` later). |
| FR-9 | The list supports `top` (page size, default 25, max 50) like Graph's `$top`. |
| FR-10 | The dashboard polls `GET /api/emails?since=<newest receivedAt>` every `POLL_INTERVAL_SECONDS` (default 30, allowed 5–3600). |
| FR-11 | The user can override the interval on the dashboard: 10, 30, 60 or 300 s, plus the server default as "Default (N s)" when `POLL_INTERVAL_SECONDS` is not one of those. The choice is kept in the browser; a stored value that is not one of the options, or is below 5 s, is ignored. |
| FR-12 | New messages are merged into the list without duplicates (by `id`), sorted newest first, and highlighted for 10 s with an "N new" badge. |
| FR-13 | Polls never overlap. Polling pauses while the browser tab is hidden and runs at once when it becomes visible again. |
| FR-14 | After a failed poll, the wait doubles on each failure up to `POLL_MAX_BACKOFF_SECONDS` (default 5 minutes), honouring `Retry-After` on 429. The wait resets after the next successful poll. |
| FR-15 | The dashboard shows "Last checked" time and a "Refresh now" button. |
| FR-16 | The mock provider can simulate new mail arriving every `MOCK_NEW_MAIL_EVERY_SECONDS` (0 = off). Arrivals are calculated from the server start time, so every request sees the same arrivals and `getMessage` can open them. |

**Non-functional requirements**

- NFR-1: TypeScript `strict` mode; no `any` in domain or provider code.
- NFR-2: Inputs and responses validated at runtime with Zod.
- NFR-3: List API responds in under 200 ms with the mock provider.
- NFR-4: Mock data is deterministic (fixture files), so tests are repeatable.
- NFR-5: Graph access stays server-side only; no tokens or Graph URLs in client bundles.

**Acceptance criteria**

- [x] AC-1: Given the mock mailbox has 6 messages, when I open `/inbox`, then I see 6 rows sorted by received date, newest first.
- [x] AC-2: Each row shows sender name (or address), subject and received time.
- [x] AC-3: When I click a row, then `/inbox/[id]` shows from address, subject and the full body.
- [x] AC-4: An email whose HTML body contains a `<script>` tag renders without running the script.
- [x] AC-5: Visiting `/inbox/unknown-id` shows a "Message not found" page.
- [x] AC-6: `npm test` passes with no network access.
- [x] AC-7: Given the interval is 5 s and the mock delivers a new message every 3 s, when the next poll runs, then the new message appears at the top of the list with an "N new" badge (N ≥ 1) and no page reload.
- [x] AC-8: Given `POLL_INTERVAL_SECONDS=2`, when the app starts, then config validation fails with a clear message.
- [x] AC-9: When the tab is hidden for 2 minutes, then no requests are sent; when it is shown again, one request is sent at once.
- [x] AC-10: When the API returns 429 with `Retry-After: 60`, then the next poll happens no sooner than 60 s later.
- [x] AC-11: Polling the same mailbox twice in a row with no new mail adds no rows.

## 3. Graph API contract (mocked)

The mock copies two Microsoft Graph v1.0 endpoints. Their request and response shapes stay as close to Graph as possible, so the real provider can reuse the same types.

| Purpose | Real Graph request | Mock equivalent |
| --- | --- | --- |
| List messages | `GET https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages?$select=id,subject,from,receivedDateTime,bodyPreview&$top=25&$orderby=receivedDateTime desc` | `MockMailProvider.listMessages({ top })` reads `mocks/graph/messages.json` |
| Get one message | `GET https://graph.microsoft.com/v1.0/me/messages/{id}?$select=id,subject,from,body,receivedDateTime` | `MockMailProvider.getMessage(id)` finds by id in the same fixture |

**Sample mock response (list)**: one fixture file holds a Graph collection:

```json
{
  "@odata.context": "https://graph.microsoft.com/v1.0/$metadata#users('me')/mailFolders('inbox')/messages",
  "value": [
    {
      "id": "AAMkAGI2TG93AAA=",
      "receivedDateTime": "2026-12-01T09:15:00Z",
      "subject": "Invoice #4821 for November",
      "bodyPreview": "Hi, please find the invoice for November attached...",
      "from": {
        "emailAddress": { "name": "Priya Sharma", "address": "priya.sharma@contoso.com" }
      },
      "body": {
        "contentType": "html",
        "content": "<p>Hi,</p><p>Please find the invoice for November attached.</p>"
      }
    }
  ],
  "@odata.nextLink": null
}
```

**Fields we read**

| Graph field | Type | Used as |
| --- | --- | --- |
| `id` | string | `Email.id` |
| `from.emailAddress.address` | string | `Email.fromAddress` |
| `from.emailAddress.name` | string, optional | `Email.fromName` |
| `subject` | string or null | `Email.subject` |
| `body.content` | string | `Email.body` |
| `body.contentType` | `"html"` or `"text"` | `Email.bodyType` |
| `receivedDateTime` | ISO 8601 string | `Email.receivedAt` |
| `bodyPreview` | string | `EmailSummary.preview` (list only) |

The mock can also simulate failures for testing: `MOCK_GRAPH_FAILURE=throttle` returns a Graph-style 429 error, and `=unauthorized` returns 401. Both use Graph's `{ "error": { "code", "message" } }` shape.

## 4. Domain model

The app uses two layers of types. Graph DTOs mirror the API exactly. The domain types are flat and are what the UI uses. Only the mapper knows about both.

```typescript
// src/lib/mail/graph-types.ts — mirrors Microsoft Graph (subset)
export interface GraphEmailAddress { name?: string; address: string }
export interface GraphRecipient { emailAddress: GraphEmailAddress }
export interface GraphItemBody { contentType: 'html' | 'text'; content: string }

export interface GraphMessage {
  id: string;
  subject: string | null;
  from?: GraphRecipient;
  body?: GraphItemBody;
  bodyPreview?: string;
  receivedDateTime: string; // ISO 8601
}

export interface GraphCollection<T> {
  value: T[];
  '@odata.nextLink'?: string | null;
}

// src/lib/mail/types.ts — domain model used by API routes and UI
export interface EmailSummary {
  id: string;
  fromAddress: string;
  fromName: string;      // falls back to fromAddress
  subject: string;       // falls back to "(no subject)"
  preview: string;
  receivedAt: string;    // ISO 8601
}

export interface Email extends Omit<EmailSummary, 'preview'> {
  body: string;
  bodyType: 'html' | 'text';
}

export interface ListOptions {
  top?: number;
  since?: string;        // ISO 8601 UTC, inclusive (section 7)
}

export interface MailProvider {
  listMessages(opts?: ListOptions): Promise<EmailSummary[]>;
  getMessage(id: string): Promise<Email | null>;
}
```

**Mapper rules** (`src/lib/mail/mapper.ts`)

- `fromAddress` = `from.emailAddress.address`, or `"unknown@unknown"` when `from` is missing.
- `fromName` = `from.emailAddress.name` if non-empty, else `fromAddress`.
- `subject` = trimmed `subject`, or `"(no subject)"` when null or empty.
- `body` / `bodyType` come straight from `body`; a missing body becomes `""` with type `text`.
- Each Graph message is checked with a Zod schema before mapping; an invalid record is logged and skipped, not thrown.

## 5. Architecture and plan

The app is a single Next.js 15 project (App Router) on Node.js 20+, written in TypeScript. Server Components and Route Handlers run on Node and call the `MailProvider`. Client code never touches Graph or the mock directly. A small factory reads `MAIL_PROVIDER` and returns either the mock or, later, the real Graph provider.

```mermaid
flowchart LR
  B["Browser<br/>React UI, polls every N s"] --> APP
  subgraph APP["Next.js app (Node.js)"]
    SC["Server Components<br/>/inbox, /inbox/[id]"]
    RH["Route Handlers<br/>GET /api/emails[/id]"]
  end
  SC --> MP["MailProvider<br/>factory picks by MAIL_PROVIDER<br/>mapper to Email type"]
  RH --> MP
  MP -->|now| MOCK["MockMailProvider<br/>messages.json fixture"]
  MP -.->|later| GRAPH["GraphMailProvider<br/>real Graph API"]
```

Pages and API routes both go through `MailProvider`; swapping the mock for Graph touches only the right-hand side.

**Tech choices**

| Concern | Choice |
| --- | --- |
| Runtime | Node.js 20 LTS |
| Framework | Next.js 15 (App Router, Route Handlers); React 19 client components for the polling dashboard |
| Language | TypeScript 5, `strict: true` |
| Validation | Zod |
| HTML sanitizing | `isomorphic-dompurify` (server side) |
| Styling | Tailwind CSS |
| Tests | Vitest (unit), Playwright (e2e) |
| Future Graph client | `@microsoft/microsoft-graph-client` + `@azure/msal-node` |

**Folder structure**

```text
email-reader/
├─ specs/                            # this spec and change specs
├─ mocks/graph/
│  ├─ messages.json                  # Graph-shaped fixture data
│  └─ new-mail-templates.json        # templates for simulated arrivals (section 7)
├─ src/
│  ├─ instrumentation.ts             # validates config at server start (AC-8)
│  ├─ app/
│  │  ├─ page.tsx                    # home: link to /inbox
│  │  ├─ api/emails/route.ts         # GET /api/emails
│  │  ├─ api/emails/[id]/route.ts    # GET /api/emails/:id
│  │  ├─ inbox/page.tsx              # list view: heading + <Suspense> skeleton
│  │  ├─ inbox/InboxContent.tsx      # loads the first page; dashboard or error banner
│  │  ├─ inbox/[id]/page.tsx         # detail view
│  │  └─ inbox/[id]/not-found.tsx
│  ├─ components/
│  │  ├─ InboxDashboard.tsx          # client: polling dashboard (section 7)
│  │  ├─ PollIntervalSelect.tsx      # client: interval dropdown
│  │  ├─ EmailList.tsx
│  │  ├─ EmailListItem.tsx
│  │  ├─ EmailBody.tsx               # renders sanitized HTML or text
│  │  ├─ ErrorBanner.tsx             # client: error message with Retry
│  │  ├─ InboxSkeleton.tsx           # loading skeleton
│  │  └─ RelativeTime.tsx            # client: "2h ago"
│  ├─ hooks/
│  │  └─ useEmailPolling.ts          # client: polling, merge, backoff (section 7)
│  └─ lib/
│     ├─ config.ts                   # server-only config (env parsed with Zod)
│     ├─ config-schema.ts            # the Zod schema, shared with instrumentation.ts
│     ├─ sanitize.ts                 # server-only DOMPurify for HTML bodies
│     ├─ time.ts                     # date formatting
│     └─ mail/
│        ├─ types.ts
│        ├─ graph-types.ts
│        ├─ schemas.ts               # Zod schemas for Graph DTOs
│        ├─ mapper.ts
│        ├─ errors.ts
│        ├─ provider-factory.ts
│        └─ providers/
│           ├─ mock-provider.ts
│           └─ graph-provider.ts     # stub now, real later
└─ tests/ (unit + e2e)
```

**Provider factory**

```typescript
// src/lib/mail/provider-factory.ts
import 'server-only';
import { config } from '@/lib/config';
import { MockMailProvider } from './providers/mock-provider';
import type { MailProvider } from './types';

export function getMailProvider(): MailProvider {
  switch (config.MAIL_PROVIDER) {
    case 'mock':
      return new MockMailProvider();
    case 'graph':
      throw new Error('Graph provider not implemented yet');
  }
}
```

**Mock provider (sketch)**

```typescript
// src/lib/mail/providers/mock-provider.ts (simplified)
export class MockMailProvider implements MailProvider {
  async listMessages({ top = 25, since }: ListOptions = {}) {
    // Fixture messages plus simulated arrivals (section 7); only the newest `top` arrivals can make the cut.
    const messages = [...(await this.load()), ...this.recentArrivals(Math.min(top, 50))];
    return messages
      .filter((m) => since === undefined || Date.parse(m.receivedDateTime) >= Date.parse(since)) // inclusive
      .sort(newestFirst) // by time, not string; ties by id
      .slice(0, Math.min(top, 50))
      .map(toSummary);
  }

  async getMessage(id: string) {
    const m = (await this.load()).find((x) => x.id === id) ?? this.arrivalById(id);
    return m ? toEmail(m) : null;
  }

  // load(): waits MOCK_GRAPH_LATENCY_MS, throws a Graph-style error for MOCK_GRAPH_FAILURE, checks the
  // fixture's collection envelope with Zod (ZodError -> INVALID_DATA), and lets the mapper skip bad records.
}
```

## 6. Internal API and UI

The app exposes two JSON endpoints and two pages. The pages are Server Components and call the provider directly; the `/inbox` dashboard then polls `GET /api/emails` from the browser (section 7). The API routes also serve future consumers.

**API endpoints**

| Method & path | Query / params | 200 response | Errors |
| --- | --- | --- | --- |
| `GET /api/emails` | `top` (1–50, default 25); `since` (ISO 8601 UTC, optional, inclusive) | `{ "items": EmailSummary[] }` | 400 invalid `top` or `since`; 502 upstream error; 429 throttled |
| `GET /api/emails/[id]` | `id` (non-empty string) | `{ "item": Email }` | 404 not found; 502 upstream error |

Error body (all endpoints): `{ "error": { "code": "NOT_FOUND", "message": "Message not found" } }`

```typescript
// src/app/api/emails/route.ts
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getMailProvider } from '@/lib/mail/provider-factory';
import { toErrorResponse } from '@/lib/mail/errors';

const query = z.object({
  top: z.coerce.number().int().min(1).max(50).default(25),
  since: z.iso.datetime().optional(),
});

export async function GET(req: Request) {
  const parsed = query.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'Invalid top or since' } }, { status: 400 });
  }
  try {
    const items = await getMailProvider().listMessages(parsed.data);
    return NextResponse.json({ items });
  } catch (err) {
    return toErrorResponse(err);
  }
}
```

**Pages**

| Route | Shows | States |
| --- | --- | --- |
| `/inbox` | React dashboard that polls for new mail (section 7). Table of emails: sender name (address on hover), subject, preview, received time (relative, e.g. "2h ago"); "N new" badge, "Last checked", interval dropdown, "Refresh now" | Loading skeleton, empty ("Your inbox is empty"), error banner with Retry (first load; no polling until it succeeds), highlighted new rows for 10 s, polling error notice |
| `/inbox/[id]` | Header with from name and `<address>`, subject, full date; body below | Not-found page, error banner |

**Body rendering** (`EmailBody.tsx`)

- `bodyType = html`: sanitize on the server with DOMPurify (strip `script`, `iframe`, event handlers, `javascript:` URLs), then render in a sandboxed container. Open links with `target="_blank" rel="noopener noreferrer"`.
- `bodyType = text`: render inside `<pre className="whitespace-pre-wrap">` so line breaks stay.

## 7. Email polling

New mail appears on the `/inbox` dashboard without a reload (US-5 to US-7, FR-10 to FR-16). The browser polls `GET /api/emails?since=<newest receivedAt>` every `POLL_INTERVAL_SECONDS` and merges any new mail into the list. Each poll asks only for mail at or after the newest message already shown, so a quiet mailbox returns just that one message, which the client already has.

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

**Settings** (validated with the rest of the configuration, section 8)

| Variable | Values | Default | Notes |
| --- | --- | --- | --- |
| `POLL_INTERVAL_SECONDS` | integer, 5–3600 | `30` | Read on the server and passed to the dashboard as a prop; no `NEXT_PUBLIC_` variable needed |
| `POLL_MAX_BACKOFF_SECONDS` | integer, 60–3600 | `300` | Upper limit for the wait after repeated failures |
| `MOCK_NEW_MAIL_EVERY_SECONDS` | integer, 0 = off | `20` | Mock only. See "Simulated arrivals" below. Automated tests set `0`, except the AC-7 e2e test |

**Startup validation**: `src/instrumentation.ts` checks the environment in its `register()` hook with the schema from `src/lib/config-schema.ts` (`config.ts` itself is `server-only` and cannot load there). On an invalid setting it prints the `ConfigError` and exits with code 1, so `next start` and `next dev` stop at once with a clear message (AC-8) instead of failing on the first request. (Next.js on its own only logs an error thrown from `register()` and keeps serving 500s.)

**Interval dropdown** (`PollIntervalSelect`): options are 10, 30, 60 and 300 s, plus "Default (N s)" when the server's `POLL_INTERVAL_SECONDS` is not one of them. The choice is saved in `localStorage`, read inside `try/catch` after the page has loaded (so server and browser render the same first). A stored value that is not one of the options, or is below 5 s, is ignored and the server default is used.

**Simulated arrivals** (mock only, FR-16): the mock records the server start time once, process-wide (on `globalThis`, because Next.js bundles route handlers and pages separately). Arrival *i* (*i* = 1, 2, …) has id `mock-new-<i>`, content from a small rotating template pool (`mocks/graph/new-mail-templates.json`), and `receivedDateTime` = start + *i* × N seconds. Only arrivals whose time has passed are returned. No state is stored, so every request (and every new `MockMailProvider` instance) sees the same arrivals, `getMessage('mock-new-3')` works, and results are repeatable.

**Since cursor**: the client sends the `receivedAt` of the newest message it holds. The API treats it as inclusive (`receivedDateTime ge since`), and the client drops ids it already has, so two messages with the same timestamp are never lost. Using the message's own time, not the browser clock, avoids errors from clock differences. `since` must be ISO 8601 UTC with a `Z` suffix (the format the API returns), and dates are compared as times, not as strings.

**Polling errors**: when a poll fails, the list stays visible and a small notice above it shows the API's error message (the section 8 UI messages, e.g. "Too many requests, try again shortly"; "Mailbox service unavailable" when there is no response at all). The notice clears after the next successful poll.

**Highlight and "Last checked"**: new rows are highlighted for 10 s; a new arrival restarts the 10 s, and the "N new" badge counts the rows still highlighted. "Last checked 12 s ago" counts from page load, then from each successful poll, and refreshes every 5 s.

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

The `/inbox` page renders its heading at once, and `InboxContent` streams in behind a `<Suspense>` skeleton. (The skeleton is a `<Suspense>` fallback in the page, not `loading.tsx`, so it does not also wrap `/inbox/[id]`; streaming there would stop `notFound()` from returning HTTP 404.) `InboxContent` loads the first page of mail on the server and hands it to the client dashboard.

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

If the first load fails, the error banner with Retry is shown and polling does not start; Retry re-renders the page, and polling starts once the first load succeeds.

`InboxDashboard` is a `'use client'` component. It holds the chosen interval, calls `useEmailPolling`, and renders `EmailList` (with highlighted rows), `PollIntervalSelect`, the "N new" badge, "Last checked 12 s ago", "Refresh now" and the polling error notice.

**E2E setup**: `npm run test:e2e` runs `next build` once, then Playwright starts two servers from that build: port 3100 with `MOCK_NEW_MAIL_EVERY_SECONDS=0` for AC-1 to AC-5, and port 3101 with `MOCK_NEW_MAIL_EVERY_SECONDS=3` and `POLL_INTERVAL_SECONDS=5` for AC-7.

**Scaling note**: each open dashboard polls on its own. That is fine for one mailbox and a few users. For many users or mailboxes, move polling to the server (one poll per mailbox, results cached and pushed to browsers), and use Graph change notifications or delta queries.

## 8. Errors, config and testing

Every provider error becomes a typed `MailError`. The API maps it to one HTTP status, so the UI only deals with a small set of codes.

**Error mapping**

| Source condition | `MailError.code` | HTTP status | UI message |
| --- | --- | --- | --- |
| Message id not in mailbox (Graph 404 `ErrorItemNotFound`) | `NOT_FOUND` | 404 | "Message not found" |
| Graph 401 / token invalid | `UNAUTHORIZED` | 502 | "Couldn't connect to the mailbox" |
| Graph 429 (respect `Retry-After`) | `THROTTLED` | 429 | "Too many requests, try again shortly" |
| Graph 5xx or network failure | `UPSTREAM_ERROR` | 502 | "Mailbox service unavailable" |
| Fixture or response fails Zod validation | `INVALID_DATA` | 502 | "Mailbox service unavailable" |

**Configuration** (validated in `src/lib/config.ts`, and at server start by `src/instrumentation.ts`, section 7)

| Variable | Values | Default | Phase |
| --- | --- | --- | --- |
| `MAIL_PROVIDER` | `mock` \| `graph` | `mock` | Now |
| `MOCK_GRAPH_FAILURE` | `none` \| `throttle` \| `unauthorized` \| `server` | `none` | Now (dev/test only) |
| `MOCK_GRAPH_LATENCY_MS` | integer | `0` | Now |
| `POLL_INTERVAL_SECONDS` | integer, 5–3600 | `30` | Now (section 7) |
| `POLL_MAX_BACKOFF_SECONDS` | integer, 60–3600 | `300` | Now (section 7) |
| `MOCK_NEW_MAIL_EVERY_SECONDS` | integer, 0 = off | `20` | Now (dev/test only, section 7) |
| `AZURE_TENANT_ID` | GUID | — | Later |
| `AZURE_CLIENT_ID` | GUID | — | Later |
| `AZURE_CLIENT_SECRET` | secret | — | Later |
| `GRAPH_MAILBOX_USER` | UPN or user id | — | Later (app-only auth) |

**Testing strategy**

- **Unit (Vitest):** mapper rules (missing `from`, null subject, text vs HTML body); Zod schemas reject bad fixtures; mock provider sorting and `top` limit; sanitizer strips `<script>` and `onerror`.
- **Polling (Vitest):** `useEmailPolling` with fake timers and mocked `fetch` (interval, no overlap, hidden tab pause, backoff, `Retry-After`, dedupe, highlight timeout); mock `since` filter and simulated arrivals; config limits and startup validation.
- **Route handlers:** call `GET` directly with a `Request`; check the 200, 400, 404, 429 and 502 paths using `MOCK_GRAPH_FAILURE`.
- **Contract test:** one test checks every fixture record (and every new-mail template) against the Graph DTO schema. The same test will later run against a recorded real Graph response.
- **E2E (Playwright):** open `/inbox`, check the row count and order, click into a message, check the from address, subject and body. On the second server (`MOCK_NEW_MAIL_EVERY_SECONDS=3`, 5 s interval), wait for a new row to appear through polling (AC-7).
- **Fixtures:** at least 6 messages: HTML body, text body, null subject, sender without a name, body with `<script>`, long body.
- All tests except the AC-7 e2e test run with `MOCK_NEW_MAIL_EVERY_SECONDS=0`.

Name tests after the requirement they cover, e.g. `it('FR-7: shows (no subject) when subject is null', ...)`.

## 9. Tasks and path to real Graph

The work splits into small tasks. Each one can be reviewed and tested on its own, and each maps to the requirements above. T1–T10 built the first version; T11–T15 came from [change 001](changes/001-email-polling.md).

- [x] T1: Scaffold Next.js 15 + TypeScript strict + Tailwind + Vitest + Playwright
- [x] T2: `config.ts` with Zod env parsing (`MAIL_PROVIDER`, mock flags) — FR-8
- [x] T3: Graph DTO types and Zod schemas; write the 6 fixture messages — FR-2
- [x] T4: Domain types, `MailProvider` interface and mapper with unit tests — FR-1, FR-3, FR-7
- [x] T5: `MockMailProvider` with sorting, `top`, latency and failure simulation — FR-2, FR-9
- [x] T6: `MailError` and `toErrorResponse` mapping — section 8
- [x] T7: `GET /api/emails` and `GET /api/emails/[id]` with route tests — FR-4, FR-5
- [x] T8: `/inbox` list page with loading, empty and error states — US-1, US-2
- [x] T9: `/inbox/[id]` detail page with sanitized `EmailBody` and not-found page — US-3, FR-6
- [x] T10: Playwright e2e covering the acceptance criteria
- [x] T11: Polling settings in `config.ts` with startup validation (`instrumentation.ts`); `since` in the API, schema and mock provider; simulated arrivals (`MOCK_NEW_MAIL_EVERY_SECONDS`) — FR-10, FR-16, AC-8
- [x] T12: `useEmailPolling` hook with pause, backoff, de-duplication and highlight timeout, plus fake-timer tests — FR-12 to FR-14, AC-9 to AC-11
- [x] T13: `InboxDashboard` client component with interval dropdown, "N new" badge, "Last checked", "Refresh now" and polling error notice — US-5 to US-7, FR-11, FR-15
- [x] T14: Second Playwright server and e2e test for new mail appearing through polling — AC-7
- [x] T15: Merge change 001 into this spec and update `specs/README.md`

**Switching to real Microsoft Graph later**

1. Register an app in Microsoft Entra ID. Grant `Mail.Read`: delegated for a signed-in user, or application permission (with admin consent) for a fixed service mailbox.
2. Add `@azure/msal-node` and `@microsoft/microsoft-graph-client`. Use client credentials for app-only access, or Auth.js / MSAL for user sign-in.
3. Implement `GraphMailProvider` against the same `MailProvider` interface, using the same `$select`, `$top` and `$orderby` as section 3. For polling, send `since` as `$filter=receivedDateTime ge {since}`, or switch to the delta query (`/me/mailFolders/inbox/messages/delta`).
4. Map Graph HTTP errors to `MailError` codes; honour `Retry-After` on 429.
5. Run the contract test against a recorded real response, then set `MAIL_PROVIDER=graph`.

No UI, route or mapper code should need to change for this switch. If it does, the abstraction has leaked.

**Open questions**

- Will the real integration read the signed-in user's mailbox (delegated) or one shared mailbox (app-only)?
- Do we need paging beyond 50 messages (`@odata.nextLink`) in the first release?
- Should bodies show external images, or block them by default for privacy?

---

## Change log

| Version | Date | Change | Spec |
| --- | --- | --- | --- |
| 0.1 | 2026-12-03 | Initial mailbox reader with mocked Graph | this file |
| 0.1.1 | 2026-12-07 | Fix AC-1: 6 messages, matching the 6 fixtures section 7 requires (was 5) | this file |
| 0.2 | 2026-12-07 | Email polling: the dashboard polls for new mail at an interval set in seconds (US-5 to US-7, FR-10 to FR-16, AC-7 to AC-11). New section 7; old sections 7 and 8 are now 8 and 9 | [changes/001-email-polling.md](changes/001-email-polling.md) |
