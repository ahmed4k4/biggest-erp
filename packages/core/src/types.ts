/**
 * Domain types shared by every surface (store, admin, branch agent, API worker).
 *
 * This package is intentionally dependency-free and side-effect-free: types
 * plus tiny pure helpers only. It is the contract that services/api will
 * implement in the next phase.
 */

/* ------------------------------------------------------------------ ids ---- */

/** Branded id aliases so a ProductId can never be passed where a BranchId is
 * expected (a real class of bugs once the API lands). */
export type Brand<T, B extends string> = T & { readonly __brand: B };

export type ProductId = Brand<string, "ProductId">;
export type VariantId = Brand<string, "VariantId">;
export type SkuId = Brand<string, "SkuId">;
export type BranchId = Brand<string, "BranchId">;
export type OrderId = Brand<string, "OrderId">;
export type StaffId = Brand<string, "StaffId">;

/** ISO-8601 timestamp in UTC, e.g. "2026-11-26T09:41:00.000Z". */
export type IsoDateTime = Brand<string, "IsoDateTime">;

/** Money is always integer minor units (piastres). Never a float. */
export type MinorUnits = Brand<number, "MinorUnits">;

/* --------------------------------------------------------------- catalog --- */

export type Category = "tailoring" | "shirts" | "outerwear" | "trousers" | "accessories";

export type Size = "XS" | "S" | "M" | "L" | "XL" | "XXL" | "3XL" | `W${number}xL${number}`;

export type Colorway = {
  /** Stable key, e.g. "ink". */
  key: string;
  nameAr: string;
  nameEn: string;
  /** Swatch hex; the only place a raw hex is allowed outside tokens. */
  hex: string;
};

export type ProductVariant = {
  id: VariantId;
  sku: string;
  size: Size;
  colorKey: string;
  price: MinorUnits;
  /** Optional markdown price, always < price. */
  compareAtPrice?: MinorUnits;
};

export type Product = {
  id: ProductId;
  slug: string;
  nameAr: string;
  nameEn: string;
  category: Category;
  descriptionAr: string;
  descriptionEn: string;
  /** Placeholder art token until real photography exists. */
  image: { kind: "block"; tone: "ink" | "sand" | "paper" | "line" };
  variants: readonly ProductVariant[];
  colorways: readonly Colorway[];
  isNew?: boolean;
  isSoldOut?: boolean;
};

/* -------------------------------------------------------------- branches --- */

export type Branch = {
  id: BranchId;
  code: string;
  nameAr: string;
  nameEn: string;
  cityAr: string;
  cityEn: string;
  phone: string;
  opensAt: string;
  closesAt: string;
  isActive: boolean;
};

export type StockLevel = {
  sku: string;
  branchId: BranchId;
  onHand: number;
  reserved: number;
  /** onHand - reserved, never negative. */
  available: number;
  reorderPoint: number;
};

/* ---------------------------------------------------------------- orders --- */

export type OrderStatus = "completed" | "pending" | "refunded" | "void";

export type OrderLine = {
  sku: string;
  productNameAr: string;
  productNameEn: string;
  quantity: number;
  unitPrice: MinorUnits;
  lineTotal: MinorUnits;
};

export type Order = {
  id: OrderId;
  reference: string;
  branchId: BranchId;
  staffId: StaffId;
  status: OrderStatus;
  lines: readonly OrderLine[];
  subtotal: MinorUnits;
  discount: MinorUnits;
  tax: MinorUnits;
  total: MinorUnits;
  createdAt: IsoDateTime;
};

/* -------------------------------------------------------------- counters --- */

export type Kpi = {
  label: string;
  value: number;
  delta?: number;
};

export type PeriodRange = "today" | "week" | "month";
