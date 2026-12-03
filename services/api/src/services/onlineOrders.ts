import { Errors } from "../lib/errors";
import { asApiError } from "../lib/db-errors";
import { withRole, withSystem, type Claims, type Sql } from "../db/client";
import type { Bindings } from "../env";

/**
 * Online orders — the storefront lifecycle.
 *
 * ## Two front doors, one machine
 *
 * A staff member drives the order through JWT scope; a customer places it with a
 * storefront token and no JWT at all. Both end up in the same five functions, so
 * there is exactly one state machine and one ledger conversion (D-60). The only
 * difference is *how the tenant is established* before the call:
 *
 *   - staff:        `withRole` sets `request.jwt.claims` (company + branch scope).
 *   - storefront:   `withSystem` + `fn_resolve_storefront_token` sets the GUC
 *                   `app.storefront_company_id`, and the function reads the GUC
 *                   instead of the JWT.
 *
 * ## Why the storefront uses `withSystem`
 *
 * Not to bypass RLS on business tables — the function is SECURITY DEFINER and does
 * the writing itself, under its own checks. It is because there is no JWT to put in
 * `request.jwt.claims`, and `SET LOCAL ROLE authenticated` with an empty claim is
 * precisely the state that makes RLS deny everything. This is the 4th audited
 * `withSystem` site (D-49 / D-63): pre-tenant, resolved to a tenant by the token
 * before any row is touched.
 */

export interface OnlineOrderResult {
  status: "PENDING" | "APPLIED" | "ALREADY_APPLIED";
  order: OnlineOrderRow;
}

export interface OnlineOrderRow {
  id: string;
  order_number: string;
  state: string;
  branch_id: string;
  customer_id: string | null;
  total: string;
  created_at: string;
  fulfillment_type: string;
  pickup_branch_id: string | null;
}

const ORDER_COLUMNS = `
  id, order_number, state::text AS state, branch_id, customer_id,
  total::text AS total, created_at::text AS created_at,
  fulfillment_type, pickup_branch_id
`;

export async function findOrder(sql: Sql, id: string): Promise<OnlineOrderRow | null> {
  const rows = await sql<OnlineOrderRow[]>`
    SELECT ${sql.unsafe(ORDER_COLUMNS)} FROM online_orders WHERE id = ${id}::uuid LIMIT 1
  `;
  return rows[0] ?? null;
}

/** Roles that may drive the order through its lifecycle. Mirrors `orders.write`. */
const STAFF_ROLES = new Set(["BRANCH_MANAGER", "ACCOUNTANT", "SYS_ADMIN", "SYS_SUPER_ADMIN"]);

function assertStaff(claims: Claims): void {
  const allowed =
    claims.app_metadata.is_owner === true ||
    claims.app_metadata.roles.some((r) => STAFF_ROLES.has(r));
  if (!allowed) {
    throw Errors.forbidden("Only branch staff may change an online order.", "ORDER_FORBIDDEN");
  }
}

/** Staff: create an order in a branch in scope. */
export async function createOrderStaff(
  env: Pick<Bindings, "DATABASE_URL">,
  claims: Claims,
  body: {
    branch_id: string;
    customer_id?: string | null;
    lines: { variant_id: string; qty: number; unit_price: number }[];
    client_uuid: string;
    fulfillment_type?: "DELIVERY" | "PICKUP";
    pickup_branch_id?: string | null;
  },
): Promise<OnlineOrderResult> {
  assertStaff(claims);
  try {
    return await withRole(env, claims, async (sql) => {
      const rows = await sql<{ order_id: string; status: string; order_number: string }[]>`
        SELECT * FROM fn_create_online_order(
          ${body.branch_id}::uuid, ${body.customer_id ?? null}::uuid, ${sql.json(body.lines)},
          'STAFF', ${body.client_uuid}::uuid, NULL::uuid,
          ${body.fulfillment_type ?? "DELIVERY"}, ${body.pickup_branch_id ?? null}::uuid)
      `;
      const row = rows[0]!;
      const order = await findOrder(sql, row.order_id);
      if (!order) throw Errors.internal("The order vanished after creation.");
      return {
        status: row.status === "ALREADY_APPLIED" ? "ALREADY_APPLIED" : "PENDING",
        order,
      };
    });
  } catch (error) {
    throw asApiError(error);
  }
}

/**
 * Storefront: create an order for the company the token resolves to.
 *
 * The company is asserted to be the one the token owns. A `company_id` in the body
 * is passed through only so the database can REFUSE a mismatch — it is never used
 * to select a tenant.
 */
export async function createOrderStorefront(
  env: Pick<Bindings, "DATABASE_URL">,
  token: string,
  body: {
    branch_id: string;
    customer_id?: string | null;
    lines: { variant_id: string; qty: number; unit_price: number }[];
    client_uuid: string;
    company_id?: string;
  },
): Promise<OnlineOrderResult> {
  try {
    return await withSystem(env, async (sql) => {
      const resolved = await sql<{ company: string | null }[]>`
        SELECT fn_resolve_storefront_token(${token})::text AS company
      `;
      const company = resolved[0]?.company;
      if (!company) {
        // One message for "unknown" and "revoked": the caller learns nothing.
        throw Errors.unauthorized("Invalid storefront token.", "STOREFRONT_TOKEN_INVALID");
      }
      if (body.company_id && body.company_id !== company) {
        throw Errors.forbidden("That company is not yours.", "SCOPE_VIOLATION");
      }

      const rows = await sql<{ order_id: string; status: string; order_number: string }[]>`
        SELECT * FROM fn_create_online_order(
          ${body.branch_id}::uuid, ${body.customer_id ?? null}::uuid, ${sql.json(body.lines)},
          'STOREFRONT', ${body.client_uuid}::uuid, ${company}::uuid)
      `;
      const row = rows[0]!;
      const order = await findOrder(sql, row.order_id);
      if (!order) throw Errors.internal("The order vanished after creation.");
      return {
        status: row.status === "ALREADY_APPLIED" ? "ALREADY_APPLIED" : "PENDING",
        order,
      };
    });
  } catch (error) {
    throw asApiError(error);
  }
}

type Transition = "confirm" | "ship" | "deliver" | "cancel" | "pickup";

/** Staff: one of the four lifecycle transitions. */
export async function transitionOrder(
  env: Pick<Bindings, "DATABASE_URL">,
  claims: Claims,
  orderId: string,
  action: Transition,
  extra: { tracking_ref?: string; reason?: string } = {},
): Promise<OnlineOrderResult> {
  assertStaff(claims);
  try {
    return await withRole(env, claims, async (sql) => {
      const rows =
        action === "confirm"
          ? await sql<{ order_id: string; status: string }[]>`
              SELECT * FROM fn_confirm_online_order(${orderId}::uuid)`
          : action === "ship"
            ? await sql<{ order_id: string; status: string }[]>`
                SELECT * FROM fn_ship_online_order(${orderId}::uuid, ${extra.tracking_ref ?? null})`
            : action === "deliver"
              ? await sql<{ order_id: string; status: string }[]>`
                  SELECT * FROM fn_deliver_online_order(${orderId}::uuid)`
              : action === "pickup"
                ? await sql<{ order_id: string; status: string }[]>`
                    SELECT * FROM fn_pickup_online_order(${orderId}::uuid, NULL)`
                : await sql<{ order_id: string; status: string }[]>`
                    SELECT * FROM fn_cancel_online_order(${orderId}::uuid, ${extra.reason ?? "cancelled"})`;

      const row = rows[0]!;
      const order = await findOrder(sql, row.order_id);
      if (!order) throw Errors.notFound("Order");

      return {
        status: row.status === "ALREADY_APPLIED" ? "ALREADY_APPLIED" : "APPLIED",
        order,
      };
    });
  } catch (error) {
    throw asApiError(error);
  }
}

/** Staff: read one order in scope. */
export async function getOrder(
  env: Pick<Bindings, "DATABASE_URL">,
  claims: Claims,
  orderId: string,
): Promise<OnlineOrderRow> {
  try {
    return await withRole(env, claims, async (sql) => {
      const order = await findOrder(sql, orderId);
      if (!order) throw Errors.notFound("Order");
      return order;
    });
  } catch (error) {
    throw asApiError(error);
  }
}
