# Email Reader

A read-only mailbox dashboard built with Next.js 15, React 19 and TypeScript. It polls the inbox at a configurable interval and shows new mail without a page reload.

Mail is read through a `MailProvider` interface. For now it is backed by a mock of Microsoft Graph's `GET /me/messages` that returns the real Graph response shape, so switching to real Graph later means adding a provider and changing one setting (`MAIL_PROVIDER`). No Microsoft account is needed to run it.

**Features**

- Inbox list with sender, subject and received time; detail view with the sanitized email body
- Automatic polling at an interval set in seconds (`POLL_INTERVAL_SECONDS`, which the user can override on the dashboard), with an "N new" badge, a last-checked time and a manual refresh
- Polling pauses when the tab is hidden and backs off on errors

**Tech stack:** Next.js 15 (App Router), React 19, TypeScript (strict), Zod, Tailwind CSS, Vitest, Playwright.

This project is **spec-driven**: the spec in [`specs/`](specs/README.md) is the source of truth. Read [`specs/system-spec.md`](specs/system-spec.md) first, and update the spec before changing behaviour.

## Getting started

```bash
npm install
cp .env.example .env.local   # MAIL_PROVIDER=mock by default
npm run dev                  # http://localhost:3000/inbox
```

## Working on a feature or bug fix

See [specs/README.md](specs/README.md#workflow). In short: write or update the spec, get it reviewed, build it with tests named after requirement IDs, then merge the change into the system spec.
