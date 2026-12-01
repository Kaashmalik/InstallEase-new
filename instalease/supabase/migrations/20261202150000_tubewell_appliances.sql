-- ============================================================================
-- Solar tubewells, appliance specs and the high-value cheque rule.
--
-- * Solar products may be tubewell (pump) systems: attributes.application =
--   'tubewell' with attributes.tubewell.{pump_hp, motor_type, motor_supply}.
-- * Appliance products may state attributes.appliance_type (optional).
-- * Plans may require extra post-dated cheques for high-value items:
--   cash price above high_value_amount → at least high_value_cheques.
--   Enforced on every contract insert by a trigger, so the existing
--   create_contract_application RPC is covered without being redefined.
-- Requires 20261202140000.
-- ============================================================================
BEGIN;

ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_tubewell_specs;
ALTER TABLE public.products ADD CONSTRAINT products_tubewell_specs CHECK (
  category <> 'solar' OR coalesce(attributes ->> 'application', 'home') = 'home' OR coalesce(
    attributes ->> 'application' = 'tubewell'
    AND jsonb_typeof(attributes -> 'tubewell' -> 'pump_hp') = 'number'
    AND (attributes -> 'tubewell' ->> 'pump_hp')::numeric > 0
    AND attributes -> 'tubewell' ->> 'motor_type' IN ('submersible', 'monoblock', 'turbine')
    AND attributes -> 'tubewell' ->> 'motor_supply' IN ('ac', 'dc'), false));

ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_appliance_type;
ALTER TABLE public.products ADD CONSTRAINT products_appliance_type CHECK (
  category <> 'appliance' OR NOT (attributes ? 'appliance_type') OR attributes ->> 'appliance_type' IN (
    'refrigerator', 'deep_freezer', 'washing_machine', 'air_conditioner', 'air_cooler', 'fan',
    'microwave', 'water_dispenser', 'led_tv', 'other'));

ALTER TABLE public.financing_plans
  ADD COLUMN IF NOT EXISTS high_value_amount numeric(12, 2) CHECK (high_value_amount > 0),
  ADD COLUMN IF NOT EXISTS high_value_cheques integer NOT NULL DEFAULT 0
    CHECK (high_value_cheques BETWEEN 0 AND 60);
ALTER TABLE public.financing_plans DROP CONSTRAINT IF EXISTS financing_plans_high_value_rule;
ALTER TABLE public.financing_plans ADD CONSTRAINT financing_plans_high_value_rule
  CHECK (high_value_amount IS NULL OR high_value_cheques > 0);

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
      NEW.post_dated_cheques_required, NEW.requires_pta_approved, NEW.islamic_mode, NEW.financed_by,
      NEW.high_value_amount, NEW.high_value_cheques)
     IS DISTINCT FROM
     (OLD.pricing_method, OLD.rate_basis_points, OLD.fixed_charge, OLD.allowed_months,
      OLD.min_advance_basis_points, OLD.min_advance_amount, OLD.upfront_fee_amount,
      OLD.upfront_fee_basis_points, OLD.max_charge_basis_points, OLD.rounding_unit_paisa,
      OLD.guarantors_required, OLD.category, OLD.documents_required,
      OLD.post_dated_cheques_required, OLD.requires_pta_approved, OLD.islamic_mode, OLD.financed_by,
      OLD.high_value_amount, OLD.high_value_cheques) THEN
    NEW.version := OLD.version + 1;
  ELSE
    NEW.version := OLD.version;
  END IF;
  RETURN NEW;
END;
$$;

-- High-value items need the plan's extra post-dated cheques, however the contract is inserted.
CREATE OR REPLACE FUNCTION public.contracts_high_value_cheques()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_amount numeric;
  v_cheques integer;
BEGIN
  IF NEW.plan_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT p.high_value_amount, p.high_value_cheques INTO v_amount, v_cheques
  FROM public.financing_plans p WHERE p.plan_id = NEW.plan_id;
  IF v_amount IS NOT NULL AND NEW.product_price > v_amount
     AND coalesce(NEW.post_dated_cheques, 0) < v_cheques THEN
    RAISE EXCEPTION 'Items above % need % post-dated cheque(s)', v_amount, v_cheques USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS contracts_high_value_cheques ON public.contracts;
CREATE TRIGGER contracts_high_value_cheques BEFORE INSERT ON public.contracts
  FOR EACH ROW EXECUTE FUNCTION public.contracts_high_value_cheques();

REVOKE EXECUTE ON FUNCTION public.contracts_high_value_cheques() FROM PUBLIC, anon, authenticated;

COMMIT;
