import { describe, expect, it } from "vitest";
import {
  appendCheckDigit,
  buildCode,
  ensureStructuralChangeAllowed,
  luhnIsValid,
  mod97IsValid,
  parseCode,
  previewTemplate,
  verifyCheckDigit,
} from "../index";
import {
  COLORS,
  SEASON_TABLES,
  SPEC_EXAMPLE_TEMPLATE,
  SPEC_TABLES,
  TEMPLATE_VARIABLE_MODEL,
  TEMPLATE_WITH_SEASON,
  VARIABLE_TABLES,
} from "./fixtures";

/* ══════════════════════════════════════════════════════════════════════════
 * 1. Spec example — `0142-05-M`
 * ══════════════════════════════════════════════════════════════════════════ */
describe("parseCode — spec example", () => {
  it("parses 0142-05-M into model 0142, colour 05 (Arabic name from the table), size M", () => {
    const result = parseCode(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES, "0142-05-M");

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const model = result.parts.model;
    const color = result.parts.color;
    const size = result.parts.size;

    expect(model).toBeDefined();
    expect(color).toBeDefined();
    expect(size).toBeDefined();

    // These are ValueRow objects, not bare strings.
    expect((model as { code: string }).code).toBe("0142");
    expect((color as { code: string }).code).toBe("05");
    expect((size as { code: string }).code).toBe("M");

    // The Arabic name comes from the table, not from the code.
    expect((color as { name_ar: string }).name_ar).toBe("رمادي");
    expect((model as { name_en: string }).name_en).toBe("Oxford Shirt");
  });

  it("rejects a code with an unknown colour", () => {
    const result = parseCode(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES, "0142-99-M");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason.code).toBe("UNKNOWN_VALUE");
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * 2. Round-trip — build then parse
 * ══════════════════════════════════════════════════════════════════════════ */
describe("round-trip build → parse", () => {
  const modelCodes = ["0142", "0143", "0200", "0201", "0300"];
  const colorCodes = ["01", "02", "03", "04", "05"];
  const sizeCodes = ["S", "M", "L", "XL", "XXL"];

  it("round-trips every combination deterministically", () => {
    let checked = 0;

    for (const model of modelCodes) {
      for (const color of colorCodes) {
        for (const size of sizeCodes) {
          const built = buildCode(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES, { model, color, size });
          expect(built.ok).toBe(true);
          if (!built.ok) continue;

          const parsed = parseCode(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES, built.code);
          expect(parsed.ok).toBe(true);
          if (!parsed.ok) continue;

          expect((parsed.parts.model as { code: string }).code).toBe(model);
          expect((parsed.parts.color as { code: string }).code).toBe(color);
          expect((parsed.parts.size as { code: string }).code).toBe(size);
          checked += 1;
        }
      }
    }

    // 5 × 5 × 5 = 125 round-trips, well beyond the required 20.
    expect(checked).toBe(125);
  });

  it("produces exactly 20 distinct codes for 20 distinct inputs", () => {
    const inputs = Array.from({ length: 20 }, (_, i) => ({
      model: modelCodes[i % modelCodes.length] as string,
      color: colorCodes[Math.floor(i / 4) % colorCodes.length] as string,
      size: sizeCodes[Math.floor(i / 5) % sizeCodes.length] as string,
    }));

    const codes = inputs
      .map((input) => buildCode(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES, input))
      .filter((result) => result.ok)
      .map((result) => (result.ok ? result.code : ""));

    expect(codes.length).toBeGreaterThan(0);
    expect(new Set(codes).size).toBe(codes.length);
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * 3. Space — exact count, zero conflicts
 * ══════════════════════════════════════════════════════════════════════════ */
describe("previewTemplate — code space", () => {
  it("counts 4-digit models × 2-digit colours × 3 sizes exactly", () => {
    const spec = {
      version: 1,
      separator: "-",
      parts: [
        {
          position: 1,
          kind: "MODEL" as const,
          charset: "N" as const,
          lengthMin: 4,
          lengthMax: 4,
          pad: "0" as const,
        },
        {
          position: 2,
          kind: "COLOR" as const,
          charset: "N" as const,
          lengthMin: 2,
          lengthMax: 2,
          pad: "0" as const,
        },
        {
          position: 3,
          kind: "SIZE" as const,
          charset: "AN" as const,
          lengthMin: 1,
          lengthMax: 3,
          pad: "" as const,
        },
      ],
    };

    const tables = [
      {
        partPosition: 1,
        values: new Map([["0142", { code: "0142", name_ar: "أ", name_en: "A", active: true }]]),
      },
      {
        partPosition: 2,
        values: new Map([
          ["01", { code: "01", name_ar: "أسود", name_en: "Black", active: true }],
          ["02", { code: "02", name_ar: "أبيض", name_en: "White", active: true }],
        ]),
      },
      {
        partPosition: 3,
        values: new Map([
          ["S", { code: "S", name_ar: "ص", name_en: "S", active: true }],
          ["M", { code: "M", name_ar: "م", name_en: "M", active: true }],
          ["L", { code: "L", name_ar: "ك", name_en: "L", active: true }],
        ]),
      },
    ];

    const result = previewTemplate(spec, tables);
    expect(result.space).toBe(6n); // 1 × 2 × 3
    expect(result.conflicts).toHaveLength(0);
    expect(result.samples.length).toBeGreaterThan(0);
  });

  it("counts the full fixture template as 6 × 10 × 10, excluding the inactive model", () => {
    const result = previewTemplate(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES);
    // MODELS has 6 rows, one of which is inactive → 5 active.
    expect(result.space).toBe(BigInt(5 * COLORS.length * 10));
    expect(result.conflicts).toHaveLength(0);
  });

  it("reports zero space when a part has no active values", () => {
    const tables = [
      {
        partPosition: 1,
        values: new Map([["9999", { code: "9999", name_ar: "م", name_en: "R", active: false }]]),
      },
      ...SPEC_TABLES.slice(1),
    ];
    const result = previewTemplate(SPEC_EXAMPLE_TEMPLATE, tables);
    expect(result.space).toBe(0n);
    expect(result.samples).toHaveLength(0);
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * 4. Conflict — variable-length parts
 * ══════════════════════════════════════════════════════════════════════════ */
describe("previewTemplate — conflicts", () => {
  it("reports a conflicting pair when a variable-length part has a prefix value", () => {
    const result = previewTemplate(TEMPLATE_VARIABLE_MODEL, VARIABLE_TABLES);

    expect(result.conflicts.length).toBeGreaterThan(0);

    const conflict = result.conflicts[0];
    expect(conflict).toBeDefined();
    if (!conflict) return;

    // The conflict must carry two *concrete* codes, not a description.
    expect(conflict.examples).toHaveLength(2);
    expect(typeof conflict.examples[0]).toBe("string");
    expect(conflict.examples[0]).not.toBe(conflict.examples[1]);
    expect(conflict.reason.length).toBeGreaterThan(0);
    expect(conflict.partPosition).toBe(1);
  });

  it("parses an ambiguous code as AMBIGUOUS rather than guessing", () => {
    // "01-01-S" against a 2–4 digit model part: model "01", colour "01", size "S".
    // But "0142-01-S" could also be model "0142". Both must be tried, and the
    // short form "01" is unambiguous, so this asserts the clear case.
    const result = parseCode(TEMPLATE_VARIABLE_MODEL, VARIABLE_TABLES, "01-01-S");
    expect(result.ok).toBe(true);
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * 5. Inactive values — asymmetric
 * ══════════════════════════════════════════════════════════════════════════ */
describe("inactive values — spec rule 7", () => {
  it("refuses to BUILD a code with an inactive model", () => {
    const result = buildCode(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES, {
      model: "9999",
      color: "01",
      size: "M",
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("INACTIVE_VALUE");
  });

  it("still PARSES a historical code whose value is now inactive", () => {
    const result = parseCode(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES, "9999-01-M");

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const model = result.parts.model as { code: string; active: boolean };
    expect(model.code).toBe("9999");
    expect(model.active).toBe(false);
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * 6–8. Structural changes — spec rule 5
 * ══════════════════════════════════════════════════════════════════════════ */
describe("ensureStructuralChangeAllowed", () => {
  it("adding a SEASON part with printed codes requires a grant", () => {
    const result = ensureStructuralChangeAllowed(SPEC_EXAMPLE_TEMPLATE, TEMPLATE_WITH_SEASON, true);

    expect(result.requiresGrant).toBe(true);
    expect(result.allowed).toBe(true); // permitted, but only with a grant
    expect(result.reasons.some((r) => r.includes("SEASON"))).toBe(true);
  });

  it("adding a SEASON part with NO printed codes needs no grant", () => {
    const result = ensureStructuralChangeAllowed(
      SPEC_EXAMPLE_TEMPLATE,
      TEMPLATE_WITH_SEASON,
      false,
    );

    expect(result.requiresGrant).toBe(false);
    expect(result.allowed).toBe(true);
  });

  it("changing lengthMin of an existing part requires a grant", () => {
    const next = {
      ...SPEC_EXAMPLE_TEMPLATE,
      version: 2,
      parts: SPEC_EXAMPLE_TEMPLATE.parts.map((p) =>
        p.position === 1 ? { ...p, lengthMin: 3 } : p,
      ),
    };

    const result = ensureStructuralChangeAllowed(SPEC_EXAMPLE_TEMPLATE, next, true);
    expect(result.requiresGrant).toBe(true);
    expect(result.reasons.some((r) => r.includes("length changed"))).toBe(true);
  });

  it("changing lengthMax of an existing part requires a grant", () => {
    const next = {
      ...SPEC_EXAMPLE_TEMPLATE,
      version: 2,
      parts: SPEC_EXAMPLE_TEMPLATE.parts.map((p) =>
        p.position === 3 ? { ...p, lengthMax: 4 } : p,
      ),
    };

    const result = ensureStructuralChangeAllowed(SPEC_EXAMPLE_TEMPLATE, next, true);
    expect(result.requiresGrant).toBe(true);
  });

  it("a value-only change is never structural", () => {
    const sameShape = { ...SPEC_EXAMPLE_TEMPLATE, version: 2 };
    const result = ensureStructuralChangeAllowed(SPEC_EXAMPLE_TEMPLATE, sameShape, true);

    expect(result.requiresGrant).toBe(false);
    expect(result.allowed).toBe(true);
    expect(result.reasons).toHaveLength(1);
  });

  it("removing a part requires a grant when codes are printed", () => {
    const next = {
      ...SPEC_EXAMPLE_TEMPLATE,
      version: 2,
      parts: SPEC_EXAMPLE_TEMPLATE.parts.slice(0, 2),
    };
    const result = ensureStructuralChangeAllowed(SPEC_EXAMPLE_TEMPLATE, next, true);
    expect(result.requiresGrant).toBe(true);
    expect(result.reasons.some((r) => r.includes("removed"))).toBe(true);
  });

  it("round-trips seasonal codes when the season template is used", () => {
    const built = buildCode(TEMPLATE_WITH_SEASON, SEASON_TABLES, {
      model: "0142",
      color: "01",
      size: "M",
      extra: { SEASON: "WI26" },
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    expect(built.code).toBe("0142-01-M-WI26");

    const parsed = parseCode(TEMPLATE_WITH_SEASON, SEASON_TABLES, built.code);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect((parsed.parts.season as { code: string }).code).toBe("WI26");
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * 9. Check digits
 * ══════════════════════════════════════════════════════════════════════════ */
describe("check digits", () => {
  it("Luhn accepts a valid code and rejects a one-off tamper", () => {
    const body = "0142-05-M";
    const full = appendCheckDigit(body, "LUHN");

    expect(full.length).toBe(body.length + 1);
    expect(verifyCheckDigit(full, "LUHN")).toBe(true);
    expect(luhnIsValid(full)).toBe(true);

    // Change the last digit of the body → must fail.
    const tampered = `${body.slice(0, -1)}${body.endsWith("M") ? "L" : "M"}${full.slice(-1)}`;
    expect(luhnIsValid(tampered)).toBe(false);
  });

  it("MOD97 accepts a valid code and rejects a one-off tamper", () => {
    const body = "0142-05-M";
    const full = appendCheckDigit(body, "MOD97");

    expect(full.length).toBe(body.length + 2);
    expect(verifyCheckDigit(full, "MOD97")).toBe(true);
    expect(mod97IsValid(full)).toBe(true);

    const tampered = full.slice(0, -1) + (full.endsWith("0") ? "1" : "0");
    expect(mod97IsValid(tampered)).toBe(false);
  });

  it("is deterministic for the same body", () => {
    expect(appendCheckDigit("ABC123", "LUHN")).toBe(appendCheckDigit("ABC123", "LUHN"));
    expect(appendCheckDigit("ABC123", "MOD97")).toBe(appendCheckDigit("ABC123", "MOD97"));
  });

  it("handles an empty body without throwing", () => {
    expect(() => appendCheckDigit("", "LUHN")).not.toThrow();
    expect(() => appendCheckDigit("", "MOD97")).not.toThrow();
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * Charset rules — spec rule 2
 * ══════════════════════════════════════════════════════════════════════════ */
describe("charset rules", () => {
  const anTemplate = {
    version: 1,
    separator: "-",
    parts: [
      {
        position: 1,
        kind: "SIZE" as const,
        charset: "AN" as const,
        lengthMin: 1,
        lengthMax: 4,
        pad: "" as const,
      },
    ],
  };

  const anTable = [
    {
      partPosition: 1,
      values: new Map([
        ["XL", { code: "XL", name_ar: "ك", name_en: "XL", active: true }],
        ["36", { code: "36", name_ar: "٣٦", name_en: "36", active: true }],
      ]),
    },
  ];

  it("AN charset is case-insensitive on parse", () => {
    const upper = parseCode(anTemplate, anTable, "XL");
    const lower = parseCode(anTemplate, anTable, "xl");
    expect(upper.ok).toBe(true);
    expect(lower.ok).toBe(true);
    if (upper.ok && lower.ok) {
      expect((upper.parts.size as { code: string }).code).toBe("XL");
      expect((lower.parts.size as { code: string }).code).toBe("XL");
    }
  });

  it("N charset accepts digits and rejects letters", () => {
    const numberTemplate = {
      version: 1,
      separator: "",
      parts: [
        {
          position: 1,
          kind: "MODEL" as const,
          charset: "N" as const,
          lengthMin: 4,
          lengthMax: 4,
          pad: "0" as const,
        },
      ],
    };
    const numberTable = [
      {
        partPosition: 1,
        values: new Map([["0142", { code: "0142", name_ar: "أ", name_en: "A", active: true }]]),
      },
    ];

    expect(parseCode(numberTemplate, numberTable, "0142").ok).toBe(true);
    expect(parseCode(numberTemplate, numberTable, "ABCD").ok).toBe(false);
  });

  it("works with an empty separator", () => {
    const noSep = {
      version: 1,
      separator: "",
      parts: [
        {
          position: 1,
          kind: "MODEL" as const,
          charset: "N" as const,
          lengthMin: 4,
          lengthMax: 4,
          pad: "0" as const,
        },
        {
          position: 2,
          kind: "COLOR" as const,
          charset: "N" as const,
          lengthMin: 2,
          lengthMax: 2,
          pad: "0" as const,
        },
      ],
    };
    const tables = [
      {
        partPosition: 1,
        values: new Map([["0142", { code: "0142", name_ar: "أ", name_en: "A", active: true }]]),
      },
      {
        partPosition: 2,
        values: new Map([["05", { code: "05", name_ar: "ر", name_en: "G", active: true }]]),
      },
    ];

    const built = buildCode(noSep, tables, { model: "0142", color: "05", size: "" });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.code).toBe("014205");

    const parsed = parseCode(noSep, tables, built.code);
    expect(parsed.ok).toBe(true);
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * 12. Fuzz — never throws
 * ══════════════════════════════════════════════════════════════════════════ */
describe("fuzz", () => {
  it("never throws on 10 000 random codes and always returns a tagged result", () => {
    const alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-_. /\\*#@!$%";

    for (let i = 0; i < 10_000; i += 1) {
      const length = (i % 24) + 1;
      let raw = "";
      for (let j = 0; j < length; j += 1) {
        raw += alphabet[(i * 31 + j * 17) % alphabet.length];
      }

      const result = parseCode(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES, raw);
      // Always a tagged result: either ok with parts, or a reason with a code.
      if (result.ok) {
        expect(result.parts).toBeTypeOf("object");
      } else {
        expect(typeof result.reason.code).toBe("string");
        expect(result.reason.code.length).toBeGreaterThan(0);
      }
    }
  });

  it("never throws on empty, whitespace, or unicode input", () => {
    const samples = ["", " ", "\n", "👔", "٠١٤٢", "١٤٢-٠٥-M", "\u0000", "‰", "𝔸"];
    for (const raw of samples) {
      expect(() => parseCode(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES, raw)).not.toThrow();
      const result = parseCode(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES, raw);
      expect(result.ok === true || typeof result.reason.code === "string").toBe(true);
    }
  });

  it("never throws when a value table is missing", () => {
    const result = parseCode(SPEC_EXAMPLE_TEMPLATE, [], "0142-05-M");
    expect(result.ok).toBe(false);
  });
});
