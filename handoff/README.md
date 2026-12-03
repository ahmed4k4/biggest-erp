<!-- updated: 2026-11-30T09:05:00+02:00 -->

# handoff/ — what this folder is

This folder is the **session artefact**. It exists so work survives a dead chat,
a dead laptop, or a dead session — the exact failure that lost ~72 % of Phase 4
on 2026-11-29.

- `STATE.md` — where the build is right now. Single source of truth.
- `FORENSIC.md` — every disaster found in the dead session, with FIXED/PENDING.
- `RECOVERY.md` — how a brand-new session re-derives the state in under 5 minutes.
- `DECISIONS.md` — every decision made this session, one line each.
- `TESTS.md` — the last run of every quality gate.
- `GIT-LOG.md` — `git log --oneline phase3-done..HEAD`, newest first.
- `INVENTORY.md` — tree of the API service and SQL tests.
- `QUESTIONS.md` — open questions for the reviewer (empty when there are none).
- `HANDOFF-TO-REVIEWER.md` — the sendable report (the one to attach).

**How to refresh.** `STATE.md`, `GIT-LOG.md` and `TESTS.md` are updated inside
the _same commit_ as the change they describe — never a separate `docs:` commit.
Needs no tooling to read: it is plain Markdown.

**What to send to the reviewer.** `HANDOFF-TO-REVIEWER.md`. It inlines the other
files' current content, so it is self-contained.
