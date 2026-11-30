/**
 * packages/db/seed/index.ts — deterministic seed runner.
 *
 *   pnpm db:seed      full set  (Phase 2 §5.G)
 *   pnpm db:seed:ci   five models / twenty customers, for CI speed
 *
 * Runs inside one transaction: either the whole world exists afterwards or none
 * of it does. Re-runnable because it TRUNCATEs `… RESTART IDENTITY CASCADE`
 * first — safe because this only ever targets the disposable container (D-21).
 *
 * SKUs are NOT written by hand: every one is produced by `buildCode` from
 * `@biggest/core`, the same engine the app uses, so the seed also proves the
 * engine and the trigger agree.
 */
import { createHash } from "node:crypto";
import pg from "pg";
import bcrypt from "bcryptjs";
import {
  buildCode,
  mulberry32,
  type ValueRow,
  type ValueTable,
  type TemplateSpec,
} from "@biggest/core/code-template";
import {
  BRANCHES,
  CATEGORIES,
  COLORS,
  ROLES,
  SEED,
  SETTINGS,
  SIZES,
  TEMPLATE_V1,
  TEMPLATE_V2,
  WAREHOUSES,
  buildCustomers,
  buildModels,
  buildVariants,
  normalisePhone,
} from "./data";

const url = process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:54329/biggest";
const CI = process.env.SEED_CI === "1";

const MODEL_COUNT = CI ? 5 : 40;
const CUSTOMER_COUNT = CI ? 20 : 200;
const VARIANT_PER_MODEL = CI ? 4 : 13;

/* ──────────────────────────────── helpers ───────────────────────────────── */

const client = new pg.Client({ connectionString: url });
const rng = mulberry32(SEED);

let seq = 0;
/** Deterministic uuid from a counter — the seed never calls gen_random_uuid. */
function nextId(prefix: string, n = seq++): string {
  const h = createHash("sha1").update(`${prefix}:${SEED}:${n}`).digest("hex");
  const variant = ((parseInt(h[16] as string, 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

async function q(text: string, params: unknown[] = []): Promise<pg.QueryResult> {
  return client.query(text, params as never[]);
}

/** Run a sequence of inserts in one multi-row statement. */
async function insertMany(table: string, columns: string[], rows: unknown[][]): Promise<void> {
  if (rows.length === 0) return;
  const CHUNK = 400;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK);
    const values: unknown[] = [];
    const tuples = chunk.map((row, r) => {
      const placeholders = row.map((_, c) => `$${r * columns.length + c + 1}`);
      values.push(...row);
      return `(${placeholders.join(",")})`;
    });
    await q(`INSERT INTO ${table} (${columns.join(",")}) VALUES ${tuples.join(",")}`, values);
  }
}

function valueTable(
  partPosition: number,
  rows: { code: string; name_ar: string; name_en: string; active: boolean }[],
): ValueTable {
  const map = new Map<string, ValueRow>();
  for (const row of rows) map.set(row.code, row);
  return { partPosition, values: map };
}

/* ──────────────────────────────── the run ───────────────────────────────── */

async function seed(): Promise<void> {
  const started = Date.now();
  await client.connect();

  await q("BEGIN");
  // D-41: the only way past the append-only TRUNCATE guards. A session GUC set
  // here, inside the seed's own transaction, is unreachable from an application
  // connection.
  await q("SELECT set_config('app.seed_mode', 'on', true)");
  try {
    /* 0. truncate ------------------------------------------------------ */
    const tables = [
      "variant_code_links",
      "price_list_items",
      "price_lists",
      "variants",
      "model_images",
      "code_template_values",
      "code_template_parts",
      "code_templates",
      "models",
      "sizes",
      "colors",
      "categories",
      "customers",
      "settings_versions",
      "settings_registry",
      "devices",
      "device_cursors",
      "sync_outbox",
      "change_log",
      "audit_log",
      "user_branches",
      "user_roles",
      "permission_grants",
      "warehouses",
      "branches",
      "users",
      "roles",
      "companies",
    ];
    await q(`TRUNCATE ${tables.map((t) => `"${t}"`).join(", ")} RESTART IDENTITY CASCADE`);

    /* 1. company -------------------------------------------------------- */
    const companyId = nextId("company");
    await insertMany(
      "companies",
      ["id", "name_ar", "name_en", "slug", "brand", "tax_id"],
      [
        [
          companyId,
          "بيجست",
          "BIGGEST",
          "biggest",
          JSON.stringify({
            logoKey: "brand/logo.webp",
            taglineAr: "أزياء رجالية",
            primaryColor: "#000000",
          }),
          "100-200-300",
        ],
      ],
    );

    /* 2. roles ---------------------------------------------------------- */
    await insertMany(
      "roles",
      ["code", "name_ar", "name_en", "rank"],
      ROLES.map((r) => [r.code, r.ar, r.en, r.rank]),
    );

    /* 3. branches / warehouses ----------------------------------------- */
    const branchIds = new Map<string, string>();
    await insertMany(
      "branches",
      ["id", "company_id", "code", "name_ar", "name_en", "city_ar", "city_en", "sort_order"],
      BRANCHES.map((b, i) => {
        const id = nextId("branch", i + 1);
        branchIds.set(b.code, id);
        return [id, companyId, b.code, b.ar, b.en, b.cityAr, b.cityEn, i];
      }),
    );

    await insertMany(
      "warehouses",
      ["id", "company_id", "branch_id", "kind", "code", "name_ar", "name_en"],
      WAREHOUSES.map((w, i) => [
        nextId("warehouse", i + 1),
        companyId,
        w.branch ? (branchIds.get(w.branch) ?? null) : null,
        w.kind,
        w.code,
        w.ar,
        w.en,
      ]),
    );

    /* 4. users ---------------------------------------------------------- */
    const STAFF = [
      { role: "SYS_SUPER_ADMIN", ar: "أحمد مالك", en: "Ahmed Owner", owner: true, branch: null },
      { role: "SYS_ADMIN", ar: "منى مدير النظام", en: "Mona Admin", owner: false, branch: null },
      {
        role: "BRANCH_MANAGER",
        ar: "كريم مدير المعادي",
        en: "Karim Maadi",
        owner: false,
        branch: "CAA",
      },
      {
        role: "BRANCH_MANAGER",
        ar: "هالة مديرة نصر",
        en: "Hala Nasr",
        owner: false,
        branch: "CAB",
      },
      { role: "CASHIER", ar: "عمر كاشير", en: "Omar Cashier", owner: false, branch: "CAA" },
      { role: "CASHIER", ar: "سارة كاشيرة", en: "Sara Cashier", owner: false, branch: "CAB" },
      {
        role: "WAREHOUSE_KEEPER",
        ar: "حسام أمين مخزن",
        en: "Hossam Keeper",
        owner: false,
        branch: "ALX",
      },
      { role: "ACCOUNTANT", ar: "إيمان محاسبة", en: "Eman Accountant", owner: false, branch: null },
    ];

    const userIds: string[] = [];
    const hashCache = new Map<string, string>();
    const pinHash = (pin: string) => {
      const cached = hashCache.get(pin);
      if (cached) return cached;
      const h = bcrypt.hashSync(pin, 4); // low cost: 8 demo PINs, see D-27
      hashCache.set(pin, h);
      return h;
    };

    const userRows = STAFF.map((s, i) => {
      const id = nextId("user", i + 1);
      userIds.push(id);
      return [
        id,
        companyId,
        `+2010${String(11000000 + i * 111111).slice(-8)}`,
        s.ar,
        s.en,
        pinHash(String(1000 + i)),
        s.owner,
      ];
    });
    await insertMany(
      "users",
      ["id", "company_id", "phone", "full_name_ar", "full_name_en", "pin_hash", "is_owner"],
      userRows,
    );

    await insertMany(
      "user_roles",
      ["id", "company_id", "user_id", "role_code"],
      STAFF.map((s, i) => [nextId("user_role", i + 1), companyId, userIds[i], s.role]),
    );

    await insertMany(
      "user_branches",
      ["id", "company_id", "user_id", "branch_id"],
      STAFF.flatMap((s, i) =>
        s.branch
          ? [[nextId("user_branch", i + 1), companyId, userIds[i], branchIds.get(s.branch)]]
          : [],
      ),
    );

    /* 5. settings registry + a first version for every key --------------- */
    await insertMany(
      "settings_registry",
      [
        "id",
        "key",
        "label_ar",
        "label_en",
        "level",
        "value_type",
        "default_value",
        "group_key",
        "sort_order",
      ],
      SETTINGS.map((s, i) => [
        nextId("setting", i + 1),
        s.key,
        s.key,
        s.key,
        s.level,
        s.type,
        JSON.stringify(s.value),
        s.key.split(".")[0],
        i,
      ]),
    );

    await insertMany(
      "settings_versions",
      ["id", "company_id", "registry_key", "version", "payload"],
      SETTINGS.map((s, i) => [
        nextId("setting_version", i + 1),
        companyId,
        s.key,
        1,
        JSON.stringify(s.value),
      ]),
    );

    /* 6. taxonomy -------------------------------------------------------- */
    const categoryIds = new Map<string, string>();
    await insertMany(
      "categories",
      ["id", "company_id", "slug", "name_ar", "name_en", "sort_order"],
      CATEGORIES.map((c, i) => {
        const id = nextId("category", i + 1);
        categoryIds.set(c.key, id);
        return [id, companyId, c.key, c.ar, c.en, i];
      }),
    );

    const colorIds = new Map<string, string>();
    await insertMany(
      "colors",
      ["id", "company_id", "code", "name_ar", "name_en", "hex", "sort_order"],
      COLORS.map((c, i) => {
        const id = nextId("color", i + 1);
        colorIds.set(c.code, id);
        return [id, companyId, c.code, c.ar, c.en, c.hex, i];
      }),
    );

    const sizeIds = new Map<string, string>();
    await insertMany(
      "sizes",
      ["id", "company_id", "code", "name_ar", "name_en", "sort_order"],
      SIZES.map((s, i) => {
        const id = nextId("size", i + 1);
        sizeIds.set(s.code, id);
        return [id, companyId, s.code, s.ar, s.en, i];
      }),
    );

    /* 7. models ---------------------------------------------------------- */
    const models = buildModels(rng, MODEL_COUNT);
    const modelIds = new Map<string, string>();
    await insertMany(
      "models",
      [
        "id",
        "company_id",
        "code",
        "name_ar",
        "name_en",
        "category_id",
        "cost_price",
        "sale_price",
        "description_ar",
        "description_en",
      ],
      models.map((m, i) => {
        const id = nextId("model", i + 1);
        modelIds.set(m.code, id);
        return [
          id,
          companyId,
          m.code,
          m.nameAr,
          m.nameEn,
          categoryIds.get(m.categoryKey),
          m.costumePrice,
          m.salePrice,
          m.descriptionAr,
          m.descriptionEn,
        ];
      }),
    );

    /* 8. code templates (v1 printed, v2 current) ------------------------- */
    const templateIds = new Map<number, string>();

    async function writeTemplate(spec: TemplateSpec, isCurrent: boolean): Promise<string> {
      const id = nextId(`template_${spec.version}`);
      templateIds.set(spec.version, id);
      await insertMany(
        "code_templates",
        ["id", "company_id", "version", "is_current", "separator", "spec", "created_by"],
        [
          [
            id,
            companyId,
            spec.version,
            isCurrent,
            spec.separator,
            JSON.stringify(spec),
            userIds[1],
          ],
        ],
      );

      await insertMany(
        "code_template_parts",
        [
          "id",
          "company_id",
          "template_id",
          "position",
          "kind",
          "name_ar",
          "name_en",
          "charset",
          "length_min",
          "length_max",
          "pad",
        ],
        spec.parts.map((p) => [
          nextId(`part_${spec.version}_${p.position}`),
          companyId,
          id,
          p.position,
          p.kind,
          p.kind,
          p.kind,
          p.charset,
          p.lengthMin,
          p.lengthMax,
          p.pad === "" ? " " : p.pad,
        ]),
      );

      const rows: unknown[][] = [];
      const add = (
        position: number,
        code: string,
        ar: string,
        en: string,
        hex: string | null,
        active = true,
      ) =>
        rows.push([
          nextId(`value_${spec.version}_${position}_${code}`),
          companyId,
          id,
          position,
          code,
          ar,
          en,
          hex,
          active,
        ]);

      for (const p of spec.parts) {
        if (p.kind === "MODEL")
          for (const m of models) add(p.position, m.code, m.nameAr, m.nameEn, null);
        if (p.kind === "COLOR") for (const c of COLORS) add(p.position, c.code, c.ar, c.en, c.hex);
        if (p.kind === "SIZE") for (const s of SIZES) add(p.position, s.code, s.ar, s.en, null);
        if (p.kind === "SEASON") for (const s of SEASONS) add(p.position, s.code, s.ar, s.en, null);
      }

      await insertMany(
        "code_template_values",
        [
          "id",
          "company_id",
          "template_id",
          "part_position",
          "code",
          "name_ar",
          "name_en",
          "hex",
          "is_active",
        ],
        rows,
      );
      return id;
    }

    await writeTemplate(TEMPLATE_V1, false);
    // v1 must stay non-current while v2 is inserted, then v2 becomes current.
    const v2Id = await writeTemplate(TEMPLATE_V2, true);
    await q("UPDATE code_templates SET is_current = true WHERE id = $1", [v2Id]);

    /* 9. variants with engine-built SKUs --------------------------------- */
    const v2Tables: ValueTable[] = [
      valueTable(
        1,
        models.map((m) => ({ code: m.code, name_ar: m.nameAr, name_en: m.nameEn, active: true })),
      ),
      valueTable(
        2,
        COLORS.map((c) => ({ code: c.code, name_ar: c.ar, name_en: c.en, active: true })),
      ),
      valueTable(
        3,
        SIZES.map((s) => ({ code: s.code, name_ar: s.ar, name_en: s.en, active: true })),
      ),
    ];

    const variants = buildVariants(models, VARIANT_PER_MODEL);
    const variantRows: unknown[][] = [];
    const variantMeta: {
      id: string;
      modelCode: string;
      colorCode: string;
      sizeCode: string;
      sku: string;
    }[] = [];

    for (const [i, v] of variants.entries()) {
      const built = buildCode(TEMPLATE_V2, v2Tables, {
        model: v.modelCode,
        color: v.colorCode,
        size: v.sizeCode,
      });
      if (!built.ok) {
        // A SEASON value must exist for every model; if this fires the fixtures
        // are inconsistent, so fail loudly rather than write a bad row.
        throw new Error(`buildCode failed for ${JSON.stringify(v)}: ${built.error.message}`);
      }
      const id = nextId("variant", i + 1);
      variantMeta.push({ id, ...v, sku: built.code });
      variantRows.push([
        id,
        companyId,
        modelIds.get(v.modelCode),
        colorIds.get(v.colorCode),
        sizeIds.get(v.sizeCode),
        built.code,
      ]);
    }
    await insertMany(
      "variants",
      ["id", "company_id", "model_id", "color_id", "size_id", "sku"],
      variantRows,
    );

    /* 10. five printed links for v1 -------------------------------------- */
    const v1Tables: ValueTable[] = [
      valueTable(
        1,
        models.map((m) => ({ code: m.code, name_ar: m.nameAr, name_en: m.nameEn, active: true })),
      ),
      valueTable(
        2,
        COLORS.map((c) => ({ code: c.code, name_ar: c.ar, name_en: c.en, active: true })),
      ),
      valueTable(
        3,
        SIZES.map((s) => ({ code: s.code, name_ar: s.ar, name_en: s.en, active: true })),
      ),
    ];

    const links = variantMeta.slice(0, 5);
    await insertMany(
      "variant_code_links",
      ["id", "company_id", "variant_id", "template_version", "raw_code", "part_codes"],
      links.map((v) => {
        const built = buildCode(TEMPLATE_V1, v1Tables, {
          model: v.modelCode,
          color: v.colorCode,
          size: v.sizeCode,
        });
        if (!built.ok) throw new Error(`v1 buildCode failed: ${built.error.message}`);
        return [
          nextId("link"),
          companyId,
          v.id,
          1,
          built.code,
          JSON.stringify({ "1": v.modelCode, "2": v.colorCode, "3": v.sizeCode }),
        ];
      }),
    );

    /* 11. price lists + a price for every variant ------------------------ */
    const retailList = nextId("price_list_retail");
    const onlineList = nextId("price_list_online");
    await insertMany(
      "price_lists",
      ["id", "company_id", "name_ar", "name_en", "is_default", "is_active"],
      [
        [retailList, companyId, "سعر التجزئة", "Retail", true, true],
        [onlineList, companyId, "سعر الموقع", "Online", false, true],
      ],
    );

    const modelPrice = new Map(models.map((m) => [m.code, m.salePrice]));
    await insertMany(
      "price_list_items",
      ["id", "company_id", "price_list_id", "variant_id", "price"],
      variantMeta.flatMap((v, i) => {
        const base = modelPrice.get(v.modelCode) ?? 100000;
        return [
          [nextId("price_retail", i + 1), companyId, retailList, v.id, base],
          [nextId("price_online", i + 1), companyId, onlineList, v.id, Math.round(base * 1.1)],
        ];
      }),
    );

    /* 12. customers ------------------------------------------------------ */
    // `duplicate_of` is set at INSERT time, not by a follow-up UPDATE: a partial
    // unique index on (company_id, phone) excludes duplicates, and the canonical
    // row must land before its twin points at it. Inserting all rows first would
    // put two rows with the same phone in the canonical slot and violate it.
    const customers = buildCustomers(rng, CUSTOMER_COUNT, false);
    const customerIds = new Map<number, string>();
    for (const [i, c] of customers.entries()) {
      customerIds.set(i, nextId("customer", i + 1));
    }

    const canonicalRows: unknown[][] = [];
    const duplicateRows: unknown[][] = [];

    for (const [i, c] of customers.entries()) {
      const row = [
        customerIds.get(i),
        companyId,
        normalisePhone(c.phoneRaw),
        c.phoneRaw,
        c.nameAr,
        c.nameEn,
      ];
      if (c.duplicateOf === undefined) canonicalRows.push(row);
      else duplicateRows.push([...row, customerIds.get(c.duplicateOf)]);
    }

    await insertMany(
      "customers",
      ["id", "company_id", "phone", "phone_raw", "full_name_ar", "full_name_en"],
      canonicalRows,
    );
    await insertMany(
      "customers",
      ["id", "company_id", "phone", "phone_raw", "full_name_ar", "full_name_en", "duplicate_of"],
      duplicateRows,
    );

    await q("SELECT grant_app_role()");
    await q("COMMIT");

    console.log(
      `${CI ? "CI seed" : "Seed"}: done in ${Date.now() - started} ms ` +
        `(${models.length} models, ${variants.length} variants, ${customers.length} customers).`,
    );
  } catch (error) {
    await q("ROLLBACK");
    throw error;
  } finally {
    await client.end().catch(() => {});
  }
}

seed()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
