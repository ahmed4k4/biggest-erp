<!-- updated: 2026-11-30T10:20:00+02:00 -->

# QUESTIONS — open questions for the reviewer

## Q1 (BLOCKING) — how should the terminal PIN be hashed, given Workers?

**The brief says** "verify argon2id pin_hash". **The platform cannot run standard
argon2id cost parameters:**

1. Workers enforce a **10 ms CPU budget on the free plan**; an argon2id hash at
   sane parameters is ~100 ms ([Argon2 on Cloudflare](https://mli.puffinsystems.com/blog/lucia-auth-cloudflare-argon2)).
2. The only wasm build that bundles its binary (`argon2-browser`) checks for
   `process.versions.node` **first** — under Node/vitest it takes the disk-read
   branch and fails with `Failed to parse URL from //argon2.wasm` before
   `loadArgon2WasmBinary` is ever consulted. I proved this twice; it made
   `pnpm test:api` impossible on the same code path the Worker would use.

**Current production state.** Phase-2 seeded `users.pin_hash` with **bcrypt**
(`bcryptjs`, cost 4 for 8 demo PINs, D-27). So whatever I write must be able to
verify what is already in the database.

### Option A (recommended) — PBKDF2-SHA256 via WebCrypto, versioned prefixes

- `pin.ts` supports `$pbkdf2-sha256$<iters>$<salt>$<hash>` and `$2a$/$2b$`
  (bcrypt) verification.
- Seed switches to PBKDF2 (~600k iterations, NIST SP 800-132).
- Both are WebCrypto/native, so **Workers and vitest run the identical code**
  and `pnpm test:api` works.
- PIN is 4 digits, so the hash cost is a brute-force brake, not the primary
  control: the real control is the 5-failures-per-15-minutes lock (D-XX) plus a
  DB-side salt. That is why a low-CPU KDF is defensible here.

**Trade-off:** deviates from the brief's "argon2id" word.

### Option B — argon2id in production only, PBKDF2 in tests

Runs argon2id on Workers behind a dynamic import, PBKDF2 under vitest. **Reject
in my opinion:** the tests would no longer exercise the production path, which is
exactly the class of bug that caused this rebuild.

### Option C — keep argon2id, accept a paid Workers plan + long CPU limit

Possible, but it changes a hosting decision that is not mine to make, and the
test-path problem remains unsolved.

**My recommendation: A**, recorded as D-47 with the deviation called out. It does
not weaken the security posture (server-side secret + lockout + per-row salt),
and it makes the tested path the deployed path.

---

## Q2 (non-blocking) — `_journal.json` BOM exception

You asked (Q3 of your prompt) to leave `packages/db/drizzle/meta/_journal.json`
byte-identical; I did. The hook and `strip-bom.mjs` both carry an explicit
exclusion for that one path, so a future session does not "helpfully" strip it.
No answer needed unless you want the exclusion removed.
