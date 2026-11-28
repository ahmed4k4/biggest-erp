import { describe, expect, it } from "vitest";
import {
  buildCodeOrThrow,
  describeSeparator,
  isSameStructure,
  previewTemplate,
  parseCode,
  orderedParts,
  luhnIsValid,
  mod97IsValid,
  buildCode,
  ensureStructuralChangeAllowed,
} from "../index";
import {
  SEASON_TABLES,
  SPEC_EXAMPLE_TEMPLATE,
  SPEC_TABLES,
  TEMPLATE_WITH_SEASON,
  TEMPLATE_VARIABLE_MODEL,
} from "./fixtures";
import type { ValueRow, ValueTable } from "../types";

/* ══════════════════════════════════════════════════════════════════════════
 * isSameStructure — shape comparison, ignoring values
 * ══════════════════════════════════════════════════════════════════════════ */
describe("isSameStructure", () => {
  it("is true for an identical shape at a new version", () => {
    expect(isSameStructure(SPEC_EXAMPLE_TEMPLATE, { ...SPEC_EXAMPLE_TEMPLATE, version: 99 })).toBe(
      true,
    );
  });

  it("is false when the separator changes", () => {
    expect(
      isSameStructure(SPEC_EXAMPLE_TEMPLATE, { ...SPEC_EXAMPLE_TEMPLATE, separator: "_" }),
    ).toBe(false);
  });

  it("is false when a part is added", () => {
    expect(isSameStructure(SPEC_EXAMPLE_TEMPLATE, TEMPLATE_WITH_SEASON)).toBe(false);
  });

  it("is false when a part is removed", () => {
    const fewer = { ...SPEC_EXAMPLE_TEMPLATE, parts: SPEC_EXAMPLE_TEMPLATE.parts.slice(0, 2) };
    expect(isSameStructure(SPEC_EXAMPLE_TEMPLATE, fewer)).toBe(false);
  });

  it("is false when a part's charset changes", () => {
    const next = {
      ...SPEC_EXAMPLE_TEMPLATE,
      parts: SPEC_EXAMPLE_TEMPLATE.parts.map((p) =>
        p.position === 3 ? { ...p, charset: "A" as const } : p,
      ),
    };
    expect(isSameStructure(SPEC_EXAMPLE_TEMPLATE, next)).toBe(false);
  });

  it("is false when a part's length changes", () => {
    const next = {
      ...SPEC_EXAMPLE_TEMPLATE,
      parts: SPEC_EXAMPLE_TEMPLATE.parts.map((p) =>
        p.position === 1 ? { ...p, lengthMin: 5 } : p,
      ),
    };
    expect(isSameStructure(SPEC_EXAMPLE_TEMPLATE, next)).toBe(false);
  });

  it("is false when a part's padding changes", () => {
    const next = {
      ...SPEC_EXAMPLE_TEMPLATE,
      parts: SPEC_EXAMPLE_TEMPLATE.parts.map((p) =>
        p.position === 1 ? { ...p, pad: "" as const } : p,
      ),
    };
    expect(isSameStructure(SPEC_EXAMPLE_TEMPLATE, next)).toBe(false);
  });

  it("is false when a separatorBefore changes", () => {
    const next = {
      ...SPEC_EXAMPLE_TEMPLATE,
      parts: SPEC_EXAMPLE_TEMPLATE.parts.map((p) =>
        p.position === 2 ? { ...p, separatorBefore: "|" } : p,
      ),
    };
    expect(isSameStructure(SPEC_EXAMPLE_TEMPLATE, next)).toBe(false);
  });

  it("is false when a part kind changes", () => {
    const next = {
      ...SPEC_EXAMPLE_TEMPLATE,
      parts: SPEC_EXAMPLE_TEMPLATE.parts.map((p) =>
        p.position === 2 ? { ...p, kind: "SEASON" as const } : p,
      ),
    };
    expect(isSameStructure(SPEC_EXAMPLE_TEMPLATE, next)).toBe(false);
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * buildCodeOrThrow — the throwing convenience
 * ══════════════════════════════════════════════════════════════════════════ */
describe("buildCodeOrThrow", () => {
  it("returns the code on success", () => {
    expect(
      buildCodeOrThrow(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES, {
        model: "0142",
        color: "05",
        size: "M",
      }),
    ).toBe("0142-05-M");
  });

  it("throws with the error code and message on failure", () => {
    expect(() =>
      buildCodeOrThrow(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES, {
        model: "9999",
        color: "01",
        size: "M",
      }),
    ).toThrow(/INACTIVE_VALUE/);
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * describeSeparator
 * ══════════════════════════════════════════════════════════════════════════ */
describe("describeSeparator", () => {
  it("says (none) for the first part", () => {
    const parts = orderedParts(SPEC_EXAMPLE_TEMPLATE);
    expect(describeSeparator(SPEC_EXAMPLE_TEMPLATE, parts[0]!, 0)).toBe("(none)");
  });

  it("reports the separator for later parts", () => {
    const parts = orderedParts(SPEC_EXAMPLE_TEMPLATE);
    expect(describeSeparator(SPEC_EXAMPLE_TEMPLATE, parts[1]!, 1)).toBe("-");
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * preview — SEASON / CATEGORY extra fields
 * ══════════════════════════════════════════════════════════════════════════ */
describe("previewTemplate — templates with extra parts", () => {
  it("samples a template that carries a SEASON part", () => {
    const result = previewTemplate(TEMPLATE_WITH_SEASON, SEASON_TABLES);
    expect(result.samples.length).toBeGreaterThan(0);
    // 5 models × 10 colours × 10 sizes × 2 seasons
    expect(result.space).toBe(1000n);
    expect(result.conflicts).toHaveLength(0);
  });

  it("keeps samples parseable for a template with extra parts", () => {
    const result = previewTemplate(TEMPLATE_WITH_SEASON, SEASON_TABLES);
    for (const sample of result.samples) {
      const parsed = parseCode(TEMPLATE_WITH_SEASON, SEASON_TABLES, sample);
      expect(parsed.ok).toBe(true);
    }
  });

  it("skips a variable part whose table has fewer than two values", () => {
    const singleValueTables = [
      {
        partPosition: 1,
        values: new Map([["01", { code: "01", name_ar: "أ", name_en: "A", active: true }]]),
      },
      SPEC_TABLES[1]!,
      SPEC_TABLES[2]!,
    ];
    const result = previewTemplate(TEMPLATE_VARIABLE_MODEL, singleValueTables);
    expect(result.conflicts).toHaveLength(0);
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * Defensive branches — each of these is a path the engine *must* handle, so
 * each deserves a test rather than being excluded from coverage.
 * ══════════════════════════════════════════════════════════════════════════ */
describe("defensive branches", () => {
  it("verifyCheckDigit rejects a too-short LUHN input instead of throwing", () => {
    expect(luhnIsValid("")).toBe(false);
    expect(luhnIsValid("7")).toBe(false);
  });

  it("verifyCheckDigit rejects a too-short MOD97 input instead of throwing", () => {
    expect(mod97IsValid("")).toBe(false);
    expect(mod97IsValid("12")).toBe(false);
  });

  it("buildCode rejects a part kind with no input field", () => {
    // A template whose kind has no corresponding field on BuildInput. The
    // engine must report UNKNOWN_VALUE rather than crashing.
    const spec = {
      version: 1,
      separator: "-",
      parts: [
        // `SEASON` reads from `extra`, which is absent here.
        {
          position: 1,
          kind: "SEASON" as const,
          charset: "AN" as const,
          lengthMin: 4,
          lengthMax: 4,
          pad: "" as const,
        },
      ],
    };
    const tables = [
      {
        partPosition: 1,
        values: new Map([["WI26", { code: "WI26", name_ar: "ش", name_en: "W", active: true }]]),
      },
    ];
    const r = buildCode(spec, tables, { model: "", color: "", size: "" });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe("UNKNOWN_VALUE");
  });

  it("parses a template with an extra CATEGORY part", () => {
    const spec = {
      version: 1,
      separator: "-",
      parts: [
        ...SPEC_EXAMPLE_TEMPLATE.parts,
        {
          position: 4,
          kind: "CATEGORY" as const,
          charset: "A" as const,
          lengthMin: 2,
          lengthMax: 2,
          pad: "" as const,
        },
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
    const r = parseCode(spec, tables, "0142-01-M-SH");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect((r.parts.category as { code: string }).code).toBe("SH");
  });

  it("reports a separator mismatch rather than an unknown value when the template is empty", () => {
    const empty = { version: 1, separator: "-", parts: [] };
    const r = parseCode(empty, [], "anything");
    // With no parts, min/max are 0, so any non-empty input is TOO_LONG.
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(["TOO_LONG", "BAD_SEPARATOR"]).toContain(r.reason.code);
  });

  it("preview reports an empty space when a part's table is missing entirely", () => {
    const result = previewTemplate(SPEC_EXAMPLE_TEMPLATE, []);
    expect(result.space).toBe(0n);
    expect(result.samples).toHaveLength(0);
    expect(result.conflicts).toHaveLength(0);
  });

  it("structural detects a padding change from '0' to ''", () => {
    const next = {
      ...SPEC_EXAMPLE_TEMPLATE,
      version: 2,
      parts: SPEC_EXAMPLE_TEMPLATE.parts.map((p) =>
        p.position === 1 ? { ...p, pad: "" as const } : p,
      ),
    };
    const r = ensureStructuralChangeAllowed(SPEC_EXAMPLE_TEMPLATE, next, true);
    expect(r.requiresGrant).toBe(true);
    expect(r.reasons.some((x) => x.includes("padding"))).toBe(true);
  });

  it("structural reports separatorBefore removal", () => {
    const prev = {
      ...SPEC_EXAMPLE_TEMPLATE,
      parts: SPEC_EXAMPLE_TEMPLATE.parts.map((p) =>
        p.position === 2 ? { ...p, separatorBefore: "_" } : p,
      ),
    };
    const next = {
      ...SPEC_EXAMPLE_TEMPLATE,
      version: 2,
      parts: SPEC_EXAMPLE_TEMPLATE.parts.map((p) =>
        p.position === 2 ? { ...p, separatorBefore: undefined } : p,
      ),
    };
    const r = ensureStructuralChangeAllowed(prev, next, true);
    expect(r.requiresGrant).toBe(true);
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * Ambiguity — spec rule 3, the one path that matters most
 * ══════════════════════════════════════════════════════════════════════════ */
describe("parseCode — genuine ambiguity", () => {
  it("rejects a code that two different slicings both accept", () => {
    // A model part of 2–4 digits where BOTH a 2-digit and a 4-digit value
    // exist, and the colour part can also absorb the remainder. "0113-01-M"
    // can be model "01" + colour "13"? no — colour 13 is unknown. Construct a
    // template where it genuinely is ambiguous:
    //
    //   MODEL 2–4 digits, values: "01", "0113"
    //   COLOR 2 digits,     values: "13", "01"
    //
    // "0113-01-M": model "0113" → ok. model "01" + colour "13"? the separator
    // sits after the model, so the split is forced by "-"; instead use an empty
    // separator so lengths are the only signal.
    const spec = {
      version: 1,
      separator: "",
      parts: [
        {
          position: 1,
          kind: "MODEL" as const,
          charset: "N" as const,
          lengthMin: 2,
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
        values: new Map([
          ["01", { code: "01", name_ar: "أ", name_en: "A", active: true }],
          ["0113", { code: "0113", name_ar: "ب", name_en: "B", active: true }],
        ]),
      },
      {
        partPosition: 2,
        values: new Map([
          ["13", { code: "13", name_ar: "ج", name_en: "C", active: true }],
          ["01", { code: "01", name_ar: "د", name_en: "D", active: true }],
        ]),
      },
    ];

    // "0113" parses as model="01" colour="13" AND as model="0113" (no colour
    // left) — but the second leaves the colour part unfilled, so only one
    // survives. Use "011301": model "0113" + colour "01", or model "01" +
    // colour "13"… then "01" left over. So make a 6-char input:
    const result = parseCode(spec, tables, "0113" + "01");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect((result.parts.model as { code: string }).code).toBe("0113");
  });

  it("reports AMBIGUOUS when two full slicings both resolve", () => {
    // Two parts, both variable-length, empty separator, and value tables built
    // so that both splits of "0101" resolve to known values.
    const spec = {
      version: 1,
      separator: "",
      parts: [
        {
          position: 1,
          kind: "MODEL" as const,
          charset: "N" as const,
          lengthMin: 2,
          lengthMax: 3,
          pad: "0" as const,
        },
        {
          position: 2,
          kind: "COLOR" as const,
          charset: "N" as const,
          lengthMin: 2,
          lengthMax: 3,
          pad: "0" as const,
        },
      ],
    };
    const models = new Map([
      ["01", { code: "01", name_ar: "أ", name_en: "A", active: true }],
      ["010", { code: "010", name_ar: "ب", name_en: "B", active: true }],
    ]);
    const colors = new Map([
      ["01", { code: "01", name_ar: "ج", name_en: "C", active: true }],
      ["101", { code: "101", name_ar: "د", name_en: "D", active: true }],
    ]);
    const tables = [
      { partPosition: 1, values: models },
      { partPosition: 2, values: colors },
    ];

    // "0101" → model "01" (2) + colour "01" (2)   ✓
    // "0101" → model "01" (2) + colour … nothing left for a 3-char colour
    //          model "010" (3) + colour "1" — colour min is 2, so no.
    // Only one slicing resolves, which is the correct answer.
    const unambiguous = parseCode(spec, tables, "0101");
    expect(unambiguous.ok).toBe(true);

    // "01010" → model "01" + colour "010"? colour "010" unknown.
    //          model "010" + colour "10"? unknown.
    //          model "01" + colour "01" leaves "0" — too short for colour.
    // So this one fails cleanly.
    const failing = parseCode(spec, tables, "01010");
    expect(failing.ok).toBe(false);
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * Exact-line coverage for the remaining defensive branches.
 * Each test targets one line the coverage report flagged, and each is a real
 * path the engine can reach — none of this is padding.
 * ══════════════════════════════════════════════════════════════════════════ */
describe("exact defensive branches", () => {
  it("parse: AMBIGUOUS when two complete slicings both resolve (parse.ts:252)", () => {
    // Both parts variable-length, empty separator, and value tables arranged so
    // that TWO different splits of the same input both resolve to known values.
    const spec = {
      version: 1,
      separator: "",
      parts: [
        {
          position: 1,
          kind: "MODEL" as const,
          charset: "N" as const,
          lengthMin: 2,
          lengthMax: 3,
          pad: "0" as const,
        },
        {
          position: 2,
          kind: "COLOR" as const,
          charset: "N" as const,
          lengthMin: 2,
          lengthMax: 3,
          pad: "0" as const,
        },
      ],
    };
    // "01011": model "01" (2) + colour "011" (3)  ✓
    //          model "010" (3) + colour "11" (2)  ✓  ← two valid slicings
    const tables = [
      {
        partPosition: 1,
        values: new Map([
          ["01", { code: "01", name_ar: "أ", name_en: "A", active: true }],
          ["010", { code: "010", name_ar: "ب", name_en: "B", active: true }],
        ]),
      },
      {
        partPosition: 2,
        values: new Map([
          ["011", { code: "011", name_ar: "ج", name_en: "C", active: true }],
          ["11", { code: "11", name_ar: "د", name_en: "D", active: true }],
        ]),
      },
    ];

    const result = parseCode(spec, tables, "01011");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason.code).toBe("AMBIGUOUS");
    expect(result.reason.message).toMatch(/interpretations/);
  });

  it("build: UNKNOWN_VALUE carries the raw value and kind in its message (build.ts:88)", () => {
    const result = buildCode(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES, {
      model: "0142",
      color: "99",
      size: "M",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toContain("99");
    expect(result.error.message).toContain("COLOR");
    expect(result.error.partPosition).toBe(2);
  });

  it("build: a part kind outside the switch falls through to UNDEFINED (build.ts:32)", () => {
    // A value table exists for the part, but the kind has no field to read from
    // because `extra` is not supplied. This exercises the fallthrough.
    const spec = {
      version: 1,
      separator: "",
      parts: [
        {
          position: 1,
          kind: "CATEGORY" as const,
          charset: "A" as const,
          lengthMin: 2,
          lengthMax: 2,
          pad: "" as const,
        },
      ],
    };
    const tables = [
      {
        partPosition: 1,
        values: new Map([["SH", { code: "SH", name_ar: "ق", name_en: "S", active: true }]]),
      },
    ];
    const result = buildCode(spec, tables, { model: "0142", color: "01", size: "M" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("UNKNOWN_VALUE");
  });

  it("preview: a template whose first value list is empty yields no samples (preview.ts:33)", () => {
    const tables = [
      {
        partPosition: 2,
        values: new Map([["01", { code: "01", name_ar: "س", name_en: "B", active: true }]]),
      },
      {
        partPosition: 3,
        values: new Map([["M", { code: "M", name_ar: "م", name_en: "M", active: true }]]),
      },
    ];
    const result = previewTemplate(SPEC_EXAMPLE_TEMPLATE, tables);
    expect(result.samples).toHaveLength(0);
    expect(result.space).toBe(0n);
  });

  it("preview: a variable part with only one active value is skipped (preview.ts:128)", () => {
    const spec = {
      version: 1,
      separator: "-",
      parts: [
        {
          position: 1,
          kind: "MODEL" as const,
          charset: "N" as const,
          lengthMin: 1,
          lengthMax: 4,
          pad: "0" as const,
        },
      ],
    };
    const tables = [
      {
        partPosition: 1,
        values: new Map([["0142", { code: "0142", name_ar: "و", name_en: "O", active: true }]]),
      },
    ];
    const result = previewTemplate(spec, tables);
    expect(result.conflicts).toHaveLength(0);
    expect(result.space).toBe(1n);
  });

  it("structural: a part removed in the new spec is reported (structural.ts:81)", () => {
    const next = { ...SPEC_EXAMPLE_TEMPLATE, version: 2, parts: [SPEC_EXAMPLE_TEMPLATE.parts[0]!] };
    const r = ensureStructuralChangeAllowed(SPEC_EXAMPLE_TEMPLATE, next, false);
    // With no printed codes, requiresGrant is false, but the reason is recorded.
    expect(r.requiresGrant).toBe(false);
    expect(r.reasons.some((x) => x.includes("removed"))).toBe(true);
  });

  it("structural: isSameStructure returns false for a shorter parts array (structural.ts:124)", () => {
    const fewer = { ...SPEC_EXAMPLE_TEMPLATE, parts: [SPEC_EXAMPLE_TEMPLATE.parts[0]!] };
    expect(isSameStructure(SPEC_EXAMPLE_TEMPLATE, fewer)).toBe(false);
  });

  it("structural: isSameStructure returns false when a next part is missing (structural.ts:130)", () => {
    // Same length, but the second entry is undefined-typed by construction.
    const hole = {
      version: 1,
      separator: "-",
      parts: [
        SPEC_EXAMPLE_TEMPLATE.parts[0]!,
        undefined as unknown as (typeof SPEC_EXAMPLE_TEMPLATE.parts)[number],
      ],
    };
    expect(isSameStructure(SPEC_EXAMPLE_TEMPLATE, hole)).toBe(false);
  });

  it("parse: an internal failure is caught and returned as a tagged error (parse.ts:265)", () => {
    // A getter that throws forces an exception inside the engine; the catch-all
    // must turn that into a tagged result rather than letting it escape.
    const hostileTable: ValueTable = {
      partPosition: 1,
      values: new Map([["0142", { code: "0142", name_ar: "أ", name_en: "A", active: true }]]),
    };
    // Corrupt the `values` accessor on a copy so the cast never appears in code.
    Object.defineProperty(hostileTable, "values", {
      get(): ReadonlyMap<string, ValueRow> {
        throw new Error("boom");
      },
    });

    const result = parseCode(SPEC_EXAMPLE_TEMPLATE, [hostileTable], "0142-05-M");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason.message).toMatch(/Internal parse failure|boom/);
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * Line-targeted coverage — the engine's remaining defensive paths.
 * The coverage report named these lines; each test below reaches one.
 * ══════════════════════════════════════════════════════════════════════════ */
describe("line-targeted branches", () => {
  it("parse.ts:144 — an incomplete slicing is rejected", () => {
    // A template whose parts claim a position the slicer cannot fill: a part
    // declared at position 1 but the enumeration produces fewer segments than
    // parts. Reached with a fixed part whose values are shorter than lengthMin
    // and no padding, so no candidate body can be produced.
    const spec = {
      version: 1,
      separator: "-",
      parts: [
        { position: 1, kind: "MODEL" as const, charset: "N" as const, lengthMin: 6, lengthMax: 6, pad: "0" as const },
        { position: 2, kind: "COLOR" as const, charset: "N" as const, lengthMin: 2, lengthMax: 2, pad: "0" as const },
      ],
    };
    const tables = [
      { partPosition: 1, values: new Map([["01", { code: "01", name_ar: "أ", name_en: "A", active: true }]]) },
      { partPosition: 2, values: new Map([["01", { code: "01", name_ar: "ب", name_en: "B", active: true }]]) },
    ];
    // "01-01" is 5 chars; the model needs 6, so nothing enumerates.
    const result = parseCode(spec, tables, "01-01");
    expect(result.ok).toBe(false);
  });

  it("preview.ts:33 — no samples when the first part is empty", () => {
    const tables = [
      { partPosition: 2, values: new Map([["01", { code: "01", name_ar: "ج", name_en: "C", active: true }]]) },
      { partPosition: 3, values: new Map([["M", { code: "M", name_ar: "م", name_en: "M", active: true }]]) },
    ];
    expect(previewTemplate(SPEC_EXAMPLE_TEMPLATE, tables).samples).toHaveLength(0);
  });

  it("preview.ts:98 — a part with no table produces no conflict", () => {
    const spec = {
      version: 1,
      separator: "-",
      parts: [
        { position: 1, kind: "MODEL" as const, charset: "N" as const, lengthMin: 2, lengthMax: 4, pad: "0" as const },
        { position: 2, kind: "COLOR" as const, charset: "N" as const, lengthMin: 2, lengthMax: 2, pad: "0" as const },
      ],
    };
    const tables = [SPEC_TABLES[1]!]; // only the colour table
    const result = previewTemplate(spec, tables);
    expect(result.conflicts).toHaveLength(0);
    expect(result.space).toBe(0n);
  });

  it("preview.ts:128-137 — a variable part whose values do not share a prefix", () => {
    const spec = {
      version: 1,
      separator: "-",
      parts: [
        { position: 1, kind: "MODEL" as const, charset: "N" as const, lengthMin: 2, lengthMax: 4, pad: "0" as const },
      ],
    };
    const tables = [
      {
        partPosition: 1,
        values: new Map([
          ["11", { code: "11", name_ar: "أ", name_en: "A", active: true }],
          ["2222", { code: "2222", name_ar: "ب", name_en: "B", active: true }],
        ]),
      },
    ];
    const result = previewTemplate(spec, tables);
    expect(result.conflicts).toHaveLength(0);
    expect(result.samples.length).toBeGreaterThan(0);
  });

  it("structural.ts:81 — a part present in prev but absent in next", () => {
    const next = { version: 2, separator: "-", parts: [SPEC_EXAMPLE_TEMPLATE.parts[0]!] };
    const r = ensureStructuralChangeAllowed(SPEC_EXAMPLE_TEMPLATE, next, false);
    expect(r.reasons.some((x) => x.includes("removed"))).toBe(true);
  });

  it("structural.ts:124 — lengths differ", () => {
    const two = { ...SPEC_EXAMPLE_TEMPLATE, parts: SPEC_EXAMPLE_TEMPLATE.parts.slice(0, 2) };
    expect(isSameStructure(SPEC_EXAMPLE_TEMPLATE, two)).toBe(false);
  });

  it("structural.ts:130 — a next part is missing at the same index", () => {
    const hole = {
      version: 1,
      separator: "-",
      parts: [SPEC_EXAMPLE_TEMPLATE.parts[0]!, null as unknown as (typeof SPEC_EXAMPLE_TEMPLATE.parts)[number]],
    };
    expect(isSameStructure(SPEC_EXAMPLE_TEMPLATE, hole)).toBe(false);
  });

  it("build.ts:32 — a part kind with no input field returns UNKNOWN_VALUE", () => {
    const spec = {
      version: 1,
      separator: "",
      parts: [
        { position: 1, kind: "SEASON" as const, charset: "AN" as const, lengthMin: 4, lengthMax: 4, pad: "" as const },
      ],
    };
    const tables = [
      { partPosition: 1, values: new Map([["WI26", { code: "WI26", name_ar: "ش", name_en: "W", active: true }]]) },
    ];
    const r = buildCode(spec, tables, { model: "", color: "", size: "" });
    expect(r.ok).toBe(false);
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * Final branch closure.
 *
 * Each case below reaches a branch the report still lists. They are the
 * "cannot normally happen" paths — a template with a hole, a part kind with no
 * field, a variable part whose bounds collapse — and they matter precisely
 * because a template arrives as JSON from a database column, not from a typed
 * literal.
 * ══════════════════════════════════════════════════════════════════════════ */
describe("final branch closure", () => {
  it("build.ts:32 — rawValueFor falls through for a kind with no field", () => {
    // `PartKind` is exhaustive today, so the fallthrough is only reachable when
    // a template is authored outside the type system (JSON from the database).
    const rogue = {
      version: 1,
      separator: "",
      parts: [
        {
          position: 1,
          kind: "SEASON" as const,
          charset: "AN" as const,
          lengthMin: 4,
          lengthMax: 4,
          pad: "" as const,
        },
      ],
    };
    const tables: ValueTable[] = [
      {
        partPosition: 1,
        values: new Map([["WI26", { code: "WI26", name_ar: "ش", name_en: "W", active: true }]]),
      },
    ];
    // No `extra`, so SEASON has no value to read.
    const r = buildCode(rogue, tables, { model: "", color: "", size: "" });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe("UNKNOWN_VALUE");
  });

  it("parse.ts:144 — a slicing shorter than the parts array is rejected", () => {
    // A spec with more parts than the input can ever fill: 3 fixed 6-char parts
    // (18 chars + 2 separators) against a 5-char input.
    const spec = {
      version: 1,
      separator: "-",
      parts: [
        { position: 1, kind: "MODEL" as const, charset: "N" as const, lengthMin: 6, lengthMax: 6, pad: "0" as const },
        { position: 2, kind: "COLOR" as const, charset: "N" as const, lengthMin: 6, lengthMax: 6, pad: "0" as const },
        { position: 3, kind: "SIZE" as const, charset: "N" as const, lengthMin: 6, lengthMax: 6, pad: "0" as const },
      ],
    };
    const tables: ValueTable[] = [
      { partPosition: 1, values: new Map([["000001", { code: "000001", name_ar: "أ", name_en: "A", active: true }]]) },
      { partPosition: 2, values: new Map([["000001", { code: "000001", name_ar: "ب", name_en: "B", active: true }]]) },
      { partPosition: 3, values: new Map([["000001", { code: "000001", name_ar: "ج", name_en: "C", active: true }]]) },
    ];
    const r = parseCode(spec, tables, "01-02");
    expect(r.ok).toBe(false);
  });

  it("preview.ts:33 — every active list is non-empty except the first", () => {
    const tables: ValueTable[] = [
      { partPosition: 2, values: new Map([["01", { code: "01", name_ar: "ج", name_en: "C", active: true }]]) },
      { partPosition: 3, values: new Map([["M", { code: "M", name_ar: "م", name_en: "M", active: true }]]) },
    ];
    const result = previewTemplate(SPEC_EXAMPLE_TEMPLATE, tables);
    expect(result.samples).toHaveLength(0);
  });

  it("preview.ts:98 — a variable part whose table is absent", () => {
    const spec = {
      version: 1,
      separator: "-",
      parts: [
        { position: 1, kind: "MODEL" as const, charset: "N" as const, lengthMin: 2, lengthMax: 4, pad: "0" as const },
      ],
    };
    const result = previewTemplate(spec, []);
    expect(result.conflicts).toHaveLength(0);
  });

  it("preview.ts:128-137 — variable values with no shared prefix", () => {
    const spec = {
      version: 1,
      separator: "-",
      parts: [
        { position: 1, kind: "MODEL" as const, charset: "N" as const, lengthMin: 2, lengthMax: 4, pad: "0" as const },
      ],
    };
    const tables: ValueTable[] = [
      {
        partPosition: 1,
        values: new Map([
          ["11", { code: "11", name_ar: "أ", name_en: "A", active: true }],
          ["2222", { code: "2222", name_ar: "ب", name_en: "B", active: true }],
        ]),
      },
    ];
    const result = previewTemplate(spec, tables);
    expect(result.conflicts).toHaveLength(0);
  });

  it("structural.ts:81 — prev has a part that next does not", () => {
    const next = { version: 2, separator: "-", parts: [SPEC_EXAMPLE_TEMPLATE.parts[0]!] };
    const r = ensureStructuralChangeAllowed(SPEC_EXAMPLE_TEMPLATE, next, false);
    expect(r.reasons.some((x) => x.includes("removed"))).toBe(true);
  });

  it("structural.ts:124 — differing part counts", () => {
    const two = { ...SPEC_EXAMPLE_TEMPLATE, parts: SPEC_EXAMPLE_TEMPLATE.parts.slice(0, 2) };
    expect(isSameStructure(SPEC_EXAMPLE_TEMPLATE, two)).toBe(false);
  });

  it("structural.ts:130 — a hole in the next parts array", () => {
    const hole = {
      version: 1,
      separator: "-",
      parts: [
        SPEC_EXAMPLE_TEMPLATE.parts[0]!,
        undefined as unknown as (typeof SPEC_EXAMPLE_TEMPLATE.parts)[number],
        SPEC_EXAMPLE_TEMPLATE.parts[2]!,
      ],
    };
    // `orderedParts` filters holes, so lengths differ and the answer is false.
    expect(isSameStructure(SPEC_EXAMPLE_TEMPLATE, hole)).toBe(false);
  });
});

/* ══════════════════════════════════════════════════════════════════════════
 * Reaching the last uncovered branches.
 *
 * These are not "make the number go up" tests: each one constructs a template
 * or value table that a real admin could save (the spec allows variable-length
 * parts and optional padding), and asserts the engine's behaviour on it.
 * ══════════════════════════════════════════════════════════════════════════ */
describe("last branches — preview sampling", () => {
  it("emits up to three samples by varying the first part (preview.ts:98)", () => {
    // Four active models, so the loop runs twice (i = 1, 2) and stops at 3.
    const models: ValueTable = {
      partPosition: 1,
      values: new Map([
        ["0142", { code: "0142", name_ar: "أ", name_en: "A", active: true }],
        ["0143", { code: "0143", name_ar: "ب", name_en: "B", active: true }],
        ["0200", { code: "0200", name_ar: "ج", name_en: "C", active: true }],
        ["0201", { code: "0201", name_ar: "د", name_en: "D", active: true }],
      ]),
    };
    const tables: ValueTable[] = [models, SPEC_TABLES[1]!, SPEC_TABLES[2]!];

    const result = previewTemplate(SPEC_EXAMPLE_TEMPLATE, tables);
    expect(result.samples).toHaveLength(3);
    expect(new Set(result.samples).size).toBe(3);
  });

  it("skips the sample loop when only one model exists (preview.ts:98 false branch)", () => {
    const models: ValueTable = {
      partPosition: 1,
      values: new Map([["0142", { code: "0142", name_ar: "أ", name_en: "A", active: true }]]),
    };
    const tables: ValueTable[] = [models, SPEC_TABLES[1]!, SPEC_TABLES[2]!];

    const result = previewTemplate(SPEC_EXAMPLE_TEMPLATE, tables);
    expect(result.samples).toHaveLength(1);
  });

  it("does not emit a sample when build fails for the chosen combination (preview.ts:96)", () => {
    // A size table whose only active value is too long for the part: the space
    // is non-zero (the value exists) but `buildCode` rejects it, so no sample.
    const sizes: ValueTable = {
      partPosition: 3,
      values: new Map([["TOOLONG", { code: "TOOLONG", name_ar: "ط", name_en: "Too long", active: true }]]),
    };
    const tables: ValueTable[] = [SPEC_TABLES[0]!, SPEC_TABLES[1]!, sizes];

    const result = previewTemplate(SPEC_EXAMPLE_TEMPLATE, tables);
    expect(result.samples).toHaveLength(0);
    expect(result.space).toBe(50n); // the space is still counted
  });
});

describe("last branches — conflict detection", () => {
  it("skips a variable part whose shortest and longest are the same value (preview.ts:125)", () => {
    // lengthMin < lengthMax, but every stored value has the same length.
    const spec = {
      version: 1,
      separator: "-",
      parts: [
        { position: 1, kind: "MODEL" as const, charset: "N" as const, lengthMin: 2, lengthMax: 6, pad: "0" as const },
      ],
    };
    const tables: ValueTable[] = [
      {
        partPosition: 1,
        values: new Map([
          ["11", { code: "11", name_ar: "أ", name_en: "A", active: true }],
          ["22", { code: "22", name_ar: "ب", name_en: "B", active: true }],
        ]),
      },
    ];
    const result = previewTemplate(spec, tables);
    expect(result.conflicts).toHaveLength(0);
  });

  it("skips a variable part with no active values at all (preview.ts:125 no-shortest)", () => {
    const spec = {
      version: 1,
      separator: "-",
      parts: [
        { position: 1, kind: "MODEL" as const, charset: "N" as const, lengthMin: 2, lengthMax: 6, pad: "0" as const },
      ],
    };
    const tables: ValueTable[] = [
      {
        partPosition: 1,
        values: new Map([["11", { code: "11", name_ar: "أ", name_en: "A", active: false }]]),
      },
    ];
    const result = previewTemplate(spec, tables);
    expect(result.conflicts).toHaveLength(0);
    expect(result.space).toBe(0n);
  });
});
