/**
 * Transactions domain — what physically happens (Phase 3).
 *
 * Split by document type so a reviewer checks one file against one spec section:
 *
 *   inventory.ts  — the append-only stock ledger + supplier receipts (§4.4)
 *   transfers.ts  — seven-state warehouse transfers (§4.4)
 *   sales.ts      — invoices, lines, returns (§4.13, §4.14)
 *   orders.ts     — online orders and their reservations (§4.12)
 *   cash.ts       — cashboxes, sessions, movements, expenses (§4.14)
 *   attendance.ts — append-only attendance events (§4.9)
 *
 * Dependency order: inventory is the spine; every other file posts into it.
 */
export * from "./inventory";
export * from "./transfers";
export * from "./sales";
export * from "./orders";
export * from "./cash";
export * from "./attendance";
