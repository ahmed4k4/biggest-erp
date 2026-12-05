import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { validationHook } from "../middleware/validation";
import type { AppEnv } from "../types";
import { requireAuth } from "../auth/middleware";
import { requireAnyPermission, requirePermission } from "../rbac/middleware";
import { withRole } from "../db/client";
import { Errors } from "../lib/errors";
import {
  getDashboard,
  getInventoryReport,
  getSaleDetail,
  listSalesReport,
} from "../services/reports";

/**
 * Reports — the admin dashboard's reads (Phase 9, D-82).
 *
 * ## Why this is a separate route file
 *
 * These are **aggregations**, not entities: nothing here is "the sales list" the POS
 * writes to, and nothing here may mutate. Keeping them apart means the read shape a
 * dashboard needs can change without touching the sale contract every till depends on.
 *
 * ## Why the functions are SECURITY INVOKER
 *
 * Each read runs through `withRole`, so the Phase-2 policies decide what the caller
 * sees. A `SECURITY DEFINER` function here would have to re-implement every policy —
 * exactly the hole the orchestrators exist to close. The one exception is the
 * low-stock count, which reads `current_branch_ids()` from the token for the same
 * reason the policies do.
 *
 * ## Every window is bounded
 *
 * `days` is clamped to 366 and every page to 100 rows in the database as well as the
 * schema, so a query parameter cannot turn a dashboard into a full-table scan.
 */

export const reportRoutes = new Hono<AppEnv>();

const DaysQuery = z.object({
  days: z.coerce.number().int().min(1).max(366).default(30),
});

const SalesQuery = z.object({
  state: z.enum(["POSTED", "CANCELLED"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});

const InventoryQuery = z.object({
  warehouse_id: z.string().uuid(),
  q: z.string().trim().max(80).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

reportRoutes.get(
  "/dashboard",
  requireAuth,
  // The RBAC matrix is deliberately disjoint: a branch manager holds
  // `reports.branch`, an accountant `reports.company`. Gating on either alone would
  // lock one of them out of the screen they are meant to use (the D-68 lesson).
  requireAnyPermission(["reports.branch", "reports.company"]),
  zValidator("query", DaysQuery, validationHook),
  async (c) => {
    const { days } = c.req.valid("query");
    const data = await getDashboard(c.env, c.get("claims"), days);
    return c.json({ data }, 200);
  },
);

reportRoutes.get(
  "/sales",
  requireAuth,
  requirePermission("sales.read"),
  zValidator("query", SalesQuery, validationHook),
  async (c) => {
    const { state, limit, offset } = c.req.valid("query");
    const page = await listSalesReport(c.env, c.get("claims"), {
      state: state ?? null,
      limit,
      offset,
    });
    return c.json(page, 200);
  },
);

reportRoutes.get("/sales/:id", requireAuth, requirePermission("sales.read"), async (c) => {
  const id = c.req.param("id");
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw Errors.badRequest("Sale id must be a UUID.");
  const data = await getSaleDetail(c.env, c.get("claims"), id);
  if (!data) throw Errors.notFound("Sale");
  return c.json({ data }, 200);
});

reportRoutes.get(
  "/inventory",
  requireAuth,
  requirePermission("inventory.read"),
  zValidator("query", InventoryQuery, validationHook),
  async (c) => {
    const { warehouse_id, q, limit } = c.req.valid("query");

    // The warehouse must be one this caller may see. The report function filters by
    // the id it is given, so without this check a branch manager could read another
    // branch's stock by guessing a uuid — RLS on `inventory_movements` would still
    // hide the movements, but the *row list* (the catalogue) would leak.
    const allowed = await withRole(
      c.env,
      c.get("claims"),
      (sql) => sql<{ id: string }[]>`
        SELECT id FROM warehouses WHERE id = ${warehouse_id}::uuid LIMIT 1
      `,
    );
    if (allowed.length === 0) throw Errors.notFound("Warehouse");

    const data = await getInventoryReport(c.env, c.get("claims"), warehouse_id, q ?? null, limit);
    return c.json({ data }, 200);
  },
);
