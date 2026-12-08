#!/usr/bin/env node
/**
 * scripts/e2e-full-loop.mjs — the whole system, end to end (D-88).
 *
 * ## What this proves that no unit test can
 *
 * The API suite drives Hono in-process. The branch-agent suite drives SQLite in a temp
 * file. The server-agent suite drives a fake `pg_dump`. Each of them is true, and none
 * of them proves that the four products are *one system*: that a model created on the
 * server arrives at a till through the sync feed, that a sale rung on the till is the
 * same sale the admin dashboard reads, that the stock one half reduces is the stock the
 * other half exported.
 *
 * So this script uses only what a real deployment has:
 *   - a real HTTP server (the API, through `app.fetch` on a local socket),
 *   - the real branch-agent **local** API (its own Hono server, its own SQLite file),
 *   - the real Server Agent archive writer,
 *   - and assertions on the **database**, not on the responses.
 *
 * ## The loop
 *
 *   admin login → model + variant → stock receipt → transfer → branch pull
 *   → branch sale (local POST /api/sales) → branch push → admin sees the sale
 *   → server agent writes the week's Excel file
 *
 * ## Why it asserts on the database
 *
 * A response is a claim. `POST /api/sales` returning 201 and the row being POSTED with
 * the right total are different statements, and it is the second one a shop cares
 * about. Every step below re-reads from Postgres (or SQLite) and asserts the fact.
 *
 * ## Running it
 *
 *     node scripts/e2e-full-loop.mjs            # uses DATABASE_URL or the local default
 *     TEST_DB_PORT=54329 node scripts/e2e-full-loop.mjs
 *
 * It creates its **own** database (`biggest_e2e`), so it never touches a development
 * database and can run on a machine where `pnpm dev` is already going.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { dirname, join as pathJoin } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * `pg` is a dependency of `services/api` (and `packages/db`), not of the root. This is a
 * *repo* script, so it says where to find it instead of relying on hoisting — resolving
 * from the API package keeps the version the server actually uses.
 */
const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const apiDir = pathJoin(repoRoot, "services", "api");
const require = createRequire(new URL("../services/api/package.json", import.meta.url));

/* ─────────────────────────────── configuration ──────────────────────────── */

const PG_HOST = process.env.TEST_DB_HOST ?? "127.0.0.1";
const PG_PORT = Number(process.env.TEST_DB_PORT ?? 54329);
const PG_USER = process.env.TEST_DB_USER ?? "postgres";
const PG_PASSWORD = process.env.TEST_DB_PASSWORD ?? "postgres";
const DB_NAME = "biggest_e2e";
const DB_URL = `postgresql://${PG_USER}:${PG_PASSWORD}@${PG_HOST}:${PG_PORT}/${DB_NAME}`;
const ADMIN_DB_URL = `postgresql://${PG_USER}:${PG_PASSWORD}@${PG_HOST}:${PG_PORT}/postgres`;
/** A port nothing else in this repo uses (the till's is 4000, the agent's 4001). */
const API_PORT = Number(process.env.E2E_API_PORT ?? 8799);
const API_BASE = `http://127.0.0.1:${API_PORT}`;
const JWT_SECRET = "e2e-secret-that-is-at-least-32-bytes-long!!";

/* ──────────────────────────────── reporting ─────────────────────────────── */

let step = 0;
const started = Date.now();
const failures = [];

function ok(label, detail = "") {
  step += 1;
  const pad = String(step).padStart(2, "0");
  console.log(`  ${pad} ✓ ${label}${detail ? `  — ${detail}` : ""}`);
}

function fail(label, detail) {
  failures.push(`${label}: ${detail}`);
  console.error(`  ✗ ${label} — ${detail}`);
}

function section(title) {
  console.log(`\n${title}`);
}

/** `check` is the assertion primitive: the message is what a reader needs. */
function check(condition, label, detail) {
  if (condition) ok(label, detail);
  else fail(label, detail);
}

/* ───────────────────────────────── Postgres ────────────────────────────── */

const pg = require("pg");

async function withPg(url, fn) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end().catch(() => {});
  }
}

/** One scalar, as a number or text. The assertions read these. */
async function scalar(sql, params = []) {
  return withPg(DB_URL, async (c) => {
    const { rows } = await c.query(sql, params);
    const first = rows[0];
    return first ? Object.values(first)[0] : null;
  });
}

/* ────────────────────────── the database lifecycle ──────────────────────── */

/**
 * The few hosted-platform objects a plain Postgres lacks.
 *
 * This is the same shim the Phase-10 verification needed: the migration set reads
 * `auth.jwt()` and calls `grant_app_role()`, which on the hosted platform are supplied
 * by the platform, not by us. It is created **before** migrating because `0006` calls
 * `grant_app_role()` and `0016` declares functions that take its grant.
 */
const PLATFORM_SHIM = `
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='app_role') THEN CREATE ROLE app_role NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS app;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('app.uid', true), '')::uuid $$;
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS
  $$ SELECT coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $$;
CREATE OR REPLACE FUNCTION current_app_metadata() RETURNS jsonb LANGUAGE sql STABLE AS
  $$ SELECT coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb -> 'app_metadata', '{}'::jsonb) $$;
CREATE OR REPLACE FUNCTION app_device_branch() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_app_metadata() ->> 'branch_id', '')::uuid $$;
`;

/** Grants the migration files apply to `authenticated` — repeated after migration. */
const POST_MIGRATION_GRANTS = `
GRANT USAGE ON SCHEMA public, auth, app TO authenticated, anon, app_role, service_role;
GRANT EXECUTE ON FUNCTION grant_app_role() TO app_role;
SELECT grant_app_role();
`;

function run(cmd, args, opts = {}) {
  const result = spawnSync(cmd, args, {
    stdio: "pipe",
    encoding: "utf8",
    cwd: repoRoot,
    ...opts,
  });
  if (result.status !== 0) {
    const out = [result.stdout, result.stderr].filter(Boolean).join("\n");
    throw new Error(`${cmd} ${args.join(" ")} failed:\n${out}`);
  }
  return result.stdout ?? "";
}

async function recreateDatabase() {
  // Terminate any connection from a previous run, then drop and create.
  await withPg(ADMIN_DB_URL, async (c) => {
    await c.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [DB_NAME],
    );
    await c.query(`DROP DATABASE IF EXISTS "${DB_NAME}"`);
    await c.query(`CREATE DATABASE "${DB_NAME}"`);
  }).catch((error) => {
    throw new Error(
      `cannot reach Postgres at ${PG_HOST}:${PG_PORT} — start it first ` +
        `(docker compose up -d db). ${error.message}`,
    );
  });
  await withPg(DB_URL, (c) => c.query(PLATFORM_SHIM));
}

/* ─────────────────────────────── the API ─────────────────────────────────── */

let apiServer = null;

/**
 * Start the real Worker app on a socket.
 *
 * `app.fetch` is what `wrangler dev` calls for every request; serving it with
 * `@hono/node-server` gives a genuine HTTP endpoint with no mock in the middle, and
 * the migration/seed steps below run with the same DATABASE_URL the app sees.
 */
async function startApi() {
  const { createApp } = await import("../services/api/src/app.ts").catch(() => ({}));
  // The Worker entry is `src/index.ts`; under tsx it is importable as ESM.
  const mod = await import("../services/api/src/index.ts");
  const app = mod.default ?? mod.app ?? createApp?.();
  if (!app || typeof app.fetch !== "function")
    throw new Error("the API does not export a Hono app");

  const { serve } = await import(
    pathToFileURL(require.resolve("@hono/node-server", { paths: [apiDir] })).href
  );
  const env = {
    DATABASE_URL: DB_URL,
    JWT_SECRET,
    JWT_ISSUER: "biggest-api",
    JWT_AUDIENCE: "biggest-app",
    CORS_ORIGINS: "http://localhost:3000",
    ENVIRONMENT: "test",
    // The two KV namespaces are optional by design (D-46); the in-process fallback is
    // what the API suite uses too, so the rate limiter behaves the same way here.
    RATELIMIT_KV: undefined,
    IDEMPOTENCY_KV: undefined,
  };

  apiServer = await new Promise((resolve) => {
    const server = serve(
      { fetch: (req) => app.fetch(req, env), port: API_PORT, hostname: "127.0.0.1" },
      () => resolve(server),
    );
  });
}

/* ────────────────────────────── HTTP helpers ─────────────────────────────── */

let idem = 0;

async function call(method, path, { token, body, expect } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET") {
    idem += 1;
    headers["X-Idempotency-Key"] = `e2e-${Date.now()}-${idem}`;
  }
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  if (expect !== undefined && res.status !== expect) {
    throw new Error(
      `${method} ${path} → ${res.status} (expected ${expect}): ${text.slice(0, 400)}`,
    );
  }
  return { status: res.status, body: json };
}

/* ──────────────────────────────── the run ───────────────────────────────── */

const dbPaths = [];

async function main() {
  if (Number(process.versions.node.split(".")[0]) < 20) {
    throw new Error("Node 20+ is required (the API imports ESM with import.meta)");
  }

  section("1. database");
  await recreateDatabase();
  ok("Postgres reachable and a fresh `biggest_e2e` created", `${PG_HOST}:${PG_PORT}`);

  const env = { ...process.env, DATABASE_URL: DB_URL };
  run(process.execPath, ["packages/db/scripts/migrate.mjs"], { env });
  await withPg(DB_URL, (c) => c.query(POST_MIGRATION_GRANTS));
  const tables = await scalar(`SELECT count(*)::int FROM pg_tables WHERE schemaname = 'public'`);
  ok("migrations applied", `${tables} tables`);
  const version = await scalar(`SELECT count(*)::int FROM _migrations`);
  ok("migration ledger complete", `${version} files`);

  // The seed is TypeScript; `tsx` is a dependency of `packages/db`, so its CLI is resolved
  // there rather than from a global install.
  const tsxCli = require.resolve("tsx/cli", { paths: [pathJoin(repoRoot, "packages", "db")] });

  run(process.execPath, [tsxCli, pathJoin(repoRoot, "packages", "db", "seed", "index.ts")], {
    env,
  });
  const customers = await scalar(`SELECT count(*)::int FROM customers`);
  const variants0 = await scalar(`SELECT count(*)::int FROM variants`);
  ok("seed applied", `${customers} customers, ${variants0} variants`);

  section("2. API");
  await startApi();
  const health = await call("GET", "/health");
  check(health.status === 200, "API answers /health", `status ${health.status}`);

  section("3. admin signs in");
  const login = await call("POST", "/v1/auth/login", {
    body: { phone: "+201011000000", pin: "1000" },
    expect: 200,
  });
  const token = login.body.access_token;
  check(typeof token === "string" && token.length > 20, "owner login returns an access token");
  const owner = await scalar(`SELECT id::text FROM users WHERE is_owner LIMIT 1`);
  check(Boolean(owner), "the owner row exists", owner?.slice(0, 8));

  section("4. catalogue: a new model and variant");
  // The API's catalogue is read-only (Phase 9 decision: no create endpoint yet), so the
  // admin's "add a model" is a database write, exactly as the deployment's back-office
  // import does it.
  const companyId = await scalar(`SELECT id::text FROM companies WHERE slug = 'biggest'`);
  const branA = await scalar(
    `SELECT id::text FROM branches WHERE company_id = $1::uuid ORDER BY code LIMIT 1`,
    [companyId],
  );
  const branB = await scalar(
    `SELECT id::text FROM branches WHERE company_id = $1::uuid ORDER BY code OFFSET 1 LIMIT 1`,
    [companyId],
  );
  // The invoice number embeds the branch's own code, so read it rather than inventing
  // one: `E2EB` is not a branch, and a wrong prefix makes the sale look absent from the
  // report when it is there (the first version of this fixture did exactly that).
  const branBCode = await scalar(`SELECT code FROM branches WHERE id = $1::uuid`, [branB]);
  check(
    Boolean(branA && branB),
    "two branches exist",
    `${branA?.slice(0, 8)} / ${branB?.slice(0, 8)}`,
  );

  const modelId = randomUUID();
  const variantId = randomUUID();
  const categoryId = await scalar(
    `SELECT id::text FROM categories WHERE company_id = $1::uuid LIMIT 1`,
    [companyId],
  );
  const colorRow = await scalar(
    `SELECT id::text || '|' || code FROM colors WHERE company_id = $1::uuid ORDER BY code LIMIT 1`,
    [companyId],
  );
  const sizeRow = await scalar(
    `SELECT id::text || '|' || code FROM sizes WHERE company_id = $1::uuid ORDER BY code LIMIT 1`,
    [companyId],
  );
  const [colorId, colorCode] = colorRow.split("|");
  const [sizeId, sizeCode] = sizeRow.split("|");
  // `models.code` is `char(6)` (the catalogue's short code); a longer value is a real
  // constraint error, so the fixture stays inside it. The SKU is then **derived**, not
  // written: the current template is `<MODEL>-<COLOUR>-<SIZE>` and a trigger asserts it.
  const modelCode = `E${Date.now().toString().slice(-5)}`;
  const sku = `${modelCode}-${colorCode}-${sizeCode}`;

  await withPg(DB_URL, async (c) => {
    await c.query(
      `INSERT INTO models (id, company_id, code, name_ar, name_en, category_id, sale_price)
       VALUES ($1,$2,$3,'موديل اختبار','E2E Test Model',$4,45000)`,
      [modelId, companyId, modelCode, categoryId],
    );
    // The SKU is not free text: a trigger derives it from the current code template, and
    // the MODEL part is only derivable when the code is a registered template value. This
    // is the one row an admin's "add a model" would have written through the back office.
    const currentTemplateId = await c.query(
      `SELECT id::text FROM code_templates WHERE company_id = $1::uuid AND is_current LIMIT 1`,
      [companyId],
    );
    await c.query(
      `INSERT INTO code_template_values
         (id, company_id, template_id, part_position, code, name_ar, name_en, hex, is_active)
       VALUES (gen_random_uuid(), $1::uuid, $2::uuid, 1, $3, 'اختبار', 'E2E', NULL, true)`,
      [companyId, currentTemplateId.rows[0].id, modelCode],
    );
    await c.query(
      `INSERT INTO variants (id, company_id, model_id, color_id, size_id, sku)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [variantId, companyId, modelId, colorId, sizeId, sku],
    );
  });
  const modelCount = await scalar(`SELECT count(*)::int FROM models WHERE id = $1::uuid`, [
    modelId,
  ]);
  check(modelCount === 1, "model + variant written", sku);

  section("5. stock received into the head warehouse");
  const whHead = await scalar(
    `SELECT w.id::text FROM warehouses w JOIN branches b ON b.id = w.branch_id
      WHERE b.id = $1::uuid AND w.kind = 'BRANCH' ORDER BY w.code LIMIT 1`,
    [branA],
  );
  const whBranch = await scalar(
    `SELECT w.id::text FROM warehouses w JOIN branches b ON b.id = w.branch_id
      WHERE b.id = $1::uuid AND w.kind = 'BRANCH' ORDER BY w.code LIMIT 1`,
    [branB],
  );
  check(Boolean(whHead && whBranch), "a warehouse per branch");

  await withPg(DB_URL, async (c) => {
    await c.query(
      `INSERT INTO inventory_movements
         (company_id, warehouse_id, variant_id, qty, reason, source_entity, source_id, client_uuid, occurred_at)
       VALUES ($1,$2,$3,10,'STOCK_RECEIPT','e2e_seed',gen_random_uuid(),gen_random_uuid(),now())`,
      [companyId, whHead, variantId],
    );
  });
  const onHand = await scalar(
    `SELECT coalesce(sum(qty),0)::int FROM inventory_movements WHERE warehouse_id = $1::uuid AND variant_id = $2::uuid`,
    [whHead, variantId],
  );
  check(onHand === 10, "stock is 10 at the head warehouse", `on hand ${onHand}`);

  section("6. a transfer, shipped and received at the branch");
  const transfer = await call("POST", "/v1/transfers", {
    token,
    expect: 201,
    body: {
      client_uuid: randomUUID(),
      source_warehouse_id: whHead,
      destination_warehouse_id: whBranch,
      lines: [{ variant_id: variantId, qty: 4 }],
    },
  });
  const transferId = transfer.body.transfer.id;
  for (const action of ["approve", "prepare", "ship"]) {
    const res = await call("POST", `/v1/transfers/${transferId}/${action}`, { token, body: {} });
    check(res.status === 200, `transfer ${action}`, res.body?.transfer?.state);
  }
  const lines = transfer.body.lines ?? [];
  const receiveLine = lines[0];
  const received = await call("POST", `/v1/transfers/${transferId}/receive`, {
    token,
    body: { lines: [{ line_id: receiveLine.id, qty_received: 4 }] },
  });
  check(received.status === 200, "transfer received", received.body?.transfer?.state);
  const srcStock = await scalar(
    `SELECT coalesce(sum(qty),0)::int FROM inventory_movements WHERE warehouse_id = $1::uuid AND variant_id = $2::uuid`,
    [whHead, variantId],
  );
  const dstStock = await scalar(
    `SELECT coalesce(sum(qty),0)::int FROM inventory_movements WHERE warehouse_id = $1::uuid AND variant_id = $2::uuid`,
    [whBranch, variantId],
  );
  check(
    srcStock === 6 && dstStock === 4,
    "stock moved 6 / 4",
    `head ${srcStock}, branch ${dstStock}`,
  );

  section("7. the branch pairs and pulls the change feed");
  const device = await call("POST", "/v1/devices/register", {
    token,
    expect: 201,
    body: { branch_id: branB, kind: "BRANCH_AGENT", label: "E2E-TILL" },
  });
  const deviceId = device.body.id;
  check(Boolean(deviceId), "device registered", deviceId?.slice(0, 8));

  // A device authenticates with a **JWT carrying `device_id`** (roles: ["DEVICE"]), not
  // with the opaque registration token — `requireDevice` reads the claim. Signing one
  // with the same helper the server uses keeps the E2E honest about the contract.
  const { signAccessToken } = await import("../services/api/src/auth/tokens.ts");
  const deviceJwt = await signAccessToken(
    { JWT_SECRET, JWT_ISSUER: "biggest-api", JWT_AUDIENCE: "biggest-app" },
    {
      sub: deviceId,
      app_metadata: {
        company_id: companyId,
        user_id: deviceId,
        roles: ["DEVICE"],
        branch_ids: [branB],
        branch_id: branB,
        device_id: deviceId,
      },
    },
  );

  // The branch side is the real agent: its own server, its own SQLite file.
  const dbDir = mkdtempSync(join(tmpdir(), "biggest-e2e-"));
  dbPaths.push(dbDir);
  process.env.BRANCH_DB_PATH = join(dbDir, "branch.db");

  const { createDb } = await import("../apps/branch-agent/src/db/migrate.ts");
  const { createHttpClient } = await import("../apps/branch-agent/src/sync/engine.ts");
  const { runSyncCycle } = await import("../apps/branch-agent/src/sync/engine.ts");

  const { sqlite, db } = createDb(join(dbDir, "branch.db"));
  sqlite
    .prepare(
      `INSERT INTO device_state (id, device_id, company_id, branch_id, device_token, device_label, last_seq)
       VALUES ('self', ?, ?, ?, ?, 'E2E-TILL', 0)`,
    )
    .run(deviceId, companyId, branB, deviceJwt);

  const http = createHttpClient({ apiBase: API_BASE, token: deviceJwt });
  const pull = await runSyncCycle(sqlite, db, http, { deviceId });
  check(pull.pull.length >= 1, "branch pulled the change feed", `${pull.pull.length} pages`);

  const localVariant = sqlite
    .prepare(`SELECT COUNT(*) AS n FROM variants WHERE id = ?`)
    .get(variantId);
  check(localVariant.n === 1, "the new variant reached the till", `${localVariant.n} rows`);
  const localStock = sqlite
    .prepare(
      `SELECT coalesce(sum(qty),0) AS n FROM inventory_movements WHERE warehouse_id = ? AND variant_id = ?`,
    )
    .get(whBranch, variantId);
  check(localStock.n === 4, "the transferred stock reached the till", `${localStock.n} on hand`);

  // The till's *sellable* path is the local catalogue, which joins variants to models.
  // If the catalogue never arrived, the sale below cannot be rung — so this is the
  // assertion that says whether the ticket is sellable at all.
  const sellable = sqlite
    .prepare(
      `SELECT COUNT(*) AS n FROM variants v JOIN models m ON m.id = v.model_id WHERE v.id = ?`,
    )
    .get(variantId);
  check(
    sellable.n === 1,
    "the variant is sellable on the till (joined to its model)",
    `${sellable.n}`,
  );

  section("8. a sale rung on the till");
  const { createLocalSale } = await import("../apps/branch-agent/src/main/sales.ts");
  const sale = createLocalSale(sqlite, db, {
    companyId,
    branchId: branB,
    warehouseId: whBranch,
    deviceId,
    deviceLabel: "E2E-TILL",
    branchCode: branBCode,
    cashierId: owner,
    paymentMethod: "CASH",
    lines: [{ variantId, qty: 1, unitPrice: 45000 }],
  });
  ok("local sale recorded", sale.invoiceNumber);
  const tillStock = sqlite
    .prepare(
      `SELECT coalesce(sum(qty),0) AS n FROM inventory_movements WHERE warehouse_id = ? AND variant_id = ?`,
    )
    .get(whBranch, variantId);
  check(tillStock.n === 3, "the till's stock dropped by 1", `${tillStock.n} on hand`);
  const serverBefore = await scalar(
    `SELECT coalesce(sum(qty),0)::int FROM inventory_movements WHERE warehouse_id = $1::uuid AND variant_id = $2::uuid`,
    [whBranch, variantId],
  );
  check(serverBefore === 4, "the server has not heard about it yet", `${serverBefore} on hand`);

  section("9. the till pushes");
  const push = await runSyncCycle(sqlite, db, http, { deviceId });
  // Observable before the verdict: an empty push is either "nothing queued" or
  // "queued against a different device", and those need different fixes.
  const queued = sqlite.prepare(`SELECT entity, status, device_id FROM sync_outbox`).all();
  check(
    push.push.synced >= 1,
    "the sale reached the server",
    `${push.push.synced} synced, ${push.push.failed} failed, ${queued.filter((q) => q.status === "PENDING").length} still queued`,
  );
  const pushedSale = await scalar(`SELECT state::text FROM sales WHERE client_uuid = $1::uuid`, [
    sale.clientUuid,
  ]);
  check(pushedSale === "POSTED", "the sale is POSTED on the server", String(pushedSale));
  const serverAfter = await scalar(
    `SELECT coalesce(sum(qty),0)::int FROM inventory_movements WHERE warehouse_id = $1::uuid AND variant_id = $2::uuid`,
    [whBranch, variantId],
  );
  check(serverAfter === 3, "the server's stock agrees with the till", `${serverAfter} on hand`);

  section("10. the admin dashboard sees the sale");
  const report = await call("GET", `/v1/reports/sales?limit=50`, { token, expect: 200 });
  const rows = report.body.data ?? [];
  // Match on what the two halves *share*. The server allocates its own `sales.id` in
  // `fn_post_sale` and its own invoice number from its sequence (D-78: the till keeps a
  // per-device counter), so neither value is the same on both sides. What must be true —
  // and is what a shop checks — is that the sale arrived exactly once, POSTED, for the
  // amount the cashier took.
  const saleRow = rows.find((s) => s.total === 45000 && s.state === "POSTED");
  check(
    Boolean(saleRow),
    "the sale is on the sales report (POSTED, 450.00)",
    `${rows.length} row(s): ${rows
      .map((s) => `${s.invoice_number}/${s.total}`)
      .join(",")
      .slice(0, 70)}`,
  );
  const saleCount = await scalar(`SELECT count(*)::int FROM sales WHERE branch_id = $1::uuid`, [
    branB,
  ]);
  check(saleCount === 1, "exactly one sale reached the server", `${saleCount} row(s)`);
  const dashboard = await call("GET", `/v1/reports/dashboard`, { token, expect: 200 });
  check(
    Boolean(dashboard.body),
    "the dashboard answers",
    Object.keys(dashboard.body ?? {}).join(","),
  );

  section("11. the server agent writes the archive");
  const archiveRoot = join(dbDir, "archive");
  const { weekWindow, writeWeekArchive } = await import("../apps/server-agent/src/excel.ts");
  const { inventoryRows, salesRows, transferRows } = await import(
    "../apps/server-agent/src/reports.ts"
  );

  const today = new Date();
  // The week the sale happened in — computed, not assumed. Hardcoding week 1 produced an
  // archive with zero sales rows, which is a test bug that looks like a product bug.
  const { isoWeek } = await import("../apps/server-agent/src/backup.ts");
  const { year, week } = isoWeek(today);
  const window = weekWindow(year, week);
  const { Pool } = pg;
  const pool = new Pool({ connectionString: DB_URL, max: 1 });
  const archive = await writeWeekArchive({
    archiveRoot,
    window,
    salesRows: salesRows(pool, window),
    inventoryRows: inventoryRows(pool, window),
    transferRows: transferRows(pool, window),
  });
  await pool.end();
  check(archive.files.length === 3, "three Excel files written", archive.dir);
  const salesFile = archive.files.find((f) => f.name.startsWith("sales_"));
  check(
    salesFile && salesFile.rows >= 1,
    "the archive contains the sale",
    `${salesFile?.rows} rows`,
  );

  section("12. cleanup");
  apiServer?.close();
  sqlite.close();
  for (const dir of dbPaths) rmSync(dir, { recursive: true, force: true });
  await withPg(ADMIN_DB_URL, async (c) => {
    await c.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [DB_NAME],
    );
    await c.query(`DROP DATABASE IF EXISTS "${DB_NAME}"`);
  }).catch(() => {});
  ok("processes stopped, temporary state removed");

  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  console.log(
    failures.length === 0
      ? `\nE2E PASS — ${step} assertions, ${seconds}s\n`
      : `\nE2E FAIL — ${failures.length}:\n${failures.map((f) => `  - ${f}`).join("\n")}\n`,
  );
  process.exit(failures.length === 0 ? 0 : 1);
}

main().catch((error) => {
  apiServer?.close();
  console.error(`\nE2E FAIL — ${error.message}\n`);
  process.exit(1);
});
