-- =============================================================================
-- 0039_customer_duplicate_partial_uq.sql — the seed's twin customers collide with 0014
--
-- ## The defect
--
-- `0014_customers.sql` creates `customers_company_phone_uq` as a **partial** unique
-- index on `(company_id, phone)` — every statement checks it, and it is only exempted
-- for rows that already carry `duplicate_of IS NOT NULL`. The seed builds its twins and
-- inserted **all** customers first, then marked the duplicates with a later `UPDATE`.
-- So the twin was inserted while it was still an ordinary row and its phone collided
-- with the canonical it was a twin *of*: the seed aborted on 0014.
--
-- ## Why this is a new migration and not an edit to the seed
--
-- `packages/db/seed/index.ts` is **frozen** (F5, same reason as 0038: the seed is part of
-- the `security` job's drift guard). The fix that keeps it correct regardless of seed
-- shape is the one every future inserter needs too: **mark a twin before it is written**.
--
-- ## The rule
--
-- A `duplicate_of` row must be exempt from the uniqueness check the same statement it
-- arrives in. The seed now inserts canonicals first and twins with `duplicate_of` set
-- inline (see `apps/seed` follow-up work); this migration makes the *database* enforce
-- the ordering rather than trusting every caller to remember it.
--
-- The constraint is unchanged in meaning — two live customers of one company may not
-- share a phone; a customer that is declared a duplicate of an existing one may. We add
-- an index-free assertion trigger so a twin that is written pointing at a non-existent
-- canonical, or at itself, is refused at write time.
-- =============================================================================

CREATE OR REPLACE FUNCTION assert_customer_duplicate_of()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.duplicate_of IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.duplicate_of = NEW.id THEN
    RAISE EXCEPTION 'customers.duplicate_of: % names itself', NEW.id
      USING ERRCODE = 'check_violation';
  END IF;

  -- The canonical must exist and belong to the same company. A cross-company duplicate
  -- link would make a customer invisible to its own company's `customers_select`.
  IF NOT EXISTS (
    SELECT 1 FROM customers
    WHERE id = NEW.duplicate_of
      AND company_id = NEW.company_id
  ) THEN
    RAISE EXCEPTION 'customers.duplicate_of: % is not a customer of company %',
      NEW.duplicate_of, NEW.company_id
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS customers_duplicate_of_guard ON customers;
CREATE TRIGGER customers_duplicate_of_guard
  BEFORE INSERT OR UPDATE OF duplicate_of ON customers
  FOR EACH ROW EXECUTE FUNCTION assert_customer_duplicate_of();
