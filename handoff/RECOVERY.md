<!-- updated: 2026-11-30T09:05:00+02:00 -->

# RECOVERY — re-derive the state in under 5 minutes

Written to be followed by a session with **no memory of the previous one**.
Follow the steps in order; each prints something you can check.

## 0. Where everything is

| Thing                  | Value                                                                     |
| ---------------------- | ------------------------------------------------------------------------- |
| Repo                   | `d:\CEO Business\Archai_Solutions\biggest_erp\biggest-erp`                |
| Clean branch           | `phase4-clean` (the work)                                                 |
| Base                   | tag `phase3-done` = commit `7144600`                                      |
| Wreckage               | branch **and** tag `phase4-wip-safety-20261130-085534` = commit `3bbbe78` |
| DB engine              | docker container `biggest-db`, db `biggest`, port **54329**               |
| DB URL                 | `postgres://postgres:postgres@localhost:54329/biggest`                    |
| DB backup              | `dist/db-before-reset-20261129033714..sql` (877 KB)                       |
| Current migration head | `0013_api_foundation.sql`                                                 |

> The `DATABASE_URL` shell variable is **not** exported. Either prefix commands
> with `$env:DATABASE_URL='postgres://postgres:postgres@localhost:54329/biggest'`
> or use `docker exec biggest-db psql -U postgres -d biggest -c "…"`.

## 1. Two-minute state check (paste as one block)

```powershell
git branch --show-current            # expect: phase4-clean
git status --short                   # expect: empty (everything committed)
git log --oneline phase3-done..HEAD  # expect: the phase4(...) commits
docker ps --filter name=biggest-db --format "{{.Status}}"
docker exec biggest-db psql -U postgres -d biggest -tAc "SELECT count(*) FROM public._migrations"
```

Expected migration count grows by exactly one per new migration file under
`packages/db/drizzle/`. Current head = **0013**.

## 2. If the container is down

```powershell
docker start biggest-db; Start-Sleep 4
docker ps --filter name=biggest-db --format "{{.Status}}"
```

The volume survives `docker stop`. **Do not** `docker rm` it.

## 3. If a file was lost but the work exists in the wreckage

Recover a **reviewed** version, never a blind copy:

```powershell
git show phase4-wip-safety-20261130-085534:services/api/src/routes/sync.ts > /tmp/review.txt
# read /tmp/review.txt, compare to the brief, then write the corrected version
```

> **Warning.** The wreckage branch contains truncated files, BOM'd JSON and
> unreviewed migrations. Copying it wholesale reproduces the disaster. Read the
> file, decide, then write.

## 4. If a commit needs to be recovered

```powershell
git log --oneline phase4-wip-safety-20261130-085534   # the dead session's 2 commits
git show 7ba3d61 --stat                               # phase4 A/B/E/L
git show 9a59138 --stat                               # phase4 C/D/F/G/H/I/J/K (BROKEN)
```

`9a59138` is **not** cherry-pickable as-is: it carries the BOM rewrite and the
truncated `sync.ts`. Salvage individual files from it only after reading them.

## 5. If the database is wrong

Evidence first — the migration journal is the only authority:

```powershell
docker exec biggest-db psql -U postgres -d biggest -c "SELECT name FROM public._migrations ORDER BY name"
docker exec biggest-db psql -U postgres -d biggest -c "SELECT to_regclass('public.refresh_tokens'), to_regclass('public.change_log')"
```

`db:reset` is allowed **only** if a dump exists in `dist/db-before-*` **and** the
journal and the tables disagree. Otherwise repair forward with a new migration.

```powershell
pnpm db:reset; pnpm db:migrate; pnpm db:seed    # rebuilds deterministically
```

## 6. If the chat dies right now

1. Read `handoff/STATE.md` → `next_item`.
2. Run §1 above.
3. Run the gate named in `STATE.verified_commands` for the last completed item.
4. Resume at `STATE.safe_to_resume_at`.
