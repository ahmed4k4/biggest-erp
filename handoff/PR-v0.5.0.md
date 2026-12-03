# release: v0.5.0 — Phase 5 (Sales, Transfers, Orders)

**Merges `release/v0.5.0` into `main`. Squash and merge only (ADR-002).**

## What this release contains

Phase 5 delivers the write half of the ERP: a sale can be posted, stock can be
moved between branches, a till can be closed, a punch can be corrected, and a
customer can place an order — online or in store — with the stock held, released or
consumed exactly once.

Every write path follows one shape (D-60): a single `SECURITY DEFINER` orchestrator
per operation that reads the tenant from `auth.jwt()`, validates every id against
the caller's scope, and delegates the arithmetic to the Phase-3 triggers. The
application role still cannot write the inventory ledger directly, and no route can
name a tenant.

### Features

| Area                  | Route                                                    | Notes                                                                  |
| --------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------- |
| Sales                 | `POST /v1/sales`                                         | idempotent on `client_uuid`; invoice number allocated after validation |
| Transfers             | `POST /v1/transfers` + 4 transitions                     | Phase-3 legality table still authoritative                             |
| Cashbox close         | `POST /v1/cashbox-sessions/:id/close`                    | zero-difference is now a policy, default unchanged                     |
| Attendance correction | `POST /v1/attendance/:id/correct`                        | append-only; original row untouched                                    |
| Online orders         | `POST /v1/online-orders` + `confirm/ship/deliver/cancel` | reservation → ledger, exactly once                                     |
| Storefront            | public `POST /v1/online-orders`                          | `X-Storefront-Token`; tenant resolved server-side                      |
| Login                 | —                                                        | per-IP limit (5 / 15 min) added to the per-phone lockout               |

### Security fix in this release

**`change_log_select` leaked other-branch rows to a device.** The policy checked
only the company, so a device token could read every branch of its tenant — order
numbers, attendance events, sale ids. It now honours `branch_scope`. This was
invisible end-to-end because the API always filtered in its own `WHERE`, and the RLS
assertion written to catch it had never had branch-scoped rows to read. Migration
`0026`; decision D-67.

### Migrations

`0015` settings + `next_invoice_seq`, `0016` sales/transfer orchestrators,
`0022`–`0025` cashbox / attendance / orders / storefront, `0026` the policy fix.
(`0017`–`0021` are journaled placeholders from an abandoned session and are not
present in the tree; the gap is deliberate, see `0022`'s header.)

## Gates on this branch

```
typecheck     10/10, 0 errors
lint          10/10, 0 warnings
build         2/2
test:core     150 passed
test:db       109/109 assertions
test:api      361 passed, 24 files
coverage      91.82% lines / 81.1% branches
/health       200 {"status":"ok"}
```

## Review notes

- `withSystem` (owner-role) call sites rose from 3 to **4**; the fourth is the
  storefront token resolver, which runs before a tenant is known. Named in D-66.
- `anon` holds `EXECUTE` on `fn_create_online_order` — unavoidable on a public path,
  gated by the token and by a `SCOPE_VIOLATION` on any mismatched `company_id`.
- Deliberately **not** in this release: the returns flow, cashbox reporting, store
  pickup and the attendance-orchestrator refactor. Those are Phase 6 and target
  `v0.6.0`.
