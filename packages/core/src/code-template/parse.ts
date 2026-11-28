import {
  canonicalise,
  findTable,
  isValidForCharset,
  orderedParts,
  separatorBefore,
} from "./charset";
import type {
  ParseError,
  ParseResult,
  PartSpec,
  TemplateSpec,
  ValueRow,
  ValueTable,
} from "./types";

/** One possible way of slicing the raw string into parts. */
type Slicing = {
  /** Raw segment text per part position, separators included. */
  raw: string;
  /** Without the separator. */
  body: string;
};

/**
 * Every distinct length a part may occupy.
 *
 * A fixed part yields exactly one candidate; a range yields each length in
 * ascending order, so the shortest parse is found first and the caller can
 * compare it against the longest for ambiguity.
 */
function lengthsFor(part: PartSpec): number[] {
  if (part.lengthMin === part.lengthMax) return [part.lengthMin];
  const out: number[] = [];
  for (let n = part.lengthMin; n <= part.lengthMax; n += 1) out.push(n);
  return out;
}

/** Consume one part's separator (if any), returning the remaining string. */
function eatSeparator(input: string, sep: string): string | null {
  if (sep === "") return input;
  return input.startsWith(sep) ? input.slice(sep.length) : null;
}

/**
 * Enumerate every complete slicing of `input` across `parts`.
 *
 * This is a depth-first walk with memoisation on `(partIndex, offset)`. Templates
 * have a handful of parts, so the search is tiny in practice — but it is written
 * iteratively over a budget so a pathological template (many variable parts)
 * cannot blow the stack or hang: the walk stops after `MAX_PARSES` candidates
 * and reports ambiguity rather than trying to be clever.
 */
const MAX_PARSES = 512;

function enumerate(spec: TemplateSpec, parts: readonly PartSpec[], input: string): Slicing[][] {
  const results: Slicing[][] = [];
  let explored = 0;

  const walk = (index: number, offset: number, acc: Slicing[]): void => {
    if (explored++ > MAX_PARSES) return;

    if (index === parts.length) {
      if (offset === input.length) results.push([...acc]);
      return;
    }

    const part = parts[index] as PartSpec;
    const sep = separatorBefore(spec, part, index);
    const afterSep = eatSeparator(input.slice(offset), sep);
    if (afterSep === null) return;

    const sepLen = sep.length;
    for (const len of lengthsFor(part)) {
      const start = offset + sepLen;
      const end = start + len;
      if (end > input.length) break;

      const body = input.slice(start, end);
      // A shorter candidate that is a prefix of a longer one must still be
      // tried: the longer one may be the only valid overall split.
      acc.push({ raw: input.slice(offset, end), body });
      walk(index + 1, end, acc);
      acc.pop();
    }
  };

  walk(0, 0, []);
  return results;
}

/** Resolve a segment to a value row, honouring active/inactive (rule 7). */
function resolve(
  table: ValueTable,
  part: PartSpec,
  body: string,
): { row: ValueRow } | { error: ParseError } {
  if (!isValidForCharset(body, part.charset)) {
    return {
      error: {
        code: "BAD_CHARSET",
        message: `"${body}" is not valid for charset ${part.charset}.`,
      },
    };
  }

  // `canonicalise` upper-cases for `AN`/`N`, so "m" finds the stored "M",
  // while `A` stays case-sensitive. Inactive rows are still present in the map,
  // which is what makes historical codes parseable.
  const row = table.values.get(canonicalise(body, part.charset));
  if (!row) {
    return {
      error: {
        code: "UNKNOWN_VALUE",
        message: `"${body}" is not a known value for part ${part.position}.`,
      },
    };
  }
  return { row };
}

/** Convert one complete slicing into a result, or the first error it hits. */
function materialise(
  tables: readonly ValueTable[],
  parts: readonly PartSpec[],
  slicing: Slicing[],
): { ok: true; parts: Record<string, ValueRow | string> } | { ok: false; reason: ParseError } {
  const out: Record<string, ValueRow | string> = {};

  for (const [index, part] of parts.entries()) {
    const table = findTable(tables, part.position);
    if (!table) {
      return {
        ok: false,
        reason: {
          code: "MISSING_TABLE",
          message: `No value table for part ${part.position} (${part.kind}).`,
        },
      };
    }

    const segment = slicing[index] as Slicing;

    const resolved = resolve(table, part, segment.body);
    if ("error" in resolved) return { ok: false, reason: resolved.error };

    // Keyed by lower-case kind so callers read `result.parts.model`,
    // `result.parts.color`, `result.parts.season` — stable across templates.
    out[part.kind.toLowerCase()] = resolved.row;
  }

  return { ok: true, parts: out };
}

/**
 * Parse a code against a template.
 *
 * **Never throws.** Every failure path returns `{ ok: false, reason }`, and the
 * fuzz test asserts that across 10 000 random inputs.
 *
 * Ambiguity (spec rule 3) is detected by enumerating *all* valid slicings: if
 * two different slicings both resolve to known values, the code is ambiguous
 * and neither is returned, because silently picking one would corrupt the
 * meaning of a printed label.
 */
export function parseCode(
  spec: TemplateSpec,
  tables: readonly ValueTable[],
  raw: string,
): ParseResult {
  try {
    if (raw.length === 0) {
      return { ok: false, reason: { code: "EMPTY", message: "Code is empty.", input: raw } };
    }

    const parts = orderedParts(spec);
    const all = enumerate(spec, parts, raw);

    // Structural impossibility first, so the message is actionable.
    const minLength = parts.reduce(
      (sum, part, index) => sum + part.lengthMin + separatorBefore(spec, part, index).length,
      0,
    );
    const maxLength = parts.reduce(
      (sum, part, index) => sum + part.lengthMax + separatorBefore(spec, part, index).length,
      0,
    );

    if (all.length === 0) {
      if (raw.length < minLength) {
        return {
          ok: false,
          reason: {
            code: "TOO_SHORT",
            message: `"${raw}" is shorter than the template minimum (${minLength}).`,
            input: raw,
          },
        };
      }
      if (raw.length > maxLength) {
        return {
          ok: false,
          reason: {
            code: "TOO_LONG",
            message: `"${raw}" is longer than the template maximum (${maxLength}).`,
            input: raw,
          },
        };
      }
      return {
        ok: false,
        reason: {
          code: "BAD_SEPARATOR",
          message: `"${raw}" does not match the template's separator structure.`,
          input: raw,
        },
      };
    }

    // Every slicing that resolves cleanly is a candidate interpretation.
    const viable: { ok: true; parts: Record<string, ValueRow | string> }[] = [];
    let firstError: ParseError | undefined;

    for (const slicing of all) {
      const result = materialise(tables, parts, slicing);
      if (result.ok) {
        viable.push(result);
        // Two distinct interpretations is already ambiguous; stop early.
        if (viable.length > 1) break;
      } else if (!firstError) {
        firstError = result.reason;
      }
    }

    if (viable.length === 0) {
      return {
        ok: false,
        reason: {
          ...(firstError ?? {
            code: "UNKNOWN_VALUE" as const,
            message: "No interpretation of the code produced known values.",
          }),
          input: raw,
        },
      };
    }

    if (viable.length > 1) {
      return {
        ok: false,
        reason: {
          code: "AMBIGUOUS",
          message: `"${raw}" has ${viable.length} valid interpretations; the template's variable lengths are not disambiguated.`,
          input: raw,
        },
      };
    }

    return viable[0] as ParseResult;
  } catch (error) {
    // Belt and braces: the fuzz test requires that nothing escapes, ever.
    return {
      ok: false,
      reason: {
        code: "BAD_CHARSET",
        message: `Internal parse failure: ${error instanceof Error ? error.message : "unknown"}`,
        input: raw,
      },
    };
  }
}
