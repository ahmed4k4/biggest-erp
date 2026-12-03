/**
 * Worker globals that the TypeScript `lib` does not describe.
 *
 * The API compiles with `lib: ["ES2022"]` and `types: []` (packages/config →
 * worker.json): no DOM library and no Node types, on purpose — a Worker must not
 * accidentally reach for `document` or `fs`, and the two projects would otherwise
 * resolve different global shapes for the same file.
 *
 * What that leaves out, and what is genuinely available at runtime:
 *   - `console`          — Workers and Node both have it.
 *   - `crypto.subtle`    — the WebCrypto API; Workers and Node 20+ (vitest) have
 *                          it. This is why all hashing and randomness in this
 *                          service uses WebCrypto instead of `node:crypto`.
 *   - `btoa` / `atob`    — used to move between bytes and base64url.
 *
 * Declaring exactly these three keeps the surface honest: a future contributor
 * gets a compile error for anything else, instead of a runtime crash on deploy.
 */

export interface ConsoleLike {
  log: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
  error: (...args: unknown[]) => void;
  info: (...args: unknown[]) => void;
}

/** The subset of `SubtleCrypto` used here. */
export interface SubtleCryptoLike {
  digest(algorithm: string, data: BufferSource): Promise<ArrayBuffer>;
  importKey(
    format: "raw",
    keyData: BufferSource,
    algorithm: string,
    extractable: boolean,
    usages: string[],
  ): Promise<unknown>;
  deriveBits(
    algorithm: { name: string; salt: BufferSource; iterations: number; hash: string },
    baseKey: unknown,
    length: number,
  ): Promise<ArrayBuffer>;
}

export interface CryptoLike {
  subtle: SubtleCryptoLike;
  getRandomValues<T extends ArrayBufferView>(array: T): T;
}

export interface TextEncoderLike {
  encode(input?: string): Uint8Array;
}

declare global {
  var console: ConsoleLike;
  var crypto: CryptoLike;
  var TextEncoder: new () => TextEncoderLike;
  var TextDecoder: new (label?: string) => { decode(input?: BufferSource): string };
  function btoa(data: string): string;
  function atob(data: string): string;
}

export {};
