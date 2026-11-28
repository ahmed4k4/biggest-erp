import {
  canonicalise,
  findTable,
  isValidForCharset,
  orderedParts,
  padValue,
  separatorBefore,
} from "./charset";
import type { BuildInput, BuildResult, PartSpec, TemplateSpec, ValueTable } from "./types";

/**
 * Which input field supplies a given part.
 *
 * `MODEL` / `COLOR` / `SIZE` are first-class on `BuildInput` because the spec's
 * example template uses exactly those. `SEASON` and `CATEGORY` come through
 * `extra`, keyed by the lower-case kind, so a template can add a season part
 * without a new API surface.
 */
function rawValueFor(part: PartSpec, input: BuildInput): string | undefined {
  switch (part.kind) {
    case "MODEL":
      return input.model;
    case "COLOR":
      return input.color;
    case "SIZE":
      return input.size;
    case "SEASON":
    case "CATEGORY":
      return input.extra?.[part.kind];
  }
}

/**
 * Build a code from a template.
 *
 * Order of checks matters, and each failure is a distinct code so the UI can
 * say something useful:
 *
 *   1. the part's value table must exist            → MISSING_TABLE
 *   2. the supplied value must be a known code      → UNKNOWN_VALUE
 *   3. that value must be active (spec rule 7)      → INACTIVE_VALUE
 *   4. the value must satisfy the charset (rule 2)  → BAD_CHARSET
 *   5. the value must not exceed lengthMax          → TOO_LONG
 *
 * Note the asymmetry required by rule 7: `build` refuses inactive values, while
 * `parse` deliberately accepts them.
 */
export function buildCode(
  spec: TemplateSpec,
  tables: readonly ValueTable[],
  input: BuildInput,
): BuildResult {
  const segments: string[] = [];
  const parts = orderedParts(spec);

  for (const [index, part] of parts.entries()) {
    const table = findTable(tables, part.position);
    if (!table) {
      return {
        ok: false,
        error: {
          code: "MISSING_TABLE",
          message: `No value table for part ${part.position} (${part.kind}).`,
          partPosition: part.position,
        },
      };
    }

    const raw = rawValueFor(part, input);
    if (raw === undefined || raw === "") {
      return {
        ok: false,
        error: {
          code: "UNKNOWN_VALUE",
          message: `No value supplied for part ${part.position} (${part.kind}).`,
          partPosition: part.position,
        },
      };
    }

    const lookup = canonicalise(raw, part.charset);
    const row = table.values.get(lookup);

    if (!row) {
      return {
        ok: false,
        error: {
          code: "UNKNOWN_VALUE",
          message: `"${raw}" is not a known ${part.kind} value.`,
          partPosition: part.position,
        },
      };
    }

    // Spec rule 7: an inactive value can never produce a NEW code.
    if (!row.active) {
      return {
        ok: false,
        error: {
          code: "INACTIVE_VALUE",
          message: `"${row.code}" (${row.name_en}) is inactive and cannot be used in a new code.`,
          partPosition: part.position,
        },
      };
    }

    if (!isValidForCharset(row.code, part.charset)) {
      return {
        ok: false,
        error: {
          code: "BAD_CHARSET",
          message: `Value "${row.code}" does not satisfy charset ${part.charset}.`,
          partPosition: part.position,
        },
      };
    }

    if (row.code.length > part.lengthMax) {
      return {
        ok: false,
        error: {
          code: "TOO_LONG",
          message: `Value "${row.code}" is longer than ${part.lengthMax}.`,
          partPosition: part.position,
        },
      };
    }

    const padded = padValue(row.code, part);
    segments.push(separatorBefore(spec, part, index) + padded);
  }

  return { ok: true, code: segments.join("") };
}

/** Convenience for callers that want a throw on failure (seed scripts, tests). */
export function buildCodeOrThrow(
  spec: TemplateSpec,
  tables: readonly ValueTable[],
  input: BuildInput,
): string {
  const result = buildCode(spec, tables, input);
  if (!result.ok) {
    throw new Error(
      `buildCode(${JSON.stringify(input)}): ${result.error.code} — ${result.error.message}`,
    );
  }
  return result.code;
}
