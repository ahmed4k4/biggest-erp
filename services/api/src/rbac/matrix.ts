/**
 * The RBAC matrix — one table, every route reads it (D-47).
 *
 * Route handlers never write `role === "CASHIER"` checks. A route declares a
 * permission, and `requirePermission` consults this map. That is what keeps the
 * rules auditable: one screen shows every role's reach.
 *
 * Permissions are `resource.action` strings. "Own" scopes (`sales.read_own`)
 * are enforced by RLS (branch scope), not here — the matrix answers "may this
 * role attempt it at all", and the database answers "which rows".
 */

export const ROLES = [
  "SYS_SUPER_ADMIN",
  "SYS_ADMIN",
  "BRANCH_MANAGER",
  "WAREHOUSE_KEEPER",
  "ACCOUNTANT",
  "CASHIER",
  "DEVICE",
] as const;

export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  "catalog.read",
  "customers.read",
  "customers.write",
  "sales.read",
  "sales.write",
  "returns.write",
  "transfers.read",
  "transfers.write",
  "orders.read",
  "orders.write",
  "returns.read",
  "returns.write",
  "inventory.read",
  "inventory.write",
  "receipts.write",
  "attendance.read",
  "attendance.write_own",
  "attendance.write_own_branch",
  "cashbox.read",
  "cashbox.read_own",
  "cashbox.write",
  "expenses.write",
  "finance.read",
  "reports.branch",
  "reports.company",
  "settings.read",
  "settings.write",
  "settings.owner_only",
  "grants.request",
  "grants.read_own",
  "grants.read_all",
  "grants.approve",
  "devices.read",
  "devices.register",
  "devices.disable",
  "devices.disable_by_other",
  "users.read",
  "sync.push",
  "sync.pull",
  "devices.heartbeat",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const ADMIN_SCOPE = new Set<Permission>(PERMISSIONS);
/** SYS_ADMIN is everything except the three owner-reserved actions. */
const SYS_ADMIN = new Set<Permission>(
  PERMISSIONS.filter(
    (p) =>
      p !== "settings.owner_only" && p !== "grants.approve" && p !== "devices.disable_by_other",
  ),
);

export const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  SYS_SUPER_ADMIN: ADMIN_SCOPE,

  SYS_ADMIN,

  BRANCH_MANAGER: new Set<Permission>([
    "catalog.read",
    "customers.read",
    "customers.write",
    "sales.read",
    "sales.write",
    "returns.write",
    "transfers.read",
    "inventory.read",
    "attendance.read",
    "attendance.write_own_branch",
    "orders.read",
    "orders.write",
    "returns.read",
    "returns.write",
    "cashbox.read",
    "cashbox.write",
    "settings.read",
    "grants.request",
    "grants.read_own",
    "devices.read",
    "reports.branch",
  ]),

  WAREHOUSE_KEEPER: new Set<Permission>([
    "catalog.read",
    "inventory.read",
    "inventory.write",
    "transfers.read",
    "transfers.write",
    "receipts.write",
    "settings.read",
    "grants.request",
    "grants.read_own",
  ]),

  ACCOUNTANT: new Set<Permission>([
    "finance.read",
    "reports.company",
    "cashbox.read",
    "orders.read",
    "expenses.write",
    "catalog.read",
    "customers.read",
    "sales.read",
    "settings.read",
    "grants.request",
    "grants.read_own",
  ]),

  CASHIER: new Set<Permission>([
    "catalog.read",
    "sales.read",
    "sales.write",
    "customers.read",
    "customers.write",
    "attendance.write_own",
    "cashbox.read_own",
    "returns.write",
    "settings.read",
    "grants.request",
    // A cashier may *see their own* grants (e.g. a discount override they asked
    // for) and may consume one; `grants.read_all` is what they must not have.
    "grants.read_own",
  ]),

  DEVICE: new Set<Permission>([
    "catalog.read",
    "customers.read",
    "sync.push",
    "sync.pull",
    "devices.heartbeat",
    "settings.read",
  ]),
};

/** Does `role` hold `permission`? Unknown roles hold nothing. */
export function hasPermission(role: string, permission: Permission): boolean {
  const set = ROLE_PERMISSIONS[role as Role];
  return set ? set.has(permission) : false;
}

/** True when ANY of the caller's roles grants the permission. */
export function hasAnyPermission(roles: readonly string[], permission: Permission): boolean {
  return roles.some((role) => hasPermission(role, permission));
}

/** The union of a role set's permissions — used by /auth/me. */
export function permissionsOf(roles: readonly string[]): Permission[] {
  const out = new Set<Permission>();
  for (const role of roles) {
    const set = ROLE_PERMISSIONS[role as Role];
    if (set) for (const p of set) out.add(p);
  }
  return [...out].sort();
}

/**
 * Which setting levels a role may *read*.
 * A cashier sees FREE keys only; an owner sees everything. Kept beside the
 * matrix so "who can see a setting" and "who can act" are reviewed together.
 */
export const SETTING_READ_LEVELS: Record<Role, ReadonlySet<string>> = {
  SYS_SUPER_ADMIN: new Set(["FREE", "NEEDS_GRANT", "OWNER_ONLY"]),
  SYS_ADMIN: new Set(["FREE", "NEEDS_GRANT", "OWNER_ONLY"]),
  BRANCH_MANAGER: new Set(["FREE", "NEEDS_GRANT"]),
  WAREHOUSE_KEEPER: new Set(["FREE"]),
  ACCOUNTANT: new Set(["FREE", "NEEDS_GRANT"]),
  CASHIER: new Set(["FREE"]),
  DEVICE: new Set(["FREE"]),
};
