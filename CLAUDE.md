# Project rules

This is a spec-driven project. The spec lives in `specs/`.

## Before any change
- Read `specs/system-spec.md` (how the system works today) and any related file in `specs/changes/`.
- If a request has no spec yet, write it first: copy `specs/changes/_template.md` to
  `specs/changes/NNN-short-name.md`, fill it in, add it to `specs/README.md`, and ask me to review it
  before writing code.

## While building
- Implement only what the spec says. If something is missing or unclear, stop and ask; don't guess.
- If the code and the spec disagree, say which one you think is wrong and ask before changing either.
- Requirement IDs (US-x, FR-x, AC-x) are permanent. Never reuse or renumber them.
- Name tests after the requirement they cover: `it('FR-7: shows (no subject) when subject is null', ...)`.
- Put requirement IDs in commit messages: `feat(polling): pause when tab hidden (FR-13)`.

## When a change is done
- Apply the change spec's "Changes to merge" table to `specs/system-spec.md`.
- Bump the system spec version and add a change log row.
- Set the change spec status to "Merged" and update the index in `specs/README.md`.

## Tech stack
- Node.js 20, Next.js 15 (App Router), React 19, TypeScript strict, Zod, Tailwind CSS.
- Tests: Vitest (unit), Playwright (e2e). `npm test` must pass with no network access.
- All mail access goes through `MailProvider` (`src/lib/mail`). UI code never calls Graph or the mock directly.

## Commands
- `npm run dev`: start the app with the mock mailbox (`MAIL_PROVIDER=mock`).
- `npm test`: unit tests. `npm run test:e2e`: Playwright tests.
- `npm run lint` and `npm run typecheck` before opening a pull request.
