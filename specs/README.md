# Specs

This folder holds the project's specification. Code follows the spec, not the other way round.

| File | What it is |
| --- | --- |
| [system-spec.md](system-spec.md) | How the system works **today**. Source of truth. |
| [changes/](changes/) | One spec per feature or significant fix, written **before** the code. |
| [changes/_template.md](changes/_template.md) | Copy this to start a new change. |

## Change index

| # | Title | Type | Status | Version |
| --- | --- | --- | --- | --- |
| 001 | [Email polling](changes/001-email-polling.md) | Feature | Approved (revised 2026-12-07), not built | 0.2 |

## Workflow

1. **Branch:** `feat/NNN-short-name` or `fix/NNN-short-name`.
2. **Write the spec first.** Copy `changes/_template.md` to `changes/NNN-short-name.md`, fill it in, and add it to the index above. Use the next free requirement IDs.
3. **Get the spec reviewed**, ideally as the first commit of the pull request.
4. **Build it.** Tests and commits name the requirement IDs they cover (`FR-12: ...`).
5. **Merge the change into `system-spec.md`.** Apply the "Changes to merge" table, bump the version, add a change log row, and set the change's status to **Merged**.
6. **Open the pull request** with the template filled in.

## Bug fixes

- **The code does not match the spec:** no spec change is needed. Add a test named after the requirement that was broken, then fix the code.
- **The spec was wrong or silent:** fix the spec as well. Small fixes can edit `system-spec.md` directly with a change log row. Anything that changes behaviour users will notice gets a change spec.

## When no spec change is needed

Refactors, dependency bumps, formatting and test-only changes. Label the pull request `no-spec-change`.
