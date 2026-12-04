import { describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getTableName } from "drizzle-orm";
import { createDb } from "../src/db/migrate";
import * as schema from "../src/db/schema";
import { listCatalog, searchCatalog, findByCode, findByIds } from "../src/db/queries";
import { IDS, seedBranch, type TestDb } from "./fixtures";

/**
 * The schema and the DDL must not drift.
 *
 * `migrate.ts` writes SQL by hand (there is no drizzle-kit step in the installer),
 * so a table added to `schema.ts` and forgotten in the DDL would fail at runtime on
 * a cashier's machine — the worst place to find out. This test opens a fresh
 * database, migrates it, and asserts every drizzle table exists.
 */
describe("local database", () => {
  it("creates every table the drizzle schema declares", () => {
    const dir = mkdtempSync(join(tmpdir(), "biggest-schema-"));
    const { sqlite } = createDb(join(dir, "branch.db"));
    try {
      for (const value of Object.values(schema)) {
        // Only drizzle tables carry a `getTableName`; skip non-table exports.
        const name = tryTableName(value);
        if (!name) continue;
        const row = sqlite
          .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name = ?`)
          .get(name) as { name: string } | undefined;
        expect(row?.name, `table ${name} is missing from migrate.ts`).toBe(name);
      }
    } finally {
      sqlite.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("is idempotent: migrating twice reports the same version", () => {
    const dir = mkdtempSync(join(tmpdir(), "biggest-migrate-"));
    try {
      const path = join(dir, "branch.db");
      const first = createDb(path);
      const version = first.sqlite.pragma("user_version", { simple: true });
      first.sqlite.close();

      const second = createDb(path);
      expect(second.sqlite.pragma("user_version", { simple: true })).toBe(version);
      second.sqlite.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

function tryTableName(value: unknown): string | null {
  try {
    return getTableName(value as Parameters<typeof getTableName>[0]);
  } catch {
    return null;
  }
}

/**
 * The reads behind the POS screen — with hostile input.
 *
 * The search box is a cashier's keyboard and, in principle, anything typed into it.
 * A `%` or `_` must be matched literally, not as a wildcard, and a quote must not
 * change the query's meaning.
 */
describe("catalogue queries", () => {
  it("finds by exact barcode and by exact SKU, and nothing else", async () => {
    const t = (await seeded()) as TestDb;
    try {
      const byBarcode = await findByCode(t.db, IDS.warehouse, "2000000000017");
      expect(byBarcode?.variantId).toBe(IDS.variantM);

      const bySku = await findByCode(t.db, IDS.warehouse, "0001-01-M");
      expect(bySku?.sku).toBe("0001-01-M");

      // A prefix is NOT a match: two sizes share a prefix and must not collide.
      await expect(findByCode(t.db, IDS.warehouse, "0001-01")).resolves.toBeNull();
    } finally {
      t.cleanup();
    }
  });

  it("reports live stock per variant, including zero", async () => {
    const t = (await seeded()) as TestDb;
    try {
      const rows = await listCatalog(t.db, IDS.warehouse);
      const byVariant = new Map(rows.map((r) => [r.variantId, r.stock]));
      expect(byVariant.get(IDS.variantM)).toBe(10);
      expect(byVariant.get(IDS.variantL)).toBe(2);
      expect(byVariant.get(IDS.variant2)).toBe(0);
    } finally {
      t.cleanup();
    }
  });

  it("treats a LIKE wildcard in the search term literally", async () => {
    const t = (await seeded()) as TestDb;
    try {
      // "%" alone must not match every model — it is an escaped literal.
      const wildcard = await searchCatalog(t.db, IDS.warehouse, "%");
      expect(wildcard).toHaveLength(0);

      const normal = await searchCatalog(t.db, IDS.warehouse, "Oxford");
      expect(normal.length).toBeGreaterThan(0);
      expect(normal[0]!.nameEn).toContain("Oxford");
    } finally {
      t.cleanup();
    }
  });

  it("returns an empty list for no ids rather than every row", async () => {
    const t = (await seeded()) as TestDb;
    try {
      await expect(findByIds(t.db, IDS.warehouse, [])).resolves.toEqual([]);
    } finally {
      t.cleanup();
    }
  });
});

async function seeded(): Promise<TestDb> {
  const { makeTestDb } = await import("./fixtures");
  const t = makeTestDb();
  await seedBranch(t);
  return t;
}
