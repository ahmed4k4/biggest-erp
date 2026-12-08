/**
 * The renderer's only way to talk to the till.
 *
 * All calls are relative (`/api/...`): in production that is the local Hono server
 * on 127.0.0.1:4000; in `pnpm dev` it is the Vite proxy, which forwards to the same
 * server. The renderer therefore never holds a hostname, a port or a token.
 */

export interface CatalogItem {
  variantId: string;
  sku: string;
  barcode: string | null;
  modelId: string;
  modelCode: string;
  nameAr: string;
  nameEn: string;
  salePrice: number;
  categoryId: string;
  categoryName: string;
  colorName: string;
  colorHex: string;
  sizeName: string;
  imageKey: string | null;
  stock: number;
}

export interface SaleResult {
  saleId: string;
  invoiceNumber: string;
  subtotal: number;
  total: number;
  changeDue: number;
  clientUuid: string;
}

export interface RecentSale {
  id: string;
  invoiceNumber: string;
  total: number;
  paymentMethod: string;
  createdAt: string;
  syncedAt: string | null;
  lines: number;
}

export interface StatusPayload {
  online: boolean;
  pending: number;
  failed: number;
  lastSeq: number;
  lastPullAt: string | null;
  lastPushAt: string | null;
  lastError: string | null;
  deviceId: string | null;
  paired: boolean;
  identity: {
    branchCode: string;
    deviceLabel: string;
    branchId: string;
  } | null;
}

export interface LoggedInUser {
  id: string;
  phone: string;
  fullNameAr: string;
  fullNameEn: string;
  isOwner: boolean;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
    readonly detail?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(init.headers ?? {}),
    },
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(
      String(body.title ?? body.message ?? `Request failed (${res.status})`),
      String(body.code ?? "UNKNOWN"),
      res.status,
      body.detail,
    );
  }
  return body as T;
}

export const api = {
  status: () => request<StatusPayload>("/api/status"),

  login: (phone: string, pin: string) =>
    request<{ user: LoggedInUser }>("/api/login", {
      method: "POST",
      body: JSON.stringify({ phone, pin }),
    }),

  catalog: (query?: string) =>
    request<{ items: CatalogItem[]; warehouseId: string }>(
      query ? `/api/catalog?q=${encodeURIComponent(query)}` : "/api/catalog",
    ),

  scan: (code: string) =>
    request<{ item: CatalogItem }>(`/api/scan?code=${encodeURIComponent(code)}`),

  createSale: (input: {
    cashierId: string | null;
    customerId: string | null;
    paymentMethod: "CASH" | "CARD";
    cashReceived?: number;
    saleDiscount?: number;
    lines: { variantId: string; qty: number; unitPrice: number }[];
  }) =>
    request<{ sale: SaleResult }>("/api/sales", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  recentSales: () => request<{ sales: RecentSale[] }>("/api/sales/recent"),

  printReceipt: (saleId: string) =>
    request<{ ok: boolean }>(`/api/sales/${saleId}/print`, { method: "POST" }),

  testPrint: () => request<{ ok: boolean }>("/api/print/test", { method: "POST" }),

  syncNow: () => request<{ status: StatusPayload }>("/api/sync/now", { method: "POST" }),

  /* ── hardware diagnostics (D-86) ─────────────────────────────────────────── */

  /** One labelled sample to the printer. `sample` is the closed set the server accepts. */
  printSample: (sample: PrintSample, iface: PrinterInterface) =>
    request<{ ok: boolean; sample: PrintSample; bytes: number }>("/api/diagnostics/print", {
      method: "POST",
      body: JSON.stringify({ sample, interface: iface }),
    }),

  printerInfo: () =>
    request<{ connected: boolean; interface: string | null; width: number }>(
      "/api/diagnostics/printer",
    ),

  /** Does a scanned code resolve in this branch? Same lookup as a real scan. */
  diagnosticsScan: (code: string) =>
    request<{
      found: boolean;
      code: string;
      product?: { nameEn: string; sizeName: string; colorName: string; stock: number };
    }>(`/api/diagnostics/scan?code=${encodeURIComponent(code)}`),

  etaSetting: () => request<{ enabled: boolean }>("/api/settings/eta"),

  setEta: (enabled: boolean) =>
    request<{ enabled: boolean }>("/api/settings/eta", {
      method: "POST",
      body: JSON.stringify({ enabled }),
    }),
};

/** The printer's physical connection, as the diagnostics screen asks for it. */
export type PrinterInterface = "usb" | "network";

/** The four proofs a printer has to pass. */
export type PrintSample = "receipt" | "qr" | "barcode" | "arabic";

/** Piastres → `E£ 1,234.00`. The single place the division by 100 happens. */
export function money(piastres: number): string {
  const pounds = piastres / 100;
  return `E£ ${pounds.toLocaleString("en-EG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
