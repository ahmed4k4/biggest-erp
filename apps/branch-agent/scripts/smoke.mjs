#!/usr/bin/env node
/**
 * Smoke harness: create a real SQLite file, seed it, start the local server on
 * 127.0.0.1:4000, and leave it running so a browser can drive the POS.
 *
 * This is a developer tool (and the thing the screenshot was taken from), not part
 * of the app: the packaged app uses Electron's userData path.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "../src/db/migrate.ts";
import {
  branches,
  warehouses,
  categories,
  models,
  colors,
  sizes,
  variants,
  deviceState,
  users,
} from "../src/db/schema.ts";
import { hashPinForTest } from "../src/main/pin.ts";
import { startLocalServer } from "../src/main/server.ts";
import { createHttpClient } from "../src/sync/engine.ts";

const IDS = {
  company: "11111111-1111-4111-8111-111111111111",
  branch: "22222222-2222-4222-8222-222222222222",
  warehouse: "33333333-3333-4333-8333-333333333333",
  category: "44444444-4444-4444-8444-444444444444",
  device: "99999999-9999-4999-8999-999999999999",
  cashier: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
};
const NOW = new Date().toISOString();

const dir = mkdtempSync(join(tmpdir(), "biggest-till-"));
const { sqlite, db } = createDb(join(dir, "branch.db"));

const pinHash = await hashPinForTest("1234", 100_000);
await db.insert(branches).values({
  id: IDS.branch,
  companyId: IDS.company,
  code: "ALX",
  nameAr: "الإسكندرية",
  nameEn: "Alexandria",
  cityAr: "الإسكندرية",
  cityEn: "Alexandria",
  updatedAt: NOW,
});
await db.insert(warehouses).values({
  id: IDS.warehouse,
  companyId: IDS.company,
  branchId: IDS.branch,
  kind: "BRANCH",
  code: "ALX-BR",
  nameAr: "مخزن الفرع",
  nameEn: "Branch store",
  updatedAt: NOW,
});
await db.insert(categories).values({
  id: IDS.category,
  companyId: IDS.company,
  slug: "shirts",
  nameAr: "قمصان",
  nameEn: "Shirts",
  updatedAt: NOW,
});
await db.insert(colors).values({
  id: "66666666-6666-4666-8666-666666666666",
  companyId: IDS.company,
  code: "01",
  nameAr: "أسود",
  nameEn: "Black",
  hex: "#000000",
  updatedAt: NOW,
});
const shirtSizes = [
  ["77777777-7777-4777-8777-777777777771", "S"],
  ["77777777-7777-4777-8777-777777777772", "M"],
  ["77777777-7777-4777-8777-777777777773", "L"],
  ["77777777-7777-4777-8777-777777777774", "XL"],
];
for (const [id, code] of shirtSizes) {
  await db
    .insert(sizes)
    .values({ id, companyId: IDS.company, code, nameAr: code, nameEn: code, updatedAt: NOW });
}
await db.insert(models).values([
  {
    id: "55555555-5555-4555-8555-555555555551",
    companyId: IDS.company,
    code: "0001",
    nameAr: "قميص أكسفورد",
    nameEn: "Oxford Shirt Core",
    categoryId: IDS.category,
    salePrice: 45000,
    updatedAt: NOW,
  },
  {
    id: "55555555-5555-4555-8555-555555555552",
    companyId: IDS.company,
    code: "0002",
    nameAr: "تيشيرت قطن",
    nameEn: "Cotton Tee",
    categoryId: IDS.category,
    salePrice: 20000,
    updatedAt: NOW,
  },
  {
    id: "55555555-5555-4555-8555-555555555553",
    companyId: IDS.company,
    code: "0003",
    nameAr: "جاكيت شامواه",
    nameEn: "Suede Jacket",
    categoryId: IDS.category,
    salePrice: 189000,
    updatedAt: NOW,
  },
]);
const color = "66666666-6666-4666-8666-666666666666";
let n = 0;
for (const [modelId, code] of [
  ["55555555-5555-4555-8555-555555555551", "0001"],
  ["55555555-5555-4555-8555-555555555552", "0002"],
  ["55555555-5555-4555-8555-555555555553", "0003"],
]) {
  for (const [sizeId, sizeCode] of shirtSizes) {
    n += 1;
    const id = `88888888-8888-4888-8888-8888888888${String(n).padStart(2, "0")}`;
    await db.insert(variants).values({
      id,
      companyId: IDS.company,
      modelId,
      colorId: color,
      sizeId,
      sku: `${code}-01-${sizeCode}`,
      updatedAt: NOW,
    });
    const qty = code === "0003" ? 0 : 12;
    if (qty > 0) {
      sqlite
        .prepare(
          `INSERT INTO inventory_movements (id, company_id, warehouse_id, variant_id, qty, reason, source_entity, source_id, note, device_id, client_uuid, occurred_at, created_at)
         VALUES (?,?,?,?,?,'STOCK_RECEIPT','stock_receipts',NULL,NULL,NULL,?,?,?)`,
        )
        .run(`mv-${n}`, IDS.company, IDS.warehouse, id, qty, `seed-${n}`, NOW, NOW);
    }
  }
}
await db.insert(users).values({
  id: IDS.cashier,
  companyId: IDS.company,
  phone: "+201000000001",
  fullNameAr: "كاشير",
  fullNameEn: "Cashier",
  pinHash,
  updatedAt: NOW,
});
await db.insert(deviceState).values({
  id: "self",
  deviceId: IDS.device,
  companyId: IDS.company,
  branchId: IDS.branch,
  deviceToken: "smoke-token",
  deviceLabel: "TILL-1",
  lastSeq: 0,
});

const http = createHttpClient({
  apiBase: process.env.BRANCH_API_BASE ?? "http://127.0.0.1:8787",
  token: "smoke-token",
});
const printer = {
  isConnected: async () => false,
  print: async () => Promise.reject(new Error("No printer configured.")),
};

startLocalServer(
  {
    sqlite,
    db,
    http,
    printer,
    deviceId: IDS.device,
    storeName: "BIGGEST",
    branchName: "Alexandria",
    branchCode: "ALX",
    rendererDir: join(process.cwd(), "renderer"),
  },
  4000,
);
console.log(`till ready on http://127.0.0.1:4000  db=${join(dir, "branch.db")}`);
console.log("PIN for +201000000001 is 1234");
