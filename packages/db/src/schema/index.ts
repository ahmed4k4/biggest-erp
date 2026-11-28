/**
 * @biggest/db/schema — the typed schema surface.
 *
 * Domains are split by file so a reviewer can check one against one spec section:
 *
 *   foundation.ts — companies, branches, warehouses, users, roles, grants,
 *                   settings, devices, audit
 *   sync.ts       — sync_outbox, change_log, device_cursors
 *   catalog.ts    — categories, colors, sizes, models, images, customers,
 *                   variants, code templates, price lists
 *   transactions/ — Phase 3: inventory, transfers, sales, orders, cash, attendance
 *
 * Phase 3 adds `transactions.ts` (stock ledger, receipts, transfers, sales,
 * returns, cash, attendance) — deliberately absent here.
 */

export * from "./_columns";
export * from "./foundation";
export * from "./sync";
export * from "./catalog";
export * from "./transactions";
