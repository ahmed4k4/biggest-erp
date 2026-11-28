import type { PartSpec, TemplateSpec, ValueRow, ValueTable } from "../types";

/**
 * Shared fixtures for the code-template tests.
 *
 * The primary template is the one from the spec's own example (§4.8):
 * `0142-05-M` = 4-digit model — 2-digit colour — size.
 */
export const SPEC_EXAMPLE_TEMPLATE: TemplateSpec = {
  version: 1,
  separator: "-",
  parts: [
    { position: 1, kind: "MODEL", charset: "N", lengthMin: 4, lengthMax: 4, pad: "0" },
    { position: 2, kind: "COLOR", charset: "N", lengthMin: 2, lengthMax: 2, pad: "0" },
    { position: 3, kind: "SIZE", charset: "AN", lengthMin: 1, lengthMax: 3, pad: "" },
  ],
};

export const COLORS: readonly ValueRow[] = [
  { code: "01", name_ar: "أسود", name_en: "Black", hex: "#000000", active: true },
  { code: "02", name_ar: "أبيض", name_en: "White", hex: "#FFFFFF", active: true },
  { code: "03", name_ar: "بيج", name_en: "Beige", hex: "#E6D8B8", active: true },
  { code: "04", name_ar: "كحلي", name_en: "Navy", hex: "#1B2A4A", active: true },
  { code: "05", name_ar: "رمادي", name_en: "Grey", hex: "#6B7280", active: true },
  { code: "06", name_ar: "أخضر زيتي", name_en: "Olive", hex: "#4B5D3A", active: true },
  { code: "07", name_ar: "بني", name_en: "Brown", hex: "#5C4033", active: true },
  { code: "08", name_ar: "نبيتي", name_en: "Burgundy", hex: "#6E1F2B", active: true },
  { code: "09", name_ar: "أزرق فاتح", name_en: "Light Blue", hex: "#7AA7D6", active: true },
  { code: "10", name_ar: "وردي", name_en: "Pink", hex: "#D99FA7", active: true },
];

export const SIZES: readonly ValueRow[] = [
  { code: "S", name_ar: "صغير", name_en: "Small", active: true },
  { code: "M", name_ar: "متوسط", name_en: "Medium", active: true },
  { code: "L", name_ar: "كبير", name_en: "Large", active: true },
  { code: "XL", name_ar: "كبير جداً", name_en: "Extra Large", active: true },
  { code: "XXL", name_ar: "كبير جداً جداً", name_en: "Double Extra Large", active: true },
  { code: "36", name_ar: "٣٦", name_en: "36", active: true },
  { code: "38", name_ar: "٣٨", name_en: "38", active: true },
  { code: "40", name_ar: "٤٠", name_en: "40", active: true },
  { code: "42", name_ar: "٤٢", name_en: "42", active: true },
  { code: "44", name_ar: "٤٤", name_en: "44", active: true },
];

export const MODELS: readonly ValueRow[] = [
  { code: "0142", name_ar: "قميص أوكسفورد", name_en: "Oxford Shirt", active: true },
  { code: "0143", name_ar: "قميص كلاسيك", name_en: "Classic Shirt", active: true },
  { code: "0200", name_ar: "جاكيت شميز", name_en: "Shacket", active: true },
  { code: "0201", name_ar: "تيشيرت قطن", name_en: "Cotton Tee", active: true },
  { code: "0300", name_ar: "بنطلون شينو", name_en: "Chino Trouser", active: true },
  { code: "9999", name_ar: "منتج متوقف", name_en: "Retired Item", active: false },
];

export const SEASONS: readonly ValueRow[] = [
  { code: "WI26", name_ar: "شتاء ٢٠٢٦", name_en: "Winter 2026", active: true },
  { code: "SU26", name_ar: "صيف ٢٠٢٦", name_en: "Summer 2026", active: true },
];

export const CATEGORIES: readonly ValueRow[] = [
  { code: "SH", name_ar: "قمصان", name_en: "Shirts", active: true },
  { code: "TR", name_ar: "بناطيل", name_en: "Trousers", active: true },
];

function table(partPosition: number, rows: readonly ValueRow[]): ValueTable {
  return {
    partPosition,
    values: new Map(rows.map((row) => [row.code, row])),
  };
}

export const TABLE_MODELS = table(1, MODELS);
export const TABLE_COLORS = table(2, COLORS);
export const TABLE_SIZES = table(3, SIZES);
export const TABLE_SEASONS = table(4, SEASONS);
export const TABLE_CATEGORIES = table(5, CATEGORIES);

export const SPEC_TABLES: readonly ValueTable[] = [TABLE_MODELS, TABLE_COLORS, TABLE_SIZES];

/** A template with a season part appended — used by the structural tests. */
export const TEMPLATE_WITH_SEASON: TemplateSpec = {
  version: 2,
  separator: "-",
  parts: [
    ...SPEC_EXAMPLE_TEMPLATE.parts,
    { position: 4, kind: "SEASON", charset: "AN", lengthMin: 4, lengthMax: 4, pad: "" },
  ],
};

export const SEASON_TABLES: readonly ValueTable[] = [
  TABLE_MODELS,
  TABLE_COLORS,
  TABLE_SIZES,
  TABLE_SEASONS,
];

/** A template with a *variable-length* model part, for conflict tests. */
export const TEMPLATE_VARIABLE_MODEL: TemplateSpec = {
  version: 1,
  separator: "-",
  parts: [
    { position: 1, kind: "MODEL", charset: "N", lengthMin: 2, lengthMax: 4, pad: "0" },
    { position: 2, kind: "COLOR", charset: "N", lengthMin: 2, lengthMax: 2, pad: "0" },
    { position: 3, kind: "SIZE", charset: "AN", lengthMin: 1, lengthMax: 3, pad: "" },
  ],
};

/** Model values that make the variable-length part ambiguous. */
export const VARIABLE_MODELS: readonly ValueRow[] = [
  { code: "01", name_ar: "قصير", name_en: "Short", active: true },
  { code: "0142", name_ar: "طويل", name_en: "Long", active: true },
];

export const TABLE_VARIABLE_MODELS = table(1, VARIABLE_MODELS);
export const VARIABLE_TABLES: readonly ValueTable[] = [
  TABLE_VARIABLE_MODELS,
  TABLE_COLORS,
  TABLE_SIZES,
];

/** Helper: build a spec from a literal so tests read cleanly. */
export function part(overrides: Partial<PartSpec> = {}): PartSpec {
  return {
    position: 1,
    kind: "MODEL",
    charset: "N",
    lengthMin: 4,
    lengthMax: 4,
    pad: "0",
    ...overrides,
  };
}
