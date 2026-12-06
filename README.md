# Email Reader

A read-only mailbox dashboard built with Next.js, React and TypeScript. It reads email (from address, subject, body) through a Microsoft Graph–shaped API, mocked for now, and polls the mailbox at a configurable interval.

This project is **spec-driven**: the spec in [`specs/`](specs/README.md) is the source of truth. Read [`specs/system-spec.md`](specs/system-spec.md) first, and update the spec before changing behaviour.

## Getting started

```bash
npm install
cp .env.example .env.local   # MAIL_PROVIDER=mock by default
npm run dev                  # http://localhost:3000/inbox
```

## Working on a feature or bug fix

See [specs/README.md](specs/README.md#workflow). In short: write or update the spec, get it reviewed, build it with tests named after requirement IDs, then merge the change into the system spec.
