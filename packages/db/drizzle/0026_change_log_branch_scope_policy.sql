-- =====================================================================
-- 0026 — fix: change_log leaked other-branch rows to a device (Phase 5 Part 2)
-- =====================================================================
--
-- ## The defect
--
-- `change_log_select` was:
--
--     USING (can_see_company(company_id))
--
-- `can_see_company` asks only "same company". `change_log` carries a
-- `branch_scope uuid[]` precisely so a DEVICE can be limited to its own branch, and
-- the Phase-4 pull path filters on it in SQL — but the POLICY never did. So a device
-- token could `SELECT * FROM change_log` and read every branch of its company:
-- order numbers, attendance events, sale ids. The API happens to filter in its own
-- WHERE clause, which is why no test noticed; RLS is supposed to survive the API
-- being wrong.
--
-- Found by `api_rls` block 5 once the Phase-5b tests left branch-scoped rows in the
-- table for the first time — the assertion had been vacuous until then.
--
-- ## The fix
--
-- A row is visible when the tenant matches AND either the row is company-wide
-- (`branch_scope IS NULL`) or its scope overlaps the caller's branches. Owners and
-- admins already bypass via `current_branch_ids` semantics? No — they do not, so
-- they are granted explicitly, matching `can_see_branch`.
--
-- INSERT is untouched: `change_log_device_insert` (device, own branch) and
-- `change_log_write` (owner/admin) still decide who may append.
-- ---------------------------------------------------------------------

DROP POLICY IF EXISTS change_log_select ON public.change_log;

CREATE POLICY change_log_select ON public.change_log
  FOR SELECT USING (
    public.can_see_company(company_id)
    AND (
      branch_scope IS NULL
      OR public.is_owner()
      OR public.is_sys_admin()
      OR branch_scope && public.current_branch_ids()
    )
  );
