-- =============================================================================
-- 0037_catalog_change_feed.sql — let a new product reach a till
--
-- Found by the Phase-11 full-loop E2E (`scripts/e2e-full-loop.mjs`), which is
-- exactly what that script exists for: a model and variant created on the server
-- arrived at the till's *stock* (the transfer synced four units) but never at its
-- *catalogue*, so `POST /api/sales` refused the variant with
-- "Variant … is not in the local catalogue".
--
-- The cause is a scope, not a bug in the till: `0013` attaches `fn_emit_change_log`
-- to the seventeen **transactional** tables, and the branch agent's
-- `applyChange()` knows how to upsert `models`, `variants`, `colors`, `sizes` and
-- `categories` — but nothing ever put those rows on the feed, so a till's local
-- catalogue never changed after it was first created. The till's schema was a
-- mirror of a catalogue that had no way to arrive.
--
-- These are catalogue rows, so `branch_scope` is NULL (company-wide) and every
-- till in the company receives them — which is the intent: a model is not owned
-- by a branch, and a cashier must be able to sell what the head office added.
--
-- Additive only: five triggers on tables the earlier phases already own. No table,
-- column, policy or existing row is touched.
-- =============================================================================

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['models', 'variants', 'colors', 'sizes', 'categories'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_changelog_%1$s ON %1$I', t);
    EXECUTE format(
      'CREATE TRIGGER trg_changelog_%1$s
         AFTER INSERT OR UPDATE OR DELETE ON %1$I
         FOR EACH ROW EXECUTE FUNCTION fn_emit_change_log()', t);
  END LOOP;
END;
$$;

-- The catalogue is read by every till on first sync and after every change, so the
-- feed is served by (company, seq) — already the primary read path of `/v1/sync/pull`.
CREATE INDEX IF NOT EXISTS change_log_company_seq_idx ON change_log (company_id, seq);
