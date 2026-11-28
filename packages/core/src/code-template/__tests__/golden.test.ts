import { describe, expect, it } from "vitest";
import { buildCode, parseCode, previewTemplate } from "../index";
import { mulberry32, randomInt } from "../rng";
import { COLORS, SIZES, SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES } from "./fixtures";

/**
 * Golden snapshot — requirement 10.
 *
 * A fixed template + fixed value tables + a fixed seed must always produce the
 * same 20 codes. If a refactor changes how codes are assembled (a separator, a
 * padding rule, the order of parts), this test fails loudly and the diff shows
 * exactly which code drifted.
 *
 * The snapshot is committed as `__snapshots__/golden.test.ts.snap`.
 */
describe("golden snapshot", () => {
  it("produces the same 20 codes for a fixed template and seed", () => {
    const rng = mulberry32(20261127);

    const activeModels = ["0142", "0143", "0200", "0201", "0300"];
    const activeColors = COLORS.filter((c) => c.active).map((c) => c.code);
    const activeSizes = SIZES.map((s) => s.code);

    const produced: { input: string; code: string; reparsed: boolean }[] = [];

    for (let i = 0; i < 20; i += 1) {
      const model = activeModels[randomInt(rng, 0, activeModels.length - 1)] as string;
      const color = activeColors[randomInt(rng, 0, activeColors.length - 1)] as string;
      const size = activeSizes[randomInt(rng, 0, activeSizes.length - 1)] as string;

      const built = buildCode(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES, { model, color, size });
      expect(built.ok).toBe(true);
      if (!built.ok) continue;

      const parsed = parseCode(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES, built.code);

      produced.push({
        input: `${model}/${color}/${size}`,
        code: built.code,
        reparsed: parsed.ok,
      });
    }

    expect(produced).toMatchSnapshot();
    // Every produced code must round-trip — the snapshot documents *what*,
    // this asserts *correctness*.
    expect(produced.every((entry) => entry.reparsed)).toBe(true);
    expect(produced).toHaveLength(20);
  });

  it("keeps the template shape stable", () => {
    expect(previewTemplate(SPEC_EXAMPLE_TEMPLATE, SPEC_TABLES)).toMatchSnapshot();
  });
});
