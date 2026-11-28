import { describe, expect, it } from "vitest";
import { appendCheckDigit, buildCode, parseCode, previewTemplate } from "../index";
import { SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES } from "./fixtures";

/**
 * jsdom parity — requirement 11.
 *
 * Vitest runs this file in the `jsdom` environment (see `environmentMatchGlobs`
 * in vitest.config.ts), while the rest of the suite runs in `node`. The point is
 * to prove the engine does not depend on the host: the same build/parse/preview
 * calls must behave identically in a DOM and outside one, because this code
 * ships to the browser bundle *and* to Electron's renderer *and* to the seed
 * script.
 *
 * Note on the guard: jsdom itself runs on top of Node, so `global` and `process`
 * exist in the global scope regardless of what the engine does. Asserting their
 * *absence* would therefore test Vitest, not the engine. The meaningful check is
 * that the engine module never *reaches for* a Node built-in — which is enforced
 * statically by `eslint` (`no-restricted-imports` on `node:*`) and by the
 * published `dependencies` being empty. What this file adds is behavioural
 * parity: the same inputs produce the same outputs in both environments.
 */
describe("jsdom parity", () => {
  it("runs in a DOM environment", () => {
    expect(typeof window).toBe("object");
    expect(typeof document).toBe("object");
    expect(typeof window.document.createElement).toBe("function");
  });

  it("builds and parses identically in a DOM environment", () => {
    const built = buildCode(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES, {
      model: "0142",
      color: "05",
      size: "M",
    });

    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.code).toBe("0142-05-M");

    const parsed = parseCode(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES, built.code);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect((parsed.parts.model as { code: string }).code).toBe("0142");
    expect((parsed.parts.color as { name_ar: string }).name_ar).toBe("رمادي");
  });

  it("computes the same preview and check digit in the DOM environment", () => {
    const preview = previewTemplate(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES);
    expect(preview.space).toBe(500n); // 5 active models × 10 colours × 10 sizes
    expect(preview.samples.length).toBeGreaterThan(0);
    expect(preview.conflicts).toHaveLength(0);

    const withCheck = appendCheckDigit("0142-05-M", "LUHN");
    expect(withCheck).toBe("0142-05-M" + withCheck.slice(-1));
    expect(withCheck.length).toBe("0142-05-M".length + 1);
  });

  it("never throws in the DOM environment on malformed input", () => {
    const malformed = ["", "-", "---", "0142-05", "0142-05-MMMM", "٠١٤٢-٠٥-M", "👔", "\u0000"];
    for (const raw of malformed) {
      expect(() => parseCode(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES, raw)).not.toThrow();
    }
  });

  it("produces results structurally identical to the Node environment", () => {
    // The same assertion the Node suite makes, so a divergence between
    // environments would show up as one of the two files failing.
    const result = parseCode(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES, "0142-05-XL");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Object.keys(result.parts).sort()).toEqual(["color", "model", "size"]);
  });
});
