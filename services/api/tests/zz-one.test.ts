import { describe, it } from "vitest";
import { call, deviceToken, loadFixtures, resetAll } from "./harness";
import { randomUUID } from "node:crypto";

describe("DEBUG one push", () => {
  it("pushes and prints the error", async () => {
    await resetAll();
    const f = await loadFixtures();
    const device = await deviceToken("one-push");

    const res = await call("POST", "/v1/sync/push", {
      token: device.token,
      body: {
        entries: [
          {
            client_id: randomUUID(),
            device_id: device.id,
            entity: "attendance_events",
            op: "INSERT",
            payload: {
              branch_id: f.branches[0],
              user_id: f.users.CASHIER.id,
              device_id: device.id,
              kind: "IN",
              status: "ON_TIME",
              points: 1,
              happened_at_device: new Date().toISOString(),
              work_date: "2027-03-01",
            },
          },
        ],
      },
    });
    console.error("PUSH_ONE", res.status, JSON.stringify(await res.json()));
  });
});
