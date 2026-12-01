<!-- updated: 2026-11-30T23:30:00+02:00 -->

# QUESTIONS — open questions for the reviewer

## Q2 (BLOCKING) — the inventory ledger is unwritable by `authenticated`

**What I found.** Phase 3 made `inventory_movements` append-only **and** unwritable
by the application role:

```
pg_policy on inventory_movements:  only inventory_movements_select
```

There is no INSERT policy. Every function that writes a movement is a
`SECURITY INVOKER` trigger (`fn_sale_post_ledger`,
`fn_sale_lines_post_on_insert`, `fn_transfer_post_ledger`). So under
`SET LOCAL ROLE authenticated` — i.e. the only mode the Worker is allowed to use
(D-49) — any sale line insert fails:

```
42501  new row violates row-level security policy for table "inventory_movements"
```

Meanwhile `sales_write` and `sale_lines_write` let an owner insert the header and
the lines. The result is that **a sale cannot be posted through the API at all**:
the header succeeds, the first line triggers the ledger write, and the transaction
rolls back.

The Phase-3 seed never hit this because it runs as the owner.

## Why this is a decision and not a bug fix

The obvious fixes each change a security property, so I am not choosing one alone:

**Option A — give `authenticated` an INSERT policy on `inventory_movements`.**
A policy like `company_id = current_company_id() AND warehouse in scope` would let
the API write its own ledger rows under RLS.
_Cost:_ the ledger is the audit trail for stock. Letting the application insert
rows means a bug (or an injection) can fabricate stock history. Mitigable — the
table stays append-only (no UPDATE/DELETE policy) and the values are still derived
by triggers — but it is a real reduction in defence-in-depth.

**Option B — make the ledger-writing triggers `SECURITY DEFINER`.**
`fn_sale_post_ledger`, `fn_sale_lines_post_on_insert` and
`fn_transfer_post_ledger` would write as the table owner and bypass RLS.
_Cost:_ every caller who can insert a sale line can thereby write a movement,
which is precisely what the current design forbids. It also means a SECURITY
DEFINER function must be audited as carefully as the table itself (search_path
pinned, inputs validated).

**Option C — post the sale through a single `SECURITY DEFINER` function**
(`fn_post_sale(...)`), as the original Phase-5 brief asked for.
The Worker calls one function; the function validates scope, inserts header, lines
and ledger as the owner; everything else stays locked down.
_Cost:_ a large piece of business logic in PL/pgSQL. But it is the option that
keeps the invariant "the application role cannot write the ledger" **and** gives
one atomic, auditable entry point.

## Recommendation

**Option C**, and only the entry point — not all the logic. The arithmetic already
lives in triggers; `fn_post_sale` would be a thin orchestrator: check the caller's
branch scope, insert the header, insert the lines, let the existing triggers do the
rest. `fn_cancel_sale` and the transfer transitions would follow the same shape.

That matches the original brief ("the route calls a single SQL function
`fn_post_sale(...)` … do NOT reimplement the arithmetic in TS") and it is the only
option that does not weaken the ledger.

**What I need from you:** confirm Option C (and that a second migration beyond
"settings only" is acceptable — 0016 would add the three functions), or choose A
or B and I will implement that instead.

## Current state of the work

`services/api/src/services/sales.ts` and `transfers.ts` are written and
typecheck-clean, the routes are mounted, and the sync path calls the same services.
They block only at the ledger write. Switching to Option C changes the last step of
`createSale`/`createTransfer` from "insert rows" to "call one function" — a small,
contained edit, which is why I stopped here rather than restructuring.

The **transfers** path has the same blocker: `fn_transfer_post_ledger` is INVOKER,
so receiving stock would fail identically.

## Q1 (resolved) — auth hashing

Argon2id cannot run on Workers (10 ms CPU cap; the WASM package diverges under
Node/vitest). **Option A chosen:** PBKDF2-SHA256 100k via WebCrypto, bcrypt rows
verify and rehash on login. Recorded as D-47.

## Q3 (non-blocking) — enable branch protection

`docs/GIT-PROTECTION.md` describes the settings; they need a repository admin to
apply them. Until then a direct push to `main` bypasses the PR gate that ADR-002
depends on.

## Q4 (non-blocking) — `develop` cannot merge into `main` cleanly

The `release/v0.4.0` PR is open. Merging it will bring the two dead-session commits
(`7ba3d61`, `9a59138`) along unless squash-merged — which is exactly what ADR-002
mandates. Please confirm squash-merge-only is enabled on the repository before the
release PR is merged, or the broken commit lands on `main`.
