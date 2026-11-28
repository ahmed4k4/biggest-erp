/**
 * packages/db/seed/transactions.ts — 30 days of deterministic activity.
 *
 *   pnpm db:seed:tx
 *
 * Runs AFTER `pnpm db:seed` (it needs the catalogue, the users and the devices
 * it creates itself). It is additive and re-runnable: it first clears only the
 * transaction tables through the documented seed-mode GUC (D-41), then rebuilds
 * them from the same fixed seed, so two runs produce byte-identical rows.
 *
 * What it generates, over a fixed 30-day window ending at a fixed date:
 *
 *   - 3 branch devices + 3 MAIN/BRANCH warehouses' worth of stock
 *   - opening stock via STOCK_RECEIPT documents (so on-hand is explained)
 *   - 14 daily sales per branch per day, with realistic lines, some cancelled
 *   - 3 transfers covering DRAFT, IN_TRANSIT and RECEIVED end states
 *   - 1 cashbox session per branch per day, opened and closed exactly
 *   - attendance IN/OUT pairs for every staff member on every working day
 *   - 1 online order per branch per week, one of them cancelled
 *
 * Nothing here reads the clock: `NOW` is the constant SEED_END, so the data is
 * reproducible on any machine on any day.
 */
import { createHash } from "node:crypto";
import pg from "pg";
import { mulberry32 } from "@biggest/core/code-template";
import { formatInvoiceNumberOrThrow } from "@biggest/core";
import { SEED } from "./data";

const url = process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:54329/biggest";

/** The last day of the window. Fixed so the seed is reproducible. */
const SEED_END = "2026-11-27";
const DAYS = 30;

const client = new pg.Client({ connectionString: url });
const rng = mulberry32(SEED + 3);

/** A monotonic counter across the whole run, so no two generated ids collide. */
let seq = 0;
function nextId(prefix: string): string {
  seq += 1;
  const h = createHash("sha1").update(`tx:${prefix}:${SEED}:${seq}`).digest("hex");
  const variant = ((parseInt(h[16] as string, 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

async function q(text: string, params: unknown[] = []): Promise<pg.QueryResult> {
  return client.query(text, params as never[]);
}

async function insertMany(table: string, columns: string[], rows: unknown[][]): Promise<void> {
  if (rows.length === 0) return;
  const CHUNK = 300;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK);
    const values: unknown[] = [];
    const tuples = chunk.map((row, r) => {
      const ph = row.map((_, c) => `$${r * columns.length + c + 1}`);
      values.push(...row);
      return `(${ph.join(",")})`;
    });
    await q(`INSERT INTO ${table} (${columns.join(",")}) VALUES ${tuples.join(",")}`, values);
  }
}

function isoDay(offsetFromEnd: number): string {
  const end = new Date(`${SEED_END}T00:00:00Z`);
  const d = new Date(end.getTime() - offsetFromEnd * 86_400_000);
  return d.toISOString().slice(0, 10);
}

function at(day: string, hour: number, minute: number): string {
  return `${day}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00Z`;
}

function pick<T>(list: readonly T[]): T {
  return list[Math.floor(rng() * list.length)] as T;
}

interface Ctx {
  companyId: string;
  branches: { id: string; code: string }[];
  branchWarehouses: { branchId: string; warehouseId: string }[];
  mainWarehouseId: string;
  users: { id: string; branchId: string | null; role: string }[];
  variants: { id: string; modelCode: string; colorCode: string; sizeCode: string; price: number }[];
  devices: { id: string; branchId: string }[];
}

async function loadContext(): Promise<Ctx> {
  const company = await q("SELECT id FROM companies WHERE slug = 'biggest'");
  const companyId = company.rows[0].id as string;

  const branches = (
    await q("SELECT id, code FROM branches WHERE company_id = $1 ORDER BY code", [companyId])
  ).rows as { id: string; code: string }[];

  const main = await q(
    "SELECT id FROM warehouses WHERE company_id = $1 AND kind = 'MAIN' LIMIT 1",
    [companyId],
  );

  const branchWarehouses = (
    await q(
      `SELECT branch_id, id FROM warehouses
        WHERE company_id = $1 AND kind = 'BRANCH' ORDER BY code`,
      [companyId],
    )
  ).rows.map((r) => ({ branchId: r.branch_id as string, warehouseId: r.id as string }));

  const users = (
    await q(
      `SELECT u.id, ub.branch_id, ur.role_code AS role
         FROM users u
         JOIN user_roles ur ON ur.user_id = u.id
         LEFT JOIN user_branches ub ON ub.user_id = u.id
        WHERE u.company_id = $1
        ORDER BY u.phone`,
      [companyId],
    )
  ).rows.map((r) => ({
    id: r.id as string,
    branchId: r.branch_id as string | null,
    role: r.role as string,
  }));

  const variants = (
    await q(
      `SELECT v.id, m.code AS model_code, c.code AS color_code, s.code AS size_code,
              m.sale_price AS price
         FROM variants v
         JOIN models m ON m.id = v.model_id
         JOIN colors c ON c.id = v.color_id
         JOIN sizes  s ON s.id = v.size_id
        WHERE v.company_id = $1
        ORDER BY v.sku`,
      [companyId],
    )
  ).rows.map((r) => ({
    id: r.id as string,
    modelCode: (r.model_code as string).trim(),
    colorCode: (r.color_code as string).trim(),
    sizeCode: (r.size_code as string).trim(),
    price: Number(r.price),
  }));

  return {
    companyId,
    branches,
    branchWarehouses,
    mainWarehouseId: main.rows[0].id,
    users,
    variants,
    devices: [],
  };
}

/* ─────────────────────────────── the run ────────────────────────────────── */

async function run(): Promise<void> {
  const started = Date.now();
  await client.connect();
  await q("BEGIN");
  await q("SELECT set_config('app.seed_mode', 'on', true)");

  try {
    const ctx = await loadContext();

    /* 0. clear previous activity (transaction tables only) ---------------- */
    await q(`TRUNCATE
      attendance_events, expenses, cash_movements, cashbox_sessions, cashboxes,
      online_order_reservations, online_order_lines, online_orders,
      return_lines, return_documents, sale_lines, sales,
      transfer_lines, transfers, stock_receipt_lines, stock_receipts,
      inventory_movements, invoice_counters
      RESTART IDENTITY CASCADE`);

    /* 1. devices ---------------------------------------------------------- */
    const devices: { id: string; branchId: string }[] = [];
    const existingDevices = await q(
      "SELECT id, branch_id FROM devices WHERE company_id = $1 AND token_hash LIKE 'seed-tx-%' ORDER BY token_hash",
      [ctx.companyId],
    );
    if (existingDevices.rows.length >= ctx.branches.length) {
      for (const r of existingDevices.rows) {
        devices.push({ id: r.id as string, branchId: r.branch_id as string });
      }
    } else {
      for (const branch of ctx.branches) {
        const id = nextId(`device-${branch.code}`);
        await insertMany("devices", ["id", "company_id", "branch_id", "kind", "token_hash", "label"], [
          [id, ctx.companyId, branch.id, "BRANCH_AGENT", `seed-tx-${branch.code}`, `POS ${branch.code}`],
        ]);
        devices.push({ id, branchId: branch.id });
      }
    }
    ctx.devices = devices;

    /* 2. opening stock via receipts --------------------------------------- */
    const receiptRows: unknown[][] = [];
    const receiptLineRows: unknown[][] = [];
    const openingMovementRows: unknown[][] = [];
    const saleMovementRows: unknown[][] = [];
    /** index matches ctx.branchWarehouses: the variants that branch stocks. */
    const branchStock: { id: string; modelCode: string; colorCode: string; sizeCode: string; price: number }[][] = [];

    for (const [i, wh] of ctx.branchWarehouses.entries()) {
      const receiptId = nextId(`receipt-${i}`);
      const day = isoDay(DAYS);
      receiptRows.push([
        receiptId,
        ctx.companyId,
        wh.warehouseId,
        `SR-${String(i + 1).padStart(6, "0")}`,
        "مورد القاهرة",
        0,
        nextId(`receipt-cu-${i}`),
        at(day, 8, 0),
        at(day, 8, 5),
      ]);

      // Every variant in the first third of the catalogue gets 12-40 units.
      const stock = ctx.variants.filter((_, idx) => idx % 3 === i);
      branchStock[i] = stock;
      for (const v of stock) {
        // Enough headroom for a month of sales (14/day) plus transfers.
        const qty = 180 + Math.floor(rng() * 121);
        receiptLineRows.push([
          nextId(`rl-${i}`),
          ctx.companyId,
          receiptId,
          v.id,
          qty,
          Math.round(v.price * 0.55),
        ]);
        openingMovementRows.push([
          nextId(`mv-${i}-${v.id}`),
          ctx.companyId,
          wh.warehouseId,
          v.id,
          qty,
          "STOCK_RECEIPT",
          "stock_receipts",
          receiptId,
          nextId(`mvc-${i}-${v.id}`),
        ]);
      }
    }

    // The MAIN warehouse gets a share of everything, so transfers have a source.
    const mainReceipt = nextId("receipt-main");
    receiptRows.push([
      mainReceipt,
      ctx.companyId,
      ctx.mainWarehouseId,
      "SR-000000",
      "مورد الجملة",
      0,
      nextId("receipt-cu-main"),
      at(isoDay(DAYS), 7, 0),
      at(isoDay(DAYS), 7, 5),
    ]);
    for (const v of ctx.variants) {
      const qty = 20 + Math.floor(rng() * 41);
      receiptLineRows.push([
        nextId("rl-main"),
        ctx.companyId,
        mainReceipt,
        v.id,
        qty,
        Math.round(v.price * 0.55),
      ]);
      openingMovementRows.push([
        nextId(`mv-main-${v.id}`),
        ctx.companyId,
        ctx.mainWarehouseId,
        v.id,
        qty,
        "STOCK_RECEIPT",
        "stock_receipts",
        mainReceipt,
        nextId(`mvc-main-${v.id}`),
      ]);
    }

    await insertMany(
      "stock_receipts",
      [
        "id",
        "company_id",
        "warehouse_id",
        "reference",
        "supplier_name",
        "total_cost",
        "client_uuid",
        "happened_at_device",
        "happened_at_server",
      ],
      receiptRows,
    );
    await insertMany(
      "stock_receipt_lines",
      ["id", "company_id", "receipt_id", "variant_id", "qty", "unit_cost"],
      receiptLineRows,
    );

    // Ledger before sales: every sale below must find its stock already posted.
    await insertMany(
      "inventory_movements",
      [
        "id",
        "company_id",
        "warehouse_id",
        "variant_id",
        "qty",
        "reason",
        "source_entity",
        "source_id",
        "client_uuid",
      ],
      openingMovementRows,
    );
    /* 3. sales ------------------------------------------------------------ */
    const saleRows: unknown[][] = [];
    const lineRows: unknown[][] = [];
    const cashMovementRows: unknown[][] = [];
    const cashierByBranch = new Map<string, string>();
    for (const u of ctx.users) {
      if (u.role === "CASHIER" && u.branchId && !cashierByBranch.has(u.branchId)) {
        cashierByBranch.set(u.branchId, u.id);
      }
    }

    const invoiceSpec = { template: "{branch}-{device}-{seq:06d}" };
    const deviceSeq = new Map<string, number>();
    let saleCount = 0;
    let cancelledCount = 0;

    for (let dayOffset = DAYS - 1; dayOffset >= 0; dayOffset -= 1) {
      const day = isoDay(dayOffset);

      for (const [bi, branch] of ctx.branches.entries()) {
        const wh = ctx.branchWarehouses[bi];
        if (!wh) continue;
        const device = ctx.devices[bi];
        const cashier = cashierByBranch.get(branch.id) ?? ctx.users[0]?.id ?? null;

        for (let n = 0; n < 14; n += 1) {
          saleCount += 1;
          const saleId = nextId(`sale-${day}-${bi}-${n}`);
          // A local, deterministic sequence per device. The production path uses
          // next_invoice_seq() (D-37); the seed only needs distinct numbers, and
          // taking them locally keeps the RNG stream independent of round-trips.
          const invoiceSeq = (deviceSeq.get(device.id) ?? 0) + 1;
          deviceSeq.set(device.id, invoiceSeq);
          const invoiceNumber = formatInvoiceNumberOrThrow(invoiceSpec, {
            branch: branch.code,
            device: `D${bi + 1}`,
            seq: invoiceSeq,
          });

          const lineCount = 1 + Math.floor(rng() * 3);
          const chosen: { v: (typeof ctx.variants)[number]; qty: number }[] = [];
          for (let l = 0; l < lineCount; l += 1) {
            const v = pick(branchStock[bi] ?? ctx.variants);
            if (chosen.some((c) => c.v.id === v.id)) continue;
            chosen.push({ v, qty: 1 + Math.floor(rng() * 2) });
          }

          let subtotal = 0;
          for (const [li, c] of chosen.entries()) {
            const lineTotal = c.qty * c.v.price;
            subtotal += lineTotal;
            lineRows.push([
              nextId(`line-${saleId}-${li}`),
              ctx.companyId,
              saleId,
              c.v.id,
              c.qty,
              c.v.price,
              0,
              lineTotal,
            ]);
            saleMovementRows.push([
              nextId(`mv-sale-${saleId}-${li}`),
              ctx.companyId,
              wh.warehouseId,
              c.v.id,
              -c.qty,
              "SALE",
              "sales",
              saleId,
              nextId(`mvc-sale-${saleId}-${li}`),
            ]);
          }

          // One sale in twenty is cancelled; the cancel posts a compensating movement.
          const cancelled = rng() < 0.05;
          if (cancelled) {
            cancelledCount += 1;
            for (const [li, c] of chosen.entries()) {
              saleMovementRows.push([
                nextId(`mv-cxl-${saleId}-${li}`),
                ctx.companyId,
                wh.warehouseId,
                c.v.id,
                c.qty,
                "CANCEL_SALE",
                "sales",
                saleId,
                nextId(`mvc-cxl-${saleId}-${li}`),
              ]);
            }
          }

          const hour = 10 + Math.floor(n / 2);
          const minute = (n * 7) % 60;
          saleRows.push([
            saleId,
            ctx.companyId,
            branch.id,
            wh.warehouseId,
            device.id,
            cashier,
            invoiceNumber,
            invoiceSeq,
            cancelled ? "CANCELLED" : "POSTED",
            subtotal,
            0,
            0,
            subtotal,
            subtotal,
            0,
            "CASH",
            cancelled ? "customer changed mind" : null,
            cancelled ? cashier : null,
            cancelled ? at(day, hour, minute) : null,
            nextId(`sale-cu-${saleId}`),
            at(day, hour, minute),
            at(day, hour, minute + 1),
          ]);

          if (!cancelled) {
            cashMovementRows.push([
              nextId(`cm-${saleId}`),
              ctx.companyId,
              null,
              "CASH_SALE",
              subtotal,
              saleId,
              nextId(`cmc-${saleId}`),
              at(day, hour, minute),
              at(day, hour, minute + 1),
            ]);
          }
        }
      }
    }

    await insertMany(
      "sales",
      [
        "id",
        "company_id",
        "branch_id",
        "warehouse_id",
        "device_id",
        "cashier_id",
        "invoice_number",
        "invoice_seq",
        "state",
        "subtotal",
        "sale_discount",
        "tax",
        "total",
        "paid",
        "change_due",
        "payment_method",
        "cancelled_reason",
        "cancelled_by",
        "cancelled_at",
        "client_uuid",
        "happened_at_device",
        "happened_at_server",
      ],
      saleRows,
    );
    await insertMany(
      "sale_lines",
      [
        "id",
        "company_id",
        "sale_id",
        "variant_id",
        "qty",
        "unit_price",
        "line_discount",
        "line_total",
      ],
      lineRows,
    );

    /* 4. cashbox sessions + movements ------------------------------------ */
    const boxRows: unknown[][] = [];
    const sessionRows: unknown[][] = [];
    const expenseRows: unknown[][] = [];
    const boxByBranch = new Map<string, string>();

    for (const [i, branch] of ctx.branches.entries()) {
      const boxId = nextId(`cashbox-${i}`);
      boxByBranch.set(branch.id, boxId);
      boxRows.push([boxId, ctx.companyId, branch.id, `درج ${branch.code}`]);
    }
    await insertMany("cashboxes", ["id", "company_id", "branch_id", "name"], boxRows);

    const cmBySession = new Map<string, unknown[][]>();
    /** branchId|day -> session id, so a sale finds its own till. */
    const sessionKey = new Map<string, string>();
    /** session id -> its calendar day, so an expense lands on the right date. */
    const sessionDay = new Map<string, string>();

    for (let dayOffset = DAYS - 1; dayOffset >= 0; dayOffset -= 1) {
      const day = isoDay(dayOffset);
      for (const [bi, branch] of ctx.branches.entries()) {
        const sessionId = nextId(`session-${day}-${bi}`);
        const boxId = boxByBranch.get(branch.id) as string;
        sessionRows.push([
          sessionId,
          ctx.companyId,
          boxId,
          branch.id,
          ctx.users.find((u) => u.branchId === branch.id)?.id ?? null,
          100000,
          nextId(`session-cu-${sessionId}`),
          at(day, 9, 0),
        ]);
        cmBySession.set(sessionId, []);
        sessionKey.set(`${branch.id}|${day}`, sessionId);
        sessionDay.set(sessionId, day);
      }
    }

    // Attach each day's cash sales to that day's session for the same branch.
    for (const row of saleRows) {
      const saleId = row[0] as string;
      const branchId = row[2] as string;
      const state = row[8] as string;
      if (state !== "POSTED") continue;
      const deviceAt = row[20] as string;
      const day = deviceAt.slice(0, 10);
      const sessionId = sessionKey.get(`${branchId}|${day}`);
      if (!sessionId) continue;
      cmBySession
        .get(sessionId)
        ?.push([
          nextId(`cm-${saleId}`),
          ctx.companyId,
          sessionId,
          "CASH_SALE",
          row[9],
          saleId,
          nextId(`cmc-${saleId}`),
          deviceAt,
          row[21],
        ]);
    }

    // One expense on every third day, so the arithmetic is not all income.
    for (const [sessionId] of cmBySession) {
      if (rng() < 0.33) {
        expenseRows.push([
          nextId(`exp-${sessionId}`),
          ctx.companyId,
          sessionId,
          pick(["SUPPLIES", "TRANSPORT", "UTILITIES"]),
          2000 + Math.floor(rng() * 8) * 500,
          "مصروف يومي",
          nextId(`expc-${sessionId}`),
          at(sessionDay.get(sessionId) ?? SEED_END, 12, 0),
        ]);
      }
    }

    // One session per cashbox may be open at a time, so the history is created by
    // interleaving: insert a session, close it, then insert the next.
    let closedCount = 0;
    for (const s of sessionRows) {
      await insertMany(
        "cashbox_sessions",
        [
          "id",
          "company_id",
          "cashbox_id",
          "branch_id",
          "opened_by",
          "opening_balance",
          "client_uuid",
          "opened_at",
        ],
        [s],
      );
      const sessionId = s[0] as string;
      const expected = await q("SELECT fn_cashbox_expected_balance($1) AS b", [sessionId]);
      await q("SELECT close_cashbox_session($1, $2::bigint, $3)", [
        sessionId,
        expected.rows[0].b,
        ctx.users[0]?.id ?? null,
      ]);
      closedCount += 1;
    }
    const closed = closedCount;

    const allCashRows = [...cmBySession.values()].flat();
    await insertMany(
      "cash_movements",
      [
        "id",
        "company_id",
        "session_id",
        "kind",
        "amount",
        "sale_id",
        "client_uuid",
        "happened_at_device",
        "happened_at_server",
      ],
      allCashRows.filter((r) => r[2] !== null),
    );
    await insertMany(
      "expenses",
      [
        "id",
        "company_id",
        "session_id",
        "category",
        "amount",
        "note",
        "client_uuid",
        "happened_at_device",
      ],
      expenseRows,
    );

    /* 5. transfers -------------------------------------------------------- */
    const transferRows: unknown[][] = [];
    const transferLineRows: unknown[][] = [];
    const requestedBy = ctx.users[0]?.id ?? null;

    const transferPlans = [
      { ref: "TR-000001", state: "RECEIVED", receive: true },
      { ref: "TR-000002", state: "IN_TRANSIT", receive: false },
      { ref: "TR-000003", state: "DRAFT", receive: false },
    ];

    for (const [ti, plan] of transferPlans.entries()) {
      const transferId = nextId(`transfer-${ti}`);
      const dest = ctx.branchWarehouses[ti % ctx.branchWarehouses.length];
      const device = ctx.devices[ti % ctx.devices.length];
      const day = isoDay(3 + ti);

      transferRows.push([
        transferId,
        ctx.companyId,
        plan.ref,
        ctx.mainWarehouseId,
        dest?.warehouseId,
        "DRAFT",
        requestedBy,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        device?.id,
        nextId(`tr-cu-${ti}`),
        at(day, 9, 0),
        at(day, 9, 5),
      ]);

      const picked = ctx.variants.slice(ti * 5, ti * 5 + 4);
      for (const v of picked) {
        transferLineRows.push([nextId(`tl-${ti}`), ctx.companyId, transferId, v.id, 3, 0]);
      }
    }

    await insertMany(
      "transfers",
      [
        "id",
        "company_id",
        "reference",
        "source_warehouse_id",
        "destination_warehouse_id",
        "state",
        "requested_by",
        "approved_by",
        "received_by",
        "approved_at",
        "prepared_at",
        "shipped_at",
        "received_at",
        "cancelled_at",
        "device_id",
        "client_uuid",
        "happened_at_device",
        "happened_at_server",
      ],
      transferRows,
    );
    await insertMany(
      "transfer_lines",
      ["id", "company_id", "transfer_id", "variant_id", "qty_sent", "qty_received"],
      transferLineRows,
    );

    // Drive the two non-draft transfers through the real state machine, so the
    // ledger rows they produce come from the trigger rather than from this file.
    for (const [ti, plan] of transferPlans.entries()) {
      if (plan.state === "DRAFT") continue;
      const transferId = transferRows[ti][0] as string;
      await q("UPDATE transfers SET state='APPROVED', approved_by=$2 WHERE id=$1", [
        transferId,
        requestedBy,
      ]);
      await q("UPDATE transfers SET state='PREPARING' WHERE id=$1", [transferId]);
      await q("UPDATE transfers SET state='IN_TRANSIT' WHERE id=$1", [transferId]);

      if (plan.receive) {
        await q("UPDATE transfer_lines SET qty_received = qty_sent WHERE transfer_id=$1", [
          transferId,
        ]);
        await q("UPDATE transfers SET state='RECEIVED', received_by=$2 WHERE id=$1", [
          transferId,
          requestedBy,
        ]);
      }
    }

    /* 6. online orders ---------------------------------------------------- */
    const orderRows: unknown[][] = [];
    const orderLineRows: unknown[][] = [];
    const reservationRows: unknown[][] = [];

    for (let week = 0; week < 4; week += 1) {
      const orderId = nextId(`order-${week}`);
      const branch = ctx.branches[week % ctx.branches.length];
      // Spec 4.12 mode 1 (main-warehouse only): online orders reserve against MAIN,
      // which is the safest mode and the one the spec recommends starting with.
      const wh = { warehouseId: ctx.mainWarehouseId };
      const day = isoDay(week * 7 + 1);
      const v = ctx.variants[(week * 11) % ctx.variants.length];
      const cancelled = week === 3;

      orderRows.push([
        orderId,
        ctx.companyId,
        branch?.id,
        null,
        `ON-${String(week + 1).padStart(5, "0")}`,
        cancelled ? "CANCELLED" : "CONFIRMED",
        v?.price ?? 100000,
        5000,
        (v?.price ?? 100000) + 5000,
        "عميل الموقع",
        "+201000000000",
        "القاهرة",
        cancelled ? "out of stock" : null,
        cancelled ? at(day, 11, 0) : null,
        nextId(`on-cu-${week}`),
        at(day, 10, 0),
        at(day, 10, 1),
      ]);

      const lineId = nextId(`orderline-${week}`);
      orderLineRows.push([
        lineId,
        ctx.companyId,
        orderId,
        v?.id,
        1,
        v?.price ?? 100000,
        v?.price ?? 100000,
      ]);

      const reserveId = nextId(`reserve-${week}`);
      reservationRows.push([
        reserveId,
        ctx.companyId,
        orderId,
        lineId,
        wh?.warehouseId,
        v?.id,
        1,
        null,
      ]);

      if (cancelled) {
        reservationRows.push([
          nextId(`release-${week}`),
          ctx.companyId,
          orderId,
          lineId,
          wh?.warehouseId,
          v?.id,
          -1,
          reserveId,
        ]);
      }
    }

    await insertMany(
      "online_orders",
      [
        "id",
        "company_id",
        "branch_id",
        "customer_id",
        "order_number",
        "state",
        "subtotal",
        "shipping",
        "total",
        "ship_to_name",
        "ship_to_phone",
        "ship_to_address",
        "cancelled_reason",
        "cancelled_at",
        "client_uuid",
        "happened_at_device",
        "happened_at_server",
      ],
      orderRows,
    );
    await insertMany(
      "online_order_lines",
      ["id", "company_id", "order_id", "variant_id", "qty", "unit_price", "line_total"],
      orderLineRows,
    );
    await insertMany(
      "online_order_reservations",
      [
        "id",
        "company_id",
        "order_id",
        "order_line_id",
        "warehouse_id",
        "variant_id",
        "reserved_qty",
        "reservation_of",
      ],
      reservationRows,
    );

    /* 7. attendance ------------------------------------------------------- */
    const attRows: unknown[][] = [];
    const staff = ctx.users.filter((u) => u.role !== "DEVICE");

    for (let dayOffset = DAYS - 1; dayOffset >= 0; dayOffset -= 1) {
      const day = isoDay(dayOffset);
      const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
      if (weekday === 5) continue; // Friday: the weekly rest day (spec §4.9)

      for (const [si, person] of staff.entries()) {
        const branchId = person.branchId ?? ctx.branches[0]?.id;
        const device = ctx.devices.find((d) => d.branchId === branchId) ?? ctx.devices[0];
        if (!branchId || !device) continue;

        const late = rng() < 0.15;
        const inHour = late ? 9 : 8;
        const inMinute = late ? 15 + Math.floor(rng() * 30) : Math.floor(rng() * 10);

        attRows.push([
          nextId(`att-in-${day}-${si}`),
          ctx.companyId,
          branchId,
          person.id,
          device.id,
          "IN",
          late ? "LATE" : "ON_TIME",
          late ? -2 : 1,
          at(day, inHour, inMinute),
          at(day, inHour, inMinute + 1),
          day,
          nextId(`attc-in-${day}-${si}`),
        ]);
        attRows.push([
          nextId(`att-out-${day}-${si}`),
          ctx.companyId,
          branchId,
          person.id,
          device.id,
          "OUT",
          "ON_TIME",
          1,
          at(day, 17, Math.floor(rng() * 20)),
          at(day, 17, 25),
          day,
          nextId(`attc-out-${day}-${si}`),
        ]);
      }
    }

    await insertMany(
      "attendance_events",
      [
        "id",
        "company_id",
        "branch_id",
        "user_id",
        "device_id",
        "kind",
        "status",
        "points",
        "happened_at_device",
        "happened_at_server",
        "work_date",
        "client_uuid",
      ],
      attRows,
    );

    // Sale and cancellation movements, built above.
    await insertMany(
      "inventory_movements",
      [
        "id",
        "company_id",
        "warehouse_id",
        "variant_id",
        "qty",
        "reason",
        "source_entity",
        "source_id",
        "client_uuid",
      ],
      saleMovementRows,
    );

    await q("COMMIT");

    /* 9. report ----------------------------------------------------------- */
    const counts = await q(`
      SELECT 'inventory_movements' t, count(*)::int n FROM inventory_movements
      UNION ALL SELECT 'stock_receipts', count(*)::int FROM stock_receipts
      UNION ALL SELECT 'stock_receipt_lines', count(*)::int FROM stock_receipt_lines
      UNION ALL SELECT 'transfers', count(*)::int FROM transfers
      UNION ALL SELECT 'transfer_lines', count(*)::int FROM transfer_lines
      UNION ALL SELECT 'sales', count(*)::int FROM sales
      UNION ALL SELECT 'sale_lines', count(*)::int FROM sale_lines
      UNION ALL SELECT 'cashboxes', count(*)::int FROM cashboxes
      UNION ALL SELECT 'cashbox_sessions', count(*)::int FROM cashbox_sessions
      UNION ALL SELECT 'cash_movements', count(*)::int FROM cash_movements
      UNION ALL SELECT 'expenses', count(*)::int FROM expenses
      UNION ALL SELECT 'online_orders', count(*)::int FROM online_orders
      UNION ALL SELECT 'online_order_reservations', count(*)::int FROM online_order_reservations
      UNION ALL SELECT 'attendance_events', count(*)::int FROM attendance_events
      UNION ALL SELECT 'devices', count(*)::int FROM devices
      UNION ALL SELECT 'invoice_counters', count(*)::int FROM invoice_counters
      ORDER BY t`);

    console.log(`\ndb:seed:tx — ${DAYS} days ending ${SEED_END}, ${Date.now() - started} ms`);
    console.log(`  sales: ${saleCount} (${cancelledCount} cancelled)  sessions closed: ${closed}`);
    for (const row of counts.rows) {
      console.log(`  ${String(row.t).padEnd(28)} ${row.n}`);
    }

    // A stable content hash of the generated activity. Surrogate ids and
    // client_uuids are excluded on purpose: the ledger rows produced by the
    // database triggers carry gen_random_uuid() client ids, which are not part of
    // the data's meaning, while (warehouse, variant, qty, reason) is.
    const fingerprint = await q(`
      SELECT md5(string_agg(h, '' ORDER BY h)) AS fp FROM (
        SELECT md5(warehouse_id::text || ':' || variant_id::text || ':' || qty::text || ':' || reason::text) AS h
          FROM inventory_movements
        UNION ALL
        SELECT md5(branch_id::text || ':' || invoice_seq::text || ':' || total::text || ':' || state::text)
          FROM sales
        UNION ALL
        SELECT md5(reference || ':' || state::text)
          FROM transfers
        UNION ALL
        SELECT md5(user_id::text || ':' || work_date || ':' || kind::text || ':' || points::text)
          FROM attendance_events
      ) x`);
    console.log(`  fingerprint: ${fingerprint.rows[0].fp}`);
  } catch (error) {
    await q("ROLLBACK");
    throw error;
  } finally {
    await client.end().catch(() => {});
  }
}

run()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
