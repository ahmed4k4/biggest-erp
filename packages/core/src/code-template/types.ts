/**
 * Code-template engine — public types.
 *
 * These mirror spec §4.8 («مولّد الأكواد») one-to-one. Nothing here performs
 * I/O, reads the clock or touches the network: the engine is a pure function
 * library so it can run identically in the browser, in the Electron branch
 * agent and in a Node seed script.
 */

/** The character class a part's values must satisfy. */
export type Charset = "A" | "N" | "AN";

/** The kinds of part a template can declare. `extra` covers SEASON/CATEGORY. */
export type PartKind = "MODEL" | "COLOR" | "SIZE" | "SEASON" | "CATEGORY";

/**
 * One segment of the code.
 *
 * `lengthMin === lengthMax` is a fixed-width part. A range (`lengthMin < lengthMax`)
 * makes the part *variable-width*, which is only parseable if the surrounding
 * parts disambiguate it — otherwise `previewTemplate` reports a conflict.
 */
export interface PartSpec {
  position: number;
  kind: PartKind;
  charset: Charset;
  lengthMin: number;
  lengthMax: number;
  /** Character used to pad a short value to `lengthMin`. `''` disables padding. */
  pad: "0" | " " | "";
  /** Overrides the template separator immediately before this part. */
  separatorBefore?: string;
}

/** A complete, versioned template. */
export interface TemplateSpec {
  version: number;
  parts: PartSpec[];
  /** `'-'` or `''` per spec rule 4. */
  separator: string;
}

/** One permitted value for a part (a colour, a size, a season…). */
export interface ValueRow {
  code: string;
  name_ar: string;
  name_en: string;
  hex?: string;
  active: boolean;
}

/** The value table for one part position. */
export interface ValueTable {
  partPosition: number;
  values: ReadonlyMap<string, ValueRow>;
}

/** What a caller supplies to build a code. */
export interface BuildInput {
  model: string;
  color: string;
  size: string;
  /** Values for SEASON / CATEGORY parts, keyed by part kind. */
  extra?: Record<string, string>;
}

/* ------------------------------------------------------------------ errors -- */

export type ParseErrorCode =
  | "EMPTY"
  | "TOO_SHORT"
  | "TOO_LONG"
  | "BAD_SEPARATOR"
  | "BAD_CHARSET"
  | "UNKNOWN_VALUE"
  | "AMBIGUOUS"
  | "MISSING_TABLE"
  | "CHECK_DIGIT_FAILED";

export type ParseError = {
  code: ParseErrorCode;
  message: string;
  /** The raw input that failed, for the caller's UI. */
  input?: string;
};

export type BuildErrorCode =
  | "MISSING_TABLE"
  | "UNKNOWN_VALUE"
  | "INACTIVE_VALUE"
  | "BAD_CHARSET"
  | "TOO_LONG"
  | "TOO_SHORT_PADDABLE";

export type BuildError = {
  code: BuildErrorCode;
  message: string;
  partPosition?: number;
};

/** A structural collision found by `previewTemplate`. */
export interface Conflict {
  /** Two example codes that parse to different parts but collide. */
  examples: [string, string];
  reason: string;
  partPosition: number;
}

/* ------------------------------------------------------------------ results -- */

export type BuildResult =
  | { ok: true; code: string; checkDigit?: string }
  | { ok: false; error: BuildError };

export type ParseSuccess = {
  ok: true;
  parts: Record<string, ValueRow | string>;
  checkDigitValid?: boolean;
};

export type ParseResult = ParseSuccess | { ok: false; reason: ParseError };

export type PreviewResult = {
  samples: string[];
  /** Exact number of distinct codes the template can produce. */
  space: bigint;
  conflicts: Conflict[];
};

export type StructuralChangeResult = {
  allowed: boolean;
  requiresGrant: boolean;
  reasons: string[];
};
