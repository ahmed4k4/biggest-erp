import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, type LocalDb, type LocalSqlite } from "../src/db/migrate";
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
} from "../src/db/schema";
import { hashPinForTest } from "../src/main/pin";

/**
 * A real SQLite file per test file, in the OS temp directory.
 *
 * Not `:memory:` on purpose: WAL mode, the pragmas and the file-backed transaction
 * are part of what the sale path relies on, and an in-memory database would skip
 * exactly the behaviour under test.
 */
export interface TestDb {
  sqlite: LocalSqlite;
  db: LocalDb;
  dir: string;
  cleanup: () => void;
}

export const IDS = {
  company: "11111111-1111-4111-8111-111111111111",
  branch: "22222222-2222-4222-8222-222222222222",
  warehouse: "33333333-3333-4333-8333-333333333333",
  category: "44444444-4444-4444-8444-444444444444",
  model: "55555555-5555-4555-8555-555555555555",
  model2: "55555555-5555-4555-8555-555555555556",
  color: "66666666-6666-4666-8666-666666666666",
  sizeM: "77777777-7777-4777-8777-777777777771",
  sizeL: "77777777-7777-4777-8777-777777777772",
  variantM: "88888888-8888-4888-8888-888888888881",
  variantL: "88888888-8888-4888-8888-888888888882",
  variant2: "88888888-8888-4888-8888-888888888883",
  device: "99999999-9999-4999-8999-999999999999",
  cashier: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
} as const;

const NOW = "2026-12-04T10:00:00.000Z";

export function makeTestDb(): TestDb {
  const dir = mkdtempSync(join(tmpdir(), "biggest-branch-"));
  const { sqlite, db } = createDb(join(dir, "branch.db"));
  return {
    sqlite,
    db,
    dir,
    cleanup: () => {
      sqlite.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/**
 * Seed the minimum a till needs: one branch, its warehouse, two models, three
 * variants, and a device row. Stock is written as ledger movements, never a column.
 */
export async function seedBranch(t: TestDb, options: { pin?: string } = {}): Promise<void> {
  const pinHash = await hashPinForTest(options.pin ?? "1234", 1_000); // low cost: tests

  await t.db.insert(branches).values({
    id: IDS.branch,
    companyId: IDS.company,
    code: "ALX",
    nameAr: "الإسكندرية",
    nameEn: "Alexandria",
    cityAr: "الإسكندرية",
    cityEn: "Alexandria",
    updatedAt: NOW,
  });

  await t.db.insert(warehouses).values({
    id: IDS.warehouse,
    companyId: IDS.company,
    branchId: IDS.branch,
    kind: "BRANCH",
    code: "ALX-BR",
    nameAr: "مخزن الفرع",
    nameEn: "Branch store",
    updatedAt: NOW,
  });

  await t.db.insert(categories).values({
    id: IDS.category,
    companyId: IDS.company,
    slug: "shirts",
    nameAr: "قمصان",
    nameEn: "Shirts",
    updatedAt: NOW,
  });

  await t.db.insert(models).values([
    {
      id: IDS.model,
      companyId: IDS.company,
      code: "0001",
      nameAr: "قميص أكسفورد",
      nameEn: "Oxford Shirt",
      categoryId: IDS.category,
      salePrice: 45000,
      updatedAt: NOW,
    },
    {
      id: IDS.model2,
      companyId: IDS.company,
      code: "0002",
      nameAr: "تيشيرت",
      nameEn: "Plain Tee",
      categoryId: IDS.category,
      salePrice: 20000,
      updatedAt: NOW,
    },
  ]);

  await t.db.insert(colors).values({
    id: IDS.color,
    companyId: IDS.company,
    code: "01",
    nameAr: "أسود",
    nameEn: "Black",
    hex: "#000000",
    updatedAt: NOW,
  });

  await t.db.insert(sizes).values([
    { id: IDS.sizeM, companyId: IDS.company, code: "M", nameAr: "م", nameEn: "M", updatedAt: NOW },
    { id: IDS.sizeL, companyId: IDS.company, code: "L", nameAr: "ل", nameEn: "L", updatedAt: NOW },
  ]);

  await t.db.insert(variants).values([
    {
      id: IDS.variantM,
      companyId: IDS.company,
      modelId: IDS.model,
      colorId: IDS.color,
      sizeId: IDS.sizeM,
      sku: "0001-01-M",
      barcodeEan13: "2000000000017",
      updatedAt: NOW,
    },
    {
      id: IDS.variantL,
      companyId: IDS.company,
      modelId: IDS.model,
      colorId: IDS.color,
      sizeId: IDS.sizeL,
      sku: "0001-01-L",
      updatedAt: NOW,
    },
    {
      id: IDS.variant2,
      companyId: IDS.company,
      modelId: IDS.model2,
      colorId: IDS.color,
      sizeId: IDS.sizeM,
      sku: "0002-01-M",
      updatedAt: NOW,
    },
  ]);

  // Stock: 10 of the M shirt, 2 of the L shirt, 0 of the tee (a real "sold out").
  const movement = t.sqlite.prepare(
    `INSERT INTO inventory_movements (id, company_id, warehouse_id, variant_id, qty, reason, source_entity,
       source_id, note, device_id, client_uuid, occurred_at, created_at)
     VALUES (?,?,?,?,?,'STOCK_RECEIPT','stock_receipts',NULL,NULL,NULL,?,?,?)`,
  );
  movement.run("mv-1", IDS.company, IDS.warehouse, IDS.variantM, 10, "seed-1", NOW, NOW);
  movement.run("mv-2", IDS.company, IDS.warehouse, IDS.variantL, 2, "seed-2", NOW, NOW);

  await t.db.insert(users).values({
    id: IDS.cashier,
    companyId: IDS.company,
    phone: "+201000000001",
    fullNameAr: "كاشير",
    fullNameEn: "Cashier",
    pinHash,
    updatedAt: NOW,
  });

  await t.db.insert(deviceState).values({
    id: "self",
    deviceId: IDS.device,
    companyId: IDS.company,
    branchId: IDS.branch,
    deviceToken: "test-device-token",
    deviceLabel: "TILL-1",
    lastSeq: 0,
  });
}
