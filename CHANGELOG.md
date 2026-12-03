# Changelog

All notable changes to this project. Format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[Semantic Versioning](https://semver.org/).

## [0.4.0] — 2026-11-30 — Phase 4: API worker

### Added

- **Hono worker on Cloudflare** (`services/api`) — the whole read side of the ERP
  plus auth, grants, devices and offline sync:
  - **Auth**: login with PBKDF2-SHA256 (100 000 iterations) and bcrypt fallback
    with rehash-on-login; refresh-token rotation; logout; `/me`; 2FA stub;
    5-failures-per-phone-per-15-minutes lockout.
  - **RBAC**: one permission matrix, with roles re-read from the database on
    every request — a demotion takes effect on the next call, not at the next
    refresh.
  - **Grants**: request / list / approve / reject / use, a full state machine,
    and consumption under `SELECT … FOR UPDATE`.
  - **Devices**: register (token returned once, stored only as a SHA-256 hash),
    list, disable, rotate.
  - **Sync**: push (idempotent per device + client id), pull with a bounded page
    size and a cursor advanced in the same transaction as the read, cursor,
    heartbeat.
  - **Read endpoints**: catalogue (models, categories, colours, sizes), branches,
    customers.
  - **Settings**: read filtered by role, version history, grant-checked publish.
  - **Middleware**: RFC 7807 errors with SQLSTATE mapping, request id, structured
    JSON logging, rate limiting, mandatory idempotency keys, CORS allow-list.
- **Migration 0013** — `refresh_tokens` with RLS, and `change_log` population on
  the 13 Phase-3 tables.
- **Migration 0014** — device-role RLS for the sync tables (`sync_outbox`,
  `device_cursors`, `attendance_events`) and a self-update policy on `devices`.
- **256 API integration tests** (91.6 % lines) and **8 RLS-through-API SQL
  assertions**.
- `docs/API.md` — generated endpoint inventory.
- Git flow: `docs/adr/ADR-001-git-flow.md`, `docs/GIT-PROTECTION.md`.

### Fixed

- **P0** — attendance branch authority was taken from the request payload; it now
  comes only from the JWT, and the database policy independently enforces the
  same equality.
- **P0** — RBAC trusted the roles inside the JWT; it now intersects them with a
  live `user_roles` read, so a revoked role stops working immediately.
- **P0** — `sync.ts` was truncated in the previous session; it was rewritten in
  full (all four endpoints, router closed, apply helpers back inside it).
- Owner-role (`withSystem`) access reduced from 13 call sites to 3 audited
  pre-tenant sites.
- Frozen Phase-2/3 SQL restored byte-identical to `phase3-done`.
- i18n: a doubly-encoded `branchesâ€¦` (visible in the store's search box) is now
  `branches…`.
- `.dev.vars` (real `JWT_SECRET`) was being packaged into the source zip; it is
  now excluded and the packaging step verifies the archive.

### Notes

- Auth hashing deviates from the original argon2id requirement: argon2id cannot
  run inside the Workers CPU budget, and its WASM package takes a different code
  path under Node/vitest — which would mean tests exercising something other than
  what deploys. See D-47.
- Known limitation: the login lockout is per phone, so an attacker rotating phone
  numbers stays under it. A per-ASN bucket is planned (D-50).

## [0.3.0] — 2026-11-28 — Phase 3: transactional ledger

Fifteen database invariants, the transaction RLS suite (89 assertions), and a
deterministic seed. Tag `v0.3.0` = `7144600`.
