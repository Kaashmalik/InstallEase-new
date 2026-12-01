-- ============================================================================
-- Solar systems on installments.
--
-- * 'solar' product/plan category; products carry category-specific specs in
--   `attributes` (solar: system_size_kw, system_type required).
-- * Plans record who finances them: 'shop' or 'partner_bank'. Partner-bank
--   plans (e.g. bank solar financing over 3–5 years) can be quoted, but the
--   bank lends, so no shop installment contract may be created on them.
-- Requires 20261202130000.
-- ============================================================================
BEGIN;

ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_category_check;
ALTER TABLE public.products ADD CONSTRAINT products_category_check
  CHECK (category IN ('mobile', 'motorcycle', 'solar', 'appliance', 'electronics', 'furniture', 'other'));
ALTER TABLE public.financing_plans DROP CONSTRAINT IF EXISTS financing_plans_category_check;
ALTER TABLE public.financing_plans ADD CONSTRAINT financing_plans_category_check
  CHECK (category IN ('mobile', 'motorcycle', 'solar', 'appliance', 'electronics', 'furniture', 'other'));

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS attributes jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_attributes_object;
ALTER TABLE public.products ADD CONSTRAINT products_attributes_object
  CHECK (jsonb_typeof(attributes) = 'object' AND pg_column_size(attributes) <= 8192);
ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_solar_specs;
-- coalesce: a missing key yields NULL, and CHECK constraints pass on NULL.
ALTER TABLE public.products ADD CONSTRAINT products_solar_specs CHECK (
  category <> 'solar' OR coalesce(
    jsonb_typeof(attributes -> 'system_size_kw') = 'number'
    AND (attributes ->> 'system_size_kw')::numeric > 0
    AND attributes ->> 'system_type' IN ('on_grid', 'hybrid', 'off_grid'), false));

ALTER TABLE public.financing_plans
  ADD COLUMN IF NOT EXISTS financed_by text NOT NULL DEFAULT 'shop'
    CHECK (financed_by IN ('shop', 'partner_bank'));

CREATE OR REPLACE FUNCTION public.financing_plan_versioning()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  NEW.shop_id := OLD.shop_id;
  IF (NEW.pricing_method, NEW.rate_basis_points, NEW.fixed_charge, NEW.allowed_months,
      NEW.min_advance_basis_points, NEW.min_advance_amount, NEW.upfront_fee_amount,
      NEW.upfront_fee_basis_points, NEW.max_charge_basis_points, NEW.rounding_unit_paisa,
      NEW.guarantors_required, NEW.category, NEW.documents_required,
      NEW.post_dated_cheques_required, NEW.requires_pta_approved, NEW.islamic_mode, NEW.financed_by)
     IS DISTINCT FROM
     (OLD.pricing_method, OLD.rate_basis_points, OLD.fixed_charge, OLD.allowed_months,
      OLD.min_advance_basis_points, OLD.min_advance_amount, OLD.upfront_fee_amount,
      OLD.upfront_fee_basis_points, OLD.max_charge_basis_points, OLD.rounding_unit_paisa,
      OLD.guarantors_required, OLD.category, OLD.documents_required,
      OLD.post_dated_cheques_required, OLD.requires_pta_approved, OLD.islamic_mode, OLD.financed_by) THEN
    NEW.version := OLD.version + 1;
  ELSE
    NEW.version := OLD.version;
  END IF;
  RETURN NEW;
END;
$$;

-- No shop contract on a partner-bank plan, however it is inserted.
CREATE OR REPLACE FUNCTION public.contracts_shop_financed_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.plan_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.financing_plans p WHERE p.plan_id = NEW.plan_id AND p.financed_by <> 'shop'
  ) THEN
    RAISE EXCEPTION 'Partner bank plans are quotes only; refer the customer to the bank' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS contracts_shop_financed_only ON public.contracts;
CREATE TRIGGER contracts_shop_financed_only BEFORE INSERT OR UPDATE OF plan_id ON public.contracts
  FOR EACH ROW EXECUTE FUNCTION public.contracts_shop_financed_only();

REVOKE EXECUTE ON FUNCTION public.contracts_shop_financed_only() FROM PUBLIC, anon, authenticated;

COMMIT;
