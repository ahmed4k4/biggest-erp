# API — endpoint inventory (Phase 4)

Generated from the router source (`node scripts/route-inventory.mjs`), then
annotated. If this file and the code disagree, **the code is right** and this file
is a bug.

Every endpoint is under `/v1`. There is no unversioned route.

## Conventions

| Concern     | Rule                                                                                                                                                                    |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Base path   | `/v1/...`                                                                                                                                                               |
| Auth        | `Authorization: Bearer <access_token>` (HS256 JWT, 15 min)                                                                                                              |
| Device auth | The same header, but the token's role is `DEVICE`                                                                                                                       |
| Errors      | RFC 7807 `application/problem+json`: `{type, title, status, code, detail, instance}` (+ `errors[]`, `retry_after`, `missing`)                                           |
| Validation  | `zod` on every body and query; a failure is `400 INVALID_REQUEST` with `errors[]`                                                                                       |
| Idempotency | **Required** on every non-GET: `X-Idempotency-Key`, 8–128 `[\w:-]`. Missing → `400 IDEMPOTENCY_KEY_REQUIRED`; reused with a different body → `409 IDEMPOTENCY_MISMATCH` |
| Tenant      | `company_id` / `branch_id` are taken **only** from the JWT. Never accepted from a body or query                                                                         |
| Rate limit  | Per IP 300/min; per user 600/min; sync push 60/min and pull 120/min per device                                                                                          |
| Logging     | One JSON line per request: `request_id, user_id, device_id, route, status, duration_ms`                                                                                 |

## Auth (`/v1/auth`)

| Method | Path                  | Auth       | Role(s) | Idem. | Request                           | Response                                                                                                          | Errors                                                         |
| ------ | --------------------- | ---------- | ------- | ----- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| POST   | `/v1/auth/login`      | **public** | any     | ✅    | `{phone, pin}`                    | `{access_token, refresh_token, token_type, expires_in, refresh_expires_in, user}`                                 | `401 INVALID_CREDENTIALS`, `429 RATE_LIMITED` (+`retry_after`) |
| POST   | `/v1/auth/refresh`    | **public** | any     | ✅    | `{refresh_token}`                 | `{access_token, refresh_token, token_type, expires_in}`                                                           | `401 UNAUTHORIZED`                                             |
| POST   | `/v1/auth/logout`     | bearer     | any     | ✅    | `{refresh_token?, all_sessions?}` | `{ok}`                                                                                                            | `401`                                                          |
| GET    | `/v1/auth/me`         | bearer     | any     | —     | —                                 | `{id, phone, full_name_*, roles, branch_ids, is_owner, permissions, settings_levels_visible, two_factor_enabled}` | `401`, `404`                                                   |
| POST   | `/v1/auth/2fa/setup`  | bearer     | any     | ✅    | —                                 | `{secret, otpauth_url, verified:false, note}`                                                                     | `401`                                                          |
| POST   | `/v1/auth/2fa/verify` | bearer     | any     | ✅    | `{code}`                          | `{verified:true, stub:true}`                                                                                      | `400 TWO_FACTOR_NOT_SET_UP`                                    |

> Login is brute-force limited: **5 failures per phone per 15 minutes**, then
> `429` with `retry_after`. The PIN itself is PBKDF2-SHA256 (100 000 iterations,
> D-47); legacy bcrypt rows verify and are rehashed on success.

## Catalogue (`/v1/catalog`, `/v1/branches`, `/v1/customers`)

| Method | Path                     | Perm             | Request                       | Response                     |
| ------ | ------------------------ | ---------------- | ----------------------------- | ---------------------------- |
| GET    | `/v1/catalog/models`     | `catalog.read`   | `?limit,offset,q,category_id` | `{data:[…]}`                 |
| GET    | `/v1/catalog/models/:id` | `catalog.read`   | —                             | model                        |
| GET    | `/v1/catalog/categories` | `catalog.read`   | —                             | `{data:[…]}`                 |
| GET    | `/v1/catalog/colors`     | `catalog.read`   | —                             | `{data:[…]}`                 |
| GET    | `/v1/catalog/sizes`      | `catalog.read`   | —                             | `{data:[…]}`                 |
| GET    | `/v1/branches`           | `catalog.read`   | —                             | `{data:[…]}` (branch-scoped) |
| GET    | `/v1/branches/:id`       | `catalog.read`   | —                             | branch, or `404`             |
| GET    | `/v1/customers`          | `customers.read` | `?q,limit,offset`             | `{data:[…]}`                 |
| GET    | `/v1/customers/:id`      | `customers.read` | —                             | customer, or `404`           |

## Grants (`/v1/grants`)

State machine: `PENDING → APPROVED → USED | EXPIRED`; `REJECTED` is terminal.

| Method | Path                     | Perm              | Notes                                                                                          |
| ------ | ------------------------ | ----------------- | ---------------------------------------------------------------------------------------------- |
| POST   | `/v1/grants/request`     | `grants.request`  | Creates a `PENDING` grant. A CASHIER may request (a discount override); it cannot self-approve |
| GET    | `/v1/grants`             | `grants.read_own` | A caller without `grants.read_all` sees **only** grants they requested                         |
| POST   | `/v1/grants/:id/approve` | `grants.approve`  | Owner only. Sets expiry and remaining uses. `409 GRANT_NOT_PENDING`                            |
| POST   | `/v1/grants/:id/reject`  | `grants.approve`  | Owner only. Terminal                                                                           |
| POST   | `/v1/grants/:id/use`     | `grants.read_own` | Consumes one use under `SELECT … FOR UPDATE`, so two concurrent calls cannot both succeed      |

## Devices (`/v1/devices`)

| Method | Path                      | Perm               | Notes                                                        |
| ------ | ------------------------- | ------------------ | ------------------------------------------------------------ |
| POST   | `/v1/devices/register`    | `devices.register` | Returns the raw token **once**; only its SHA-256 is stored   |
| GET    | `/v1/devices`             | `devices.read`     | Never returns `token_hash`                                   |
| POST   | `/v1/devices/:id/disable` | `devices.disable`  | `403` for `devices.disable_by_other` without that permission |
| POST   | `/v1/devices/:id/token`   | `devices.register` | Rotates the token; the old one stops working immediately     |

## Sync (`/v1/sync`) — device caller only

| Method | Path                 | Perm                | Contract                                                                                                                                                                                                                                           |
| ------ | -------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/v1/sync/push`      | `sync.push`         | `{entries:[{client_id, device_id, entity, op, payload, client_created_at}]}`. Applies `customers` and `attendance_events`; everything else → `NOT_YET_APPLICABLE`. A retried `client_id` → `ALREADY_APPLIED`. >100 entries → `413 BATCH_TOO_LARGE` |
| GET    | `/v1/sync/pull`      | `sync.pull`         | `?cursor,limit` (limit ≤ **500**). Returns `{changes, next_cursor, has_more}`; the cursor advances in the same transaction as the read                                                                                                             |
| GET    | `/v1/sync/cursor`    | `sync.pull`         | `{cursor}` for this device                                                                                                                                                                                                                         |
| POST   | `/v1/sync/heartbeat` | `devices.heartbeat` | Updates `last_seen_at`; returns `{server_time, cursor}`                                                                                                                                                                                            |

## Settings (`/v1/settings`)

| Method | Path                         | Perm             | Notes                                                                                        |
| ------ | ---------------------------- | ---------------- | -------------------------------------------------------------------------------------------- |
| GET    | `/v1/settings`               | `settings.read`  | Filtered to the levels the caller's role may read                                            |
| GET    | `/v1/settings/:key/versions` | `settings.read`  | Version history for one key                                                                  |
| POST   | `/v1/settings/:key/versions` | `settings.write` | Publishing an **owner-level** key additionally requires an active grant for `settings.<key>` |

## Audit statements (brief §4)

- **Unauthenticated endpoints:** exactly two — `POST /v1/auth/login` and
  `POST /v1/auth/refresh`. Both are public _by design_: they are how a session is
  obtained. Everything else requires a bearer token, and the generated inventory
  above is the evidence.
- **Roles are read from the database**, not the token: the middleware intersects
  the token's roles with `user_roles` on every request, so a revoked role stops
  working immediately (proved by `tests/rbac-live.test.ts`).
- **Tenant is never taken from input:** no schema accepts `company_id`; the
  generated inventory plus `scripts/security-review.ps1` check D assert it.
- **`withSystem` (owner role) is used at exactly three pre-tenant sites** — login
  lookup, refresh-token lookup, and the attendance insert whose FK requires the
  owner (each documented in code and in D-49).
