-- =============================================================================
-- tests/auth-shim.sql — the minimum of Supabase's `auth` schema that the RLS
-- policies touch, so the live policies can be exercised against plain Postgres.
--
-- On Supabase this schema is managed by GoTrue and `auth.jwt()` reads the
-- request's token. Here the test harnesses set the token with:
--
--     SELECT set_config('request.jwt.claims', '{"app_metadata":{…}}', true);
--
-- and `auth.jwt()` returns it. The policies themselves are identical on both
-- platforms because they only ever call `auth.jwt()` and
-- `current_app_metadata()` / `current_roles()` (D-25).
-- =============================================================================

CREATE SCHEMA IF NOT EXISTS auth;

CREATE OR REPLACE FUNCTION auth.jwt()
RETURNS jsonb
LANGUAGE sql
STABLE
AS $$
  SELECT coalesce(
    nullif(current_setting('request.jwt.claims', true), ''),
    '{}'
  )::jsonb;
$$;

-- The identity stub: Supabase's `auth.uid()` is the subject. Referenced by the
-- convenience helpers below and available to future policies.
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT nullif(auth.jwt() -> 'app_metadata' ->> 'user_id', '')::uuid;
$$;
