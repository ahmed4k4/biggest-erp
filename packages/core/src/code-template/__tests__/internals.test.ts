import { describe, expect, it } from "vitest";
import {
  isValidForCharset,
  canonicalise,
  padValue,
  orderedParts,
  separatorBefore,
  buildCode,
  parseCode,
  previewTemplate,
  ensureStructuralChangeAllowed,
  mulberry32,
  randomInt,
  pick,
  shuffle,
  randomString,
} from "../index";
import {
  SEASON_TABLES,
  SPEC_EXAMPLE_TEMPLATE,
  SPEC_TABLES,
  TEMPLATE_WITH_SEASON,
  TEMPLATE_VARIABLE_MODEL,
  VARIABLE_TABLES,
  part,
} from "./fixtures";

/* ══════════════════════════════════════════════════════════════════════════
 * charset.ts — every branch
 * ══════════════════════════════════════════════════════════════════════════ */
describe("isValidForCharset", () => {
  it("N accepts only digits", () => {
    expect(isValidForCharset("0142", "N")).toBe(true);
    expect(isValidForCharset("١٢٣", "N")).toBe(false); // Arabic-Indic digits: rejected
    expect(isValidForCharset("A1", "N")).toBe(false);
  });

  it("A accepts only letters, including Arabic", () => {
    expect(isValidForCharset("WI", "A")).toBe(true);
    expect(isValidForCharset("شتاء", "A")).toBe(true);
    expect(isValidForCharset("W1", "A")).toBe(false);
  });

  it("AN accepts digits and letters mixed", () => {
    expect(isValidForCharset("XL", "AN")).toBe(true);
    expect(isValidForCharset("36", "AN")).toBe(true);
    expect(isValidForCharset("W26", "AN")).toBe(true);
    expect(isValidForCharset("-", "AN")).toBe(false);
  });

  it("rejects empty strings for every charset", () => {
    for (const charset of ["A", "N", "AN"] as const) {
      expect(isValidForCharset("", charset)).toBe(false);
    }
  });
});

describe("canonicalise", () => {
  it("upper-cases for AN and N, preserves case for A", () => {
    expect(canonicalise("m", "AN")).toBe("M");
    expect(canonicalise("a1b2", "N")).toBe("A1B2");
    expect(canonicalise("Wi26", "A")).toBe("Wi26");
  });
});

describe("padValue", () => {
  it("pads to lengthMin with the declared character", () => {
    expect(padValue("5", part({ pad: "0", lengthMin: 4 }))).toBe("0005");
    expect(padValue("5", part({ pad: " ", lengthMin: 3 }))).toBe("  5");
  });

  it("leaves the value alone when padding is disabled", () => {
    expect(padValue("5", part({ pad: "", lengthMin: 4 }))).toBe("5");
  });

  it("leaves an already-long-enough value alone", () => {
    expect(padValue("0142", part({ pad: "0", lengthMin: 4 }))).toBe("0142");
  });
});

describe("orderedParts / separatorBefore", () => {
  it("sorts parts by position regardless of declaration order", () => {
    const scrambled = [part({ position: 3 }), part({ position: 1 }), part({ position: 2 })];
    expect(
      orderedParts({ version: 1, separator: "-", parts: scrambled }).map((p) => p.position),
    ).toEqual([1, 2, 3]);
  });

  it("the first part has no separator", () => {
    const parts = orderedParts(SPEC_EXAMPLE_TEMPLATE);
    expect(separatorBefore(SPEC_EXAMPLE_TEMPLATE, parts[0]!, 0)).toBe("");
  });

  it("uses the part override when present", () => {
    const spec = {
      version: 1,
      separator: "-",
      parts: [part({ position: 1 }), part({ position: 2, separatorBefore: "_" })],
    };
    expect(separatorBefore(spec, spec.parts[1]!, 1)).toBe("_");
    expect(separatorBefore(spec, spec.parts[1]!, 0)).toBe("");
  });

  it("falls back to the template separator", () => {
    const spec = {
      version: 1,
      separator: "/",
      parts: [part({ position: 1 }), part({ position: 2 })],
    };
    expect(separatorBefore(spec, spec.parts[1]!, 1)).toBe("/");
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * build.ts — remaining error paths
 * ══════════════════════════════════════════════════════════════════════════ */
describe("buildCode — error paths", () => {
  it("MISSING_TABLE when no table is supplied for a part", () => {
    const result = buildCode(SPEC_EXAMPLE_TEMPLATE, [SPEC_TABLES[0]!], {
      model: "0142",
      color: "01",
      size: "M",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("MISSING_TABLE");
  });

  it("UNKNOWN_VALUE when a required field is empty", () => {
    const result = buildCode(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES, {
      model: "",
      color: "01",
      size: "M",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("UNKNOWN_VALUE");
  });

  it("UNKNOWN_VALUE when no extra value is supplied for SEASON", () => {
    const result = buildCode(TEMPLATE_WITH_SEASON, SEASON_TABLES, {
      model: "0142",
      color: "01",
      size: "M",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("UNKNOWN_VALUE");
    expect(result.error.partPosition).toBe(4);
  });

  it("BAD_CHARSET when a stored value does not satisfy its part", () => {
    // A value table that violates its own declaration.
    const tables = [
      SPEC_TABLES[0]!,
      {
        partPosition: 2,
        values: new Map([["A1", { code: "A1", name_ar: "خ", name_en: "Bad", active: true }]]),
      },
      SPEC_TABLES[2]!,
    ];
    const result = buildCode(SPEC_EXAMPLE_TEMPLATE, tables, {
      model: "0142",
      color: "A1",
      size: "M",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("BAD_CHARSET");
  });

  it("TOO_LONG when a value exceeds lengthMax", () => {
    const tables = [
      SPEC_TABLES[0]!,
      {
        partPosition: 2,
        values: new Map([
          ["010203", { code: "010203", name_ar: "ط", name_en: "Long", active: true }],
        ]),
      },
      SPEC_TABLES[2]!,
    ];
    const result = buildCode(SPEC_EXAMPLE_TEMPLATE, tables, {
      model: "0142",
      color: "010203",
      size: "M",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("TOO_LONG");
  });

  it("pads a short model value to the declared width", () => {
    const tables = [
      {
        partPosition: 1,
        values: new Map([["42", { code: "42", name_ar: "ص", name_en: "Short", active: true }]]),
      },
      SPEC_TABLES[1]!,
      SPEC_TABLES[2]!,
    ];
    const result = buildCode(SPEC_EXAMPLE_TEMPLATE, tables, {
      model: "42",
      color: "01",
      size: "M",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.code).toBe("0042-01-M");
  });

  it("builds a SEASON and a CATEGORY part from `extra`", () => {
    const spec = {
      version: 1,
      separator: "-",
      parts: [
        ...SPEC_EXAMPLE_TEMPLATE.parts,
        part({ position: 4, kind: "CATEGORY", charset: "A", lengthMin: 2, lengthMax: 2, pad: "" }),
      ],
    };
    const tables = [
      ...SPEC_TABLES,
      {
        partPosition: 4,
        values: new Map([
          ["SH", { code: "SH", name_ar: "قمصان", name_en: "Shirts", active: true }],
        ]),
      },
    ];
    const result = buildCode(spec, tables, {
      model: "0142",
      color: "01",
      size: "M",
      extra: { CATEGORY: "SH" },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.code).toBe("0142-01-M-SH");
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * parse.ts — remaining error paths
 * ══════════════════════════════════════════════════════════════════════════ */
describe("parseCode — structural errors", () => {
  it("EMPTY on an empty string", () => {
    const r = parseCode(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES, "");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason.code).toBe("EMPTY");
  });

  it("TOO_SHORT when below the template minimum", () => {
    const r = parseCode(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES, "01");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason.code).toBe("TOO_SHORT");
  });

  it("TOO_LONG when above the template maximum", () => {
    const r = parseCode(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES, "0142-05-M-EXTRA-STUFF");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason.code).toBe("TOO_LONG");
  });

  it("BAD_SEPARATOR when the wrong separator is used", () => {
    const r = parseCode(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES, "0142_05_M");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason.code).toBe("BAD_SEPARATOR");
  });

  it("BAD_CHARSET when a segment contains the wrong character class", () => {
    const spec = {
      version: 1,
      separator: "",
      parts: [part({ position: 1, charset: "N", lengthMin: 4, lengthMax: 4 })],
    };
    const tables = [
      {
        partPosition: 1,
        values: new Map([["0142", { code: "0142", name_ar: "أ", name_en: "A", active: true }]]),
      },
    ];
    const r = parseCode(spec, tables, "ABCD");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason.code).toBe("BAD_CHARSET");
  });

  it("MISSING_TABLE when the caller forgets a table", () => {
    const r = parseCode(SPEC_EXAMPLE_TEMPLATE, [], "0142-05-M");
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason.code).toBe("MISSING_TABLE");
  });

  it("resolves a variable-length part to the shortest valid interpretation", () => {
    const r = parseCode(TEMPLATE_VARIABLE_MODEL, VARIABLE_TABLES, "0142-01-M");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect((r.parts.model as { code: string }).code).toBe("0142");
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * preview.ts
 * ══════════════════════════════════════════════════════════════════════════ */
describe("previewTemplate — remaining paths", () => {
  it("ignores a variable part with no table", () => {
    const result = previewTemplate(TEMPLATE_VARIABLE_MODEL, [SPEC_TABLES[1]!, SPEC_TABLES[2]!]);
    expect(result.conflicts).toHaveLength(0);
    expect(result.space).toBe(0n);
  });

  it("does not report a conflict when the variable values are not prefixes", () => {
    const tables = [
      {
        partPosition: 1,
        values: new Map([
          ["AB", { code: "AB", name_ar: "أ", name_en: "A", active: true }],
          ["CDEF", { code: "CDEF", name_ar: "ب", name_en: "B", active: true }],
        ]),
      },
      SPEC_TABLES[1]!,
      SPEC_TABLES[2]!,
    ];
    const result = previewTemplate(TEMPLATE_VARIABLE_MODEL, tables);
    expect(result.conflicts).toHaveLength(0);
  });

  it("samples up to three distinct codes", () => {
    const result = previewTemplate(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES);
    expect(result.samples.length).toBeGreaterThanOrEqual(1);
    expect(result.samples.length).toBeLessThanOrEqual(3);
    expect(new Set(result.samples).size).toBe(result.samples.length);
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * structural.ts — remaining paths
 * ══════════════════════════════════════════════════════════════════════════ */
describe("ensureStructuralChangeAllowed — remaining paths", () => {
  it("flags a separator change", () => {
    const next = { ...SPEC_EXAMPLE_TEMPLATE, version: 2, separator: "_" };
    const r = ensureStructuralChangeAllowed(SPEC_EXAMPLE_TEMPLATE, next, true);
    expect(r.requiresGrant).toBe(true);
    expect(r.reasons.some((x) => x.includes("separator"))).toBe(true);
  });

  it("flags a charset change", () => {
    const next = {
      ...SPEC_EXAMPLE_TEMPLATE,
      version: 2,
      parts: SPEC_EXAMPLE_TEMPLATE.parts.map((p) =>
        p.position === 3 ? { ...p, charset: "A" as const } : p,
      ),
    };
    const r = ensureStructuralChangeAllowed(SPEC_EXAMPLE_TEMPLATE, next, true);
    expect(r.requiresGrant).toBe(true);
    expect(r.reasons.some((x) => x.includes("charset"))).toBe(true);
  });

  it("flags a padding change", () => {
    const next = {
      ...SPEC_EXAMPLE_TEMPLATE,
      version: 2,
      parts: SPEC_EXAMPLE_TEMPLATE.parts.map((p) =>
        p.position === 1 ? { ...p, pad: " " as const } : p,
      ),
    };
    const r = ensureStructuralChangeAllowed(SPEC_EXAMPLE_TEMPLATE, next, true);
    expect(r.requiresGrant).toBe(true);
    expect(r.reasons.some((x) => x.includes("padding"))).toBe(true);
  });

  it("flags a separatorBefore change", () => {
    const next = {
      ...SPEC_EXAMPLE_TEMPLATE,
      version: 2,
      parts: SPEC_EXAMPLE_TEMPLATE.parts.map((p) =>
        p.position === 2 ? { ...p, separatorBefore: "_" } : p,
      ),
    };
    const r = ensureStructuralChangeAllowed(SPEC_EXAMPLE_TEMPLATE, next, true);
    expect(r.requiresGrant).toBe(true);
    expect(r.reasons.some((x) => x.includes("separatorBefore"))).toBe(true);
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * rng.ts — determinism
 * ══════════════════════════════════════════════════════════════════════════ */
describe("rng", () => {
  it("is deterministic for the same seed", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 50; i += 1) expect(a()).toBe(b());
  });

  it("produces different sequences for different seeds", () => {
    const a = mulberry32(1);
    const b = mulberry32(2);
    expect(a()).not.toBe(b());
  });

  it("randomInt stays within bounds, inclusive", () => {
    const rng = mulberry32(7);
    for (let i = 0; i < 200; i += 1) {
      const value = randomInt(rng, 3, 9);
      expect(value).toBeGreaterThanOrEqual(3);
      expect(value).toBeLessThanOrEqual(9);
    }
  });

  it("pick returns undefined for an empty list", () => {
    const rng = mulberry32(9);
    expect(pick(rng, [])).toBeUndefined();
    expect(pick(rng, ["a"])).toBe("a");
  });

  it("shuffle is deterministic and preserves membership", () => {
    const input = [1, 2, 3, 4, 5];
    const one = shuffle(mulberry32(11), [...input]);
    const two = shuffle(mulberry32(11), [...input]);
    expect(one).toEqual(two);
    expect([...one].sort()).toEqual(input);
  });

  it("randomString emits only characters from the alphabet", () => {
    const rng = mulberry32(13);
    const value = randomString(rng, 40, "AB");
    expect(value).toHaveLength(40);
    expect(/^[AB]+$/.test(value)).toBe(true);
  });
});
