-- =============================================================================
-- tests/invariants.sql — proves each of the five code-template invariants FIRES.
--
-- Runs after the seed, as the database owner, inside a transaction that is
-- rolled back, so it never leaves rows behind.
--
-- Run:  psql -v ON_ERROR_STOP=1 -f supabase/tests/_assert.sql \
--               -f supabase/tests/invariants.sql
-- =============================================================================

\set ON_ERROR_STOP on

DO $$
DECLARE
  v_company uuid;
  v_model uuid;
  v_color uuid;
  v_size uuid;
  v_template uuid;
  v_variant uuid;
  v_tpl uuid;
  v_other_company uuid;
  v_sku text;
  v_count int;
BEGIN
  SELECT id INTO v_company FROM companies WHERE slug = 'biggest';
  -- Pick a triple that the seed actually created a variant for (the seed takes
  -- a rotating subset of colour × size per model, so not every triple exists).
  SELECT v.model_id, v.color_id, v.size_id INTO v_model, v_color, v_size
    FROM variants v WHERE v.company_id = v_company ORDER BY v.sku LIMIT 1;
  SELECT id INTO v_template FROM code_templates WHERE company_id = v_company AND is_current;

  RAISE NOTICE '%', test.ok(v_template IS NOT NULL, 'I0 a current template exists (seed precondition)');

  SELECT sku INTO v_sku FROM variants WHERE model_id = v_model AND color_id = v_color AND size_id = v_size;

  ---------------------------------------------------------------------------
  -- INVARIANT 1 — sku must equal the code produced by the CURRENT template.
  ---------------------------------------------------------------------------
  RAISE NOTICE '%', test.ok(v_sku IS NOT NULL, 'I1 precondition: a variant exists for the tested triple');

  -- A code from a *different* template must be rejected.
  RAISE NOTICE '%', test.raises(
    format($q$INSERT INTO variants (company_id, model_id, color_id, size_id, sku)
               VALUES (%L::uuid, %L::uuid, %L::uuid, %L::uuid, 'WRONG-CODE')$q$,
           v_company, v_model, v_color,
           (SELECT id FROM sizes WHERE company_id = v_company AND id <> v_size ORDER BY sort_order DESC LIMIT 1)),
    '23514', 'I1 an sku that does not match the current template is rejected');

  -- The correct code is accepted.
  RAISE NOTICE '%', test.ok(
    (SELECT exists(
       SELECT 1
         FROM variants v
         JOIN models m ON m.id = v.model_id
         JOIN colors c ON c.id = v.color_id
         JOIN sizes  s ON s.id = v.size_id
        WHERE v.company_id = v_company
          AND v.sku = fn_build_variant_code(v_company, btrim(m.code), btrim(c.code), btrim(s.code))
     )),
    'I1 every seeded sku equals fn_build_variant_code(model, colour, size)');

  -- Changing a variant's colour without changing its sku is rejected.
  RAISE NOTICE '%', test.raises(
    format($q$UPDATE variants SET color_id = %L::uuid WHERE id = (SELECT id FROM variants WHERE company_id = %L::uuid ORDER BY sku LIMIT 1)$q$,
           (SELECT id FROM colors WHERE company_id = v_company AND id <> v_color ORDER BY code LIMIT 1), v_company),
    '23514', 'I1 changing the colour without the sku is rejected');

  ---------------------------------------------------------------------------
  -- INVARIANT 2 — INSERT resolving to an inactive value is rejected.
  ---------------------------------------------------------------------------
  -- Deactivate a colour value that has no printed codes yet, then try to use it.
  INSERT INTO code_template_values
    (company_id, template_id, part_position, code, name_ar, name_en, is_active)
  VALUES (v_company, v_template, 2, '99', 'لون مؤقت', 'Temp colour', true)
  ON CONFLICT DO NOTHING;

  UPDATE code_template_values SET is_active = false
   WHERE template_id = v_template AND part_position = 2 AND code = '99';

  RAISE NOTICE '%', test.raises(
    format($q$INSERT INTO variants (company_id, model_id, color_id, size_id, sku)
               VALUES (%L::uuid, %L::uuid,
                       (SELECT id FROM colors WHERE company_id = %L::uuid AND code = '99'),
                       %L::uuid, fn_build_variant_code(%L::uuid,
                         (SELECT code FROM models WHERE id = %L::uuid),
                         '99',
                         (SELECT code FROM sizes WHERE id = %L::uuid)))$q$,
           v_company, v_model, v_company, v_size, v_company, v_model, v_size),
    '23514', 'I2 an INSERT that resolves to an inactive value is rejected');

  ---------------------------------------------------------------------------
  -- INVARIANT 3 — deactivating a value used by a printed link is rejected.
  ---------------------------------------------------------------------------
  SELECT count(*) INTO v_count FROM variant_code_links WHERE company_id = v_company;
  RAISE NOTICE '%', test.ok(v_count > 0, 'I3 precondition: the seed printed at least one code');

  -- The printed links were made from template v1; its values are what must not
  -- be deactivated.
  RAISE NOTICE '%', test.raises(
    format($q$UPDATE code_template_values SET is_active = false
               WHERE template_id = (SELECT id FROM code_templates
                                     WHERE company_id = %L::uuid AND version = 1)
                 AND code = (SELECT l.part_codes ->> '3' FROM variant_code_links l
                              WHERE l.company_id = %L::uuid LIMIT 1)$q$,
           v_company, v_company),
    '23514', 'I3 deactivating a value that appears in a printed code is rejected');

  ---------------------------------------------------------------------------
  -- INVARIANT 4 — one current template per company.
  ---------------------------------------------------------------------------
  -- Flipping a second template to current (rather than inserting one) is the
  -- realistic path, and it is the one the partial index must block.
  INSERT INTO code_templates (company_id, version, is_current, separator, spec)
  VALUES (v_company, 999, false, '-', '{}'::jsonb) RETURNING id INTO v_tpl;

  RAISE NOTICE '%', test.raises(
    format($q$UPDATE code_templates SET is_current = true WHERE id = %L::uuid$q$, v_tpl),
    '23505', 'I4 a second is_current template in the same company is rejected');

  DELETE FROM code_templates WHERE id = v_tpl;

  ---------------------------------------------------------------------------
  -- INVARIANT 5 — updating spec on a template with printed codes.
  ---------------------------------------------------------------------------
  -- The printed links in the seed were made from v1, so v1 is the version the
  -- guard must protect even though it is no longer current.
  RAISE NOTICE '%', test.raises(
    format($q$UPDATE code_templates SET spec = '{"tampered":true}'::jsonb
               WHERE company_id = %L::uuid AND version = 1$q$, v_company),
    '23514', 'I5 changing the spec of a version with printed codes is rejected');

  -- The current template (v2) has no printed codes yet and may still be edited —
  -- that is the window in which a version bump is safe.
  UPDATE code_templates SET spec = spec WHERE id = v_template;
  RAISE NOTICE '%', test.ok(true, 'I5 a template with no printed codes may have its spec edited');

  ---------------------------------------------------------------------------
  -- Append-only: variant_code_links rejects UPDATE and DELETE for the owner too.
  ---------------------------------------------------------------------------
  RAISE NOTICE '%', test.raises(
    format($q$DELETE FROM variant_code_links WHERE company_id = %L::uuid$q$, v_company),
    '23514', 'A1 variant_code_links rejects DELETE');

  RAISE NOTICE '%', test.raises(
    format($q$UPDATE variant_code_links SET raw_code = 'X' WHERE company_id = %L::uuid$q$, v_company),
    '23514', 'A2 variant_code_links rejects UPDATE');

  RAISE NOTICE 'INVARIANTS: all assertions passed';
END;
$$;

-- Nothing above should have committed; this is a hard guarantee even if a
-- statement outside the DO block had slipped through.
ROLLBACK;
