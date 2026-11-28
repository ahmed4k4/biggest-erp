-- =============================================================================
-- 0007_fk_indexes.sql — index every foreign key that is not already covered.
--
-- Found by the data critic's query (PROGRESS.md, Phase 2 review gate):
--   "every FK indexed?" — audit_log(device_id), settings_versions(created_by,
--   grant_id), user_roles(granted_by), code_templates(created_by, grant_id),
--   plus the company_id columns on the join tables whose existing unique index
--   does not lead with it.
--
-- `company_id` columns that a unique index already leads with are left alone
-- (e.g. models_company_code_uq covers models.company_id).
-- =============================================================================
CREATE INDEX IF NOT EXISTS "audit_log_device_idx" ON "audit_log" ("device_id");

CREATE INDEX IF NOT EXISTS "settings_versions_created_by_idx" ON "settings_versions" ("created_by");

CREATE INDEX IF NOT EXISTS "settings_versions_grant_idx" ON "settings_versions" ("grant_id");

CREATE INDEX IF NOT EXISTS "user_roles_granted_by_idx" ON "user_roles" ("granted_by");

CREATE INDEX IF NOT EXISTS "code_templates_created_by_idx" ON "code_templates" ("created_by");

CREATE INDEX IF NOT EXISTS "code_templates_grant_idx" ON "code_templates" ("grant_id");

CREATE INDEX IF NOT EXISTS "user_branches_company_idx" ON "user_branches" ("company_id");

CREATE INDEX IF NOT EXISTS "user_roles_company_idx" ON "user_roles" ("company_id");

CREATE INDEX IF NOT EXISTS "device_cursors_company_idx" ON "device_cursors" ("company_id");

CREATE INDEX IF NOT EXISTS "sync_outbox_company_idx" ON "sync_outbox" ("company_id");

CREATE INDEX IF NOT EXISTS "code_template_parts_company_idx" ON "code_template_parts" ("company_id");

CREATE INDEX IF NOT EXISTS "code_template_values_company_idx" ON "code_template_values" ("company_id");

CREATE INDEX IF NOT EXISTS "price_list_items_company_idx" ON "price_list_items" ("company_id");

-- Query-symptom index: "codes by model + colour + size" is the label-printing
-- and scan-to-find query. variants_model_color_size_uq already leads with those
-- three columns and is unique, so a second index would be dead weight; the note
-- records that the coverage is deliberate, not missing.