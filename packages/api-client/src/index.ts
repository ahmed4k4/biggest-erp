/**
 * @biggest/api-client — the typed contract for the BIGGEST API Worker.
 *
 * PHASE NOTE: services/api is not implemented yet. This module defines the
 * *shape* of the API (routes, payloads, errors) so apps and the worker can be
 * built against one source of truth. Every function throws
 * `NotImplementedError` until the worker lands.
 *
 * Design rules (carried into the real implementation):
 *  - One `RequestContext` threaded through, so auth/branch scoping is explicit.
 *  - Results are discriminated unions: `{ ok: true, data } | { ok: false, error }`.
 *    No throwing for expected failures (404, 409, offline).
 *  - Every list endpoint takes a cursor, never an offset — branch sync must be
 *    resumable after a dropped connection.
 */
import type {
  Branch,
  BranchId,
  Order,
  Product,
  ProductId,
  StockLevel,
  PeriodRange,
} from "@biggest/core";

/* ------------------------------------------------------------------ errors -- */

export const API_ERROR_CODES = [
  "unauthenticated",
  "forbidden",
  "not_found",
  "conflict",
  "validation_failed",
  "rate_limited",
  "server_error",
  "offline",
  "not_implemented",
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export type ApiError = {
  code: ApiErrorCode;
  message: string;
  /** Field-level detail for form mapping. */
  fields?: Record<string, string>;
  /** Correlation id from the worker logs. */
  requestId?: string;
};

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError };

export class NotImplementedError extends Error {
  readonly code = "not_implemented" as const;
  constructor(endpoint: string) {
    super(`${endpoint} is not implemented yet (API phase pending).`);
    this.name = "NotImplementedError";
  }
}

/* --------------------------------------------------------------- context --- */

export type AuthContext = {
  /** Bearer token issued by the worker after the auth phase. */
  token: string;
  /** Branch the operator is scoped to; null for head-office roles. */
  branchId: BranchId | null;
  role: "cashier" | "manager" | "admin";
};

export type RequestContext = {
  baseUrl: string;
  auth: AuthContext | null;
  /** AbortSignal so a screen change cancels in-flight work. */
  signal?: AbortSignal;
};

export type CursorPage<T> = {
  items: readonly T[];
  /** Opaque cursor for the next page; null when exhausted. */
  nextCursor: string | null;
};

/* ---------------------------------------------------------------- routes --- */

/** The route surface the worker will expose. */
export interface BiggestApi {
  /* catalog */
  listProducts(
    ctx: RequestContext,
    params?: { cursor?: string; limit?: number },
  ): Promise<ApiResult<CursorPage<Product>>>;
  getProduct(ctx: RequestContext, id: ProductId): Promise<ApiResult<Product>>;

  /* branches + stock */
  listBranches(ctx: RequestContext): Promise<ApiResult<readonly Branch[]>>;
  listStock(ctx: RequestContext, branchId: BranchId): Promise<ApiResult<readonly StockLevel[]>>;

  /* sales */
  listOrders(
    ctx: RequestContext,
    params?: { branchId?: BranchId; cursor?: string },
  ): Promise<ApiResult<CursorPage<Order>>>;
  getOrder(ctx: RequestContext, id: string): Promise<ApiResult<Order>>;

  /* reporting */
  dashboardSummary(ctx: RequestContext, range: PeriodRange): Promise<ApiResult<DashboardSummary>>;
}

export type DashboardSummary = {
  netRevenue: number;
  orderCount: number;
  averageBasket: number;
  lowStockCount: number;
  /** Percentage deltas vs. the previous window, as ratios (0.128 = +12.8%). */
  deltas: { netRevenue: number; orderCount: number; averageBasket: number; lowStockCount: number };
};

/* ---------------------------------------------------------------- client --- */

/**
 * createApiClient — placeholder factory.
 *
 * When the worker exists, this is where `fetch` + JSON decoding + error
 * mapping goes. For now it wires the base URL and returns an object whose
 * every method resolves to a `not_implemented` ApiResult, so UI code can be
 * written, typed and tested against the real contract today.
 */
export function createApiClient(options: {
  baseUrl: string;
  auth?: AuthContext | null;
}): BiggestApi {
  if (!options.baseUrl) throw new Error("createApiClient requires a baseUrl");

  const notImplemented = <T>(endpoint: string): Promise<ApiResult<T>> =>
    Promise.resolve({
      ok: false,
      error: { code: "not_implemented", message: new NotImplementedError(endpoint).message },
    });

  return {
    listProducts: () => notImplemented("GET /v1/products"),
    getProduct: () => notImplemented("GET /v1/products/:id"),
    listBranches: () => notImplemented("GET /v1/branches"),
    listStock: () => notImplemented("GET /v1/branches/:id/stock"),
    listOrders: () => notImplemented("GET /v1/orders"),
    getOrder: () => notImplemented("GET /v1/orders/:id"),
    dashboardSummary: () => notImplemented("GET /v1/reports/summary"),
  };
}
