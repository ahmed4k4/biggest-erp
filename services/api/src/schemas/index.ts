import { z } from "zod";

/**
 * Request schemas — one per body or query the API accepts.
 *
 * Every route validates with `zValidator`, so a handler can treat its input as
 * trusted and no route can read `c.req.json()` directly (D-51).
 */

/* ─────────────────────────────────── auth ───────────────────────────────── */

export const LoginBody = z.object({
  phone: z.string().min(6).max(20),
  pin: z.string().regex(/^\d{4,8}$/, "PIN must be 4-8 digits"),
});

export const RefreshBody = z.object({
  refresh_token: z.string().min(20),
});

export const LogoutBody = z.object({
  refresh_token: z.string().min(20).optional(),
  all_sessions: z.boolean().optional(),
});

export const TwoFactorVerifyBody = z.object({
  code: z.string().regex(/^\d{6}$/, "code must be 6 digits"),
});

/* ────────────────────────────────── grants ──────────────────────────────── */

export const GrantRequestBody = z.object({
  feature: z.string().min(3).max(120),
  scope: z.record(z.string(), z.union([z.string(), z.number()])).default({}),
  reason: z.string().min(5).max(500),
});

export const GrantApproveBody = z.object({
  expires_in_minutes: z
    .number()
    .int()
    .positive()
    .max(60 * 24 * 30)
    .default(60),
  uses: z.number().int().positive().max(100).default(1),
});

export const GrantRejectBody = z.object({
  reason: z.string().min(3).max(500),
});

export const GrantListQuery = z.object({
  status: z.enum(["PENDING", "APPROVED", "USED", "EXPIRED", "REJECTED"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

/* ────────────────────────────────── devices ─────────────────────────────── */

export const DeviceRegisterBody = z.object({
  branch_id: z.string().uuid().optional(),
  kind: z.enum(["BRANCH_AGENT", "SERVER_AGENT", "BROWSER"]).default("BRANCH_AGENT"),
  label: z.string().min(2).max(100),
  fingerprint: z.string().max(200).optional(),
});

/* ──────────────────────────────────── sync ──────────────────────────────── */

export const SyncEntry = z.object({
  client_id: z.string().uuid(),
  device_id: z.string().uuid(),
  entity: z.string().min(2).max(60),
  op: z.enum(["INSERT", "UPDATE", "DELETE"]),
  payload: z.record(z.string(), z.unknown()),
  client_created_at: z.string().datetime().optional(),
});

export const SyncPushBody = z.object({
  entries: z.array(SyncEntry).min(1),
});

export const SyncPullQuery = z.object({
  cursor: z.coerce.number().int().min(0).default(0),
  // The schema accepts up to the column-width sanity bound; the route enforces
  // the contractual page size (MAX_PULL_LIMIT) so overshoot gets a named error.
  limit: z.coerce.number().int().min(1).max(1000).default(500),
});

/* ─────────────────────────────── read endpoints ─────────────────────────── */

export const PageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});

export const ModelListQuery = PageQuery.extend({
  category_id: z.string().uuid().optional(),
  q: z.string().max(100).optional(),
});

export const CustomerSearchQuery = PageQuery.extend({
  q: z.string().min(1).max(100).optional(),
});

/* ────────────────────────────────── settings ────────────────────────────── */

export const SettingVersionBody = z.object({
  payload: z.unknown(),
});

/* ─────────────────────────────── cross-field rules ──────────────────────── */

/** 100 entries per push (brief §6). Exported so the route and the test agree. */
export const MAX_PUSH_BATCH = 100;

/** Contractual page size for GET /v1/sync/pull (brief §6). */
export const MAX_PULL_LIMIT = 500;
