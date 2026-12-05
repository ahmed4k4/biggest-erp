/**
 * The admin's only door to the API.
 *
 * ## Why a hand-written client and not `@biggest/api-client`
 *
 * That package is a Phase-0 placeholder. More importantly, the admin is a **static
 * export**: it has no server, so every call is made by the browser with the
 * operator's own JWT. That is the whole security model of this app, and it is worth
 * having in one small, readable file rather than behind a generated layer.
 *
 * ## Deployment: one origin, or a proxy
 *
 * A browser enforces **Private Network Access**: a page served from `:3200` may not
 * call an API on `:8787` without a preflight the API does not answer, even when both
 * are `127.0.0.1` ("Permission was denied for this request to access the `loopback`
 * address space"). In production the console and the API sit behind one host
 * (`admin.example.com` + `/v1` proxied), which is why `NEXT_PUBLIC_API_URL` defaults
 * to a relative path in a deployed build. Locally, serve the console from a dev
 * proxy or run the tests with the policy disabled (see `playwright.config.ts`).
 *
 * ## The token
 *
 * Stored in `localStorage` under one key. `localStorage` is readable by any script
 * on the origin, which is why the admin ships **no third-party scripts** and a CSP
 * that forbids inline script. The token is a short-lived access token; a refresh
 * token would be a worse thing to put here, so this app does not keep one — a
 * session that outlives its access token asks the operator to sign in again.
 *
 * ## What is never sent
 *
 * No `service_role` key, no storefront token, no database URL. The client attaches
 * `Authorization: Bearer <jwt>` and nothing else, so every permission decision is
 * the API's RBAC middleware, not this file's opinion.
 */

const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8787").replace(/\/$/, "");
const TOKEN_KEY = "biggest.admin.token";

/* ─────────────────────────────── token ──────────────────────────────────── */

export interface Session {
  token: string;
  expiresAt: number;
  user: {
    id: string;
    phone: string;
    full_name_ar: string;
    full_name_en: string;
    roles: string[];
    branch_ids: string[];
    is_owner: boolean;
  };
}

/**
 * Safe on the server: a static export still renders once during `next build`.
 *
 * `globalThis.localStorage` rather than `window.localStorage`: the test environment
 * has no `window`, and reading through `globalThis` lets the same code path be
 * exercised with a stub — the alternative is a storage layer that is only ever
 * tested in a browser, which is where a regression would go unnoticed.
 */
function storage(): Storage | null {
  const candidate = (globalThis as { localStorage?: Storage }).localStorage;
  if (!candidate) return null;
  try {
    // A locked-down profile throws on access; treat that as "no session".
    candidate.getItem(TOKEN_KEY);
    return candidate;
  } catch {
    return null;
  }
}

export function readSession(): Session | null {
  const raw = storage()?.getItem(TOKEN_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Session;
    if (!parsed.token || !parsed.user) return null;
    // An expired token is no token: the API would 401 anyway, and treating it as
    // signed-in would show an empty dashboard instead of the login screen.
    if (parsed.expiresAt && Date.now() > parsed.expiresAt) {
      storage()?.removeItem(TOKEN_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveSession(session: Session): void {
  storage()?.setItem(TOKEN_KEY, JSON.stringify(session));
}

export function clearSession(): void {
  storage()?.removeItem(TOKEN_KEY);
}

export function getToken(): string | null {
  return readSession()?.token ?? null;
}

/* ─────────────────────────────── errors ─────────────────────────────────── */

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** The API said the caller is not who they claim to be. */
  get isAuthError(): boolean {
    return this.status === 401;
  }

  /** The caller is authenticated but not allowed. The UI must say which. */
  get isForbidden(): boolean {
    return this.status === 403;
  }
}

interface ProblemBody {
  code?: string;
  title?: string;
  detail?: string;
}

/* ─────────────────────────────── request ────────────────────────────────── */

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(init.body ? { "Content-Type": "application/json" } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...((init.headers as Record<string, string> | undefined) ?? {}),
  };

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  } catch {
    throw new ApiError("Could not reach the server.", 0, "NETWORK");
  }

  if (res.status === 401) {
    // A dead session is not an error to retry; it is a reason to sign in again.
    clearSession();
    throw new ApiError("Your session has expired. Please sign in again.", 401, "UNAUTHORIZED");
  }

  if (!res.ok) {
    let body: ProblemBody = {};
    try {
      body = (await res.json()) as ProblemBody;
    } catch {
      /* a non-JSON error body is not worth surfacing */
    }
    throw new ApiError(
      body.detail ?? body.title ?? `Request failed (${res.status}).`,
      res.status,
      body.code ?? "UNKNOWN",
    );
  }

  return (await res.json()) as T;
}

/* ─────────────────────────────── types ──────────────────────────────────── */

export interface Dashboard {
  generated_at: string;
  window_days: number;
  today: { sales: number; gross: number };
  window: { sales: number; gross: number; cancelled: number };
  alerts: { low_stock_in_scope: number; pending_orders: number; confirmed_orders: number };
  customers: number;
  trend: { day: string; gross: number; count: number }[];
}

export interface SaleRow {
  id: string;
  invoice_number: string;
  created_at: string;
  state: string;
  total: number;
  payment_method: string;
  branch_code: string | null;
  cashier_name: string | null;
  line_count: number;
  total_count: number;
}

export interface SaleLine {
  id: string;
  variant_id: string;
  qty: number;
  unit_price: number;
  line_discount: number;
  line_total: number;
  model_code: string | null;
  model_name_en: string | null;
  model_name_ar: string | null;
  sku: string | null;
  size_name_en: string | null;
  color_name_en: string | null;
}

export interface SaleDetail {
  sale: {
    id: string;
    invoice_number: string;
    created_at: string;
    state: string;
    subtotal: number;
    sale_discount: number;
    tax: number;
    total: number;
    paid: number;
    change_due: number;
    payment_method: string;
    branch_code: string | null;
    cashier_name: string | null;
    customer_name: string | null;
    customer_phone: string | null;
  };
  lines: SaleLine[];
  returns: {
    id: string;
    reference: string;
    total_refund: number;
    reason: string;
    created_at: string;
  }[];
}

export interface InventoryRow {
  variant_id: string;
  sku: string;
  model_code: string;
  name_en: string;
  name_ar: string;
  color_name: string;
  color_hex: string;
  size_name: string;
  on_hand: number;
  low: boolean;
}

export interface ModelRow {
  id: string;
  code: string;
  name_ar: string;
  name_en: string;
  category_id: string;
  sale_price: number;
  is_active: boolean;
  created_at: string;
  variant_count: number;
}

export interface CategoryRow {
  id: string;
  slug: string;
  name_ar: string;
  name_en: string;
  sort_order: number;
}

export interface ColorRow {
  id: string;
  code: string;
  name_ar: string;
  name_en: string;
  hex: string;
}

export interface SizeRow {
  id: string;
  code: string;
  name_ar: string;
  name_en: string;
  sort_order: number;
}

export interface BranchRow {
  id: string;
  code: string;
  name_ar: string;
  name_en: string;
  city_ar: string;
  city_en: string;
}

export interface WarehouseRow {
  id: string;
  code: string;
  name_ar: string;
  name_en: string;
  kind: string;
  is_active: boolean;
}

export interface SettingRow {
  key: string;
  label_ar: string;
  label_en: string;
  description_ar: string | null;
  description_en: string | null;
  level: string;
  value_type: string;
  group_key: string;
  sort_order: number;
  current_version: number | null;
  current_value: unknown;
  effective_at: string | null;
}

export interface CustomerRow {
  id: string;
  phone: string;
  full_name_ar: string;
  full_name_en: string;
  created_at: string;
}

/* ─────────────────────────────── endpoints ──────────────────────────────── */

interface LoginResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  user: Session["user"];
}

export async function login(phone: string, pin: string): Promise<Session> {
  // `POST /v1/auth/login` is idempotent-protected like every write: the header is
  // mandatory on the server (D-53), and a login is a write it must accept.
  const body = await request<LoginResponse>("/v1/auth/login", {
    method: "POST",
    headers: { "X-Idempotency-Key": crypto.randomUUID() },
    body: JSON.stringify({ phone, pin }),
  });
  const session: Session = {
    token: body.access_token,
    expiresAt: Date.now() + Math.max(0, body.expires_in - 30) * 1000,
    user: body.user,
  };
  saveSession(session);
  return session;
}

export function me() {
  return request<Session["user"]>("/v1/auth/me");
}

export function dashboard(days = 30) {
  return request<{ data: Dashboard }>(`/v1/reports/dashboard?days=${days}`).then((r) => r.data);
}

export function sales(params: { state?: string; limit?: number; offset?: number } = {}) {
  const q = new URLSearchParams();
  if (params.state) q.set("state", params.state);
  q.set("limit", String(params.limit ?? 25));
  q.set("offset", String(params.offset ?? 0));
  return request<{ data: SaleRow[]; pagination: { total: number } }>(`/v1/reports/sales?${q}`);
}

export function saleDetail(id: string) {
  return request<{ data: SaleDetail }>(`/v1/reports/sales/${id}`).then((r) => r.data);
}

export function inventory(warehouseId: string, q?: string) {
  const params = new URLSearchParams({ warehouse_id: warehouseId, limit: "200" });
  if (q) params.set("q", q);
  return request<{ data: InventoryRow[] }>(`/v1/reports/inventory?${params}`).then((r) => r.data);
}

export function models(params: { q?: string; categoryId?: string } = {}) {
  const q = new URLSearchParams({ limit: "100" });
  if (params.q) q.set("q", params.q);
  if (params.categoryId) q.set("category_id", params.categoryId);
  return request<{ data: ModelRow[] }>(`/v1/catalog/models?${q}`).then((r) => r.data);
}

export function categories() {
  return request<{ data: CategoryRow[] }>("/v1/catalog/categories").then((r) => r.data);
}

export function colors() {
  return request<{ data: ColorRow[] }>("/v1/catalog/colors").then((r) => r.data);
}

export function sizes() {
  return request<{ data: SizeRow[] }>("/v1/catalog/sizes").then((r) => r.data);
}

export function branches() {
  return request<{ data: BranchRow[] }>("/v1/branches").then((r) => r.data);
}

export function warehouses(branchId: string) {
  // There is no flat `/v1/warehouses`; the branch read returns its warehouses, which
  // is also the read that proves the caller may see that branch.
  return request<{ warehouses: WarehouseRow[] }>(`/v1/branches/${branchId}`).then(
    (r) => r.warehouses,
  );
}

export function customers(q?: string) {
  const params = new URLSearchParams({ limit: "50" });
  if (q) params.set("q", q);
  return request<{ data: CustomerRow[] }>(`/v1/customers?${params}`).then((r) => r.data);
}

export function settings() {
  return request<{ data: SettingRow[] }>("/v1/settings").then((r) => r.data);
}

export function updateSetting(key: string, payload: unknown) {
  return request<{ key: string; version: number }>(
    `/v1/settings/${encodeURIComponent(key)}/versions`,
    {
      method: "POST",
      body: JSON.stringify({ payload }),
    },
  );
}

/** A transfer is a DOCUMENT: this creates it in DRAFT; stock moves on approve+ship. */
export function createTransfer(input: {
  sourceWarehouseId: string;
  destinationWarehouseId: string;
  lines: { variant_id: string; qty: number }[];
}) {
  return request<{ transfer: { id: string; reference: string; state: string } }>("/v1/transfers", {
    method: "POST",
    body: JSON.stringify({
      client_uuid: crypto.randomUUID(),
      source_warehouse_id: input.sourceWarehouseId,
      destination_warehouse_id: input.destinationWarehouseId,
      lines: input.lines,
      happened_at_device: new Date().toISOString(),
    }),
  });
}

export function returnSale(
  saleId: string,
  input: { lines: { sale_line_id: string; qty: number }[]; reason: string },
) {
  return request<{ return_id: string; status: string }>(`/v1/sales/${saleId}/returns`, {
    method: "POST",
    headers: { "X-Idempotency-Key": crypto.randomUUID() },
    body: JSON.stringify({ ...input, client_uuid: crypto.randomUUID() }),
  });
}

/** Piastres → `E£ 1,234.00`. The one place the division by 100 happens. */
export function money(piastres: number): string {
  return `E£ ${(piastres / 100).toLocaleString("en-EG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}
