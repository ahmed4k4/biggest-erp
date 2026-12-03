-- =====================================================================
-- 0025 — storefront token (Phase 5 Part 2, D-66)
-- =====================================================================
--
-- ## The problem
--
-- The online store is public: a customer placing an order has no login, so there is
-- no JWT and therefore no `company_id` for RLS or for the orchestrators. The order
-- still has to belong to exactly one tenant, chosen by the server and never by the
-- request.
--
-- ## The design
--
--   1. The owner generates a random token per company and stores only its SHA-256
--      (`storefront_tokens`). The plaintext is shown once, like a device token.
--   2. The public route reads `X-Storefront-Token`, and inside a transaction calls
--      `fn_resolve_storefront_token(token)`. That helper:
--        - hashes the input,
--        - looks up the ACTIVE row,
--        - sets a transaction-local GUC `app.storefront_company_id`,
--        - returns the company id (or NULL if no row matched).
--   3. `fn_create_online_order` reads the GUC first and the JWT second (0024).
--
-- The GUC is the whole point: it lets a function that requires a tenant run on a
-- connection where `auth.jwt()` is empty, without adding an "or pass the company in
-- the body" parameter. The company is still minted server-side; the body cannot
-- reach it.
--
-- ## Why not grant `anon` a blanket INSERT
--
-- Because then RLS would have to encode "which company" from request data, which is
-- the exact hole the orchestrators exist to close. The token resolves to a company
-- before any write, and the write still goes through the audited function.
--
-- ---------------------------------------------------------------------
-- Contents
--   storefront_tokens                     — new table, RLS: owner/admin read only
--   fn_resolve_storefront_token(text)     — SECURITY DEFINER -> anon, authenticated
--   fn_issue_storefront_token(uuid)       — SECURITY DEFINER -> authenticated
-- ---------------------------------------------------------------------

-- ## Hashing without pgcrypto
--
-- This database does not have the `pgcrypto` extension, so `digest()` is not
-- available. PostgreSQL 11+ ships `sha256(bytea)` as a built-in, which is exactly
-- what a token hash needs — and a built-in cannot be missing on a fresh deploy the
-- way an extension can be.
-- ---------------------------------------------------------------------
-- 1. The table
-- ---------------------------------------------------------------------
-- (Hashing note: see the section header above — built-in `sha256()`, not pgcrypto.)
CREATE TABLE IF NOT EXISTS public.storefront_tokens (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  uuid NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  token_hash  text NOT NULL UNIQUE,
  label       text NOT NULL DEFAULT 'storefront',
  status      text NOT NULL DEFAULT 'ACTIVE'
                CHECK (status IN ('ACTIVE', 'REVOKED')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  revoked_at  timestamptz
);

CREATE INDEX IF NOT EXISTS storefront_tokens_company_idx
  ON public.storefront_tokens (company_id) WHERE status = 'ACTIVE';

ALTER TABLE public.storefront_tokens ENABLE ROW LEVEL SECURITY;

-- A tenant sees only its own tokens; the hash is never readable through the API
-- (there is no route that selects it — this policy only stops a leak if one is
-- added later).
DROP POLICY IF EXISTS storefront_tokens_select ON public.storefront_tokens;
CREATE POLICY storefront_tokens_select ON public.storefront_tokens
  FOR SELECT USING (
    company_id = public.current_company_id()
    AND (public.is_owner() OR public.is_sys_admin())
  );

DROP POLICY IF EXISTS storefront_tokens_write ON public.storefront_tokens;
CREATE POLICY storefront_tokens_write ON public.storefront_tokens
  FOR ALL USING (
    company_id = public.current_company_id()
    AND (public.is_owner() OR public.is_sys_admin())
  )
  WITH CHECK (
    company_id = public.current_company_id()
    AND (public.is_owner() OR public.is_sys_admin())
  );

-- ---------------------------------------------------------------------
-- 2. fn_resolve_storefront_token
-- ---------------------------------------------------------------------
-- Returns the company id, having set the GUC for the rest of the transaction.
-- Returns NULL for a token that does not exist or is revoked — the caller turns
-- that into a 401 without revealing which of the two it was.
--
-- `SET` (not `SET LOCAL`) inside a SECURITY DEFINER function is deliberately
-- avoided; instead the GUC is set with `set_config(..., true)`, which is
-- transaction-local and therefore cannot leak to the next request that reuses the
-- connection.
CREATE OR REPLACE FUNCTION public.fn_resolve_storefront_token(p_token text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_company uuid;
BEGIN
  IF p_token IS NULL OR length(p_token) < 16 THEN
    RETURN NULL;
  END IF;

  SELECT t.company_id INTO v_company
    FROM storefront_tokens t
   WHERE t.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
     AND t.status = 'ACTIVE'
   LIMIT 1;

  IF v_company IS NULL THEN
    RETURN NULL;
  END IF;

  -- Transaction-local: the next request on this connection sees a clean slate.
  PERFORM set_config('app.storefront_company_id', v_company::text, true);
  RETURN v_company;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_resolve_storefront_token(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_resolve_storefront_token(text) TO anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. fn_issue_storefront_token
-- ---------------------------------------------------------------------
-- Mints a token and returns the PLAINTEXT once. Only the hash is stored, exactly
-- as with device and refresh tokens: a leaked table cannot be replayed.
CREATE OR REPLACE FUNCTION public.fn_issue_storefront_token(p_label text DEFAULT 'storefront')
RETURNS TABLE (token text, token_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_company uuid := public.fn_claim_company();
  v_plain   text;
  v_id      uuid;
BEGIN
  IF v_company IS NULL THEN
    RAISE EXCEPTION 'NO_TENANT_CONTEXT';
  END IF;
  IF NOT (public.fn_claim_is_company_wide()
          OR EXISTS (SELECT 1 FROM user_roles r
                      WHERE r.user_id = public.fn_claim_user()
                        AND r.role_code = 'SYS_ADMIN'::role_code)) THEN
    RAISE EXCEPTION 'SCOPE_VIOLATION';
  END IF;

  -- 32 random bytes, URL-safe. Randomness comes from two concatenated
  -- `gen_random_uuid()` values (256 bits), hashed and base64-encoded — this avoids
  -- depending on `pgcrypto`'s `gen_random_bytes`, which this deployment does not
  -- have.
  v_plain := translate(
    encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')), 'base64'),
    '+/=', '-_');

  INSERT INTO storefront_tokens (company_id, token_hash, label)
  VALUES (v_company, encode(sha256(convert_to(v_plain, 'UTF8')), 'hex'), coalesce(p_label, 'storefront'))
  RETURNING id INTO v_id;

  RETURN QUERY SELECT v_plain, v_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_issue_storefront_token(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_issue_storefront_token(text) TO authenticated;
