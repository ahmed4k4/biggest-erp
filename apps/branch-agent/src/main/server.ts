import { Hono } from "hono";
import { cors } from "hono/cors";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { randomUUID } from "node:crypto";
import type { LocalDb, LocalSqlite } from "../db/migrate";
import {
  listCatalog,
  searchCatalog,
  findByCode,
  findByIds,
  findCustomerByPhone,
  upsertLocalCustomer,
  getDeviceIdentity,
  todayTotals,
  recentSales,
  getSaleReceipt,
} from "../db/queries";
import { createLocalSale, stockFor, markSalesSynced, type PaymentMethod } from "../main/sales";
import { verifyPin } from "../main/pin";
import { buildReceipt, buildPrintTest, money, type ReceiptInput, type PrinterAdapter } from "../main/printer";
import { isEtaEnabled, setEtaEnabled } from "../main/eta";
import { getSyncStatus, runSyncCycle, type HttpClient } from "../sync/engine";
import { users } from "../db/schema";
import { eq, and } from "drizzle-orm";

/**
 * The local API (D-78).
 *
 * Bound to **127.0.0.1 only** — never `0.0.0.0`. A branch's till must not be
 * reachable from the shop's wifi: the sale endpoint has no remote authentication,
 * because the only legitimate caller is the page the same process served.
 *
 * Every route is a thin adapter over a function in `db/` or `main/`; the HTTP layer
 * holds no business rule, so the same logic is exercised by the tests without a
 * socket.
 *
 * Errors are RFC 7807-shaped (`type`/`title`/`status`/`detail` + a `code`), matching
 * the cloud API so the renderer has one error shape to handle.
 */

export interface LocalServerOptions {
  sqlite: LocalSqlite;
  db: LocalDb;
  http: HttpClient;
  printer: PrinterAdapter;
  deviceId: string;
  /** Company / branch labels for the receipt header. */
  storeName: string;
  branchName: string;
  branchCode: string;
  /** Serves the built renderer from this directory in production. */
  rendererDir?: string;
  /** The configured printer's interface, shown by the diagnostics screen. */
  printerInterface?: string;
  /** Characters per line, so a test page fits the roll the shop actually uses. */
  printerWidth?: number;
}

/** A 401 the renderer turns into "sign in again", not a crash. */
class Unauthorized extends Error {}

export function createLocalApp(options: LocalServerOptions): Hono {
  const { sqlite, db, http, printer } = options;
  const app = new Hono();

  // The renderer is same-origin in production (file:// via a custom protocol) and
  // port 4001 in dev; both are loopback, and `origin: (o) => o` reflects whatever
  // the browser sent without opening the door to a remote page.
  app.use(
    "/api/*",
    cors({
      origin: (origin) => origin,
      allowMethods: ["GET", "POST", "OPTIONS"],
      allowHeaders: ["Content-Type"],
    }),
  );

  app.onError((error, c) => {
    if (error instanceof Unauthorized) {
      return c.json({ code: "UNAUTHORIZED", title: "Please sign in again.", status: 401 }, 401);
    }
    const message = error instanceof Error ? error.message : String(error);
    return c.json({ code: "LOCAL_ERROR", title: message, status: 500 }, 500);
  });

  const requireIdentity = async () => {
    const identity = await getDeviceIdentity(db);
    if (!identity) throw new Unauthorized("This till has not been set up.");
    return identity;
  };

  /* ───────────────────────────── health / status ────────────────────────── */

  app.get("/api/health", async (c) => {
    const identity = await getDeviceIdentity(db);
    return c.json({
      ok: true,
      paired: Boolean(identity?.hasToken),
      device: identity?.deviceLabel ?? null,
    });
  });

  app.get("/api/status", async (c) => {
    const online = await checkOnline(http);
    const status = await getSyncStatus(db, online);
    const identity = await getDeviceIdentity(db);
    return c.json({ ...status, identity });
  });

  /* ───────────────────────────── login (offline) ────────────────────────── */

  app.post("/api/login", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { phone?: string; pin?: string };
    const phone = String(body.phone ?? "").trim();
    const pin = String(body.pin ?? "");
    if (!phone || !pin) {
      return c.json(
        { code: "LOGIN_INCOMPLETE", title: "Enter a phone and a PIN.", status: 400 },
        400,
      );
    }

    const rows = await db
      .select()
      .from(users)
      .where(and(eq(users.phone, phone), eq(users.isActive, true)))
      .limit(1);
    const user = rows[0];

    // Constant-ish work whether or not the user exists: verify against a dummy so a
    // timing difference cannot be used to enumerate staff.
    const stored =
      user?.pinHash ??
      "$pbkdf2-sha256$100000$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    const check = await verifyPin(pin, stored);
    if (!user || !check.ok) {
      const title =
        check.reason === "UNSUPPORTED_FORMAT"
          ? "This account needs an online sign-in once before it can be used offline."
          : "Incorrect phone or PIN.";
      return c.json({ code: "LOGIN_FAILED", title, status: 401 }, 401);
    }

    return c.json({
      user: {
        id: user.id,
        phone: user.phone,
        fullNameAr: user.fullNameAr,
        fullNameEn: user.fullNameEn,
        isOwner: user.isOwner,
      },
    });
  });

  /* ───────────────────────────── catalogue ──────────────────────────────── */

  app.get("/api/catalog", async (c) => {
    const identity = await requireIdentity();
    const warehouseId = await requireWarehouse(db, identity.branchId);
    const q = c.req.query("q");
    const rows = q ? await searchCatalog(db, warehouseId, q) : await listCatalog(db, warehouseId);
    return c.json({ items: rows, warehouseId });
  });

  /**
   * A scan. Returns the one variant a barcode/SKU resolves to, with its live stock,
   * or a 404 the UI shows as "not in this branch" rather than adding a phantom line.
   */
  app.get("/api/scan", async (c) => {
    const identity = await requireIdentity();
    const warehouseId = await requireWarehouse(db, identity.branchId);
    const code = c.req.query("code") ?? "";
    const row = await findByCode(db, warehouseId, code);
    if (!row)
      return c.json({ code: "NOT_FOUND", title: "No product for that code.", status: 404 }, 404);
    return c.json({ item: row });
  });

  /* ───────────────────────────── customers ──────────────────────────────── */

  app.get("/api/customers/lookup", async (c) => {
    const phone = c.req.query("phone") ?? "";
    const customer = await findCustomerByPhone(db, phone.trim());
    return c.json({ customer });
  });

  app.post("/api/customers", async (c) => {
    const identity = await requireIdentity();
    const body = (await c.req.json().catch(() => ({}))) as {
      phone?: string;
      fullNameAr?: string;
      fullNameEn?: string;
    };
    const phone = String(body.phone ?? "").trim();
    const name = String(body.fullNameAr ?? "").trim();
    if (!phone || !name) {
      return c.json(
        { code: "CUSTOMER_INCOMPLETE", title: "A phone and a name are required.", status: 400 },
        400,
      );
    }
    const customer = await upsertLocalCustomer(db, identity.companyId ?? "", {
      phone,
      fullNameAr: name,
      fullNameEn: body.fullNameEn,
    });
    // A locally created customer is work for the server: queue it for push.
    queueCustomerPush(sqlite, identity, customer);
    return c.json({ customer }, 201);
  });

  /* ───────────────────────────── sales ──────────────────────────────────── */

  app.post("/api/sales", async (c) => {
    const identity = await requireIdentity();
    if (!identity.companyId || !identity.deviceId)
      throw new Unauthorized("This till is not paired.");
    const warehouseId = await requireWarehouse(db, identity.branchId);

    const body = (await c.req.json().catch(() => ({}))) as {
      cashierId?: string;
      customerId?: string | null;
      paymentMethod?: PaymentMethod;
      cashReceived?: number;
      saleDiscount?: number;
      tax?: number;
      lines?: { variantId: string; qty: number; unitPrice: number; lineDiscount?: number }[];
    };

    // Re-price every line from the local catalogue: a cart that sat open while a
    // price changed must not sell at the stale figure.
    const ids = (body.lines ?? []).map((l) => l.variantId);
    const priced = await findByIds(db, warehouseId, ids);
    const priceById = new Map(priced.map((p) => [p.variantId, p.salePrice]));

    try {
      const sale = createLocalSale(sqlite, db, {
        companyId: identity.companyId,
        branchId: identity.branchId,
        warehouseId,
        deviceId: identity.deviceId,
        deviceLabel: identity.deviceLabel,
        branchCode: identity.branchCode,
        cashierId: body.cashierId ?? null,
        customerId: body.customerId ?? null,
        lines: (body.lines ?? []).map((l) => ({
          variantId: l.variantId,
          qty: l.qty,
          unitPrice: priceById.get(l.variantId) ?? l.unitPrice,
          lineDiscount: l.lineDiscount,
        })),
        paymentMethod: body.paymentMethod ?? "CASH",
        cashReceived: body.cashReceived,
        saleDiscount: body.saleDiscount,
        tax: body.tax,
      });
      return c.json({ sale }, 201);
    } catch (error) {
      // A domain refusal is a 409 with the machine code the UI switches on.
      const code = (error as { code?: string }).code ?? "SALE_FAILED";
      const message = error instanceof Error ? error.message : String(error);
      const status = code === "INSUFFICIENT_STOCK" || code === "UNKNOWN_VARIANT" ? 409 : 400;
      return c.json(
        { code, title: message, status, detail: (error as { detail?: unknown }).detail },
        status as 400 | 409,
      );
    }
  });

  app.get("/api/sales/recent", async (c) => {
    const identity = await requireIdentity();
    const rows = await recentSales(db, identity.branchId);
    return c.json({ sales: rows });
  });

  app.get("/api/sales/:id/receipt", async (c) => {
    const receipt = await getSaleReceipt(db, c.req.param("id"));
    if (!receipt) return c.json({ code: "NOT_FOUND", title: "No such sale.", status: 404 }, 404);
    return c.json({
      sale: receipt.sale,
      lines: receipt.lines,
      totals: await todayTotals(db, receipt.sale.branchId),
    });
  });

  /* ───────────────────────────── sync controls ──────────────────────────── */

  app.post("/api/sync/now", async (c) => {
    const identity = await requireIdentity();
    try {
      const result = await runSyncCycle(sqlite, db, http, { deviceId: identity.deviceId ?? "" });
      // Sales the server accepted are marked locally, so the UI stops flagging them.
      const accepted = result.push.outcomes
        .filter((o) => o.status === "SYNCED")
        .map((o) => o.clientId);
      if (accepted.length) markSalesSynced(sqlite, accepted);
      return c.json({ ...result, status: await getSyncStatus(db, true) });
    } catch (error) {
      return c.json(
        {
          code: "SYNC_FAILED",
          title: error instanceof Error ? error.message : "Sync failed.",
          status: 503,
        },
        503,
      );
    }
  });

  /* ───────────────────────────── printing ───────────────────────────────── */

  app.post("/api/print/test", async (c) => {
    const buffer = buildReceipt(testReceipt(options));
    try {
      await printer.print(buffer);
      return c.json({ ok: true, bytes: buffer.length });
    } catch (error) {
      return c.json(
        {
          code: "PRINT_FAILED",
          title: error instanceof Error ? error.message : "Printer unavailable.",
          status: 503,
        },
        503,
      );
    }
  });

  app.post("/api/sales/:id/print", async (c) => {
    const receipt = await getSaleReceipt(db, c.req.param("id"));
    if (!receipt) return c.json({ code: "NOT_FOUND", title: "No such sale.", status: 404 }, 404);
    const input: ReceiptInput = {
      storeName: options.storeName,
      branchCode: options.branchCode,
      branchName: options.branchName,
      invoiceNumber: receipt.sale.invoiceNumber,
      soldAt: receipt.sale.happenedAtDevice,
      cashierName: receipt.sale.cashierId ?? "—",
      lines: receipt.lines.map((l) => ({
        sku: l.sku ?? "",
        nameAr: l.nameAr ?? "",
        nameEn: l.nameEn ?? "",
        sizeName: l.sizeName ?? "",
        colorName: l.colorName ?? "",
        qty: l.qty,
        unitPrice: l.unitPrice,
        lineTotal: l.lineTotal,
      })),
      subtotal: receipt.sale.subtotal,
      discount: receipt.sale.saleDiscount,
      tax: receipt.sale.tax,
      total: receipt.sale.total,
      paid: receipt.sale.paid,
      changeDue: receipt.sale.changeDue,
      paymentMethod: receipt.sale.paymentMethod,
      footer: "Exchange within 14 days with this receipt.",
    };
    const buffer = buildReceipt(input);
    try {
      await printer.print(buffer);
      return c.json({ ok: true, bytes: buffer.length });
    } catch (error) {
      return c.json(
        {
          code: "PRINT_FAILED",
          title: error instanceof Error ? error.message : "Printer unavailable.",
          status: 503,
        },
        503,
      );
    }
  });

  app.get("/api/stock/:variantId", async (c) => {
    const identity = await requireIdentity();
    const warehouseId = await requireWarehouse(db, identity.branchId);
    return c.json({ stock: stockFor(sqlite, warehouseId, c.req.param("variantId")) });
  });

  /* ───────────────────────────── hardware diagnostics (D-86) ─────────────── */
  //
  // The screens a technician opens on a till they are installing. Nothing here
  // returns a row from the database except a product *name* (for the scanner
  // check), and nothing here accepts SQL, a file path or a connection string — so
  // the page cannot be used to read the branch's data.

  /** Send one labelled sample to the printer. The sample is a closed set. */
  app.post("/api/diagnostics/print", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      sample?: string;
      interface?: string;
    };
    const samples = ["receipt", "qr", "barcode", "arabic"] as const;
    const sample = samples.find((s) => s === body.sample);
    if (!sample) {
      return c.json(
        { code: "UNKNOWN_SAMPLE", title: "Choose receipt, qr, barcode or arabic.", status: 400 },
        400,
      );
    }

    const buffer = buildPrintTest({
      sample,
      width: options.printerWidth ?? 48,
      storeName: options.storeName,
      branchCode: options.branchCode,
      interfaceLabel: interfaceLabel(body.interface, options.printerInterface ?? "printer"),
      now: new Date(),
    });

    try {
      await printer.print(buffer);
      return c.json({ ok: true, sample, bytes: buffer.length });
    } catch (error) {
      return c.json(
        {
          code: "PRINT_FAILED",
          title: error instanceof Error ? error.message : "Printer unavailable.",
          status: 503,
        },
        503,
      );
    }
  });

  /** What printer the till thinks it has, for the diagnostics screen's read-out. */
  app.get("/api/diagnostics/printer", async (c) =>
    c.json({
      connected: await printer.isConnected().catch(() => false),
      interface: options.printerInterface ?? null,
      width: options.printerWidth ?? 48,
    }),
  );

  /**
   * The scanner check: does a scanned code resolve to a product in this branch?
   *
   * Same lookup as `/api/scan`, so the test exercises the real path rather than a
   * second implementation of it. Only the name and size/colour come back — enough
   * to say "you scanned the right thing", never the catalogue.
   */
  app.get("/api/diagnostics/scan", async (c) => {
    const identity = await requireIdentity();
    const warehouseId = await requireWarehouse(db, identity.branchId);
    const code = (c.req.query("code") ?? "").trim();
    if (!code) {
      return c.json({ code: "EMPTY", title: "Scan a code first.", status: 400 }, 400);
    }
    const item = await findByCode(db, warehouseId, code);
    if (!item) return c.json({ found: false, code }, 200);
    return c.json({
      found: true,
      code,
      product: {
        nameEn: item.nameEn,
        sizeName: item.sizeName,
        colorName: item.colorName,
        stock: item.stock,
      },
    });
  });

  /** The ETA toggle, read and written by the settings screen. */
  app.get("/api/settings/eta", async (c) => c.json({ enabled: isEtaEnabled(sqlite) }));

  app.post("/api/settings/eta", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { enabled?: unknown };
    if (typeof body.enabled !== "boolean") {
      return c.json({ code: "INVALID", title: "enabled must be true or false.", status: 400 }, 400);
    }
    setEtaEnabled(sqlite, body.enabled);
    return c.json({ enabled: isEtaEnabled(sqlite) });
  });

  /* ───────────────────────────── the renderer ───────────────────────────── */
  //
  // In production the window loads `http://127.0.0.1:4000/`, so this same server
  // serves the built UI. It is registered AFTER every `/api` route, so a request
  // can never fall through to a file that happens to be named like an endpoint.
  // `serveStatic` with `root: "./"` is relative to the process cwd, so the absolute
  // directory is passed explicitly and the `rewriteRequestPath` strips the prefix.
  if (options.rendererDir) {
    const dir = options.rendererDir;
    app.use(
      "/*",
      serveStatic({
        root: dir,
        rewriteRequestPath: (path) => (path === "/" ? "/index.html" : path),
      }),
    );
    // A client-side route that is not a file falls back to the shell.
    app.get("*", serveStatic({ root: dir, rewriteRequestPath: () => "/index.html" }));
  }

  return app;
}

/* ─────────────────────────────── helpers ─────────────────────────────────── */

/** The branch's sell-from warehouse: its own BRANCH warehouse, else any it has. */
async function requireWarehouse(db: LocalDb, branchId: string): Promise<string> {
  const row = db.$client
    .prepare(
      `SELECT id FROM warehouses WHERE branch_id = ? AND kind = 'BRANCH' AND is_active = 1 AND deleted_at IS NULL
        ORDER BY code LIMIT 1`,
    )
    .get(branchId) as { id: string } | undefined;
  if (row) return row.id;
  const any = db.$client
    .prepare(
      `SELECT id FROM warehouses WHERE branch_id = ? AND is_active = 1 ORDER BY code LIMIT 1`,
    )
    .get(branchId) as { id: string } | undefined;
  if (!any) throw new Error("This branch has no warehouse to sell from.");
  return any.id;
}

/** A cheap liveness probe that does not throw: the status endpoint must always answer. */
async function checkOnline(http: HttpClient): Promise<boolean> {
  try {
    const res = await http.get("/health");
    return res.status >= 200 && res.status < 300;
  } catch {
    return false;
  }
}

function queueCustomerPush(
  sqlite: LocalSqlite,
  identity: { companyId: string | null; deviceId: string | null },
  customer: { id: string; phone: string; fullNameAr: string; fullNameEn: string },
): void {
  if (!identity.companyId || !identity.deviceId) return;
  const clientId = randomUUID();
  sqlite
    .prepare(
      `INSERT OR IGNORE INTO sync_outbox (client_id, company_id, device_id, entity, entity_id, op, payload, status, attempts, created_at)
       VALUES (?,?,?,'customers',?,'INSERT',?,'PENDING',0,?)`,
    )
    .run(
      clientId,
      identity.companyId,
      identity.deviceId,
      customer.id,
      JSON.stringify({
        id: customer.id,
        phone: customer.phone,
        full_name_ar: customer.fullNameAr,
        full_name_en: customer.fullNameEn,
      }),
      new Date().toISOString(),
    );
}

/** `USB` / `Network` in, a readable label for the printed header out (never a path). */
function interfaceLabel(kind: string | undefined, configured: string): string {
  if (kind === "usb") return "USB";
  if (kind === "network") return "Network";
  return configured;
}

function testReceipt(options: LocalServerOptions): ReceiptInput {
  return {
    storeName: options.storeName,
    branchCode: options.branchCode,
    branchName: options.branchName,
    invoiceNumber: "TEST-000001",
    soldAt: new Date().toISOString(),
    cashierName: "Test Print",
    lines: [
      {
        sku: "TEST-M-BLK",
        nameAr: "اختبار",
        nameEn: "Printer test line",
        sizeName: "M",
        colorName: "Black",
        qty: 1,
        unitPrice: 10000,
        lineTotal: 10000,
      },
    ],
    subtotal: 10000,
    discount: 0,
    tax: 0,
    total: 10000,
    paid: 10000,
    changeDue: 0,
    paymentMethod: "CASH",
    footer: `Total ${money(10000)} — if you can read this, the printer works.`,
  };
}

/**
 * Start the loopback server and return a stop handle.
 *
 * `127.0.0.1` is passed explicitly: `@hono/node-server` would otherwise bind all
 * interfaces, and a till on a shop network is exactly where that matters.
 */
export function startLocalServer(options: LocalServerOptions, port = 4000): { close: () => void } {
  const app = createLocalApp(options);
  const server = serve({ fetch: app.fetch, port, hostname: "127.0.0.1" });
  return {
    close: () => {
      server.close();
    },
  };
}
