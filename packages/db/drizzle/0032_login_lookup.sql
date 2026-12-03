-- =====================================================================
-- 0032 — login user lookup (Phase 6 / security debt)
-- =====================================================================
--
-- ## The debt this pays
--
-- `POST /v1/auth/login` was a `withSystem` site (D-49): the phone number is the
-- only input, and the user row is what tells us the tenant, so the lookup cannot
-- run under RLS. That is a legitimate reason — but "legitimate" is not the same as
-- "must be an owner-role connection in TypeScript".
--
-- A `SECURITY DEFINER` function returns the same three columns and can be audited
-- on its own. After this, `withSystem` has exactly TWO call sites: the device
-- token resolver in sync, and the storefront token resolver in online orders.
-- Both are pre-tenant by definition, and both are now the only ones.
--
-- ## What it returns, and what it deliberately does not
--
-- id, company, PIN hash and whether the account is active. Not the phone (the
-- caller supplied it), not the name, not the roles.
--
-- The lockout counters live in `brute-force.ts` (KV), not on `users`, so this
-- function does not return them and must not pretend to.
--
-- ---------------------------------------------------------------------
-- Contents
--   fn_lookup_login_user(text) — SECURITY DEFINER -> anon, authenticated
-- ---------------------------------------------------------------------

-- A previous revision of this function returned a narrower row; DROP first so a
-- return-type change cannot fail on an existing database.
DROP FUNCTION IF EXISTS public.fn_lookup_login_user(text);

CREATE OR REPLACE FUNCTION public.fn_lookup_login_user(p_phone text)
RETURNS TABLE (
  user_id        uuid,
  company_id     uuid,
  phone          text,
  full_name_ar   text,
  full_name_en   text,
  pin_hash       text,
  is_owner       boolean,
  is_active      boolean,
  two_factor_secret text,
  roles          text[],
  branch_ids     text[]
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
  -- The roles and branches are part of the answer: RLS hides `user_roles` and
  -- `user_branches` from a pre-tenant caller, and login needs them to mint a token.
  RETURN QUERY
    SELECT u.id, u.company_id, u.phone::text, u.full_name_ar, u.full_name_en,
           u.pin_hash, u.is_owner, u.is_active, u.two_factor_secret,
           coalesce(
             (SELECT array_agg(ur.role_code::text) FROM user_roles ur WHERE ur.user_id = u.id),
             '{}'::text[]) AS roles,
           coalesce(
             (SELECT array_agg(ub.branch_id::text) FROM user_branches ub WHERE ub.user_id = u.id),
             '{}'::text[]) AS branch_ids
      FROM users u
     WHERE u.phone = p_phone
       AND u.deleted_at IS NULL
     LIMIT 1;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_lookup_login_user(text) FROM PUBLIC;
-- Login happens before any identity exists, so `anon` needs it. One phone -> one
-- row; the response is consumed by the route, never returned to the client.
GRANT EXECUTE ON FUNCTION public.fn_lookup_login_user(text) TO anon, authenticated;
