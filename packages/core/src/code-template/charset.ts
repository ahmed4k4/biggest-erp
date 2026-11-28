import type { Charset, PartSpec, TemplateSpec, ValueRow } from "./types";

/**
 * Charset validation — spec rule 2.
 *
 * `N` accepts digits only, `A` accepts letters only, `AN` accepts both.
 * "Letter" is intentionally broad: Arabic values (اسم الموسم) and Latin season
 * codes must both be permitted. Anything that is not a letter or a digit —
 * including the separator, whitespace and punctuation — is rejected, because a
 * value containing one would make the code ambiguous to re-parse.
 *
 * Unicode-aware: `\p{L}` covers Arabic, so `\p{L}` is the correct class here
 * rather than `[A-Za-z]`.
 */
const LETTER = /^\p{L}+$/u;
const DIGIT = /^\d+$/;
const ALNUM = /^[\p{L}\d]+$/u;

export function isValidForCharset(value: string, charset: Charset): boolean {
  if (value.length === 0) return false;
  switch (charset) {
    case "N":
      return DIGIT.test(value);
    case "A":
      return LETTER.test(value);
    case "AN":
      return ALNUM.test(value);
  }
}

/**
 * Canonical form of a value for comparison.
 *
 * `AN` and `N` are case-insensitive (rule 2); `A` is case-sensitive. Normalising
 * here keeps every call site honest: build and parse both go through this, so a
 * lower-case input can never round-trip into an upper-case code by accident.
 */
export function canonicalise(value: string, charset: Charset): string {
  return charset === "A" ? value : value.toUpperCase();
}

/** Pad a value to the part's minimum width. */
export function padValue(value: string, part: PartSpec): string {
  if (part.pad === "" || value.length >= part.lengthMin) return value;
  return value.padStart(part.lengthMin, part.pad);
}

/**
 * Sort parts by position, defensively — templates are authored by humans.
 *
 * Malformed entries are dropped rather than thrown on: a template that arrives
 * from a JSON column (or a future admin UI) may contain a hole, and the engine
 * must degrade to "this template is incomplete" instead of crashing the caller.
 * The alternative — throwing — would make `parseCode`'s no-throw contract a lie.
 */
export function orderedParts(spec: TemplateSpec): PartSpec[] {
  return spec.parts
    .filter((part): part is PartSpec => Number.isInteger(part?.position))
    .sort((a, b) => a.position - b.position);
}

/**
 * The separator that precedes a given part.
 *
 * The first part never has one. Otherwise the part's own `separatorBefore` wins
 * over the template separator (rule 4).
 */
export function separatorBefore(spec: TemplateSpec, part: PartSpec, index: number): string {
  if (index === 0) return "";
  return part.separatorBefore ?? spec.separator;
}

/** Look up a value table by part position. */
export function findTable(
  tables: readonly { partPosition: number; values: ReadonlyMap<string, ValueRow> }[],
  position: number,
) {
  return tables.find((table) => table.partPosition === position);
}
