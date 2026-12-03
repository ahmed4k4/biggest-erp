/**
 * Shared test harness.
 *
 * A test "acts as" a real database user: the user row exists, its roles are the
 * rows that RLS reads, and the token is signed from those rows. That means a
 * permission test fails if either the matrix or the database disagrees — which
 * is the point.
 *
 * The harness also owns the fixtures: one company's users, plus a second
 * company (ACME) so cross-tenant assertions have a real other tenant.
 */
import { createApp } from "../src/app";
import { TEST_ENV, testKV } from "./setup";
import { getSql, resetSql } from "../src/db/client";
import { hashToken, signAccessToken } from "../src/auth/tokens";
import { newDeviceToken } from "../src/auth/tokens";
import bcrypt from "bcryptjs";
import type { Role } from "../src/rbac/matrix";

export const app = createApp();

export interface TestContext {
  DATABASE_URL: string;
  JWT_SECRET: string;
  JWT_ISSUER: string;
  JWT_AUDIENCE: string;
  CORS_ORIGINS: string;
  ENVIRONMENT: string;
  IDEMPOTENCY_KV: unknown;
  RATELIMIT_KV: unknown;
  [key: string]: unknown;
}

export const ENV = {
  ...(TEST_ENV as unknown as Record<string, unknown>),
  IDEMPOTENCY_KV: testKV,
  RATELIMIT_KV: testKV,
} as Record<string, unknown>;

/* ─────────────────────────────── fixtures ──────────────────────────────── */

export interface Fixtures {
  companyId: string;
  otherCompanyId: string;
  branches: string[];
  otherBranchId: string;
  users: Record<
    string,
    { id: string; phone: string; pin: string; roles: Role[]; branchIds: string[] }
  >;
}

let fixtures: Fixtures | null = null;

const PIN = "1234";
const PIN_HASH = bcrypt.hashSync(PIN, 4);

/**
 * Build the test world once per file. Uses the seeded BIGGEST company and adds
 * one user per role plus a second tenant.
 */
export async function loadFixtures(): Promise<Fixtures> {
  if (fixtures) return fixtures;

  const sql = getSql(TEST_ENV);

  const companies = await sql<{ id: string; slug: string }[]>`
    SELECT id, slug FROM companies WHERE slug IN ('biggest', 'acme') ORDER BY slug
  `;
  const companyRow = companies.find((c) => c.slug === "biggest");
  const companyId = companyRow?.id;
  let otherCompanyId = companies.find((c) => c.slug === "acme")?.id;

  if (!companyId) throw new Error("Seed missing: company 'biggest' not found. Run pnpm db:seed.");

  // A second tenant for cross-company assertions.
  if (!otherCompanyId) {
    const created = await sql<{ id: string }[]>`
      INSERT INTO companies (name_ar, name_en, slug) VALUES ('أكمي', 'ACME', 'acme') RETURNING id
    `;
    otherCompanyId = created[0]!.id;
  }

  const branches = await sql<{ id: string }[]>`
    SELECT id FROM branches WHERE company_id = ${companyId}::uuid ORDER BY code
  `;
  const branchIds = branches.map((b) => b.id);

  const otherBranches = await sql<{ id: string }[]>`
    SELECT id FROM branches WHERE company_id = ${otherCompanyId!}::uuid LIMIT 1
  `;
  let otherBranchId = otherBranches[0]?.id;
  if (!otherBranchId) {
    const created = await sql<{ id: string }[]>`
      INSERT INTO branches (company_id, code, name_ar, name_en, city_ar, city_en)
      VALUES (${otherCompanyId!}::uuid, 'ACM', 'أكمي', 'ACME', 'القاهرة', 'Cairo')
      RETURNING id
    `;
    otherBranchId = created[0]!.id;
  }

  // ACME needs a category/model so cross-company reads have something to hide.
  const acmeModel = await sql<{ id: string }[]>`
    SELECT id FROM models WHERE company_id = ${otherCompanyId!}::uuid LIMIT 1
  `;
  if (acmeModel.length === 0) {
    const cat = await sql<{ id: string }[]>`
      INSERT INTO categories (company_id, slug, name_ar, name_en)
      VALUES (${otherCompanyId!}::uuid, 'acme-cat', 'أكمي', 'ACME cat') RETURNING id
    `;
    await sql`
      INSERT INTO models (company_id, code, name_ar, name_en, category_id, sale_price)
      VALUES (${otherCompanyId!}::uuid, '9001', 'موديل أكمي', 'ACME Model', ${cat[0]!.id}::uuid, 100000)
    `;
  }

  // One user per role, with a fixed phone suffix so re-runs are stable.
  const roleUsers: Record<
    string,
    { id: string; phone: string; pin: string; roles: Role[]; branchIds: string[] }
  > = {};
  const roleDefs: { role: Role; owner?: boolean; branches: string[] }[] = [
    { role: "SYS_SUPER_ADMIN", owner: true, branches: [] },
    { role: "SYS_ADMIN", branches: [] },
    { role: "BRANCH_MANAGER", branches: [branchIds[0]!] },
    { role: "WAREHOUSE_KEEPER", branches: [branchIds[0]!] },
    { role: "ACCOUNTANT", branches: [] },
    { role: "CASHIER", branches: [branchIds[0]!] },
  ];

  let index = 1;
  for (const def of roleDefs) {
    index += 1;
    const phone = `+2010000000${String(index).padStart(2, "0")}`;

    const existing = await sql<{ id: string }[]>`
      SELECT id FROM users WHERE phone = ${phone} LIMIT 1
    `;

    let userId = existing[0]?.id;
    if (!userId) {
      const created = await sql<{ id: string }[]>`
        INSERT INTO users (company_id, phone, full_name_ar, full_name_en, pin_hash, is_owner)
        VALUES (
          ${companyId}::uuid, ${phone}, ${`مستخدم ${def.role}`}, ${`Test ${def.role}`},
          ${PIN_HASH}, ${def.owner ?? false}
        )
        RETURNING id
      `;
      userId = created[0]!.id;

      await sql`
        INSERT INTO user_roles (company_id, user_id, role_code)
        VALUES (${companyId}::uuid, ${userId}::uuid, ${def.role}::text::role_code)
        ON CONFLICT DO NOTHING
      `;

      for (const branchId of def.branches) {
        await sql`
          INSERT INTO user_branches (company_id, user_id, branch_id)
          VALUES (${companyId}::uuid, ${userId}::uuid, ${branchId}::uuid)
          ON CONFLICT DO NOTHING
        `;
      }
    }

    roleUsers[def.role] = {
      id: userId!,
      phone,
      pin: PIN,
      roles: [def.role],
      branchIds: def.branches,
    };
  }

  fixtures = {
    companyId: companyId!,
    otherCompanyId: otherCompanyId!,
    branches: branchIds,
    otherBranchId: otherBranchId!,
    users: roleUsers,
  };
  return fixtures;
}

/** Sign a token for a role's fixture user. `DEVICE` uses a real device token. */
export async function tokenFor(role: Role): Promise<string> {
  if (role === "DEVICE") {
    const device = await deviceToken("rbac-device-principal");
    return device.token;
  }
  const f = await loadFixtures();
  const user = f.users[role];
  if (!user) throw new Error(`No fixture for role ${role}`);
  return signAccessToken(TEST_ENV, {
    sub: user.id,
    app_metadata: {
      company_id: f.companyId,
      user_id: user.id,
      roles: [role],
      branch_ids: user.branchIds,
      is_owner: role === "SYS_SUPER_ADMIN",
    },
  });
}

/**
 * Register a device (as the owner) and return a device token + its id.
 *
 * The *label* carries a random suffix, and that is deliberate. The invoice number
 * is `<branch>-<device.label>-<seq>` and `sales_branch_device_seq_uq` is unique,
 * while the test database is a long-lived container that every run appends to.
 * Before this, a second run created a second device called `sync-device-a`; the
 * sale then allocated sequence 1 again and the batch failed with
 * `sales_invoice_number_uq` — a test defect that looked exactly like a product
 * bug. A unique label per run makes every run independent without ever deleting
 * a row.
 */
export async function deviceToken(
  label = "test-device",
): Promise<{ id: string; token: string }> {
  const ownerToken = await tokenFor("SYS_SUPER_ADMIN");
  const f = await loadFixtures();
  const rawToken = newDeviceToken();
  const hash = await hashToken(rawToken);
  const uniqueLabel = `${label.slice(0, 24)}-${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 5)}`;

  const sql = getSql(TEST_ENV);
  const rows = await sql<{ id: string }[]>`
    INSERT INTO devices (company_id, branch_id, kind, token_hash, label, status)
    VALUES (${f.companyId}::uuid, ${f.branches[0]!}::uuid, 'BRANCH_AGENT', ${hash}, ${uniqueLabel}, 'ACTIVE')
    RETURNING id
  `;
  const deviceId = rows[0]!.id;

  const token = await signAccessToken(TEST_ENV, {
    sub: deviceId,
    app_metadata: {
      company_id: f.companyId,
      user_id: deviceId,
      roles: ["DEVICE"],
      branch_ids: [f.branches[0]!],
      branch_id: f.branches[0]!,
      device_id: deviceId,
    },
  });

  void ownerToken;
  return { id: deviceId, token };
}

/* ───────────────────────────── request helpers ─────────────────────────── */

let idemCounter = 0;

export interface RequestOptions {
  token?: string;
  body?: unknown;
  idempotencyKey?: string | null;
  headers?: Record<string, string>;
}

export async function call(
  method: string,
  path: string,
  options: RequestOptions = {},
): Promise<Response> {
  const headers: Record<string, string> = { ...options.headers };

  if (options.token) headers["Authorization"] = `Bearer ${options.token}`;

  const isWrite = method !== "GET" && method !== "HEAD";
  if (isWrite) {
    // Every write needs a key; tests opt out explicitly with `null`.
    if (options.idempotencyKey === undefined) {
      idemCounter += 1;
      headers["X-Idempotency-Key"] = `test-${Date.now()}-${idemCounter}`;
    } else if (options.idempotencyKey !== null) {
      headers["X-Idempotency-Key"] = options.idempotencyKey;
    }
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
  }

  return app.request(
    path,
    {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    },
    ENV as unknown as Record<string, unknown>,
  ) as Promise<Response>;
}

/** Reset the connection pool + caches between files. */
export async function resetAll(): Promise<void> {
  fixtures = null;
  await resetSql();
  testKV.clear();
}
