/**
 * Check digits — spec rule 8.
 *
 * A check digit is computed over the finished body and **appended**, never
 * embedded. The template never declares it as a part, and the body never
 * contains it.
 *
 * Two algorithms are offered because they answer different questions:
 *
 *  - **LUHN** catches single-digit typos and most transpositions. It is what
 *    payment cards use, and it is ideal for a printed *SKU* that a human types
 *    into a terminal.
 *  - **MOD97** catches any single-digit error and any single swap of adjacent
 *    characters, and it handles arbitrary alphabets. It is what IBAN uses, and
 *    it is the right choice when the body contains letters (season codes).
 */

export type CheckDigitAlgo = "LUHN" | "MOD97";

const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * Luhn over a body that may contain letters.
 *
 * Letters are folded to their alphabet position (A=10 … Z=35) before the Luhn
 * pass, which keeps the algorithm correct for alphanumeric codes without
 * inventing a second checksum.
 */
export function luhnCheckDigit(body: string): string {
  if (body.length === 0) return "0";

  const digits: number[] = [];
  for (const char of body.toUpperCase()) {
    const index = ALPHABET.indexOf(char);
    if (index < 0) continue;
    // 10–35 are written as two digits so the Luhn parity stays aligned.
    for (const part of String(index)) digits.push(Number(part));
  }

  let sum = 0;
  let double = true; // the check digit will occupy the rightmost position
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let value = digits[i] as number;
    if (double) {
      value *= 2;
      if (value > 9) value -= 9;
    }
    sum += value;
    double = !double;
  }

  return String((10 - (sum % 10)) % 10);
}

/** Verify a body + check digit without recomputing externally. */
export function luhnIsValid(full: string): boolean {
  if (full.length < 2) return false;
  const body = full.slice(0, -1);
  const check = full.slice(-1);
  return luhnCheckDigit(body) === check;
}

/**
 * MOD 97 — ISO 7064.
 *
 * The body is mapped to numeric groups (letters → 10..35) and the remainder is
 * computed incrementally so no big-integer arithmetic is needed. The check
 * value is `98 - (value % 97)`, rendered as two digits.
 */
export function mod97CheckDigit(body: string): string {
  let remainder = 0;
  for (const char of body.toUpperCase()) {
    const index = ALPHABET.indexOf(char);
    if (index < 0) continue;
    for (const part of String(index)) {
      remainder = (remainder * 10 + Number(part)) % 97;
    }
  }
  return String(98 - remainder).padStart(2, "0");
}

/** Verify a body + two-digit MOD97 check value. */
export function mod97IsValid(full: string): boolean {
  if (full.length < 3) return false;
  const body = full.slice(0, -2);
  const check = full.slice(-2);
  return mod97CheckDigit(body) === check;
}

/**
 * Append a check digit to a body and return the complete code.
 *
 * Defaults to LUHN because a printed SKU is typed by hand; MOD97 is chosen when
 * the body may contain letters that must not be transposed.
 */
export function appendCheckDigit(body: string, algo: CheckDigitAlgo = "LUHN"): string {
  const check = algo === "LUHN" ? luhnCheckDigit(body) : mod97CheckDigit(body);
  return body + check;
}

/** Verify a complete code against the same algorithm used to build it. */
export function verifyCheckDigit(full: string, algo: CheckDigitAlgo = "LUHN"): boolean {
  return algo === "LUHN" ? luhnIsValid(full) : mod97IsValid(full);
}
