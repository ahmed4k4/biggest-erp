<!-- updated: 2026-11-30T18:50:00+02:00 -->

# QUESTIONS — open questions for the reviewer

**None.** The one blocking question (auth hashing) was resolved to OPTION A and is
recorded as **D-47**.

## Resolved this session

**Q1 — how to hash a terminal PIN on Workers.**
The brief asked for argon2id. It cannot run: Workers caps CPU (10 ms free) and the
only Workers-compatible argon2 binds ~100 ms; worse, `argon2-browser` inspects
`process.versions.node` before its wasm hook, so under vitest it takes a disk path
and throws — tests would not exercise the deployed path.

**Chosen: OPTION A.** PBKDF2-SHA256, 100 000 iterations (the Workers ceiling), via
`crypto.subtle`; bcrypt rows from Phase 2 verify and are rehashed on next login.
The real control for a 4-digit PIN is the 5-per-15-min lockout plus a per-row salt
and device binding, not the hash cost.

**Open for a future reviewer:** the lockout is per _phone_. A distributed attacker
can rotate phones to stay under it. A per-ASN bucket would close that and is
recorded as a Phase-6 item (D-50), not a Phase-4 one.
