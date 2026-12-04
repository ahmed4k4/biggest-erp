# release: v0.7.0 — Phase 7 (Storefront)

**Merges `release/v0.7.0` into `main`. Squash and merge only (ADR-002).**

## What this release contains

Phase 7 puts the shop online: a **public catalogue**, a **cart that survives a
refresh**, and a **checkout that reserves stock before it opens WhatsApp**. Three
defects found while wiring it up are fixed here too.

### Features

| Area                | Where                                                                                           | Notes                                                                  |
| ------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Public catalogue    | `GET /v1/storefront/{categories,branches,models,models/:id}`                                    | `X-Storefront-Token`; tenant from the GUC, never from the body         |
| Catalogue functions | `0033_storefront_catalog.sql`                                                                   | four `SECURITY DEFINER` functions, `EXECUTE` → `anon`                  |
| Storefront pages    | `apps/store` — `/`, `/category/[slug]`, `/product/[id]`, `/cart`, `/checkout`, `/order/success` | static export, hydration islands                                       |
| Cart                | `apps/store/src/store/cart.ts`                                                                  | Zustand + `persist`, keyed by **variant** (size + colour)              |
| Checkout            | `/checkout`                                                                                     | branch-aware retry, idempotent, then `wa.me` and `/order/success`      |
| Analytics           | `apps/store/src/lib/pixel.ts`                                                                   | `PageView`, `ViewContent`, `AddToCart`, `InitiateCheckout`, `Purchase` |

### Fixed

- **A pooled database socket was reused across requests** — the storefront 500'd
  intermittently under concurrency in the real runtime, and never in tests. Each
  transaction now opens and closes its own connection (D-75). Measured: 6/15
  failures before, **0/192** after.
- **Checkout submitted nothing, silently** — the store origin was missing from the
  CORS allow-list, so the browser blocked the POST and no error reached the user.
- **The second order of the same day collided on its number** — `fn_online_order_number`
  counted rows (`count(*) + 1`), so two same-day orders and any seeded row broke the
  sequence (D-77, `0035`).
- A `varchar(40)` overflow in the invoice number when a device label is long (`0034`).

### Migrations

`0033` storefront catalogue · `0034` invoice-number length · `0035` online-order number.

## Gates on this branch

```
typecheck     10/10, 0 errors
lint          10/10, 0 warnings
build         2/2 (store exported statically)
test:core     150 passed
test:db       118/118 assertions
test:api      420 passed, 29 files
test:e2e      6 passed, 1 skipped (no sold-out model in the seed)
withSystem    2 call sites (guard green — see D-75)
```

## Review notes

- **The storefront token is public by design.** It is inlined into the browser
  bundle and pins a tenant for _reads_ only. It reaches `/v1/storefront/*` and
  `/v1/online-orders`; a test asserts it authorises no staff route (D-74).
- **`output: "export"` is deliberate** (D-76). Pages are prerendered at build time
  and stock/price are refreshed by a client island, so a model added after a build
  has no page until the next build. That is the documented trade of a serverless
  storefront, not an oversight.
- **Per-transaction connections cost a handshake each.** The pool belongs in a
  connection proxy; `stream()` in `db/client.ts` is the one place to change (D-75).
- `withPreTenant` was added so pre-tenant `SECURITY DEFINER` lookups take **no
  role**, which keeps the `withSystem ≤ 2` guard honest.
- Deliberately **not** in this release: the Branch Agent (Phase 8), which targets
  `v0.8.0`.
