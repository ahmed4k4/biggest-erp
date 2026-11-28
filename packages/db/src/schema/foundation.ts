import {
  boolean,
  char,
  index,
  inet,
  integer,
  jsonb,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { pgTable } from "drizzle-orm/pg-core";
import {
  createdAt,
  deletedAt,
  deviceKindEnum,
  deviceStatusEnum,
  grantStatusEnum,
  roleCodeEnum,
  settingLevelEnum,
  settingValueTypeEnum,
  updatedAt,
  warehouseKindEnum,
} from "./_columns";

/**
 * Foundation domain — tenancy, people, machines and bookkeeping.
 *
 * Every table here except `companies` carries `company_id`. `companies` is the
 * root of tenancy: its `id` *is* the tenant key that every RLS policy compares
 * against `auth.jwt() -> app_metadata -> company_id`.
 */

/* ══════════════════════════════════════════════════════════════════════════
 * companies — the tenant root
 * ══════════════════════════════════════════════════════════════════════════ */
export const companies = pgTable("companies", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** Trading name, Arabic first (the brand is Arabic-first). */
  nameAr: text("name_ar").notNull(),
  nameEn: text("name_en").notNull(),
  /** Short slug used in URLs and storage paths, e.g. `biggest`. */
  slug: varchar("slug", { length: 40 }).notNull().unique(),
  /**
   * Brand metadata. Kept as JSON rather than columns because it is display-only
   * and changes shape with each marketing cycle; the canonical logo path is the
   * `logoKey` value.
   */
  brand: jsonb("brand")
    .$type<{ logoKey?: string; taglineAr?: string; taglineEn?: string; primaryColor?: string }>()
    .notNull()
    .default({}),
  /** Egyptian tax registration number, when supplied. */
  taxId: varchar("tax_id", { length: 40 }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: deletedAt(),
});

/* ══════════════════════════════════════════════════════════════════════════
 * branches — physical retail locations
 * ══════════════════════════════════════════════════════════════════════════ */
export const branches = pgTable(
  "branches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    /** Three-letter branch code used on receipts, e.g. `CAI`. */
    code: char("code", { length: 3 }).notNull(),
    nameAr: text("name_ar").notNull(),
    nameEn: text("name_en").notNull(),
    cityAr: text("city_ar").notNull(),
    cityEn: text("city_en").notNull(),
    /** IANA timezone. Never a local-time column — see D-24. */
    timezone: varchar("timezone", { length: 64 }).notNull().default("Africa/Cairo"),
    addressAr: text("address_ar"),
    addressEn: text("address_en"),
    phone: varchar("phone", { length: 20 }),
    /** Display order in lists and pickers. */
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (table) => [
    // A branch code is unique per company, not globally.
    uniqueIndex("branches_company_code_uq").on(table.companyId, table.code),
    index("branches_company_idx").on(table.companyId),
  ],
);

/* ══════════════════════════════════════════════════════════════════════════
 * warehouses — stock locations (MAIN / BRANCH / ONLINE)
 * ══════════════════════════════════════════════════════════════════════════ */
export const warehouses = pgTable(
  "warehouses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    /**
     * A `BRANCH` warehouse belongs to a branch; `MAIN` and `ONLINE` do not, so
     * this is nullable by design. A CHECK constraint enforces the pairing — see
     * migration 0002 (`warehouses_branch_kind_ck`).
     */
    branchId: uuid("branch_id").references(() => branches.id, { onDelete: "restrict" }),
    kind: warehouseKindEnum("kind").notNull(),
    code: varchar("code", { length: 12 }).notNull(),
    nameAr: text("name_ar").notNull(),
    nameEn: text("name_en").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (table) => [
    uniqueIndex("warehouses_company_code_uq").on(table.companyId, table.code),
    index("warehouses_branch_idx").on(table.branchId),
    index("warehouses_company_kind_idx").on(table.companyId, table.kind),
  ],
);

/* ══════════════════════════════════════════════════════════════════════════
 * users — staff, identified by E.164 phone
 * ══════════════════════════════════════════════════════════════════════════ */
export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    /**
     * E.164 phone — the natural key. `+201012345678`, never a local form.
     * Normalisation happens at the application boundary; the unique index below
     * is what makes the three-format seed data resolvable to one identity.
     */
    phone: varchar("phone", { length: 20 }).notNull(),
    fullNameAr: text("full_name_ar").notNull(),
    fullNameEn: text("full_name_en").notNull(),
    /** bcrypt hash of the 4-digit terminal PIN. Never the PIN itself. */
    pinHash: text("pin_hash").notNull(),
    /** bcrypt hash for console login; null for cashiers who never log in. */
    passwordHash: text("password_hash"),
    /** The owner bypasses row filters in RLS. At most one per company. */
    isOwner: boolean("is_owner").notNull().default(false),
    /** TOTP secret, encrypted by the app before storage. */
    twoFactorSecret: text("two_factor_secret"),
    /** Preferred UI language. */
    locale: varchar("locale", { length: 5 }).notNull().default("ar"),
    isActive: boolean("is_active").notNull().default(true),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (table) => [
    uniqueIndex("users_phone_uq").on(table.phone),
    index("users_company_idx").on(table.companyId),
    index("users_company_active_idx").on(table.companyId, table.isActive),
  ],
);

/* ══════════════════════════════════════════════════════════════════════════
 * roles — the seven fixed roles (seeded, not editable)
 * ══════════════════════════════════════════════════════════════════════════ */
export const roles = pgTable("roles", {
  /** The enum value *is* the key — `role_code` is the natural primary key. */
  code: roleCodeEnum("code").primaryKey(),
  nameAr: text("name_ar").notNull(),
  nameEn: text("name_en").notNull(),
  descriptionAr: text("description_ar"),
  descriptionEn: text("description_en"),
  /** Higher = more authority. Used for "at least this role" checks. */
  rank: integer("rank").notNull(),
  createdAt: createdAt(),
});

/* ══════════════════════════════════════════════════════════════════════════
 * user_roles — role assignments
 * ══════════════════════════════════════════════════════════════════════════ */
export const userRoles = pgTable(
  "user_roles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roleCode: roleCodeEnum("role_code")
      .notNull()
      .references(() => roles.code, { onDelete: "restrict" }),
    grantedBy: uuid("granted_by").references(() => users.id, { onDelete: "set null" }),
    grantedAt: timestamp("granted_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (table) => [
    // A user holds a given role at most once.
    uniqueIndex("user_roles_user_role_uq").on(table.userId, table.roleCode),
    index("user_roles_user_idx").on(table.userId),
    index("user_roles_role_idx").on(table.roleCode),
  ],
);

/* ══════════════════════════════════════════════════════════════════════════
 * user_branches — branch scope (the join RLS reads on every branch-scoped row)
 * ══════════════════════════════════════════════════════════════════════════ */
export const userBranches = pgTable(
  "user_branches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("user_branches_user_branch_uq").on(table.userId, table.branchId),
    // RLS reads this in both directions, so both are indexed.
    index("user_branches_user_idx").on(table.userId),
    index("user_branches_branch_idx").on(table.branchId),
  ],
);

/* ══════════════════════════════════════════════════════════════════════════
 * permission_grants — one-time authorisation for a sensitive action
 * ══════════════════════════════════════════════════════════════════════════ */
export const permissionGrants = pgTable(
  "permission_grants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    /** Feature key, e.g. `settings.discount_cap` or `code_template.restructure`. */
    feature: text("feature").notNull(),
    /** What the grant applies to: `{ branchId?, entityId?, templateVersion? }`. */
    scope: jsonb("scope").$type<Record<string, string | number>>().notNull().default({}),
    status: grantStatusEnum("status").notNull().default("PENDING"),
    /** How many times the grant may still be redeemed. */
    usesRemaining: integer("uses_remaining").notNull().default(1),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    requestedBy: uuid("requested_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    approvedBy: uuid("approved_by").references(() => users.id, { onDelete: "restrict" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    reason: text("reason").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    // The grants screen filters by status and orders by expiry.
    index("grants_company_status_idx").on(table.companyId, table.status, table.expiresAt),
    index("grants_feature_idx").on(table.companyId, table.feature),
    index("grants_requested_by_idx").on(table.requestedBy),
    index("grants_approved_by_idx").on(table.approvedBy),
  ],
);

/* ══════════════════════════════════════════════════════════════════════════
 * settings_registry — the catalogue of every setting key
 * ══════════════════════════════════════════════════════════════════════════ */
export const settingsRegistry = pgTable(
  "settings_registry",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Dotted key, e.g. `tax.rate` or `inventory.online_policy`. */
    key: text("key").notNull().unique(),
    labelAr: text("label_ar").notNull(),
    labelEn: text("label_en").notNull(),
    descriptionAr: text("description_ar"),
    descriptionEn: text("description_en"),
    level: settingLevelEnum("level").notNull(),
    valueType: settingValueTypeEnum("value_type").notNull(),
    defaultValue: jsonb("default_value").notNull(),
    /** Optional JSON Schema that a stored value must satisfy. */
    jsonSchema: jsonb("json_schema").$type<Record<string, unknown>>(),
    /** Group shown in the settings screen. */
    groupKey: varchar("group_key", { length: 40 }).notNull().default("general"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("settings_registry_group_idx").on(table.groupKey, table.sortOrder)],
);

/* ══════════════════════════════════════════════════════════════════════════
 * settings_versions — append-only history of setting values
 * ══════════════════════════════════════════════════════════════════════════ */
export const settingsVersions = pgTable(
  "settings_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    /** References `settings_registry.key` — FK added in migration 0002. */
    registryKey: text("registry_key").notNull(),
    version: integer("version").notNull(),
    payload: jsonb("payload").notNull(),
    /** When this value takes effect (allows scheduled changes). */
    effectiveAt: timestamp("effective_at", { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    /** The grant that authorised this change, when the level required one. */
    grantId: uuid("grant_id").references(() => permissionGrants.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (table) => [
    // Version numbers are per key, per company.
    uniqueIndex("settings_versions_key_version_uq").on(table.companyId, table.registryKey, table.version),
    // "current value" = newest version that has taken effect.
    index("settings_versions_lookup_idx").on(table.companyId, table.registryKey, table.effectiveAt),
    index("settings_versions_key_idx").on(table.registryKey),
  ],
);

/* ══════════════════════════════════════════════════════════════════════════
 * devices — machines that sync
 * ══════════════════════════════════════════════════════════════════════════ */
export const devices = pgTable(
  "devices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    branchId: uuid("branch_id").references(() => branches.id, { onDelete: "restrict" }),
    kind: deviceKindEnum("kind").notNull(),
    /** sha256 of the device token; the token itself is never stored. */
    tokenHash: text("token_hash").notNull(),
    label: text("label").notNull(),
    fingerprint: text("fingerprint"),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    status: deviceStatusEnum("status").notNull().default("ACTIVE"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("devices_token_uq").on(table.tokenHash),
    index("devices_branch_idx").on(table.branchId),
    index("devices_company_status_idx").on(table.companyId, table.status),
  ],
);

/* ══════════════════════════════════════════════════════════════════════════
 * audit_log — who did what, when
 * ══════════════════════════════════════════════════════════════════════════ */
export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "restrict" }),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    deviceId: uuid("device_id").references(() => devices.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id"),
    before: jsonb("before").$type<Record<string, unknown>>(),
    after: jsonb("after").$type<Record<string, unknown>>(),
    ip: inet("ip"),
    ua: text("ua"),
    createdAt: createdAt(),
  },
  (table) => [
    index("audit_log_company_created_idx").on(table.companyId, table.createdAt),
    index("audit_log_entity_idx").on(table.companyId, table.entity, table.entityId),
    index("audit_log_actor_idx").on(table.actorUserId, table.createdAt),
  ],
);
