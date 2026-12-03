-- =====================================================================
-- 0031 — refresh-token lookup (Phase 6 / security debt)
-- =====================================================================
--
-- ## The debt this pays
--
-- `POST /v1/auth/refresh` was the 2nd `withSystem` site (D-49): the Worker took
-- the owner role to find the refresh row, because the token hash is the only input
-- and the row itself carries the tenant — so the lookup cannot run under RLS.
--
-- The correct shape is the same as every other pre-tenant lookup in this system:
-- one `SECURITY DEFINER` function that answers exactly one question and returns
-- exactly one row. The Worker then has three owner-role sites fewer than it had in
-- Phase 4 and the tenant resolution is enforced in the database.
--
-- ## What it returns, and what it deliberately does not
--
-- Only the identifiers needed to continue: the token id, the user, the company and
-- the expiry. Not the hash (the caller already has the plaintext), not the user's
-- name or roles. A function that returns the row must not become a way to read it.
--
-- ## Rotation safety
--
-- The caller revokes this token and issues a new one in the same request. This
-- function takes `FOR UPDATE` so two concurrent refreshes with the same token
-- serialise: the second sees `revoked_at` set and is refused, instead of both
-- minting a new pair from one token.
--
-- ---------------------------------------------------------------------
-- Contents
--   fn_lookup_refresh_token(text) — SECURITY DEFINER -> anon, authenticated
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.fn_lookup_refresh_token(p_token_hash text)
RETURNS TABLE (token_id uuid, user_id uuid, company_id uuid, expires_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
  RETURN QUERY
    SELECT r.id, r.user_id, r.company_id, r.expires_at
      FROM refresh_tokens r
     WHERE r.token_hash = p_token_hash
       AND r.revoked_at IS NULL
       AND r.expires_at > now()
     LIMIT 1
     FOR UPDATE;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_lookup_refresh_token(text) FROM PUBLIC;
-- Refresh is called *before* an identity exists, so `anon` must reach it as well as
-- `authenticated`. The input is a 256-bit hash; guessing one is not a thing.
GRANT EXECUTE ON FUNCTION public.fn_lookup_refresh_token(text) TO anon, authenticated;
