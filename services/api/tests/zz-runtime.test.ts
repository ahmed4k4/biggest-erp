import { describe, it } from "vitest";
import { loadFixtures, resetAll, deviceToken } from "./harness";
import { getSql } from "../src/db/client";
import { TEST_ENV } from "./setup";

describe("DEBUG runtime ids", () => {
  it("prints fixture vs device ids at runtime", async () => {
    await resetAll();
    const f = await loadFixtures();
    const device = await deviceToken("runtime-ids");

    const sql = getSql(TEST_ENV);
    const branch = await sql<{ id: string; code: string }[]>`
      SELECT id, code FROM branches WHERE id = ${f.branches[0]!}::uuid
    `;
    const dev = await sql<{ branch_id: string; company_id: string }[]>`
      SELECT branch_id, company_id FROM devices WHERE id = ${device.id}::uuid
    `;
    const user = await sql<{ id: string; company_id: string }[]>`
      SELECT id, company_id FROM users WHERE id = ${f.users.CASHIER.id}::uuid
    `;

    console.error("FIXTURE_BRANCH", JSON.stringify(branch[0]));
    console.error("DEVICE", JSON.stringify(dev[0]));
    console.error("CASHIER", JSON.stringify(user[0]));
    console.error("COMPANY", f.companyId);
  });
});
