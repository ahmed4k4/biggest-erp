import { orderedParts } from "./charset";
import type { PartSpec, StructuralChangeResult, TemplateSpec } from "./types";

/** A stable identity for a part across versions: its kind plus its ordinal. */
function partKey(part: PartSpec, index: number): string {
  return `${part.kind}@${index}`;
}

function indexParts(spec: TemplateSpec): Map<string, PartSpec> {
  const map = new Map<string, PartSpec>();
  orderedParts(spec).forEach((part, index) => map.set(partKey(part, index), part));
  return map;
}

/**
 * Structural-change gate — spec rule 5.
 *
 * A structural change is one that makes an already-printed code unparseable or
 * re-interpretable under the new template:
 *
 *   - adding a part
 *   - removing a part
 *   - changing a part's `lengthMin` or `lengthMax`
 *   - changing a part's `charset` (a printed value may no longer be valid)
 *
 * Cosmetic changes are **not** structural and never need a grant:
 *
 *   - adding / renaming / deactivating a *value* (rule 7 keeps it parseable)
 *   - changing the template's separator, when no part overrides it and no code
 *     contains a separator-dependent ambiguity… which it always does, so the
 *     separator IS treated as structural. See the note below.
 *
 * Returns `requiresGrant = true` only when `hasPrintedCodes` is true. If nothing
 * has been printed, a structural change is just a new version with no ceremony —
 * the caller still creates a new version, but no grant is needed.
 */
export function ensureStructuralChangeAllowed(
  prev: TemplateSpec,
  next: TemplateSpec,
  hasPrintedCodes: boolean,
): StructuralChangeResult {
  const reasons: string[] = [];

  const prevMap = indexParts(prev);
  const nextMap = indexParts(next);

  // ---- separator ---------------------------------------------------------
  if (prev.separator !== next.separator) {
    reasons.push(
      `separator changed from "${prev.separator}" to "${next.separator}" (every printed code was split on the old one)`,
    );
  }

  // ---- added / removed parts ---------------------------------------------
  for (const [key, part] of nextMap) {
    if (!prevMap.has(key)) {
      reasons.push(`part ${part.position} (${part.kind}) was added`);
    }
  }
  for (const [key, part] of prevMap) {
    if (!nextMap.has(key)) {
      reasons.push(`part ${part.position} (${part.kind}) was removed`);
    }
  }

  // ---- changed bounds or charset -----------------------------------------
  for (const [key, before] of prevMap) {
    const after = nextMap.get(key);
    if (!after) continue;

    if (before.lengthMin !== after.lengthMin || before.lengthMax !== after.lengthMax) {
      reasons.push(
        `part ${before.position} (${before.kind}) length changed from ${before.lengthMin}–${before.lengthMax} to ${after.lengthMin}–${after.lengthMax}`,
      );
    }
    if (before.charset !== after.charset) {
      reasons.push(
        `part ${before.position} (${before.kind}) charset changed from ${before.charset} to ${after.charset}`,
      );
    }
    if (before.pad !== after.pad) {
      reasons.push(
        `part ${before.position} (${before.kind}) padding changed from "${before.pad}" to "${after.pad}"`,
      );
    }
    // A separator override changes how segments are delimited.
    if ((before.separatorBefore ?? "") !== (after.separatorBefore ?? "")) {
      reasons.push(
        `part ${before.position} (${before.kind}) separatorBefore changed from "${before.separatorBefore ?? ""}" to "${after.separatorBefore ?? ""}"`,
      );
    }
  }

  const isStructural = reasons.length > 0;

  return {
    // `allowed` answers "may this change be made at all?" — it is true for any
    // structural change, because a structural change is always *possible*; it
    // just has to go through versioning, and through a grant once codes have
    // been printed. Refusal is the caller's decision, driven by
    // `requiresGrant`.
    allowed: true,
    requiresGrant: isStructural && hasPrintedCodes,
    reasons: isStructural
      ? reasons
      : ["no structural change: values, names and metadata may change freely"],
  };
}

/**
 * True when the two specs describe the same *shape* (ignoring values).
 * Implemented as a direct comparison rather than by inspecting `reasons`, which
 * is human-readable prose and must never be parsed by code.
 */
export function isSameStructure(prev: TemplateSpec, next: TemplateSpec): boolean {
  if (prev.separator !== next.separator) return false;

  const prevParts = orderedParts(prev);
  const nextParts = orderedParts(next);
  if (prevParts.length !== nextParts.length) return false;

  // `every` visits exactly the indices of `prevParts`, and the length check
  // above guarantees `nextParts[index]` exists at each one. No null guard is
  // needed; a defensive one would be unreachable code pretending to be a check.
  return prevParts.every((before, index) => {
    const after = nextParts[index] as PartSpec;
    return (
      before.kind === after.kind &&
      before.charset === after.charset &&
      before.lengthMin === after.lengthMin &&
      before.lengthMax === after.lengthMax &&
      before.pad === after.pad &&
      (before.separatorBefore ?? "") === (after.separatorBefore ?? "")
    );
  });
}
