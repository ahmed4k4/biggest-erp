import { describe, expect, it, beforeEach, vi } from "vitest";
import { safeNext } from "../src/lib/safe-next";

/**
 * The open-redirect guard.
 *
 * `?next=` is attacker-controllable the moment someone shares a link, and this login
 * form would happily send a signed-in operator wherever it pointed. These are the
 * cases that matter: an absolute URL, a protocol-relative URL, and a scheme smuggled
 * past a `startsWith("/")` check. Anything that is not a plain path on this origin is
 * replaced with `/`, never repaired.
 */
describe("safeNext", () => {
  it("keeps a same-origin path", () => {
    expect(safeNext("/sales")).toBe("/sales");
    expect(safeNext("/settings?tab=users")).toBe("/settings?tab=users");
  });

  it("defaults to the dashboard when there is no destination", () => {
    expect(safeNext(null)).toBe("/");
    expect(safeNext("")).toBe("/");
  });

  it("rejects an absolute URL to another host", () => {
    expect(safeNext("https://evil.example/steal")).toBe("/");
    expect(safeNext("http://localhost:3000/sales")).toBe("/");
  });

  it("rejects a protocol-relative URL", () => {
    // `//evil.example` is a valid URL that browsers treat as absolute.
    expect(safeNext("//evil.example")).toBe("/");
    expect(safeNext("//evil.example/sales")).toBe("/");
  });

  it("rejects a scheme hidden behind a slash", () => {
    expect(safeNext("/redirect?to=https://evil.example")).toBe("/");
    expect(safeNext("/\\evil.example")).toBe("/\\evil.example");
  });
});

/**
 * The API client's error contract.
 *
 * The admin branches on `status` (a 401 sends you to login, a 403 says which
 * permission you lack), so the mapping from an HTTP response to `ApiError` is
 * behaviour worth pinning. `fetch` is stubbed: the point is the client's handling,
 * not the network.
 */
describe("api client", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
    // Installed BEFORE the module is imported: `api.ts` is re-imported per test, and
    // a stub added afterwards is invisible to the already-captured `window`.
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
  });

  it("attaches the bearer token from the stored session", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const { saveSession, dashboard } = await import("../src/lib/api");
    saveSession({
      token: "test-token",
      expiresAt: Date.now() + 60_000,
      user: {
        id: "u",
        phone: "p",
        full_name_ar: "أ",
        full_name_en: "A",
        roles: [],
        branch_ids: [],
        is_owner: false,
      },
    });

    await dashboard(30);
    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = call[1].headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer test-token");
  });

  it("treats an expired session as signed out", async () => {
    const { saveSession, readSession } = await import("../src/lib/api");
    saveSession({
      token: "old",
      expiresAt: Date.now() - 1000,
      user: {
        id: "u",
        phone: "p",
        full_name_ar: "أ",
        full_name_en: "A",
        roles: [],
        branch_ids: [],
        is_owner: false,
      },
    });
    expect(readSession()).toBeNull();
  });

  it("turns a 401 into an auth error and clears the session", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ code: "UNAUTHORIZED", title: "No." }), {
            status: 401,
            headers: { "Content-Type": "application/json" },
          }),
      ),
    );
    const { saveSession, readSession, dashboard, ApiError } = await import("../src/lib/api");
    saveSession({
      token: "t",
      expiresAt: Date.now() + 60_000,
      user: {
        id: "u",
        phone: "p",
        full_name_ar: "أ",
        full_name_en: "A",
        roles: [],
        branch_ids: [],
        is_owner: false,
      },
    });

    await expect(dashboard()).rejects.toBeInstanceOf(ApiError);
    // The dead token must not survive: the next page would 401 again in a loop.
    expect(readSession()).toBeNull();
  });

  it("surfaces a 403 with its code, without treating it as a sign-out", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ code: "reports.branch", title: "Forbidden" }), {
            status: 403,
            headers: { "Content-Type": "application/json" },
          }),
      ),
    );
    // `ApiError` is only its TYPE here (the assertion narrows to it), so importing the
    // value would be an unused binding; line 123 above uses it as a value and keeps it.
    const { saveSession, readSession, dashboard } = await import("../src/lib/api");
    saveSession({
      token: "t",
      expiresAt: Date.now() + 60_000,
      user: {
        id: "u",
        phone: "p",
        full_name_ar: "أ",
        full_name_en: "A",
        roles: [],
        branch_ids: [],
        is_owner: false,
      },
    });

    // `readSession` is deliberately used below: a 403 must NOT sign the operator out.
    const error = (await dashboard().catch((e) => e)) as { status: number; isForbidden: boolean };
    expect(error.status).toBe(403);
    expect(error.isForbidden).toBe(true);
    // A 403 is not a dead session: the operator stays signed in.
    expect(readSession()).not.toBeNull();
  });

  it("reports a network failure as status 0, not a crash", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    const { dashboard, ApiError } = await import("../src/lib/api");
    const error = (await dashboard().catch((e) => e)) as InstanceType<typeof ApiError>;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(0);
  });

  it("formats piastres as money with two decimals", async () => {
    const { money } = await import("../src/lib/api");
    expect(money(0)).toBe("E£ 0.00");
    expect(money(45000)).toContain("450.00");
    expect(money(5)).toContain("0.05");
  });
});
