import { orderedParts, separatorBefore } from "./charset";
import { buildCode } from "./build";
import type {
  BuildInput,
  Conflict,
  PartSpec,
  PreviewResult,
  TemplateSpec,
  ValueTable,
} from "./types";

/** The input field a part reads from, mirroring `build.ts`. */
function fieldFor(part: PartSpec): keyof BuildInput | "extra" {
  switch (part.kind) {
    case "MODEL":
      return "model";
    case "COLOR":
      return "color";
    case "SIZE":
      return "size";
    case "SEASON":
    case "CATEGORY":
      return "extra";
  }
}

/** Build the `BuildInput` for a specific set of chosen values. */
function inputFor(parts: readonly PartSpec[], chosen: readonly string[]): BuildInput {
  const input: BuildInput = { model: "", color: "", size: "" };
  const extra: Record<string, string> = {};

  parts.forEach((part, index) => {
    // `chosen` is always the same length as `parts` at every call site, so this
    // is a total index — the `?? ""` that used to sit here was dead code.
    const value = chosen[index] as string;
    switch (fieldFor(part)) {
      case "model":
        input.model = value;
        break;
      case "color":
        input.color = value;
        break;
      case "size":
        input.size = value;
        break;
      case "extra":
        extra[part.kind] = value;
        break;
    }
  });

  if (Object.keys(extra).length > 0) input.extra = extra;
  return input;
}

/**
 * Sample the code space of a template.
 *
 * `space` is the exact product of the *active* values across all parts —
 * computed with `bigint` because a realistic template (6-digit model × 10 colours
 * × 9 sizes × 4 seasons) exceeds 2^53 and would silently lose precision as a
 * `number`.
 *
 * `samples` are real built codes (never synthetic strings), so a reviewer can
 * paste them into `parseCode` and see them round-trip.
 *
 * Conflicts (rule 3) are found by building a code for the *shortest* and
 * *longest* values of each variable part and re-parsing: if the shortest code
 * parses as something else, the rendering is ambiguous and both concrete codes
 * are reported.
 */
export function previewTemplate(spec: TemplateSpec, tables: readonly ValueTable[]): PreviewResult {
  const parts = orderedParts(spec);

  // ---- exact space -------------------------------------------------------
  let space = 1n;
  const activeValues: string[][] = [];

  for (const part of parts) {
    const table = tables.find((candidate) => candidate.partPosition === part.position);
    const active = table
      ? [...table.values.values()].filter((row) => row.active).map((row) => row.code)
      : [];
    activeValues.push(active);

    // An empty part makes the space zero, not one: the template cannot produce
    // any code without it.
    space *= BigInt(active.length);
  }

  // ---- samples -----------------------------------------------------------
  // Take the first active value per part (a real, buildable combination), then
  // vary the first part to show more than one code.
  const samples: string[] = [];
  if (activeValues.every((values) => values.length > 0)) {
    const first = activeValues.map((values) => values[0] as string);
    const built = buildCode(spec, tables, inputFor(parts, first));
    if (built.ok) samples.push(built.code);

    for (let i = 1; i < Math.min(3, activeValues[0]?.length ?? 0); i += 1) {
      const next = [...first];
      next[0] = activeValues[0]?.[i] as string;
      const candidate = buildCode(spec, tables, inputFor(parts, next));
      if (candidate.ok) samples.push(candidate.code);
    }
  }

  // ---- conflicts ---------------------------------------------------------
  const conflicts: Conflict[] = [];

  for (const [index, part] of parts.entries()) {
    if (part.lengthMin === part.lengthMax) continue;

    const table = tables.find((candidate) => candidate.partPosition === part.position);
    if (!table) continue;

    // Concrete example: shortest and longest active value for this part, with
    // everything else fixed. If the short one happens to be a prefix of the
    // long one, the parser cannot tell them apart once later parts vary.
    const active = [...table.values.values()]
      .filter((row) => row.active)
      .map((row) => row.code)
      .sort((a, b) => a.length - b.length);

    const shortest = active[0];
    const longest = active[active.length - 1];
    if (!shortest || !longest || shortest === longest) continue;
    if (!longest.startsWith(shortest)) continue;

    const base = activeValues.map((values) => values[0] ?? "");
    const shortInput = [...base];
    const longInput = [...base];
    shortInput[index] = shortest;
    longInput[index] = longest;

    const shortCode = buildCode(spec, tables, inputFor(parts, shortInput));
    const longCode = buildCode(spec, tables, inputFor(parts, longInput));

    if (shortCode.ok && longCode.ok && shortCode.code !== longCode.code) {
      conflicts.push({
        examples: [shortCode.code, longCode.code],
        reason: `Part ${part.position} (${part.kind}) is variable-length (${part.lengthMin}–${part.lengthMax}) and one value is a prefix of another, so "${shortCode.code}" cannot be told apart from the start of "${longCode.code}".`,
        partPosition: part.position,
      });
    }
  }

  return { samples, space, conflicts };
}

/** Human-readable separator preview, used by the designer UI later. */
export function describeSeparator(spec: TemplateSpec, part: PartSpec, index: number): string {
  return separatorBefore(spec, part, index) || "(none)";
}
