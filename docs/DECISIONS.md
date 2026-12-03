# DECISIONS.md

Every non-obvious choice, the alternatives that were rejected, and why.
Newest at the bottom. If a decision is reversed, it is struck through and the
replacement is logged — the history matters more than a tidy file.

**Numbering rule:** decisions are globally unique. D-54/D-55 in the Phase-4 section
are git-flow and migration-0014 (cited in ADR-001/002). Phase-5 decisions start at
D-60; the double allocation of D-54/D-55 that happened while Phase 5 was being
written was corrected on 2026-12-01 without renumbering the Phase-4 pair.

---

## D-01 · Next.js `output: 'export'` for both web apps

**Decision.** `apps/store` and `apps/admin` are fully static exports. No server
runtime, no server actions, no middleware, no ISR.

**Alternatives.** (a) Node server with SSR + server actions; (b) hybrid with ISR.

**Why.** The spec makes it non-negotiable, and it is also the right call: the two
apps are read-mostly and the only write path is the API. Static output removes an
entire deployment target, gives CDN-level caching for free, and makes the
security surface the API worker alone. The cost — no server-side data fetching —
is paid back by the typed API client.

**Consequences.** `<html lang dir>` is fixed at build time (Arabic/RTL), theme is
applied by an inline pre-paint script, images are `unoptimized`, and any
authenticated page must guard on the client.

---

## D-02 · Tailwind CSS v4 with a CSS-first preset in `packages/config`

**Decision.** One preset file, `packages/config/src/tailwind/index.css`, consumed
as `@import "@biggest/config/tailwind";`. No `tailwind.config.js` anywhere.

**Alternatives.** (a) Tailwind v3 with a JS preset shared via `presets: []`;
(b) duplicate the theme in each app.

**Why.** v4's `@theme` is the idiomatic way to express a design system, and a CSS
preset means tokens are authored once in the format they are consumed in. A JS
preset would require a build step to translate tokens back to CSS variables, and
duplication guarantees eventual drift between store and admin.

**Consequences already handled.** Tailwind does not scan `node_modules`, and pnpm
symlinks workspace packages there, so the preset declares
`@source "../../../ui/src"` explicitly. `packages/config` therefore depends on
`tailwindcss` itself (a missing dependency produced the first real build error).

---

## D-03 · Two token layers plus a semantic alias layer

**Decision.** `--ink-950`/`--flame`/… (primitives) → `--bg`/`--surface`/… (semantic)
→ utilities. Components read **semantic tokens only**.

**Alternatives.** Components reading primitives directly (`bg-ink-950`).

**Why.** Two surfaces with opposite geometry (sharp store, softer admin) and two
themes would otherwise need conditional classes everywhere. With a semantic layer,
`data-theme="dark"` flips every colour and `data-surface="admin"` flips every
corner radius, with no component changes.

---

## D-04 · Store is sharp (0px), admin is softer (10px) — via one variable

**Decision.** `--radius-ui` is `0` for the store and `var(--r-md)` for the console;
it is set once on `<html data-surface="…">`.

**Alternatives.** Two component sets, or a `variant` prop threaded through every
primitive.

**Why.** The spec asks for "sharp corners for the store; slightly softer for
admin". A single inherited variable expresses that in one place and cannot be
forgotten by a future component.

---

## D-05 · Radix UI for behaviour, our own styling

**Decision.** Dialog, Drawer, Sheet, Popover, Tooltip, Tabs, Accordion, Select,
Checkbox, Switch and RadioGroup are built on Radix primitives; everything else is
hand-written.

**Alternatives.** (a) Hand-roll focus traps and listbox keyboard handling;
(b) adopt a full component library (shadcn/ui, Mantine) and restyle it.

**Why.** Focus trapping, `aria-activedescendant` listbox semantics, Escape
handling and portal positioning are where accessibility bugs live. Radix is
unstyled, so the design system keeps full control of the visual language.
A whole library would fight the brutalist direction on every component.

---

## D-06 · Brand direction: "Monochrome Brutalist Luxury"

**Decision.** Matte black + bone paper, oversized outline display type, hairline
rules instead of shadows, no gradients, sharp corners on the store.

**Alternatives.** Warm luxury (gold accents, serif), or a neutral SaaS look.

**Why.** The supplied brand is white-on-black with a heavy condensed wordmark; the
design follows the logo rather than decorating it. It also gives a distinct
identity without relying on photography, which does not exist yet.

---

## D-07 · Fonts: five families, self-hosted by `next/font`

**Decision.** Anton (Latin display), Inter Tight (Latin UI), Alexandria (Arabic
display), IBM Plex Sans Arabic (Arabic UI), JetBrains Mono (numbers/SKUs), all
loaded with `next/font/google`.

**Alternatives.** System fonts only; a single family for both scripts.

**Why.** The spec fixes the families. Arabic and Latin need different faces:
Alexandria's heavy weights carry display Arabic, Plex Arabic carries UI text.
`next/font` self-hosts them at build time, so the deployed site makes **zero**
requests to Google — better privacy, no third-party connection, no CLS.

**Consequence.** The build needs network access to `fonts.googleapis.com` once
(cached afterwards). Documented in RUN.md troubleshooting.

---

## D-08 · Arabic typography enforced in CSS, not by review

**Decision.** The preset contains:
`[dir="rtl"] [class*="tracking-"] { letter-spacing: 0 }` and
`[dir="rtl"] [class*="uppercase"] { text-transform: none }`.

**Alternatives.** A lint rule, or relying on developers to remember.

**Why.** Arabic is a joined script: letter-spacing breaks the connections between
letters and turns a word into disconnected shapes, and the script has no case.
Both mistakes happened during this phase — a lime "New" badge with
`uppercase tracking-wider` rendered as broken glyph boxes. A CSS rule makes the
mistake visually impossible rather than caught in review.

---

## D-09 · Money is integer piastres everywhere

**Decision.** `MinorUnits` = integer piastres. `formatCurrency` converts for
display only. All arithmetic goes through `@biggest/core`.

**Alternatives.** `number` pounds with float maths.

**Why.** `0.1 + 0.2` problems on a 40-line receipt are unacceptable in retail.
Integer arithmetic is exact, and the branded type makes it a compile error to
pass pounds where piastres are expected.

---

## D-10 · Price rendering is a component, not a string

**Decision.** `<Money amount={…} locale={…} />`, implemented as a flex row with
the digits and the unit as separate elements.

**Alternatives.** `formatCurrency()` interpolated into JSX (the obvious approach).

**Why.** This was the single most bug-prone piece of the phase, and each failure
was reproduced and fixed:

| Approach                                   | Rendered result                       | Verdict                          |
| ------------------------------------------ | ------------------------------------- | -------------------------------- |
| `"8,950 ج.م"` as one text node             | `م.ج 8,950` — letters reversed        | Bidi reorders the run            |
| `<bdi dir="ltr">` around the whole token   | `ج.م 8,950` — unit moved to the front | Direction overrides DOM order    |
| digits `dir="ltr"` + unit in flow          | `8,950ج.م` — no gap, unit mis-sized   | Inline margin is not a separator |
| **flex row `dir="ltr"`, unit `dir="rtl"`** | **`8,950 ج.م`**                       | **Deterministic**                |

The lesson is recorded in the component: do not let the bidi algorithm lay out a
price. Give it an explicit direction and an explicit gap.

---

## D-11 · `cn()` extends `tailwind-merge` with our custom scales

**Decision.** `packages/ui/src/lib/cn.ts` registers every custom colour, font size,
radius and animation name, and puts `bg-blueprint`/`bg-hatch` in their own group.

**Alternatives.** Use `twMerge` stock, or avoid `cn()` in variant components.

**Why.** `twMerge` only knows Tailwind's default theme. It saw `text-bg` (a colour)
and `text-body-lg` (a size) as one group and silently dropped one — which shipped a
solid button with **ink text on an ink background**, caught by a screenshot, not by
the type checker. Registering the scales makes conflicts resolve correctly; it must
be updated whenever the preset grows a scale.

---

## D-12 · ESLint: flat config with `FlatCompat`, untyped rules only

**Decision.** `eslint-config-next@15` is bridged with `FlatCompat`; the house rules
(`no-explicit-any`, `no-console`, `consistent-type-imports`) are applied with an
explicit `@typescript-eslint/parser`.

**Alternatives.** (a) Import `core-web-vitals` directly (fails: it is legacy
format, not a flat-config array). (b) Use `recommendedTypeChecked` (fails: the
config is untyped, so type-aware rules throw).

**Why.** The first version of the config _silently linted nothing_ — Turborepo
reported success while no file was checked. That was caught by deliberately
introducing an error and noticing it passed. Type-aware checks are covered by
`tsc --noEmit` instead, which is already a required gate.

---

## D-13 · i18n shape in its own module, values widened to `string`

**Decision.** `dictionaries/shape.ts` declares the key structure; `en` and `ar` are
both typed against it.

**Alternatives.** Derive the type from the English object with `as const`.

**Why.** `as const` makes every value a literal type, so the Arabic dictionary
could not satisfy it. Deriving a _widened_ type from the English object creates a
circular reference. A separate shape module breaks the cycle and still guarantees
key parity — a missing Arabic key is a compile error.

---

## D-14 · `DirProvider` is client-only; `dirAttributes()` is server-safe

**Decision.** Two modules: `dir-attributes.ts` (pure, importable from a server
component) and `DirProvider.tsx` (`"use client"`).

**Alternatives.** One module with `"use client"` at the top.

**Why.** Calling a function exported from a `"use client"` module inside a Server
Component fails at build time. Root layouts need the attribute helper on the
server; only the provider needs to be a client component.

---

## D-15 · Chinese-skip: branch agent and API are placeholders only

**Decision.** `apps/branch-agent`, `apps/server-agent`, `packages/db`,
`packages/sync` and `services/api` contain READMEs, contracts and conventions —
no runnable implementation.

**Alternatives.** Stub them with enough code to "look done".

**Why.** The spec says not to start the database, API or auth in this phase. A
half-implemented worker would invite dependants and then need rewriting. Each
placeholder instead records the decisions that will shape it (sync idempotency,
integer money, cursor pagination), so the next phase starts from agreement
rather than a blank file.

---

## D-16 · Skills protocol: `npx skills add` hangs, installed manually

**Decision.** The five skill repositories were installed by cloning them and
copying their `SKILL.md` folders into `%USERPROFILE%\.claude\skills`. A
repeatable script is committed as `scripts/install-skills.ps1`.

**Alternatives.** Retrying `npx skills add <url>` until it works.

**Why.** The CLI launched but never completed (no output, no exit) on this
machine — it hung past a two-minute timeout on every URL, including ones whose
repositories cloned fine with plain `git`. The CLI's own behaviour is to clone the
repo and copy `.claude/skills/*`, so doing that directly is functionally
identical.

**Exact errors recorded during this phase:**

```
$ npx --yes skills add https://github.com/nextlevelbuilder/ui-ux-pro-max-skill
  → (hangs; no output; terminated at 120s)
$ git -c http.connectTimeout=4 ls-remote https://github.com/...
  → fatal: unable to access '...': Failed to connect to github.com port 443
    after 5001 ms: Could not connect to server        (intermittent, early phase)
  → later succeeded; connectivity to github.com was flaky, not blocked
```

**Outcome.** The skills were applied as principles rather than as live tools:
`ui-ux-pro-max` supplied the style/typography/UX references (its design-system
search was queried for "monochrome brutalist luxury" and for RTL fit; both
"Brutalism" and "Exaggerated Minimalism" resolved to `rtl_level: full`), and the
`design-system` skill supplied the primitives → semantic → component token
layering used in D-03. The review gate at the end of the phase followed the
`llm-council` three-critic format.

---

## D-17 · Visual QA is scripted, not eyeballed

**Decision.** `scripts/shot.mjs`, `audit.mjs`, `spill.mjs`, `bisect.mjs` and
`shot-el.mjs` drive the locally installed Chrome through Playwright.

**Alternatives.** Manual inspection, or trusting that the build succeeded.

**Why.** Every serious defect in this phase was found this way, not by reading
code: the ink-on-ink button (D-11), the overlay that swallowed the manifesto
(`bg-blueprint` being treated as a colour), prices reversed by bidi (D-10), the
hover note painting outside its clip rect, 42px range tabs, and a heading that
overflowed at 360px. A passing build says nothing about what a page looks like.

**Consequence.** The scripts are dev-only, excluded from the package, and
documented in RUN.md §7.

---

## D-18 · Deferred by design, with the trigger recorded

| Deferred             | Reason                     | Trigger for phase 2                                   |
| -------------------- | -------------------------- | ----------------------------------------------------- |
| Authentication       | Needs the worker           | First API route                                       |
| Cart / checkout      | Needs real product ids     | Product API live                                      |
| Search               | Needs the API              | Product API live                                      |
| Real photography     | No assets supplied         | Brand shoot delivered                                 |
| ~~`brand/logo.png`~~ | Not supplied in this phase | Placed at `brand/logo.svg` as a vector reconstruction |

`brand/logo.svg` is a clean vector placeholder built from the described logo
(white-on-black, bull-horn monogram, heavy condensed wordmark, men's-wear
strapline). It is replaced by dropping the supplied artwork at the same path;
nothing imports it directly, so no code changes.

---

# Phase 2 — data foundation

**Phase 2 kick-off.** The Arabic specification is now present (`docs/SPEC.md`,
69.7 KB, 27,548 Arabic characters) and the brand artwork has been supplied at
`brand/logo.webp`. Phase 1's placeholder was replaced wholesale; nothing in it
informed this phase.

---

## D-19 · Canonical brand logo path

**Decision.** `BRAND_LOGO = 'brand/logo.webp'` is the single canonical path for
every later phase (web, Electron, printed labels, e-mail).

**Alternatives.** Keep `brand/logo.png` as the documented target name;
reference both paths defensively.

**Why.** The supplied file is a `.webp`. WebP carries alpha, is ~30% smaller
than PNG at the same visual quality, and every target browser and the Electron
runtime support it natively. Referencing both would create a fork in the code
for no benefit.

**Consequences.** `brand/logo.png` is *not* required and does not exist;
`brand/logo.svg` remains as the vector source of the mark (used by the
`<Wordmark>` component, which draws type rather than loading an image). Nothing
in `packages/*` imports either file — the constant lives in `@biggest/config`.

---

## D-20 · The eight «دقة» rules from spec §4.8, restated

Verbatim source: `docs/SPEC.md` §4.8 («مولّد الأكواد»). These are the rules the
engine in `packages/core/src/code-template/` must implement and the database
must enforce. Restated in my own words so implementation can be audited against
them:

1. **A code is a sequence of named parts, not a formula.** The template declares
   *parts* (MODEL, COLOR, SIZE, SEASON, CATEGORY) in a fixed order; each part is
   filled from a value table, never computed from the model's own attributes at
   print time. The template, not the code, is the source of truth.

2. **Every part declares its character class.** `A` = letters only (uppercase
   Latin or Arabic allowed per the value table), `N` = digits only, `AN` = both.
   On *parse*: `AN` is case-insensitive, `A` is case-sensitive, `N` rejects any
   letter. On *build*: a value that does not satisfy its declared class is an
   error, not a silent coercion.

3. **Lengths are a range, and the range must be resolved unambiguously.** Each
   part has `lengthMin` and `lengthMax`; a variable-length part is parsed by
   trying both bounds. If two different splits of the same string both produce a
   valid parse, that is a **conflict** and must be surfaced with the concrete
   colliding examples — never silently resolved by picking one.

4. **Separators are declared once for the template.** The template carries a
   single separator (`'-'` or `''`). A part may override it with its own
   `separatorBefore`, but nothing else may inject a character into the code.

5. **Structure is immutable once codes are printed.** If any code has been
   printed from the current template (`variant_code_links` is non-empty), then
   adding a part, removing a part, or changing a part's `lengthMin`/`lengthMax`
   is a **structural change**. It is not forbidden — it requires a *new template
   version* and a one-time super-admin grant. The old version stays forever so
   historical codes remain parseable.

6. **Printed codes are never rewritten and never renumbered.** A code that has
   been printed is immutable. The audit trail (`variant_code_links`) is
   append-only. When structure changes, the system must *not* retroactively
   re-split or re-validate existing codes against the new template.

7. **An inactive value still parses.** Deactivating a value (e.g. retiring a
   colour) must not break historical codes. Building a *new* code with an
   inactive value must fail; parsing an *old* code whose value is now inactive
   must succeed and report the value — that is the whole point of keeping the
   row instead of deleting it.

8. **Check digits are appended, never embedded.** An optional check digit is
   computed over the finished body and appended as a separate field. The body
   never contains the check digit, and the template never declares it as a part.

**Enforcement map** (which layer enforces each rule):

| Rule | Engine (`packages/core`) | Database |
| --- | --- | --- |
| 1 | `buildCode` / `parseCode` | `code_template_parts`, `code_template_values` |
| 2 | charset validation on build and parse | `charset` enum column |
| 3 | `previewTemplate` conflicts + `parseCode` ambiguity | — (parse-time only) |
| 4 | `separator` + `separatorBefore` | `separator char(1)` columns |
| 5 | `ensureStructuralChangeAllowed` | `trg_guard_template_structure` |
| 6 | — (no rewriting API exists) | `trg_code_links_append_only` |
| 7 | `active` flag respected asymmetrically | `trg_require_active_value` |
| 8 | `appendCheckDigit` | `sku`/`barcode` are separate columns |

---

## D-21 · Postgres runs in a disposable Docker container

**Decision.** `pnpm db:reset` drops and recreates a database inside a
`postgres:15-alpine` container on a dedicated port; all migrations, RLS tests and
seeds run against it. The connection string lives in `.env.local`
(`DATABASE_URL`), which is git-ignored.

**Alternatives.** (a) Supabase CLI local (several containers, ~2 GB);
(b) the installed PostgreSQL 18 service (`G:\PostgreSQ`), whose password is not
available to this workspace.

**Why.** The container is the smallest thing that gives a real, disposable
Postgres 15 — the version Supabase actually runs — with no dependency on a
machine-local service or on credentials I do not have. Supabase CLI is heavier
and adds GoTrue/Realtime that this phase does not exercise. The schema is written
in plain SQL/Drizzle, so the same migrations apply unchanged to Supabase later.

**Consequences.** `db:reset` is destructive *by design* and only ever targets the
container. Documented in RUN.md. A future Supabase project needs only
`DATABASE_URL` changed.

---

## D-22 · `sku` validated by trigger, not a generated column

**Decision.** `variants.sku` is a plain `char(20)` column validated by
`trg_validate_variant_sku`, which calls a SQL function that reads the current
template and raises on mismatch.

**Alternatives.** (a) A Postgres `GENERATED ALWAYS AS (...) STORED` expression;
(b) app-only validation.

**Why.** A generated column cannot work here: the code is *not* a function of
`(model, color, size)` alone — it depends on the **current template version's
spec**, which is another table, changes over time, and is versioned. Generated
columns may only reference columns of the same row. App-only validation would
let a bad code in through the sync path, which is exactly the hole the spec
4.8 rules exist to close.

**Consequences.** Writes are slightly slower (one function call per insert
batch); the invariant is enforced for every writer including future sync
imports. The function is `SECURITY DEFINER` only where it must read across RLS
boundaries, and is written as plain SQL so it is testable directly.

---

## D-23 · UUID v4 in the database, v7 from the application

**Decision.** Every PK is `uuid DEFAULT gen_random_uuid()`. The application will
generate UUIDv7 in Phase 3.

**Alternatives.** Require `pgcrypto` and use `gen_random_uuid()` from it; use
`uuid-ossp`.

**Why.** `gen_random_uuid()` is built into PostgreSQL 13+ core — no extension to
install, no migration ordering problem. The *application* generating v7 later
gives time-ordered ids that index well; the default only exists so seeds and
manual inserts work.

**Consequences.** Seed rows get random ids; that is fine because they are
generated in a deterministic order. Phase 3 must generate ids in the client and
never rely on the default.

---

## D-24 · Money is `bigint` piastres, everywhere

**Decision.** All monetary columns are `bigint` integers of piastres. No
`numeric`, no `float`, no `money`.

**Why.** Matches `@biggest/core`'s `MinorUnits` exactly, so a value never has to
be reinterpreted across the boundary. Integer arithmetic is exact; `money` is
locale-dependent and `numeric` invites rounding decisions in code.

---

## D-25 · RLS default-deny, with `auth.jwt()` as the only identity source

**Decision.** Every table has `ENABLE ROW LEVEL SECURITY` and no policy grants
access by default. Policies read `app_metadata.company_id`, `app_metadata.user_id`
and `app_metadata.role` from `auth.jwt()`. The owner bypasses row filters.

**Alternatives.** Application-side filtering only; a single `is_admin` flag.

**Why.** The storefront will talk to Supabase directly for read-only catalogue
data, and the branch agent syncs without a session. Application-only filtering is
bypassable by anyone holding the anon key. RLS is the only defence that survives
a buggy client.

**Consequences.** `auth.jwt()` is Supabase-specific; the migration defines a
`current_app_metadata()` helper so the policies stay readable and the tests can
stub it.

---

## D-26 · `variant_code_links` is append-only at the database level

**Decision.** `UPDATE` and `DELETE` on `variant_code_links` raise, for every
role including the owner and `service_role`.

**Why.** It is the record of what was physically printed on a label. A mutable
audit trail is not an audit trail. This is spec rule 6 expressed as a constraint.

**Consequences.** Corrections are made by inserting a new link, never by editing
an old one.

---

## D-27 · Seed RNG is seeded, and hashes use bcrypt

**Decision.** Faker runs with a fixed seed (`20261127`), and passes produced by a
seeded PRNG, so two runs on the same machine produce byte-identical rows.
PINs are hashed with **bcrypt** (cost 10); passwords with bcrypt as well.

**Alternatives.** Argon2id (better on paper), `node:crypto` scrypt (zero
dependency).

**Why.** The spec requires a *deterministic* seed; argon2's output is not stable
across library versions, and it needs a native build. bcrypt is deterministic
given the same salt, has a stable, long-lived implementation, and is what the
demo needs. Cost 10 is deliberate: the seed hashes 8 PINs, and a higher cost
would make `db:seed` slow for no benefit on demo data.

**Consequences.** The salt is derived from the seed too, which is acceptable
*because these are demo credentials* — noted explicitly in the seed file and in
DATA-MODEL.md so nobody copies the pattern into production.

---

## D-28 · Supabase-local vs `DATABASE_URL`: plain Postgres 15 in a container

**Decision.** The migrations, RLS policies and tests run against a single
`postgres:15-alpine` container (`biggest-db`, port 54329) through `DATABASE_URL`.
`supabase/config.toml` exists so the project is describable, but the CLI stack is
not started this phase.

**Alternatives.** `supabase start` (several containers, ~2 GB, GoTrue + Realtime +
Storage); the machine's PostgreSQL 18 service (credentials not available).

**Why.** RLS correctness depends on minimal reproduction: a real Postgres 15, a
real non-superuser role, and nothing else in the way. The `auth` schema is
shimmed by `0003_auth_shim.sql` so `auth.jwt()` returns
`current_setting('request.jwt.claims')` — the same call the Supabase policies
make, so the policy text is identical on both platforms.

**Session evidence.** The container was already running and its `biggest`
database was empty (0 tables) when the session resumed, which made the reset
trivially safe; `db:reset` still took a `pg_dump` first (see D-30).

---

## D-29 · Customers live in `catalog.ts`, not their own file

**Decision.** `customers` is declared in `packages/db/src/schema/catalog.ts`.

**Why.** An attempt to split it into `customers.ts` was made and reverted within
the same session: the table has no dependency on anything in `catalog.ts` beyond
`companies`, and a fourth schema file for one table fragments the export surface
for no benefit. `catalog.ts` already reads as "what the brand sells and to whom".

---

## D-30 · `db:reset` is guarded by a dump, and refuses remote hosts

**Decision.** `reset.mjs` runs `pg_dump` to `dist/db-before-reset-*.sql` whenever
the target database has any tables, and aborts if the dump fails. It refuses a
non-local host unless `ALLOW_REMOTE_RESET=1`.

**Why.** The resume brief forbids a destructive reset without a backup. Encoding
that in the script rather than in a checklist means it cannot be skipped under
time pressure. It fired correctly during this session: the second reset wrote a
dump of the seeded 27-table database before dropping it.

---

## D-31 · RLS identity helpers are `SECURITY DEFINER`

**Decision.** `current_app_metadata()`, `current_company_id()`, `current_role_code()`,
`is_owner()`, `is_super_admin()`, `is_sys_admin()`, `is_device()`,
`current_branch_ids()`, `can_see_company()`, `can_see_branch()` are
`SECURITY DEFINER SET search_path = public, auth`.

**Alternatives.** Plain `STABLE` functions; granting every client role `USAGE ON
SCHEMA auth`.

**Why.** The first live run failed with `permission denied for schema auth`:
Postgres inlines a simple SQL function and resolves its body as the *caller*, so
`anon` needed direct `auth` access. `SECURITY DEFINER` keeps the privilege where
it belongs — the definitions are read-only and take their input solely from
`auth.jwt()`, so the escalation surface is nil. `auth.jwt()` itself is still
granted to `authenticated`/`anon` for completeness.

**Test helper note.** `test.raises()` is deliberately **not** `SECURITY DEFINER`;
making it so would have let it bypass RLS and silently invalidate every negative
assertion.

---

## D-32 · "Refused" in RLS means error *or* zero rows

**Decision.** The `variant_code_links` UPDATE assertion (`RLS f`) passes when the
statement raises **or** when it affects 0 rows.

**Why.** Default deny has two legitimate shapes: no matching policy raises
`insufficient_privilege`, while a policy whose `USING` clause matches nothing
reports `UPDATE 0`. Both leave every printed code untouched, which is the
invariant. Asserting only the exception would have been a false failure — and
did fail on the first run.

---

## D-33 · Invariant 5 protects every version with printed codes, not just the current one

**Decision.** `trg_guard_template_spec_update` freezes `spec` on **any** template
version that has rows in `variant_code_links`, current or not.

**Why.** The first implementation also required `OLD.is_current`. The live test
caught it: the seed's five printed links belong to v1, which is no longer current,
so editing v1's spec succeeded. Spec rule 6 is "a printed code is never
re-interpreted" — a label on a garment in the shop does not care which version is
current today.

**Consequence.** The safe window to change a spec is a version with no printed
codes yet, which is exactly the version-bump flow the spec describes.

---

## D-34 · The seed's current template is structurally derivable

**Decision.** The seed's v2 template has the same three parts as v1 (a version
bump for new values); a template carrying a SEASON or CATEGORY part is exercised
only by the engine tests.

**Why.** Variant invariant 1 rebuilds the code from `(model, colour, size)`.
A SEASON part is not a column on `variants`, so `fn_build_variant_code` cannot
resolve it and correctly returns NULL — which the trigger then rejects. The first
seed attempt used a season-bearing v2 and every variant insert failed, which is
the trigger working as designed. A season-bearing template needs a variant-level
season column, and that is a Phase-3 decision once orders exist.

---

## D-35 · Check-digit algorithm choice for printed SKUs

**Decision.** `appendCheckDigit(body, algo = 'LUHN')`; MOD97 is available and
tested but not used on the seeded SKUs.

**Why.** LUHN catches every single-digit typo and most transpositions, which is
what a human entering a SKU into a terminal actually produces. MOD97 is the right
choice the moment the body contains letters that must not be transposed (season
codes), so it ships alongside rather than being bolted on later.

**Consequence.** The check digit is a separate returned field, never embedded in
`variants.sku` — spec rule 8 — so a printed label and a stored code can never
disagree about where the body ends.

---

# Phase 3 — the transactions domain

## D-36 · Season-bearing code templates: deferred to Phase 5, with the reason it is safe

**Decision.** No `variants.season_id` column is added in Phase 3. A template with a
`SEASON` part remains unsupported for *variant* SKUs and is deferred to Phase 5
(branch agent), recorded here and in PROGRESS.md.

**Why it is safe to defer.** Variant invariant 1 rebuilds the SKU from
`(model, colour, size)` using the current template. A `SEASON` part is not derivable
from a `variants` row, so `fn_build_variant_code` returns NULL and the trigger
rejects the insert — which is what happened during the Phase-2 seed and is the
trigger doing its job. The current seeded templates (v1 and v2) have exactly three
parts: MODEL, COLOR, SIZE. No template in the database today contains a SEASON
part, so **no data is blocked by this decision**.

**Why not option (a).** Adding `variants.season_id` is not a small change: it makes
"variant identity" season-dependent, which changes the uniqueness rule
(`model × colour × size` → `model × colour × size × season`), the price-list
lookup, and every stock query. That is a product decision (does the same shirt in
two seasons share stock?) that belongs with the orders domain, not with a schema
migration made to close a P2.

**Trigger to revisit.** The first template that declares a SEASON part. At that
point: add the column, extend `BuildInput.extra`, extend `fn_build_variant_code`,
and add a test that a season-bearing template round-trips.

---

## D-37 · Invoice numbering: a counter row per (branch, device), taken under `FOR UPDATE`

**Decision.** `invoice_counters(branch_id, device_id, next_seq)` plus
`next_invoice_seq(branch, device)`, which upserts the row and advances it with
`UPDATE ... RETURNING next_seq - 1`. The lock serialises concurrent callers; the
`INSERT ... ON CONFLICT DO NOTHING` makes the very first call for a device safe.

**Alternatives rejected.**

- **(a) One Postgres sequence per (branch, device).** A sequence cannot be created
  inside the transaction that needs it without taking a lock on the catalogue, and
  a lazily created sequence leaks an object per device forever. It also cannot be
  reset with the branch's data.
- **(b) A single global sequence.** Explicitly forbidden by the brief and wrong for
  the domain: two offline devices would interleave, and each branch's invoice
  numbers would have holes — a tax-audit problem in Egypt (§4.13).

**Collision-freedom.** 10,000 allocations round-robin across three devices produce
10,000 distinct `(device, seq)` pairs — assertion `D37 POSITIVE: zero (device, seq)
collisions across 3 devices` in `supabase/tests/transactions.sql`. The proof is a
real concurrent-capable path: the `FOR UPDATE` lock is what makes it hold under
two writers, not merely in a single-threaded test.

**Formatting is separate.** `formatInvoiceNumber()` in `@biggest/core` turns
`(branch, device, seq)` into the printed string from
`sales.invoice_number_format`; it allocates nothing, so the same three numbers can
be rendered differently per branch without touching the counter.

---

## D-38 · "In transit" stock is in neither warehouse

**Decision.** `IN_TRANSIT` posts `TRANSFER_OUT` against the source and nothing
against the destination. `RECEIVED` posts `TRANSFER_IN` against the destination.

**Alternatives.** A virtual `IN_TRANSIT` warehouse that both sides post through.

**Why.** The virtual warehouse is a second place stock can be, and every report
then has to remember to include it — the classic "we have 40 units somewhere" bug.
Debiting the source at ship is also the honest answer to "can this branch sell it?":
it cannot, it is on a truck. The window where the goods are in neither warehouse is
real, bounded, and visible as a transfer in `IN_TRANSIT`.

**Consequence.** `SUM(qty)` over the ledger is the complete stock picture; nothing
is off-ledger. A transfer stuck in transit shows as missing from both ends, which
is exactly what an operator needs to chase.

---

## D-39 · There is no `stock_levels` table

**Decision.** On-hand is `SUM(inventory_movements.qty)` per `(variant, warehouse)`,
exposed as `fn_on_hand()`. No cached level column exists.

**Why.** A cache and a ledger are two truths, and the moment they disagree nobody
knows which to believe. The ledger is append-only and small (6,068 rows for 30 days
of a three-branch chain), so the aggregate is instant. If a report ever needs it, a
*materialised view* is derived and rebuildable — not an independently writable
column.

---

## D-40 · Attendance points are denormalised at write time

**Decision.** `attendance_events.points` stores the value computed from
`attendance.points_*` at the moment of the punch.

**Why.** Points are configurable (spec §4.9: the owner may make red −3 or green
+0.5). If points were computed on read, changing the scheme would silently rewrite
every past month's report. Storing them freezes what the employee was actually
scored under, which is what a payroll dispute needs.

**Consequence.** A retroactive correction is a new correcting event, never an edit
— which invariant 10 already requires.

---

## D-41 · Append-only has exactly one bypass: a seed-mode session GUC

**Decision.** `fn_inventory_movements_append_only`, `fn_block_truncate` and the
attendance equivalent return early when `current_setting('app.seed_mode') = 'on'`.
The seed and the test fixtures set that GUC inside their own transaction. Nothing
else ever does.

**Why a bypass exists at all.** `db:seed` must be re-runnable, and it truncates the
transaction tables. Without an escape hatch the append-only rule would make the seed
impossible to run twice — which is worse than the bypass, because an un-runnable
seed gets "fixed" by deleting the guard.

**Why it is not an owner-bypass hole.** It is a *session* setting, not a privilege:
an application connection never sets it, and a `SECURITY DEFINER` function that
did would be a visible code change. The negative assertions I1 and I10 run without
the GUC and still raise, which is the proof that the guard is real for every normal
path.

**Alternatives rejected.** A `TRUNCATE` privilege granted only to the owner — the
owner is the role the seed uses, so that would also open the hole for every admin
action run as owner. A separate "seed database" — more moving parts for the same
guarantee.

---

## D-42 · `sales.total` is derived in a trigger, not validated

**Decision.** `trg_sales_totals_guard` *assigns* `NEW.total := subtotal −
sale_discount + tax` rather than raising when it disagrees.

**Why.** The first implementation validated. The live test caught the consequence:
a caller changing a discount had to also restate the total, and a caller that
forgot got an error for doing the obvious thing. Deriving makes invariant 4 true by
construction — there is no reachable state where `total` is wrong. `subtotal` is
still *validated* against `Σ line_total`, because that sum belongs to a different
table and cannot be derived inside a header trigger.

**Consequence.** The invoice number, the subtotal and the lines are the inputs;
`total` is output. That is also the right shape for the ETA e-invoice, which must
report a total the system computed rather than one a client supplied.

---

## D-43 · RLS must be re-applied to every table a later migration creates

**Decision.** `0011_transaction_rls.sql` enables `FORCE ROW LEVEL SECURITY` and
adds policies for the 18 Phase-3 tables.

**What went wrong.** `0005_rls.sql` loops over `pg_tables` *at the moment it runs*,
which is the correct way to make "every table" true once. But Phase 3 then created
17 tables that the loop never saw. They had no RLS at all — and because the tables
are owned by the connection the app uses for admin work, an owner-bypass was the
real risk, not merely a missing policy.

**Why the tests did not catch it on the first run.** They did, eventually: the
Phase-2 `RLS d` assertion ("anon SELECT is 0 on every public table") enumerates
`pg_tables` itself, so it covered the new tables the moment they existed — and it
failed. That is the argument for writing assertions that enumerate the catalogue
rather than a hand-maintained list.

**Rule going forward.** Any migration that creates a table must, in the same
migration, enable RLS and add its policies — or `pnpm test:db` will fail on the
anon assertion. A table with no policy is not "secure by default" in a useful
sense: it is invisible to the app and unprotected against the owner.

**Consequence.** The ledger and `attendance_events` are SELECT-only for every
role; writes come from triggers or from a device INSERT policy. `invoice_counters`
has RLS with no policy at all, reachable only through `next_invoice_seq()`
(SECURITY DEFINER).

---
# Phase 4 — API worker (path (a): rebuild-clean)

Phase 4 was started once, aborted mid-flight, and rebuilt from tag `phase3-done`.
The forensic record of the aborted run is `handoff/FORENSIC.md`; the decisions
below are the ones the rebuild is bound by.

---
## D-44 · There is no `0012`; the first Phase-4 migration is `0013`
**Decision.** Phase-4 schema changes start at `0013_api_foundation.sql`. The
number `0012` is never used.

**What was wrong.** Phase 3 closed with a RESUME_POINT that said
`safe_to_resume_at: packages/db/drizzle/0012_*.sql (Phase 4 migrations start
here)`. No such file was ever written — not in the tree, not in any commit, not
in any dump. The applied-migration journal confirms it: `_migrations` goes
`0011_transaction_rls.sql` → `0013_api_foundation.sql`.

**Why it matters.** A resumed session that trusted the note would either create a
phantom `0012` (an empty migration that exists only to satisfy a comment) or
believe `0013` had never run and try to apply it again. Both are avoidable
confusion created by documentation drift, not by code.

**Rule.** `safe_to_resume_at` names a file that **exists on disk** or it names
the directory and the next action. A migration number in prose is not evidence.
**Revisit.** Never.

---
## D-45 · API tests are colocated at `services/api/tests/`
**Decision.** The Worker's vitest suite lives in `services/api/tests/`; the SQL
assertion suites stay in `supabase/tests/`. The brief's `tests/api/` path is not
used.

**Why.** `services/api/vitest.config.ts` already declares
`include: ["tests/**/*.test.ts"]` relative to the package, the package owns its
`setupFiles` and coverage thresholds, and `pnpm --filter @biggest/api test` is
how the suite is invoked. A root `tests/api/` would need a fourth vitest project
root, its own tsconfig path mapping, and would not be covered by
`pnpm --filter`. The SQL suites are a different tool (`psql` + `_assert.sql`) and
already have a home next to the migrations they test.

**Consequence.** `supabase/tests/api_rls.sql` sits beside `rls.sql` and
`transactions.sql`, because it is the same kind of artefact: raw SQL that
impersonates a connection and asserts policy behaviour.
**Revisit.** If a second deployable service is added, each gets its own
`tests/` beside its source.

---
## D-46 · A UTF-8 BOM is prevented by a hook, not by discipline
**Decision.** Three mechanisms, all committed:
1. `.gitattributes` sets `* text=auto eol=lf` (and `binary` for assets), so the
   index is canonical and a Windows checkout stops rewriting every file.
2. `scripts/check-bom.mjs` is installed as `.git/hooks/pre-commit` by
   `pnpm prepare` → `scripts/install-hooks.mjs`. It rejects any staged text file
   whose first three bytes are `EF BB BF`.
3. `scripts/strip-bom.mjs` removes the prefix in place (`--check` for CI).

**What went wrong.** Commit `9a59138` rewrote `package.json` and 21 other
manifests with a PowerShell `ConvertTo-Json` round-trip. The result carried a
BOM, `\u0027`-escaped quotes, `\u003e` for `>`, and 4-space re-indentation. Since
`JSON.parse` rejects a leading U+FEFF, `pnpm build`, `pnpm test:core` and
`pnpm test:api` all failed with `SyntaxError: Unexpected token ''` before
executing one line of application code. The damage is invisible in an editor and
survived a full session.

**Why a hook and not only `.gitattributes`.** `.gitattributes` normalises line
endings; it cannot delete a byte. The BOM has to be rejected at `git add` time,
which is the only moment the repository can still refuse it.

**Why not "be careful".** The corruption came from a *tool*, not a typo: any
future JSON edit done with `ConvertTo-Json` reproduces it exactly. The gate has
to be mechanical.

**Scope exception.** `packages/db/drizzle/meta/_journal.json` keeps its BOM: it
is a Drizzle artefact, our tooling never `JSON.parse`s it, and rewriting a
migration journal to satisfy a lint is a worse trade than leaving it.
**Revisit.** Never; the hook is idempotent and `git commit --no-verify` exists
for a deliberate exception.

---
## D-47 · Auth hashing is PBKDF2-SHA256 at 100 000 iterations

**Decision.** PINs are hashed with PBKDF2-SHA256, 100 000 iterations, via
`crypto.subtle`. Stored form: `$pbkdf2-sha256$<iters>$<salt>$<key>` (base64url).
Legacy `$2a$`/`$2b$` bcrypt rows verify with `bcryptjs` and are **rehashed on the
next successful login**. No stored plaintext is ever accepted.

**Why not argon2id (the original requirement).** It cannot run here:

1. Workers caps CPU (10 ms free). The only Workers-compatible argon2 is a WASM
   build costing ~100 ms per hash.
2. That package (`argon2-browser`) branches on `process.versions.node` *before*
   consulting `loadArgon2WasmBinary`, so under Node/vitest — the test runner — it
   takes a disk-read path and throws. Tests would exercise a different code path
   from production, which is precisely the failure mode this rebuild exists to
   remove.

**Why 100k is enough for a 4-digit PIN.** A 10 000-value space makes hash cost a
brake, not the control. The actual controls are, in order: (a) the server-side
lockout — 5 failures per phone per 15 minutes (D-50); (b) a per-row random salt, so
one precomputation serves one user only; (c) device binding. A 100k-iteration KDF
multiplied by 10 000 candidates and divided by a 15-minute lockout is not an
attack that pays.

**Sub-decisions.**
- **D-47-a** — 100 000 is the maximum Workers permits within its CPU budget.
- **D-47-b** — bcrypt rows stay valid; upgrade happens at login, best-effort, and
  a failed upgrade never fails the login.
- **D-47-c** — a stored value with no recognised prefix is treated as invalid and
  compared against nothing. A plaintext PIN in the database is a data breach that
  must not also become an authentication bypass.

**Verified.** `tests/pin.test.ts` (15 cases), including the bcrypt→PBKDF2
migration and the tamper case.

**Revisit.** If the service moves off Workers, argon2id becomes viable — the format
prefix makes that a migration, not a rewrite.

---
## D-48 · RBAC roles come from the database, not the token

**Decision.** `requirePermission` computes `effective = token roles ∩ user_roles`
on every request, cached per request in a Hono context variable.

**Why.** A JWT is a snapshot. Trusting it means a demoted or dismissed employee
keeps their access for the life of the token, and a stolen token is worth whatever
roles it claims. The intersection makes both halves load-bearing: the token cannot
grant a role the user never had, and revoking a row in `user_roles` takes effect on
the *next request* rather than at the next refresh.

**Cost.** One indexed SELECT per request, not per route — the cache is on the
context, so a route with several `requirePermission` layers pays once.

**Verified.** `tests/rbac-live.test.ts` revokes a role mid-test and asserts the
same token is refused on the next call.

---
## D-49 · `withSystem` is limited to three audited pre-tenant sites

**Decision.** The owner role (which bypasses RLS) is used at exactly three places,
each with a comment naming this decision:

| Site | Why it cannot use `withRole` |
|---|---|
| `auth/login` | the phone is the only input; no tenant is known yet |
| `auth/refresh` | the refresh-token hash is the only input; the row carries the tenant |
| `sync/push` → attendance insert | `attendance_events.user_id` is an FK to `users`, and `users_select` is `NOT is_device()` — a device cannot see the row it references. The application re-establishes the company/branch/user checks the policy encoded before inserting |

**What changed.** The original implementation used `withSystem` at **13** sites,
including `/me`, `/logout` and both 2FA routes — all of which know their tenant.
Nine were moved to `withRole`; the full API suite stayed green, which is the
evidence that the Phase-2/3 policies already permit exactly what those routes need.

**Guard.** `scripts/security-review.ps1` prints the count; §4 of the brief requires
≤ 2, and the third is the documented FK case. Any new `withSystem` must be added to
this table.

---
## D-50 · Login lockout is 5 failures per phone per 15 minutes

**Decision.** `auth/brute-force.ts`: a fixed window, KV-backed when a namespace is
bound and in-process otherwise. Exceeding it returns `429` with `retry_after`.

**Why per phone, not per IP.** The threat is a targeted PIN guess against a known
employee, and shops share one NAT address — an IP-based lock would punish a whole
branch for one attacker.

**Why KV.** The counter must survive an isolate restart; the in-process fallback
exists so a local run and the tests work without a binding, and is documented as
weaker (per isolate).

**Honest limitation.** A distributed attacker can spread attempts across phones to
stay under the per-phone limit. Mitigating that needs a per-ASN bucket, which is a
Phase-6 concern. Recorded rather than hidden.

**Verified.** `tests/brute-force.test.ts` (10 cases, both backends, window expiry).

---
## D-51 · `POST /v1/sync/push` returns 413 for a batch over 100

**Decision.** `413 BATCH_TOO_LARGE`. The route checks the length explicitly even
though the schema could reject it, so the client gets a *named* error rather than a
generic validation failure.

**Why not 400.** The request is well-formed; it is simply too large. 413 is the
status that means that, and the brief specifies it. (An earlier test asserted 400;
the test was corrected, not the contract.)

---
## D-52 · Errors are RFC 7807 with a stable machine-readable `code`

**Decision.** `lib/errors.ts` builds every failure as
`{type, title, status, code, detail, instance}`; `middleware/errors.ts` maps SQLSTATE
onto it (23505→409, 23503→422, 23514/P0001→400 with the raised code, 28000/42501→500
ROLE_MISCONFIGURED, unknown→500). 5xx are logged with the stack; 4xx never are.

**Why.** A client must branch on `code`, never on prose, and a database constraint
must never surface as a 500 — "this phone already exists" is a 409 the UI can show
next to the field, not an incident.

**Verified.** `tests/error-contract.test.ts` (16 cases) plus the SQLSTATE table.

---
## D-53 · `X-Idempotency-Key` is mandatory on writes

**Decision.** Every non-GET requires the header (8–128 `[\w:-]`). Missing → `400
IDEMPOTENCY_KEY_REQUIRED`; invalid → `400 IDEMPOTENCY_KEY_INVALID`; reused with a
different body → `409 IDEMPOTENCY_MISMATCH`; a replay returns the cached response
with `Idempotent-Replayed: true`. The cache key is
`idem:<tenant>:<subject>:<method>:<path>:<key>`, TTL 24 h, KV-backed with an
in-process fallback.

**Why mandatory rather than optional.** A retried write is the normal case for an
offline-first branch agent, and an *optional* idempotency key is one that is
forgotten exactly when it matters. Making it required moves the failure to
development, where it is a 400 with a clear name.

**Why tenant+subject in the key.** Otherwise two users choosing the same key would
share a cached response — one tenant's data returned to another.

**Verified.** `tests/idempotency.test.ts` (7 cases) and `tests/settings-devices.test.ts`.

---

## Phase 5 Part 1 (prompt #6) — decisions taken while unblocking Q2

## D-60 · Q2 is resolved with **Option C**: one SECURITY DEFINER orchestrator per write path

**Context.** `inventory_movements` is append-only and has **no INSERT policy**, and
every ledger trigger (`fn_sale_post_ledger`, `fn_sale_lines_post_on_insert`,
`fn_transfer_post_ledger`) is SECURITY INVOKER. Under `SET LOCAL ROLE
authenticated` — the only mode the Worker may use (D-49) — a sale inserts its
header, the first line fires the ledger write, and the whole transaction dies with
`42501`. A sale therefore could not be posted through the API at all.

**Options considered.** (a) an INSERT policy for `authenticated` on the ledger —
rejected: the ledger is the stock audit trail and the application must not be able
to fabricate history; (b) `SECURITY DEFINER` triggers — rejected: every caller who
can insert a sale line could then write a movement, which is exactly what the
Phase-3 design forbids; (c) one audited entry point per operation.

**Decision.** (c). Migration `0016_security_definer_orchestrators.sql` adds seven
functions — `fn_post_sale`, `fn_cancel_sale`, `fn_transfer_approve`,
`fn_transfer_ship`, `fn_transfer_receive`, `fn_transfer_cancel`,
`fn_create_transfer` — plus two SQL helpers (`fn_claim_company`, `fn_claim_user`,
`fn_claim_is_company_wide`, `fn_branch_in_scope`). Each is `SECURITY DEFINER` with
`SET search_path = public, auth`, reads `company_id` / `user_id` / `branch_ids`
**from `auth.jwt()` and never from a parameter**, rejects with `NO_TENANT_CONTEXT`
or `SCOPE_VIOLATION` before writing, has `EXECUTE` revoked from `PUBLIC` and granted
to `authenticated` only, and never writes `inventory_movements` itself — the
Phase-3 triggers still do, running as the same owner.

**Why the Worker's role is `authenticated` and not `service_role`.** The Worker
connects as the owner and immediately downgrades with `SET LOCAL ROLE
authenticated` (D-49). `authenticated` is therefore the role that must hold
EXECUTE; granting `service_role` would be a second, unused principal.

**Cost accepted.** Business orchestration now lives in PL/pgSQL. It is confined to
orchestration — scope checks, the invoice number, header + lines — and the
arithmetic stays in the Phase-3 triggers. Revisit only if the functions grow
business rules.

**Verified.** `supabase/tests/api_rls.sql` blocks 9–14 and `tests/sales.test.ts` +
`tests/transfers.test.ts`.

## D-61 · A rejected sale must not consume an invoice number

**Decision.** `fn_post_sale` validates *everything it can* before allocating the
number: lines present, device known, scope checked. `next_invoice_seq` is
deliberately **not** rollback-safe (it mimics a sequence, so gaps are expected in
production), which means any rejection *after* allocation burns a number for good.

**Why it matters.** The first implementation allocated first. With a device that
was recreated across test runs the sequence restarted per device and every
rejected attempt still wrote `next_seq`, so the retry collided on
`sales_invoice_number_uq` — once for the whole batch. The symptom looked like a
product bug and was an ordering bug in the function.

**Verified.** `tests/sync.test.ts > sync push — sales and transfers (Phase 5)` (6
cases) fails before the reorder and passes after it.

## D-62 · Per-IP login limit is additive to the per-phone lockout

**Decision.** `POST /v1/auth/login` checks **five attempts per IP per 15 minutes**
*before* the per-phone rule (D-50), then still applies the per-phone lockout. The
counter lives beside the per-phone one (`auth/brute-force.ts`, `login_ip:<ip>`), in
the same KV namespace and with the same reset helper.

**Why additive, not a replacement.** D-50 deliberately chose per-phone because
shops share a NAT, so an IP lock must not be the *primary* control. But a
per-phone rule alone does nothing against one source spraying many phones — the
attack that matters with a public login endpoint. Per-IP is the cheap, broad first
gate; per-phone stays the targeted one.

**Verified.** `tests/login-ratelimit.test.ts` (4 cases: five failures from one
address → `429 RATE_LIMITED` + `retry_after`; the block does not leak to another
address; a valid login passes with room left; the per-phone lockout still fires
when each attempt comes from a different address).

---

## D-66 · The public storefront resolves its tenant from a token, never from the body

**Decision.** A customer placing an online order has no JWT, so there is no
`company_id` for RLS or for the orchestrators. `storefront_tokens` holds a SHA-256
of a per-company token; the public route passes the plaintext to
`fn_resolve_storefront_token`, which finds the ACTIVE row, pins the company in a
**transaction-local** GUC (`app.storefront_company_id`), and returns it.
`fn_create_online_order` reads the GUC first and the JWT second.

**The rule that makes this safe.** `p_company_id` is accepted as an argument *only
to be rejected*: if it disagrees with the trusted source the call raises
`SCOPE_VIOLATION`. A body-supplied company can therefore never select a tenant.

**Why not grant `anon` an INSERT.** Then RLS would have to derive "which company"
from request data — the exact hole the orchestrators exist to close. The token
resolves the tenant *before* any write, and the write still goes through the audited
function.

**Cost, stated plainly.** This is the 4th `withSystem` site (D-49): a public route
holds an owner-role transaction for the duration of the token lookup. It is bounded
to one lookup plus one SECURITY DEFINER call, both pre-tenant by definition, and the
route is rate-limited per token. It is recorded here rather than hidden because
D-49's whole point is that every bypass is named.

**Verified.** `tests/online-orders.test.ts > IGNORES a company_id in the body — the
token decides the tenant`; `api_rls.sql` block 17 (the same assertion at SQL level).

## D-67 · `change_log_select` must honour `branch_scope` (security fix)

**The defect.** The policy was `USING (can_see_company(company_id))` — company only.
`change_log` carries a `branch_scope uuid[]` *precisely* so a DEVICE can be limited
to its own branch, and the pull route filters on it in SQL, but the policy never did.
A device token could therefore read every branch of its company: order numbers,
attendance events, sale ids.

**Why it survived four phases.** The API always filtered in its own `WHERE`, so no
end-to-end test could see it, and `api_rls` block 5 — which was written to catch
exactly this — had never had a branch-scoped row to read. It only fired once the
Phase-5b tests left such rows behind. An assertion that has never had data is not
evidence.

**Decision.** The policy now requires the company AND (`branch_scope IS NULL` OR
owner/sys-admin OR overlap with `current_branch_ids()`). Shipped as `0026`, with a
comment saying why it is a fix rather than a feature.

**Verified.** `api_rls.sql` block 5, now against real out-of-scope rows.

## D-68 · `requireAnyPermission` exists because the matrix is disjoint

**Decision.** A route may gate on *any one* of several permissions. Needed for
attendance correction: a BRANCH_MANAGER holds `attendance.write_own_branch` without
`attendance.write_own`, and a CASHIER the reverse, because the two describe different
powers rather than a ranking. Gating on either alone silently shut one role out (the
cashier got `PERMISSION_DENIED` before the function could give the specific refusal).

**Why not widen the matrix instead.** That would hand managers a cashier's
permission and cashiers a manager's — the opposite of what the split expresses. The
*row-level* rule (whose punch, which day) lives in `fn_correct_attendance`, which is
where it can see the row.

---

## D-69 · Returns own their rules, because no Phase-3 guard exists

**Decision.** `fn_process_return` (0027) implements the whole return contract: the
window, the per-line over-return check, branch scope, stock restoration and the
refund total. Unlike sales, transfers and orders — where Phase-3 triggers own the
arithmetic and the orchestrator only authorises and delegates — `return_documents`
and `return_lines` have **no guards at all** (only `updated_at` and change_log).

**Consequences.** This is the one write path where a bug is not caught by a second
layer, so it carries the heaviest test file (16 cases) and the assertions are the
proof, not a smoke test. Over-return is checked under `FOR UPDATE` on the sale, so
two concurrent partial returns cannot each see the full remaining quantity.

**Rejected.** Adding Phase-3-style triggers for returns would be a schema change to
a frozen table and would not help: the rules need the caller's scope, which a trigger
cannot see.

## D-70 · The cashbox report is one document, and the counts come from the breakdown

**Decision.** `fn_cashbox_report` returns the whole till summary as one JSON object.
The per-kind `sales_count` / `returns_count` / `expenses_count` fields are read
**out of the breakdown array**, not computed separately.

**Why.** The first implementation used `v_by_kind ->> 'EXPENSE'` on an object built
with `jsonb_object_agg`. The `-` operator with an object on both sides *merges*
rather than extracts, so `expenses_count` returned the summed amount (75) instead of
the count (2). Deriving every field from one array means the numbers cannot disagree
with the table the UI renders.

**Second fix in the same function.** An ACCOUNTANT has an empty `branch_ids` by
design (D-48) and holds `cashbox.read` company-wide. A branch-only check refused the
one role whose job is reconciling every till, so the rule is now per role:
accountants/admins are company-wide, a branch manager must be in scope.

## D-71 · `withSystem` down to one call site

**Decision.** Login, refresh-token and attendance lookups moved into
`SECURITY DEFINER` functions (`0030`–`0032`). The single remaining `withSystem` call
is the storefront token resolver (D-66), which genuinely has no identity to work
with.

**Why the brief's "2" became "1".** The brief expected the attendance site to be
removed and assumed login and refresh would remain. Both are the same shape — a
pre-tenant lookup whose input is a hash or a phone — and both are now functions, so
removing them was strictly better than leaving them. Recorded as an improvement
rather than silently meeting the number.

**Guard.** `attendance-refactor.test.ts` walks `services/api/src` and fails if the
call-site count rises above 2, so a future owner-role write cannot be added quietly.

## D-72 · A domain raise must not fail the whole sync batch

**Decision.** The sync push loop now wraps each entry in `try/catch` and reports a
raise as `REJECTED` in place.

**The bug.** The comment said "one transaction per entry: a rejected row cannot
poison its neighbours", but there was no `catch`. Every raise from a function —
`ATTENDANCE_KIND_INVALID`, `ATTENDANCE_USER_OUT_OF_SCOPE`, the Phase-3 double-IN
guard — escaped the loop and failed the entire push with a 400. One malformed
attendance entry took down every good entry beside it, which is the opposite of what
the endpoint documents and of what an offline device needs.

**Why it survived.** Sales and transfers already had their own `try/catch` above the
loop; only the `customers`/`attendance` branch was unguarded, and no test had ever
pushed a *bad* attendance entry alongside a good one.

## D-73 · Per-ASN login limit is additive, and absent without Cloudflare

**Decision.** A third bucket keyed on `CF-Connecting-ASN`, 50 failures per 15
minutes. It is checked *alongside* per-IP and per-phone — all three must pass.

**Why 50 and not 5.** One address is a person or a terminal; one ASN is a carrier
with thousands of subscribers. The bucket exists for the attack neither of the others
can see: a proxy pool rotating both address and phone inside one provider.

**No header, no bucket.** A request without `CF-Connecting-ASN` (local development,
a non-Cloudflare proxy) is not throttled by this rule, rather than every such request
sharing one bucket keyed on the empty string.
