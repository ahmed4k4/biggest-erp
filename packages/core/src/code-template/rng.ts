/**
 * Deterministic PRNG — mulberry32.
 *
 * The code-template tests and the database seed both require reproducible
 * "random" data, and spec §6 demands a fixed seed. `Math.random()` cannot be
 * seeded, so the engine ships its own tiny generator.
 *
 * mulberry32 is chosen because it is 6 lines, has no dependency, passes the
 * usual smoke tests for a 32-bit generator, and is identical in every JS
 * runtime (browser, Node, Electron) — so a snapshot produced on a laptop matches
 * one produced in CI.
 *
 * This is **not** cryptographic and must never be used for tokens, salts or
 * anything security-relevant.
 */
export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer in [min, max] inclusive. */
export function randomInt(rng: Rng, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

/** Pick one element. Returns `undefined` for an empty list rather than throwing. */
export function pick<T>(rng: Rng, items: readonly T[]): T | undefined {
  if (items.length === 0) return undefined;
  return items[Math.floor(rng() * items.length)];
}

/** Fisher–Yates shuffle, in place, deterministic. */
export function shuffle<T>(rng: Rng, items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const a = items[i] as T;
    const b = items[j] as T;
    items[i] = b;
    items[j] = a;
  }
  return items;
}

/** A random string of `length` characters from `alphabet`. */
export function randomString(rng: Rng, length: number, alphabet: string): string {
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += alphabet[Math.floor(rng() * alphabet.length)];
  }
  return out;
}
