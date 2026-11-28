import { defineConfig } from "drizzle-kit";

/**
 * Drizzle Kit configuration.
 *
 * `generate` writes SQL migrations to `packages/db/drizzle/`; `migrate` applies
 * them. The connection string comes from `DATABASE_URL`, which points at the
 * disposable Docker Postgres in development (see D-21) and at Supabase in
 * production.
 *
 * The schema is authored with `drizzle-orm/pg-core` for types, but the
 * authoritative DDL — constraints, partial unique indexes, and the five
 * invariant triggers — lives in hand-written SQL migrations under
 * `supabase/migrations/`, because Drizzle cannot express `CREATE TRIGGER` or a
 * `WHERE is_current = true` partial index declaratively.
 */
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema/index.ts",
  out: "./drizzle",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:54329/biggest",
  },
  strict: true,
  verbose: true,
});
