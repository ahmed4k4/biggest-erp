/**
 * The scanner checker's one rule, kept pure and dependency-free so it can be
 * unit-tested (D-86) without React or the API client.
 *
 * A USB scanner is a keyboard: it types the code and presses Enter. A test that
 * only said "green" would pass a scanner whose *Enter* is not configured — the most
 * common mis-configuration — so the verdict distinguishes the two cases.
 */
export type ScanVerdict =
  | { kind: "idle" }
  | { kind: "enter" }
  | { kind: "found"; name: string; detail: string }
  | { kind: "not-found"; code: string };

export interface ScanResult {
  found: boolean;
  product?: { nameEn: string; sizeName: string; colorName: string };
}

export function verdictFor(keystrokes: string, submitted: ScanResult | null): ScanVerdict {
  if (submitted) {
    const p = submitted.product;
    if (!submitted.found || !p) return { kind: "not-found", code: keystrokes.trim() };
    return { kind: "found", name: p.nameEn, detail: `${p.sizeName} / ${p.colorName}` };
  }
  if (keystrokes.trim().length === 0) return { kind: "idle" };
  // Typed but never submitted: the scanner reads the code but its suffix is missing.
  return { kind: "enter" };
}
