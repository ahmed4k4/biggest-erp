/**
 * Deterministic seed data — the pure half of the seed.
 *
 * Everything here is a function of the fixed seed in `rng.ts`; nothing reads the
 * clock, the network or `Math.random`. Two runs on the same machine therefore
 * produce byte-identical rows (D-27), which is what makes `db:seed:ci` reliable.
 */
import type { Rng, PartSpec, TemplateSpec } from "@biggest/core/code-template";

export const SEED = 20261128;

/* ──────────────────────────────── catalogue ─────────────────────────────── */

export const CATEGORIES = [
  { key: "shirts", ar: "قمصان", en: "Shirts" },
  { key: "trousers", ar: "بناطيل", en: "Trousers" },
  { key: "jackets", ar: "جاكيتات", en: "Jackets" },
  { key: "tees", ar: "تيشيرتات", en: "T-Shirts" },
  { key: "knitwear", ar: "تريكو", en: "Knitwear" },
  { key: "accessories", ar: "إكسسوارات", en: "Accessories" },
] as const;

export const COLORS = [
  { code: "01", ar: "أسود", en: "Black", hex: "#000000" },
  { code: "02", ar: "أبيض", en: "White", hex: "#FFFFFF" },
  { code: "03", ar: "بيج", en: "Beige", hex: "#E6D8B8" },
  { code: "04", ar: "كحلي", en: "Navy", hex: "#1B2A4A" },
  { code: "05", ar: "رمادي", en: "Grey", hex: "#6B7280" },
  { code: "06", ar: "أخضر زيتي", en: "Olive", hex: "#4B5D3A" },
  { code: "07", ar: "بني", en: "Brown", hex: "#5C4033" },
  { code: "08", ar: "نبيتي", en: "Burgundy", hex: "#6E1F2B" },
  { code: "09", ar: "أزرق فاتح", en: "Light Blue", hex: "#7AA7D6" },
  { code: "10", ar: "وردي", en: "Pink", hex: "#D99FA7" },
] as const;

export const SIZES = [
  { code: "S", ar: "صغير", en: "Small" },
  { code: "M", ar: "متوسط", en: "Medium" },
  { code: "L", ar: "كبير", en: "Large" },
  { code: "XL", ar: "كبير جداً", en: "Extra Large" },
  { code: "XXL", ar: "كبير جداً جداً", en: "Double Extra Large" },
  { code: "36", ar: "٣٦", en: "36" },
  { code: "38", ar: "٣٨", en: "38" },
  { code: "40", ar: "٤٠", en: "40" },
  { code: "44", ar: "٤٤", en: "44" },
] as const;

export const BRANCHES = [
  { code: "CAA", ar: "المعادي", en: "Maadi", cityAr: "القاهرة", cityEn: "Cairo" },
  { code: "CAB", ar: "مدينة نصر", en: "Nasr City", cityAr: "القاهرة", cityEn: "Cairo" },
  { code: "ALX", ar: "سموحة", en: "Smouha", cityAr: "الإسكندرية", cityEn: "Alexandria" },
] as const;

/** Destination of the CVS transfers: three letters, per the branch-code check. */
export const WAREHOUSES = [
  { code: "MAIN", kind: "MAIN", ar: "المخزن الرئيسي", en: "Main warehouse", branch: null },
  { code: "ONLINE", kind: "ONLINE", ar: "مخزن الموقع", en: "Online warehouse", branch: null },
  { code: "CAA-BR", kind: "BRANCH", ar: "مخزن المعادي", en: "Maadi store", branch: "CAA" },
  { code: "CAB-BR", kind: "BRANCH", ar: "مخزن نصر", en: "Nasr store", branch: "CAB" },
  { code: "ALX-BR", kind: "BRANCH", ar: "مخزن سموحة", en: "Smouha store", branch: "ALX" },
] as const;

export const ROLES = [
  { code: "SYS_SUPER_ADMIN", ar: "مالك النظام", en: "System super admin", rank: 100 },
  { code: "SYS_ADMIN", ar: "مدير النظام", en: "System admin", rank: 90 },
  { code: "BRANCH_MANAGER", ar: "مدير فرع", en: "Branch manager", rank: 60 },
  { code: "CASHIER", ar: "كاشير", en: "Cashier", rank: 30 },
  { code: "WAREHOUSE_KEEPER", ar: "أمين مخزن", en: "Warehouse keeper", rank: 30 },
  { code: "ACCOUNTANT", ar: "محاسب", en: "Accountant", rank: 40 },
  { code: "DEVICE", ar: "جهاز", en: "Device", rank: 0 },
] as const;

export const SETTINGS = [
  { key: "company.name", level: "FREE", type: "string", value: "BIGGEST" },
  { key: "tax.rate", level: "NEEDS_GRANT", type: "number", value: 0.14 },
  { key: "discount.max_percent", level: "NEEDS_GRANT", type: "integer", value: 20 },
  { key: "inventory.online_policy", level: "NEEDS_GRANT", type: "enum", value: "reserve" },
  { key: "receipt.paper_width", level: "FREE", type: "enum", value: "80" },
  { key: "labels.print_size", level: "FREE", type: "string", value: "60x40" },
  { key: "customer.privacy.hide_phone", level: "OWNER_ONLY", type: "boolean", value: true },
  { key: "customer.export.requires_grant", level: "OWNER_ONLY", type: "boolean", value: true },
  { key: "code_template.allow_restructure", level: "OWNER_ONLY", type: "boolean", value: false },
  { key: "sync.batch_size", level: "FREE", type: "integer", value: 100 },
  { key: "attendance.grace_minutes", level: "FREE", type: "integer", value: 10 },
  { key: "brand.logo", level: "FREE", type: "string", value: "brand/logo.webp" },

  // ---- Phase 3 (transactions domain) --------------------------------------
  { key: "inventory.offline_sale_allowance", level: "NEEDS_GRANT", type: "integer", value: 0 },
  { key: "inventory.costing_method", level: "FREE", type: "enum", value: "moving_average" },
  { key: "sales.invoice_number_format", level: "OWNER_ONLY", type: "string", value: "{branch}-{device}-{seq:06d}" },
  { key: "sales.max_cashier_discount_pct", level: "NEEDS_GRANT", type: "integer", value: 10 },
  { key: "sales.return_window_days", level: "FREE", type: "integer", value: 14 },
  { key: "transfers.require_approval", level: "FREE", type: "boolean", value: true },
  { key: "attendance.late_grace_minutes", level: "FREE", type: "integer", value: 10 },
  { key: "attendance.early_leave_grace_minutes", level: "FREE", type: "integer", value: 10 },
  { key: "attendance.points_in_late", level: "OWNER_ONLY", type: "integer", value: -2 },
  { key: "attendance.points_in_on_time", level: "OWNER_ONLY", type: "integer", value: 1 },
  { key: "attendance.points_out_early", level: "OWNER_ONLY", type: "integer", value: -2 },
  // Default **true** — see `0022_cashbox_orchestrator.sql`, which makes the Phase-3
  // rule ("a close with a non-zero difference is refused") a policy and states the
  // default is `true` so every existing tenant keeps that behaviour. The seed said
  // `false`, so a from-scratch database accepted every discrepancy and
  // `tests/api/cashbox-close.test.ts` failed on its first run against a fresh seed
  // (it passed on the second only because the test appends a `true` while cleaning up).
  { key: "cashbox.close_requires_zero_diff", level: "NEEDS_GRANT", type: "boolean", value: true },
] as const;

/* ──────────────────────────────── templates ─────────────────────────────── */

/**
 * v1 — the textbook template from the spec: 4-digit model, 2-digit colour,
 * 1–3-char size.
 */
export const TEMPLATE_V1: TemplateSpec = {
  version: 1,
  separator: "-",
  parts: [
    { position: 1, kind: "MODEL", charset: "N", lengthMin: 4, lengthMax: 4, pad: "0" },
    { position: 2, kind: "COLOR", charset: "N", lengthMin: 2, lengthMax: 2, pad: "0" },
    { position: 3, kind: "SIZE", charset: "AN", lengthMin: 1, lengthMax: 3, pad: "" },
  ],
};

/**
 * v2 — the current template. Same three parts as v1, new version number.
 *
 * A version bump does not have to change the shape: adding a value (a new
 * colour, a new size) is exactly why a new version is cut. It must stay
 * derivable from a `variants` row, though — a SEASON or CATEGORY part cannot be,
 * so invariant 1 would be undefined. A season-bearing template is exercised by
 * the engine tests, not by the seed.
 */
export const TEMPLATE_V2: TemplateSpec = {
  version: 2,
  separator: "-",
  parts: [...TEMPLATE_V1.parts],
};

export const SEASONS = [
  { code: "WI26", ar: "شتاء ٢٠٢٦", en: "Winter 2026" },
  { code: "SU27", ar: "صيف ٢٠٢٧", en: "Summer 2027" },
] as const;

/** A season-bearing template, used only by the docs/ER example and future work. */
export const TEMPLATE_WITH_SEASON: TemplateSpec = {
  version: 3,
  separator: "-",
  parts: [
    ...TEMPLATE_V1.parts,
    { position: 4, kind: "SEASON", charset: "AN", lengthMin: 4, lengthMax: 4, pad: "" },
  ],
};

/* ──────────────────────────────── helpers ───────────────────────────────── */

export const MODEL_FAMILIES = [
  { ar: "قميص أوكسفورد", en: "Oxford Shirt", category: "shirts" },
  { ar: "قميص كلاسيك", en: "Classic Shirt", category: "shirts" },
  { ar: "قميص كتان", en: "Linen Shirt", category: "shirts" },
  { ar: "بنطلون شينو", en: "Chino Trouser", category: "trousers" },
  { ar: "بنطلون جينز", en: "Jeans", category: "trousers" },
  { ar: "بنطلون قماش", en: "Dress Trouser", category: "trousers" },
  { ar: "جاكيت شميز", en: "Shacket", category: "jackets" },
  { ar: "جاكيت بليزر", en: "Blazer", category: "jackets" },
  { ar: "تيشيرت قطن", en: "Cotton Tee", category: "tees" },
  { ar: "تيشيرت بولو", en: "Polo Tee", category: "tees" },
  { ar: "بلوفر تريكو", en: "Knit Sweater", category: "knitwear" },
  { ar: "كارديجان", en: "Cardigan", category: "knitwear" },
] as const;

const ADJECTIVES = [
  "أساسي",
  "كلاسيك",
  "حديث",
  "صيفي",
  "شتوي",
  "مريح",
  "قطني",
  "أوكسفورد",
  "رياضي",
  "هاف",
  "كاجوال",
  "بلوج",
] as const;

const ADJ_EN = [
  "Core",
  "Classic",
  "Modern",
  "Summer",
  "Winter",
  "Comfort",
  "Cotton",
  "Oxford",
  "Sport",
  "Half",
  "Casual",
  "Blue",
] as const;

const FIRST_AR = [
  "أحمد",
  "محمد",
  "محمود",
  "خالد",
  "حسن",
  "عمر",
  "يوسف",
  "سارة",
  "منى",
  "نور",
  "ياسمين",
  "هالة",
  "كريم",
  "طارق",
  "رامي",
  "دينا",
  "مي",
  "علي",
  "حسام",
  "إيمان",
] as const;
const LAST_AR = [
  "عبد الله",
  "السيد",
  "حسن",
  "شريف",
  "مصطفى",
  "إبراهيم",
  "الكريم",
  "فؤاد",
  "سليمان",
  "حجازي",
  "مروان",
  "عبد العزيز",
  "سليم",
  "برهان",
] as const;

const LOREM_AR = [
  "قطعة قطنية عالية الجودة",
  "قياس مريح",
  "خامة متينة",
  "تصميم مودرن",
  "ألوان ثابتة",
  "خط إنتاج حديث",
] as const;

function pickOne<T>(rng: Rng, list: readonly T[]): T {
  return list[Math.floor(rng() * list.length)] as T;
}

/* ──────────────────────────────── models ────────────────────────────────── */

export interface ModelSeed {
  code: string;
  nameAr: string;
  nameEn: string;
  categoryKey: string;
  salePrice: number;
  costumePrice: number | null;
  descriptionAr: string;
  descriptionEn: string;
}

export function buildModels(rng: Rng, count: number): ModelSeed[] {
  const out: ModelSeed[] = [];
  for (let i = 0; i < count; i += 1) {
    const family = MODEL_FAMILIES[i % MODEL_FAMILIES.length] as (typeof MODEL_FAMILIES)[number];
    const adj = ADJECTIVES[i % ADJECTIVES.length] as string;
    const adjEn = ADJ_EN[i % ADJ_EN.length] as string;
    // 450 – 3500 EGP, in 50-piastre steps. Piastres, so multiply by 100.
    const priceEgp = 450 + Math.floor(rng() * ((3500 - 450) * 2)) / 2;
    const salePrice = Math.round(priceEgp * 100);
    const costumePrice = rng() > 0.5 ? Math.round(salePrice * 0.55) : null;
    // Four-digit codes, never reused in the company (spec §4.8 rule 6).
    const uniqueCode = String(1400 + i).padStart(4, "0");
    out.push({
      code: uniqueCode,
      nameAr: `${family.ar} ${adj}`,
      nameEn: `${family.en} ${adjEn}`,
      categoryKey: family.category,
      salePrice,
      costumePrice,
      descriptionAr: pickOne(rng, LOREM_AR),
      descriptionEn: "Men's wear",
    });
  }
  return out;
}

/* ──────────────────────────────── variants ──────────────────────────────── */

export interface VariantSeed {
  modelCode: string;
  colorCode: string;
  sizeCode: string;
}

/**
 * Assign a deterministic *subset* of (colour, size) pairs to each model so the
 * total lands near 500 without every model taking every combination.
 */
export function buildVariants(models: readonly ModelSeed[], perModel: number): VariantSeed[] {
  const out: VariantSeed[] = [];
  for (const model of models) {
    // Rotate the colour and size windows by model index so the catalogue looks
    // like a real range rather than a uniform grid.
    const start = model.code.charCodeAt(3) % COLORS.length;
    const variants: VariantSeed[] = [];
    for (const color of COLORS) {
      for (const size of SIZES) {
        variants.push({ modelCode: model.code, colorCode: color.code, sizeCode: size.code });
      }
    }
    const rotated = [...variants.slice(start), ...variants.slice(0, start)];
    for (let i = 0; i < perModel && i < rotated.length; i += 1) {
      out.push(rotated[i] as VariantSeed);
    }
  }
  return out;
}

/* ──────────────────────────────── customers ─────────────────────────────── */

export interface CustomerSeed {
  phone: string;
  phoneRaw: string;
  nameAr: string;
  nameEn: string;
  duplicateOf?: number;
}

/**
 * E.164 normaliser mirroring spec §4.11: Arabic-Indic digits are converted,
 * spaces/dashes/parens are dropped, a leading `0` becomes `+20`, and a leading
 * `20` becomes `+20`.
 */
export function normalisePhone(raw: string): string {
  const arabic = "٠١٢٣٤٥٦٧٨٩";
  const digits = [...raw]
    .map((ch) => {
      const idx = arabic.indexOf(ch);
      return idx >= 0 ? String(idx) : ch;
    })
    .join("")
    .replace(/[^\d+]/g, "");

  if (digits.startsWith("+20")) return "+20" + digits.slice(3);
  if (digits.startsWith("0020")) return "+20" + digits.slice(4);
  if (digits.startsWith("20")) return "+20" + digits.slice(2);
  if (digits.startsWith("0")) return "+20" + digits.slice(1);
  return "+20" + digits;
}

export function buildCustomers(rng: Rng, count: number, secondTenant: boolean): CustomerSeed[] {
  const out: CustomerSeed[] = [];
  const used = new Set<string>();

  for (let i = 0; i < count; i += 1) {
    const n = 100_000_000 + ((SEED + i * 7919) % 900_000_000);
    const mobile = `+2010${String(n).slice(-8)}`;
    if (used.has(mobile)) {
      i -= 1;
      continue;
    }
    used.add(mobile);
    out.push({
      phone: mobile,
      phoneRaw: mobile,
      nameAr: `${pickOne(rng, FIRST_AR)} ${pickOne(rng, LAST_AR)}`,
      nameEn: `Customer ${i + 1}`,
    });
  }

  if (!secondTenant) {
    // Three duplicate-phone-in-a-different-format cases (Phase-2 §5.G).
    //
    // One twin per base: the `customers_company_phone_uq` partial index (0014) exempts
    // a row only while `duplicate_of` is set and checks per statement, so two twins
    // of the same base collide with each other (found by a fresh seed against 0014).
    // Each base also carries a different alternate format, so between them the three
    // twins still cover the international (`0020…`) and the spaced local form.
    const bases: { index: number; form: "international" | "spaced" }[] = [];
    for (const [n, baseIndex] of [3, 17, 41].entries()) {
      let index = baseIndex % out.length;
      let guard = 0;
      // Never point at a row that is itself a twin, and never reuse a base.
      while (bases.some((b) => b.index === index) && guard < out.length) {
        index = (index + 1) % out.length;
        guard += 1;
      }
      if (bases.some((b) => b.index === index)) continue;
      bases.push({ index, form: n === 1 ? "spaced" : "international" });
    }

    for (const { index, form } of bases) {
      const base = out[index];
      if (!base) continue;
      const local = "0" + base.phone.slice(3); // +201012345678 → 01012345678
      out.push({
        phone: base.phone,
        phoneRaw:
          form === "international"
            ? base.phone.replace("+20", "0020") // 00201012345678
            : local.replace(/(\d{3})(\d{3})(\d{4})/, "$1 $2 $3"), // 010 1234 5678
        nameAr: base.nameAr,
        nameEn: base.nameEn,
        duplicateOf: index,
      });
    }
  }

  return out;
}

export function templateParts(spec: TemplateSpec): PartSpec[] {
  return [...spec.parts].sort((a, b) => a.position - b.position);
}
