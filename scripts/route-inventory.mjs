// route-inventory.mjs — print every mounted route with its middleware chain.
//
// The point is that docs/API.md is generated from the source rather than from
// memory: a route added without `requireAuth`/`requirePermission` shows up here
// as a gap, immediately.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = "services/api/src";
const FILES = [
  ...readdirSync(join(ROOT, "auth"))
    .filter((f) => f === "routes.ts")
    .map((f) => join(ROOT, "auth", f)),
  ...readdirSync(join(ROOT, "routes"))
    .filter((f) => f.endsWith(".ts"))
    .map((f) => join(ROOT, "routes", f)),
];

// The mount points, from app.ts.
const MOUNTS = {
  authRoutes: "/v1/auth",
  catalogRoutes: "/v1",
  branchRoutes: "/v1",
  customerRoutes: "/v1",
  grantRoutes: "/v1/grants",
  deviceRoutes: "/v1/devices",
  syncRoutes: "/v1/sync",
  settingRoutes: "/v1/settings",
};

const rows = [];
for (const file of FILES) {
  const text = readFileSync(file, "utf8");
  const routerName = text.match(/export const (\w+Routes) = new Hono/)?.[1];
  if (!routerName) continue;
  const mount = MOUNTS[routerName] ?? "(unmounted)";

  // `router.get("/path", mw, mw, handler)` possibly across lines.
  const re = new RegExp(
    `${routerName}\\.(get|post|patch|put|delete)\\(\\s*"([^"]+)"([\\s\\S]*?)\\n\\s*\\);`,
    "g",
  );
  for (const m of text.matchAll(re)) {
    const [, method, path, body] = m;
    const auth = body.includes("requireAuth") ? "required" : "PUBLIC";
    const perm = body.match(/requirePermission\("([^"]+)"\)/)?.[1] ?? "-";
    const dev = body.includes("requireDevice") ? "device" : "any";
    const fullPath = `${mount}${path === "/" ? "" : path}`;
    rows.push({ method: method.toUpperCase(), path: fullPath, auth, perm, dev });
  }
}

rows.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
for (const r of rows) {
  console.log(
    `${r.method.padEnd(6)} ${r.path.padEnd(38)} auth=${r.auth.padEnd(8)} perm=${r.perm.padEnd(28)} caller=${r.dev}`,
  );
}
console.log(`\n${rows.length} routes`);
console.log(`PUBLIC (unauthenticated): ${rows.filter((r) => r.auth === "PUBLIC").length}`);
