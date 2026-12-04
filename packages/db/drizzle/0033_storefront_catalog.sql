-- =====================================================================
-- 0033 - storefront catalogue reads (Phase 7, D-74)
-- =====================================================================
--
-- ## Why these exist
--
-- The staff catalogue (`/v1/catalog/*`) requires a JWT and the `catalog.read`
-- permission. A shopper has neither. Phase 7 therefore needs a read path that is
-- public by construction, and the only credential a browser can hold is the
-- storefront token.
--
-- ## The tenant rule, unchanged
--
-- These functions read `app.storefront_company_id`, the transaction-local GUC set
-- by `fn_resolve_storefront_token` (0025). They never take a company parameter, so
-- a caller cannot name a tenant - the same reasoning as D-66 for order creation.
-- A missing GUC is an error, not a silent empty result: "no tenant" and "no
-- products" must never look alike.
--
-- ## Read-only, and deliberately narrow
--
-- Three SELECTs. No writes, no joins to customers, users or anything a shopper has
-- no business seeing. Prices are returned as bigint piastres, exactly as stored.
--
-- ---------------------------------------------------------------------
-- Contents
--   fn_storefront_tenant()                    - the GUC, or an error
--   fn_storefront_catalog_categories()
--   fn_storefront_catalog_models(int,int,uuid,text)
--   fn_storefront_catalog_model_details(uuid)
-- All four: SECURITY DEFINER, EXECUTE -> anon + authenticated.
-- ---------------------------------------------------------------------

-- ---------------------------------------------------------------------
-- 0. The tenant, read once and shared
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_storefront_tenant()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_company uuid := nullif(current_setting('app.storefront_company_id', true), '')::uuid;
BEGIN
  IF v_company IS NULL THEN
    RAISE EXCEPTION 'NO_TENANT_CONTEXT';
  END IF;
  RETURN v_company;
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_storefront_tenant() FROM PUBLIC;
-- `anon` must be able to call it: it is the shared tenant resolver every storefront
-- function runs through, and a shopper has no other identity.
GRANT EXECUTE ON FUNCTION public.fn_storefront_tenant() TO anon, authenticated;

-- ---------------------------------------------------------------------
-- 1. Categories
-- ---------------------------------------------------------------------
-- Only categories that have at least one live model: an empty shelf in the store's
-- navigation is a dead link, and the shopper cannot tell it from a bug.
CREATE OR REPLACE FUNCTION public.fn_storefront_catalog_categories()
RETURNS TABLE (
  id          uuid,
  slug        text,
  name_ar     text,
  name_en     text,
  model_count integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  SELECT c.id, btrim(c.slug), c.name_ar, c.name_en, count(m.id)::int
    FROM categories c
    JOIN models m ON m.category_id = c.id
                 AND m.company_id = c.company_id
                 AND m.deleted_at IS NULL
                 AND m.is_active
   WHERE c.company_id = public.fn_storefront_tenant()
     AND c.deleted_at IS NULL
   GROUP BY c.id, c.slug, c.name_ar, c.name_en
   HAVING count(m.id) > 0
   ORDER BY c.sort_order, c.name_en
$function$;

REVOKE ALL ON FUNCTION public.fn_storefront_catalog_categories() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_storefront_catalog_categories() TO anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Branches
-- ---------------------------------------------------------------------
-- Checkout needs a branch to attach the order to, and a shopper cannot know a
-- UUID. Returning the tenant's branches is not sensitive (they are on the shop
-- window) and is scoped by the GUC like everything else here.
CREATE OR REPLACE FUNCTION public.fn_storefront_catalog_branches()
RETURNS TABLE (id uuid, code text, name_ar text, name_en text, city_ar text, city_en text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  SELECT b.id, btrim(b.code), b.name_ar, b.name_en, b.city_ar, b.city_en
    FROM branches b
   WHERE b.company_id = public.fn_storefront_tenant()
     AND b.deleted_at IS NULL
     AND b.is_active
   ORDER BY b.sort_order, b.code
$function$;

REVOKE ALL ON FUNCTION public.fn_storefront_catalog_branches() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_storefront_catalog_branches() TO anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Models, paged / filtered / searched
-- ---------------------------------------------------------------------
-- Sorting is fixed to `created_at DESC` so "new arrivals" and the category grid
-- share one ordering and pagination is stable. `p_limit` is clamped rather than
-- trusted: an unauthenticated caller must not be able to ask for 100 000 rows.
CREATE OR REPLACE FUNCTION public.fn_storefront_catalog_models(
  p_limit       integer DEFAULT 24,
  p_offset      integer DEFAULT 0,
  p_category_id uuid    DEFAULT NULL,
  p_search      text    DEFAULT NULL
) RETURNS TABLE (
  id            uuid,
  code          text,
  name_ar       text,
  name_en       text,
  category_id   uuid,
  sale_price    bigint,
  hero_image_key text,
  variant_count integer,
  in_stock      boolean,
  total_count   bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  WITH scoped AS (
    SELECT m.id, btrim(m.code) AS code, m.name_ar, m.name_en, m.category_id,
           m.sale_price, m.created_at,
           (SELECT mi.r2_key FROM model_images mi
             WHERE mi.model_id = m.id AND mi.company_id = m.company_id
             ORDER BY mi.ordering LIMIT 1) AS hero_image_key,
           (SELECT count(*)::int FROM variants v
             WHERE v.model_id = m.id AND v.company_id = m.company_id
               AND v.deleted_at IS NULL AND v.is_active) AS variant_count,
           EXISTS (
             SELECT 1 FROM variants v
              WHERE v.model_id = m.id AND v.company_id = m.company_id
                AND v.deleted_at IS NULL AND v.is_active
                AND coalesce((
                  SELECT sum(im.qty) FROM inventory_movements im WHERE im.variant_id = v.id
                ), 0) > 0
           ) AS in_stock
      FROM models m
     WHERE m.company_id = public.fn_storefront_tenant()
       AND m.deleted_at IS NULL
       AND m.is_active
       AND (p_category_id IS NULL OR m.category_id = p_category_id)
       AND (p_search IS NULL OR btrim(p_search) = ''
            OR m.name_ar ILIKE '%' || p_search || '%'
            OR m.name_en ILIKE '%' || p_search || '%'
            OR m.code      ILIKE '%' || p_search || '%')
  )
  SELECT s.id, s.code, s.name_ar, s.name_en, s.category_id, s.sale_price,
         s.hero_image_key, s.variant_count, s.in_stock,
         count(*) OVER () AS total_count
    FROM scoped s
   ORDER BY s.created_at DESC, s.code
   LIMIT greatest(1, least(coalesce(p_limit, 24), 60))
  OFFSET greatest(0, coalesce(p_offset, 0))
$function$;

REVOKE ALL ON FUNCTION public.fn_storefront_catalog_models(integer, integer, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_storefront_catalog_models(integer, integer, uuid, text) TO anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. One model, with its variants and images
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_storefront_catalog_model_details(p_model_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_company uuid := public.fn_storefront_tenant();
  v_model   jsonb;
BEGIN
  SELECT to_jsonb(x) INTO v_model
    FROM (
      SELECT m.id, btrim(m.code) AS code, m.name_ar, m.name_en,
             m.description_ar, m.description_en, m.category_id, m.sale_price,
             c.slug AS category_slug, c.name_ar AS category_name_ar,
             c.name_en AS category_name_en
        FROM models m
        JOIN categories c ON c.id = m.category_id AND c.company_id = m.company_id
       WHERE m.id = p_model_id AND m.company_id = v_company
         AND m.deleted_at IS NULL AND m.is_active
    ) x;

  -- A model from another tenant is "not found", never a scope error: the storefront
  -- has no concept of a caller who could be allowed in.
  IF v_model IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN v_model || jsonb_build_object(
    'images', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'id', mi.id, 'key', mi.r2_key,
               'width', mi.width, 'height', mi.height,
               'alt_ar', mi.alt_ar, 'alt_en', mi.alt_en) ORDER BY mi.ordering)
        FROM model_images mi
       WHERE mi.model_id = p_model_id AND mi.company_id = v_company), '[]'::jsonb),
    'variants', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'id', v.id,
               'sku', btrim(v.sku),
               'color_id', v.color_id, 'color_code', btrim(col.code),
               'color_name_ar', col.name_ar, 'color_name_en', col.name_en,
               'color_hex', btrim(col.hex),
               'size_id', v.size_id, 'size_code', btrim(sz.code),
               'size_name_ar', sz.name_ar, 'size_name_en', sz.name_en,
               'available', coalesce((
                 SELECT sum(im.qty) FROM inventory_movements im WHERE im.variant_id = v.id
               ), 0) > 0) ORDER BY col.sort_order, sz.sort_order)
        FROM variants v
        JOIN colors col ON col.id = v.color_id
        JOIN sizes  sz  ON sz.id = v.size_id
       WHERE v.model_id = p_model_id AND v.company_id = v_company
         AND v.deleted_at IS NULL AND v.is_active), '[]'::jsonb)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.fn_storefront_catalog_model_details(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_storefront_catalog_model_details(uuid) TO anon, authenticated;
