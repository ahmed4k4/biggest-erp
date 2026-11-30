<!-- updated: 2026-11-30T09:05:00+02:00 -->

# DECISIONS — Phase 4, path (a) rebuild-clean

Format: `D-XX — decision — Reason: … — Revisit: …`
These are **new** decisions for this session; D-01…D-43 from Phase 1–3 live in
`docs/DECISIONS.md` and are unchanged.

- **D-44** — There is no `0012`; the first Phase-4 migration is `0013` — Reason: `0012_*.sql` never existed in the tree, in git history, or in any dump; PROGRESS.md's `safe_to_resume_at` named a phantom file, and `_migrations` jumps 0011→0013 — Revisit: never; if a gap is ever needed, create the next integer.
- **D-45** — API tests are colocated at `services/api/tests/`, SQL tests at `supabase/tests/` — Reason: the existing vitest config (`include: ["tests/**/*.test.ts"]`) already points there and `supabase/tests/` is where the Phase-2/3 SQL suites live; moving 7 files would buy no coverage and break the runner's include pattern — Revisit: if a second service is added.
- **D-46** — BOM prevention is enforced by `.gitattributes` + a Node pre-commit hook + `scripts/strip-bom.mjs` — Reason: a `PowerShell … ConvertTo-Json` round-trip in commit `9a59138` BOM'd 22 files and took down build, test:core and test:api simultaneously (`JSON.parse` rejects U+FEFF); `.gitattributes` alone cannot remove a BOM, and a hook is the only gate that runs before the bad byte is committed — Revisit: never; the hook is idempotent and skip-able with `--no-verify`.
