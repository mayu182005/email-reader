# System Spec: Mailbox Email Reader (Microsoft Graph, mocked)

| | |
| --- | --- |
| **Version** | 0.1.1 |
| **Status** | Approved, being built |
| **Last updated** | 2026-12-07 |
| **Pending changes** | [001 Email polling](changes/001-email-polling.md) (approved, not merged) |

> This file is the source of truth for how the system behaves **today**.
> Change it before changing the code. New features and significant fixes start as a change spec in
> `specs/changes/`; when that change ships, fold it into this file and bump the version.

---

## 1. Overview

We will build a read-only mailbox viewer in Next.js and TypeScript. It shows each email's **from address**, **subject** and **body**. For now, the data comes from a mock of the Microsoft Graph `GET /me/messages` endpoint. The mock uses the same response shape as the real Graph API, so switching to real Graph later should only mean writing a new provider and changing one setting.

**In scope**

- A list of emails from one mocked mailbox (Inbox)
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

export interface ListOptions { top?: number }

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
  B["Browser<br/>user opens /inbox"] --> APP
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
| Framework | Next.js 15 (App Router, Route Handlers) |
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
│  └─ messages.json                  # Graph-shaped fixture data
├─ src/
│  ├─ app/
│  │  ├─ api/emails/route.ts         # GET /api/emails
│  │  ├─ api/emails/[id]/route.ts    # GET /api/emails/:id
│  │  ├─ inbox/page.tsx              # list view (Server Component)
│  │  ├─ inbox/[id]/page.tsx         # detail view
│  │  └─ inbox/[id]/not-found.tsx
│  ├─ components/
│  │  ├─ EmailList.tsx
│  │  ├─ EmailListItem.tsx
│  │  └─ EmailBody.tsx               # renders sanitized HTML or text
│  └─ lib/
│     ├─ config.ts                   # env parsing with Zod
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
// src/lib/mail/providers/mock-provider.ts
import fixture from '../../../../mocks/graph/messages.json';
import { graphCollectionSchema } from '../schemas';
import { toEmail, toSummary } from '../mapper';
import type { MailProvider, ListOptions } from '../types';

export class MockMailProvider implements MailProvider {
  private messages = graphCollectionSchema.parse(fixture).value;

  async listMessages({ top = 25 }: ListOptions = {}) {
    return [...this.messages]
      .sort((a, b) => b.receivedDateTime.localeCompare(a.receivedDateTime))
      .slice(0, Math.min(top, 50))
      .map(toSummary);
  }

  async getMessage(id: string) {
    const m = this.messages.find((x) => x.id === id);
    return m ? toEmail(m) : null;
  }
}
```

## 6. Internal API and UI

The app exposes two JSON endpoints and two pages. The pages are Server Components and call the provider directly. The API routes exist for client-side use and future consumers.

**API endpoints**

| Method & path | Query / params | 200 response | Errors |
| --- | --- | --- | --- |
| `GET /api/emails` | `top` (1–50, default 25) | `{ "items": EmailSummary[] }` | 400 invalid `top`; 502 upstream error; 429 throttled |
| `GET /api/emails/[id]` | `id` (non-empty string) | `{ "item": Email }` | 404 not found; 502 upstream error |

Error body (all endpoints): `{ "error": { "code": "NOT_FOUND", "message": "Message not found" } }`

```typescript
// src/app/api/emails/route.ts
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getMailProvider } from '@/lib/mail/provider-factory';
import { toErrorResponse } from '@/lib/mail/errors';

const query = z.object({ top: z.coerce.number().int().min(1).max(50).default(25) });

export async function GET(req: Request) {
  const parsed = query.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'Invalid top' } }, { status: 400 });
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
| `/inbox` | Table of emails: sender name (address on hover), subject, preview, received time (relative, e.g. "2h ago") | Loading skeleton, empty ("Your inbox is empty"), error banner with Retry |
| `/inbox/[id]` | Header with from name and `<address>`, subject, full date; body below | Not-found page, error banner |

**Body rendering** (`EmailBody.tsx`)

- `bodyType = html`: sanitize on the server with DOMPurify (strip `script`, `iframe`, event handlers, `javascript:` URLs), then render in a sandboxed container. Open links with `target="_blank" rel="noopener noreferrer"`.
- `bodyType = text`: render inside `<pre className="whitespace-pre-wrap">` so line breaks stay.

## 7. Errors, config and testing

Every provider error becomes a typed `MailError`. The API maps it to one HTTP status, so the UI only deals with a small set of codes.

**Error mapping**

| Source condition | `MailError.code` | HTTP status | UI message |
| --- | --- | --- | --- |
| Message id not in mailbox (Graph 404 `ErrorItemNotFound`) | `NOT_FOUND` | 404 | "Message not found" |
| Graph 401 / token invalid | `UNAUTHORIZED` | 502 | "Couldn't connect to the mailbox" |
| Graph 429 (respect `Retry-After`) | `THROTTLED` | 429 | "Too many requests, try again shortly" |
| Graph 5xx or network failure | `UPSTREAM_ERROR` | 502 | "Mailbox service unavailable" |
| Fixture or response fails Zod validation | `INVALID_DATA` | 502 | "Mailbox service unavailable" |

**Configuration** (validated in `src/lib/config.ts` at startup)

| Variable | Values | Default | Phase |
| --- | --- | --- | --- |
| `MAIL_PROVIDER` | `mock` \| `graph` | `mock` | Now |
| `MOCK_GRAPH_FAILURE` | `none` \| `throttle` \| `unauthorized` \| `server` | `none` | Now (dev/test only) |
| `MOCK_GRAPH_LATENCY_MS` | integer | `0` | Now |
| `AZURE_TENANT_ID` | GUID | — | Later |
| `AZURE_CLIENT_ID` | GUID | — | Later |
| `AZURE_CLIENT_SECRET` | secret | — | Later |
| `GRAPH_MAILBOX_USER` | UPN or user id | — | Later (app-only auth) |

**Testing strategy**

- **Unit (Vitest):** mapper rules (missing `from`, null subject, text vs HTML body); Zod schemas reject bad fixtures; mock provider sorting and `top` limit; sanitizer strips `<script>` and `onerror`.
- **Route handlers:** call `GET` directly with a `Request`; check the 200, 400, 404, 429 and 502 paths using `MOCK_GRAPH_FAILURE`.
- **Contract test:** one test checks every fixture record against the Graph DTO schema. The same test will later run against a recorded real Graph response.
- **E2E (Playwright):** open `/inbox`, check the row count and order, click into a message, check the from address, subject and body.
- **Fixtures:** at least 6 messages: HTML body, text body, null subject, sender without a name, body with `<script>`, long body.

Name tests after the requirement they cover, e.g. `it('FR-7: shows (no subject) when subject is null', ...)`.

## 8. Tasks and path to real Graph

The work splits into 10 small tasks. Each one can be reviewed and tested on its own, and each maps to the requirements above.

- [x] T1: Scaffold Next.js 15 + TypeScript strict + Tailwind + Vitest + Playwright
- [x] T2: `config.ts` with Zod env parsing (`MAIL_PROVIDER`, mock flags) — FR-8
- [x] T3: Graph DTO types and Zod schemas; write the 6 fixture messages — FR-2
- [x] T4: Domain types, `MailProvider` interface and mapper with unit tests — FR-1, FR-3, FR-7
- [x] T5: `MockMailProvider` with sorting, `top`, latency and failure simulation — FR-2, FR-9
- [x] T6: `MailError` and `toErrorResponse` mapping — section 7
- [x] T7: `GET /api/emails` and `GET /api/emails/[id]` with route tests — FR-4, FR-5
- [x] T8: `/inbox` list page with loading, empty and error states — US-1, US-2
- [x] T9: `/inbox/[id]` detail page with sanitized `EmailBody` and not-found page — US-3, FR-6
- [x] T10: Playwright e2e covering the acceptance criteria

**Switching to real Microsoft Graph later**

1. Register an app in Microsoft Entra ID. Grant `Mail.Read`: delegated for a signed-in user, or application permission (with admin consent) for a fixed service mailbox.
2. Add `@azure/msal-node` and `@microsoft/microsoft-graph-client`. Use client credentials for app-only access, or Auth.js / MSAL for user sign-in.
3. Implement `GraphMailProvider` against the same `MailProvider` interface, using the same `$select`, `$top` and `$orderby` as section 3.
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
