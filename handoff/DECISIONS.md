<!-- updated: 2026-11-30T18:45:00+02:00 -->

# DECISIONS — Phase 4

Full reasoning for each is in `docs/DECISIONS.md` (same numbers). D-01…D-43 belong
to Phases 1–3 and are unchanged.

## This session — rebuild hygiene

- **D-44** — There is no `0012`; the first Phase-4 migration is `0013` — Reason: `0012_*.sql` never existed in the tree, in history, or in any dump; `_migrations` goes 0011→0013 — Revisit: never.
- **D-45** — API tests live at `services/api/tests/`, SQL at `supabase/tests/` — Reason: vitest's `include` already points there; moving would break the runner for no gain — Revisit: if a second service is added.
- **D-46** — BOM prevention: `.gitattributes` + pre-commit hook + `scripts/strip-bom.mjs` — Reason: `9a59138` BOM'd 22 manifests and broke build, test:core and test:api at once (`JSON.parse` rejects U+FEFF) — Revisit: never.

## This session — auth, RBAC, data access

- **D-47** — PIN hashing is **PBKDF2-SHA256, 100 000 iterations** via WebCrypto; bcrypt rows verify and rehash on login — Reason: argon2id cannot run on Workers (CPU cap) and its WASM package diverges under Node/vitest, so the tested path would not be the deployed path; for a 4-digit PIN the lockout + salt is the real control — Revisit: if the service leaves Workers.
  - D-47-a — 100k is the Workers ceiling.
  - D-47-b — legacy bcrypt upgrades at next successful login, best-effort.
  - D-47-c — an unrecognised stored format is rejected, never compared.
- **D-48** — RBAC roles come from the **database**, intersected with the token's roles, per request — Reason: a JWT is a snapshot; a demoted user must lose access on the next request, and a stolen token must not confer roles the user never had — Revisit: never.
- **D-49** — `withSystem` (owner role) is limited to **3 audited pre-tenant sites**: login lookup, refresh-token lookup, attendance insert — Reason: the first two run before a tenant is known; the third needs an FK to `users` that a device cannot see, and the application re-establishes the checks — Revisit: any new site must be added to this list.
- **D-50** — Login lockout: 5 failures per phone per 15 minutes — Reason: the threat is a targeted guess against a known employee, and shops share a NAT so an IP lock punishes a whole branch — Revisit: Phase 6 (per-ASN bucket) for distributed guessing.
- **D-51** — Sync push over 100 entries → `413 BATCH_TOO_LARGE` — Reason: well-formed but too large is exactly what 413 means, and the brief specifies it — Revisit: never.
- **D-52** — Errors are RFC 7807 with a stable `code`, SQLSTATE mapped once — Reason: clients branch on `code`, and a unique violation must be a 409 the UI can show, not a 500 — Revisit: never.
- **D-53** — `X-Idempotency-Key` is **mandatory** on writes, scoped per tenant+subject — Reason: a retried write is the normal case for an offline branch, and an optional key is forgotten exactly when it matters — Revisit: never.
- **D-54** — Simplifed git-flow (ADR-001): `main` releases only, `develop` integration, `archive/*` permanent — Reason: `main` held two unbuildable commits and there was no marker of "last good" but a tag — Revisit: Phase 8, when feature flags make trunk-based viable.
- **D-55** — Migration `0014` adds **device-role** RLS for `sync_outbox`, `device_cursors`, `attendance_events` and `devices` — Reason: every sync table was governed by policies written for humans (`NOT is_device()`), so a device could read its feed but never advance its cursor or punch in — Revisit: Phase 5 adds the equivalents for its tables.
