# release: v0.6.0 — Phase 6 (Returns, Reports, Pickup)

**Merges `release/v0.6.0` into `main`. Squash and merge only (ADR-002).**

## What this release contains

Phase 6 closes the operational loop: goods can come **back**, the till can be
**reconciled in one call**, a customer can **collect** an order instead of waiting
for a courier, and three owner-role database transactions are gone.

### Features

| Area           | Route                                      | Notes                                                                 |
| -------------- | ------------------------------------------ | --------------------------------------------------------------------- |
| Returns        | `POST /v1/sales/:id/returns`               | window, over-return and stock restore enforced in `fn_process_return` |
| Returns (read) | `GET /v1/sales/:id/returns`, `…/:returnId` |                                                                       |
| Cashbox report | `GET /v1/cashbox-sessions/:id/report`      | one JSON document instead of an N+1                                   |
| Store pickup   | `POST /v1/online-orders/:id/pickup`        | `PICKED_UP` terminal state; stock moves once                          |
| Login          | —                                          | per-ASN limit (50 / 15 min), additive to per-IP and per-phone         |

### Security debt paid

`withSystem` (owner-role) call sites: **3 → 1**. Recording attendance, looking up a
refresh token and looking up a login user are now `SECURITY DEFINER` functions
(`0030`–`0032`). The remaining site is the public storefront token resolver, which
has no identity to work with. A test walks the source and fails if the count rises.

### Fixed

- **One bad sync entry no longer fails the whole batch.** A domain raise used to
  escape the per-entry loop and return 400 for the entire push.
- `expenses_count` in the cashbox report returned the **amount**, not the count.
- An ACCOUNTANT (empty `branch_ids` by design) was refused every till report.

### Migrations

`0027` returns · `0028` cashbox report · `0029` pickup · `0030` attendance
orchestrator · `0031` refresh-token lookup · `0032` login lookup.

## Gates on this branch

```
typecheck     10/10, 0 errors
lint          10/10, 0 warnings
build         2/2
test:core     150 passed
test:db       114/114 assertions
test:api      405 passed, 28 files
coverage      91.84% lines / 81.56% branches
withSystem    1 call site
```

## Review notes

- **Returns are the one write path with no Phase-3 guard** to fall back on. The
  rules are in `fn_process_return` and nowhere else, which is why that file carries
  16 tests and two RLS assertions. Over-return is checked under `FOR UPDATE` on the
  sale.
- `PICKED_UP` is a separate terminal state from `DELIVERED` on purpose: a courier
  hand-off and a counter collection differ operationally and may diverge in
  reporting later.
- Deliberately **not** in this release: the storefront (Phase 7), which targets
  `v0.7.0`.
