/**
 * @biggest/core/code-template — the pure code-template engine.
 *
 * Public surface exactly as specified in Phase 2 §5. Everything here is pure:
 * no I/O, no clock, no network, no `any`. The only randomness is the explicit,
 * seeded generator in `rng.ts`.
 */
export type {
  BuildError,
  BuildErrorCode,
  BuildInput,
  BuildResult,
  Charset,
  Conflict,
  ParseError,
  ParseErrorCode,
  ParseResult,
  ParseSuccess,
  PartKind,
  PartSpec,
  PreviewResult,
  StructuralChangeResult,
  TemplateSpec,
  ValueRow,
  ValueTable,
} from "./types";

export { buildCode, buildCodeOrThrow } from "./build";
export { parseCode } from "./parse";
export { previewTemplate, describeSeparator } from "./preview";
export { ensureStructuralChangeAllowed, isSameStructure } from "./structural";
export {
  appendCheckDigit,
  verifyCheckDigit,
  luhnCheckDigit,
  luhnIsValid,
  mod97CheckDigit,
  mod97IsValid,
  type CheckDigitAlgo,
} from "./check-digit";

export {
  isValidForCharset,
  canonicalise,
  padValue,
  orderedParts,
  separatorBefore,
} from "./charset";

export { mulberry32, randomInt, pick, shuffle, randomString, type Rng } from "./rng";
