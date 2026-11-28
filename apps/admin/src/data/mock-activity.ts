/**
 * Mock operational data for the console shell.
 *
 * Nothing here is fetched: the API phase replaces these fixtures with
 * `api.listOrders()` / `api.dashboardSummary()`. Shapes deliberately mirror the
 * contracts in @biggest/core so the swap is a one-line change per surface.
 */

export type ActivityRow = {
  reference: string;
  branchAr: string;
  branchEn: string;
  items: number;
  total: number;
  status: "completed" | "pending" | "refunded" | "void";
  at: string;
};

export const mockActivity: readonly ActivityRow[] = [
  {
    reference: "BG-10482",
    branchAr: "التحرير",
    branchEn: "Tahrir",
    items: 3,
    total: 12450,
    status: "completed",
    at: "2026-11-26T19:31:00Z",
  },
  {
    reference: "BG-10481",
    branchAr: "سيتي ستارز",
    branchEn: "City Stars",
    items: 1,
    total: 8950,
    status: "completed",
    at: "2026-11-26T19:12:00Z",
  },
  {
    reference: "BG-10480",
    branchAr: "سان ستيفانو",
    branchEn: "San Stefano",
    items: 2,
    total: 3100,
    status: "pending",
    at: "2026-11-26T18:58:00Z",
  },
  {
    reference: "BG-10479",
    branchAr: "الميراث",
    branchEn: "El Miraath",
    items: 5,
    total: 6720,
    status: "completed",
    at: "2026-11-26T18:40:00Z",
  },
  {
    reference: "BG-10478",
    branchAr: "المنصورة",
    branchEn: "El Mansoura",
    items: 1,
    total: 1250,
    status: "refunded",
    at: "2026-11-26T18:22:00Z",
  },
  {
    reference: "BG-10477",
    branchAr: "التحرير",
    branchEn: "Tahrir",
    items: 4,
    total: 15300,
    status: "completed",
    at: "2026-11-26T17:55:00Z",
  },
  {
    reference: "BG-10476",
    branchAr: "سيتي ستارز",
    branchEn: "City Stars",
    items: 2,
    total: 4200,
    status: "void",
    at: "2026-11-26T17:31:00Z",
  },
  {
    reference: "BG-10475",
    branchAr: "سان ستيفانو",
    branchEn: "San Stefano",
    items: 6,
    total: 21800,
    status: "completed",
    at: "2026-11-26T17:02:00Z",
  },
];

/** KPI figures for the empty dashboard (period = today). */
export const mockKpis = {
  netRevenue: 248_400,
  orderCount: 86,
  averageBasket: 2_888,
  lowStockCount: 14,
  deltas: {
    netRevenue: 0.128,
    orderCount: 0.042,
    averageBasket: -0.031,
    lowStockCount: 0.27,
  },
} as const;

/** Sparkline points (0–100) for the revenue KPI tile. */
export const revenueSpark: readonly number[] = [18, 26, 22, 34, 30, 44, 38, 52, 47, 61, 55, 72];
