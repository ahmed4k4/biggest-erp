/**
 * Storefront API client.
 *
 * ## What this talks to
 *
 * Only `/v1/storefront/*` (catalogue, anonymous) and `/v1/online-orders` (checkout).
 * The storefront token is a *public* credential: it is shipped in the bundle and
 * every browser can read it, so it must never reach a route that treats it as
 * staff authority. The API enforces that split server-side; this module keeps the
 * client honest about which endpoints it is allowed to name.
 *
 * ## Failure shape
 *
 * Every function throws `StorefrontError` carrying the API's machine-readable
 * `code`, so a page can distinguish `OUT_OF_STOCK` from a network blip and say
 * something useful instead of "something went wrong".
 */

const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8787").replace(/\/$/, "");

/**
 * The storefront token.
 *
 * `NEXT_PUBLIC_*` is inlined into the bundle **on purpose**: the API treats it as a
 * public, tenant-pinning credential with read-only reach, not as a secret (D-74).
 * Nothing else from the environment is exposed to the client.
 */
export const STOREFRONT_TOKEN = process.env.NEXT_PUBLIC_STOREFRONT_TOKEN ?? "";

/** Where product images are served from; empty means "render a placeholder". */
export const IMAGE_BASE = (process.env.NEXT_PUBLIC_IMAGE_BASE ?? "").replace(/\/$/, "");

/** The phone number the checkout hands the order to, in international form. */
export const STORE_PHONE = process.env.NEXT_PUBLIC_STORE_PHONE ?? "201000000000";

export class StorefrontError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code: string, status: number) {
    super(message);
    this.name = "StorefrontError";
    this.code = code;
    this.status = status;
  }
}

interface ProblemBody {
  code?: string;
  title?: string;
  detail?: string;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        Accept: "application/json",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        "X-Storefront-Token": STOREFRONT_TOKEN,
        ...(init.headers ?? {}),
      },
      // Catalogue reads are public and cheap to revalidate; a cart submission must
      // never be replayed from the HTTP cache.
      cache: init.method && init.method !== "GET" ? "no-store" : "force-cache",
    });
  } catch {
    throw new StorefrontError("Could not reach the store.", "NETWORK", 0);
  }

  if (!res.ok) {
    let body: ProblemBody = {};
    try {
      body = (await res.json()) as ProblemBody;
    } catch {
      /* a non-JSON error body is not worth surfacing */
    }
    throw new StorefrontError(
      body.detail ?? body.title ?? `Request failed (${res.status}).`,
      body.code ?? "UNKNOWN",
      res.status,
    );
  }

  return (await res.json()) as T;
}

/* ───────────────────────────────── types ────────────────────────────────── */

export interface Category {
  id: string;
  slug: string;
  name_ar: string;
  name_en: string;
  model_count: number;
}

export interface ProductSummary {
  id: string;
  code: string;
  name_ar: string;
  name_en: string;
  category_id: string;
  /** Piastres. The UI divides by 100 exactly once, at the edge. */
  sale_price: number;
  hero_image_key: string | null;
  variant_count: number;
  in_stock: boolean;
}

export interface ProductVariant {
  id: string;
  sku: string;
  color_id: string;
  color_code: string;
  color_name_ar: string;
  color_name_en: string;
  color_hex: string;
  size_id: string;
  size_code: string;
  size_name_ar: string;
  size_name_en: string;
  available: boolean;
}

export interface ProductDetail extends ProductSummary {
  description_ar: string | null;
  description_en: string | null;
  category_slug: string;
  category_name_ar: string;
  category_name_en: string;
  images: {
    id: string;
    key: string;
    width: number | null;
    height: number | null;
    alt_ar: string | null;
    alt_en: string | null;
  }[];
  variants: ProductVariant[];
}

export interface ModelPage {
  models: ProductSummary[];
  total: number;
}

/** A branch the shopper can attach the order to. */
export interface Branch {
  id: string;
  code: string;
  name_ar: string;
  name_en: string;
  city_ar: string | null;
  city_en: string | null;
}

export interface OrderLine {
  variant_id: string;
  qty: number;
  unit_price: number;
}

export interface CreatedOrder {
  status: "PENDING" | "ALREADY_APPLIED";
  order: {
    id: string;
    order_number: string;
    state: string;
    branch_id: string;
    total: string;
  };
}

/* ─────────────────────────────── endpoints ──────────────────────────────── */

export function getCategories(): Promise<Category[]> {
  return request<{ categories: Category[] }>("/v1/storefront/categories").then((r) => r.categories);
}

export function getModels(
  query: {
    limit?: number;
    offset?: number;
    categoryId?: string | null;
    search?: string | null;
  } = {},
): Promise<ModelPage> {
  const params = new URLSearchParams();
  params.set("limit", String(query.limit ?? 24));
  params.set("offset", String(query.offset ?? 0));
  if (query.categoryId) params.set("category_id", query.categoryId);
  if (query.search) params.set("search", query.search);
  return request<ModelPage>(`/v1/storefront/models?${params.toString()}`);
}

export function getProduct(id: string): Promise<ProductDetail> {
  return request<{ model: ProductDetail }>(`/v1/storefront/models/${id}`).then((r) => r.model);
}

/**
 * The tenant's branches.
 *
 * Checkout must send a `branch_id`, and a browser cannot know a UUID. This list is
 * the tenant's shop windows — public by nature — and the API scopes it to the token.
 */
export function getBranches(): Promise<Branch[]> {
  return request<{ branches: Branch[] }>("/v1/storefront/branches").then((r) => r.branches);
}

/**
 * Place an order.
 *
 * `branch_id` is a branch the shopper picks at checkout; the API validates it
 * belongs to the token's tenant. `client_uuid` makes the submission idempotent, so
 * a double-tap or a retry after a timeout cannot create a second order.
 */
export function createOrder(input: {
  branchId: string;
  lines: OrderLine[];
  clientUuid: string;
}): Promise<CreatedOrder> {
  return request<CreatedOrder>("/v1/online-orders", {
    method: "POST",
    headers: { "X-Idempotency-Key": input.clientUuid },
    body: JSON.stringify({
      branch_id: input.branchId,
      lines: input.lines,
      client_uuid: input.clientUuid,
    }),
  });
}

/** Build an absolute URL for a stored image key, or `null` when none is configured. */
export function imageUrl(key: string | null | undefined): string | null {
  if (!key) return null;
  if (/^https?:\/\//.test(key)) return key;
  return IMAGE_BASE ? `${IMAGE_BASE}/${key.replace(/^\//, "")}` : null;
}
