-- ============================================================================
-- Financing requirements: real-shop cases on top of 20261202120000.
--
-- * Bank-style pricing: 'reducing_balance_monthly' (rate per month on the
--   outstanding balance; EMI with exact integer rounding, final installment
--   clears the balance) — schedule re-derived here, as in installments-v2.
-- * Products: PTA status (mobiles) and one-time charges due at signing that
--   are never financed (e.g. bike registration and number plate).
-- * Plans: post-dated cheques required, PTA-approved-only phones, and an
--   Islamic (Musawamah-style) mode that may not use reducing-balance pricing.
-- * Applications record the verification checklist; the function refuses an
--   application unless every listed document and enough cheques are confirmed.
-- ============================================================================
BEGIN;

-- Products -------------------------------------------------------------------
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS pta_status text NOT NULL DEFAULT 'not_applicable'
    CHECK (pta_status IN ('approved', 'non_pta', 'not_applicable')),
  ADD COLUMN IF NOT EXISTS one_time_charges numeric(12, 2) NOT NULL DEFAULT 0 CHECK (one_time_charges >= 0),
  ADD COLUMN IF NOT EXISTS one_time_charges_label text
    CHECK (one_time_charges_label IS NULL OR length(one_time_charges_label) <= 100);

-- Plans ------------------------------------------------------------------------
ALTER TABLE public.financing_plans
  DROP CONSTRAINT IF EXISTS financing_plans_pricing_method_check,
  DROP CONSTRAINT IF EXISTS financing_plans_check,
  DROP CONSTRAINT IF EXISTS financing_plans_check1;

ALTER TABLE public.financing_plans
  ADD COLUMN IF NOT EXISTS post_dated_cheques_required integer NOT NULL DEFAULT 0
    CHECK (post_dated_cheques_required BETWEEN 0 AND 60),
  ADD COLUMN IF NOT EXISTS requires_pta_approved boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS islamic_mode boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT financing_plans_method CHECK (pricing_method IN ('zero_charge', 'fixed_markup',
    'installment_price', 'percent_of_cash_price', 'percent_of_balance', 'flat_monthly_percent',
    'reducing_balance_monthly')),
  ADD CONSTRAINT financing_plans_rate_matches_method CHECK (
    (pricing_method IN ('percent_of_cash_price', 'percent_of_balance', 'flat_monthly_percent',
                        'reducing_balance_monthly')) = (rate_basis_points IS NOT NULL)),
  ADD CONSTRAINT financing_plans_fixed_matches_method CHECK ((pricing_method = 'fixed_markup') = (fixed_charge IS NOT NULL)),
  ADD CONSTRAINT financing_plans_islamic_pricing CHECK (NOT islamic_mode OR pricing_method <> 'reducing_balance_monthly');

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
      NEW.post_dated_cheques_required, NEW.requires_pta_approved, NEW.islamic_mode)
     IS DISTINCT FROM
     (OLD.pricing_method, OLD.rate_basis_points, OLD.fixed_charge, OLD.allowed_months,
      OLD.min_advance_basis_points, OLD.min_advance_amount, OLD.upfront_fee_amount,
      OLD.upfront_fee_basis_points, OLD.max_charge_basis_points, OLD.rounding_unit_paisa,
      OLD.guarantors_required, OLD.category, OLD.documents_required,
      OLD.post_dated_cheques_required, OLD.requires_pta_approved, OLD.islamic_mode) THEN
    NEW.version := OLD.version + 1;
  ELSE
    NEW.version := OLD.version;
  END IF;
  RETURN NEW;
END;
$$;

-- Contracts ------------------------------------------------------------------
ALTER TABLE public.contracts
  ADD COLUMN IF NOT EXISTS one_time_charges    numeric(12, 2),
  ADD COLUMN IF NOT EXISTS documents_collected text[],
  ADD COLUMN IF NOT EXISTS post_dated_cheques  integer;

-- Reducing-balance schedule (same arithmetic as installments-v2 `amortize`).
-- Returns no row when rounding would stop the balance from reducing.
CREATE OR REPLACE FUNCTION public.app_reducing_schedule(
  p_principal bigint, p_rate_bp integer, p_months integer, p_unit bigint)
RETURNS TABLE (regular bigint, final bigint, charge bigint)
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_growth numeric := 1;
  v_base numeric := 1;
  v_numerator numeric;
  v_denominator numeric;
  v_regular bigint := 0;
  v_balance bigint := p_principal;
  v_interest bigint;
  v_amount bigint;
  v_charge bigint := 0;
  i integer;
BEGIN
  FOR i IN 1..p_months LOOP
    v_growth := v_growth * (10000 + p_rate_bp);
    v_base := v_base * 10000;
  END LOOP;
  IF p_months > 1 THEN
    v_numerator := p_principal::numeric * p_rate_bp * v_growth;
    v_denominator := 10000 * (v_growth - v_base);
    v_regular := div(2 * v_numerator + v_denominator * p_unit, 2 * v_denominator * p_unit)::bigint * p_unit;
  END IF;

  FOR i IN 1..p_months LOOP
    v_interest := public.app_mul_div_round(v_balance, p_rate_bp, 10000);
    v_amount := CASE WHEN i = p_months THEN v_balance + v_interest ELSE v_regular END;
    IF v_amount - v_interest <= 0 OR v_amount - v_interest > v_balance THEN
      RETURN;
    END IF;
    v_balance := v_balance - (v_amount - v_interest);
    v_charge := v_charge + v_interest;
  END LOOP;

  regular := CASE WHEN p_months = 1 THEN v_amount ELSE v_regular END;
  final := v_amount;
  charge := v_charge;
  RETURN NEXT;
END;
$$;

/*
 * p_application (amounts in paisa as JSON numbers):
 *   application_key, customer_id, guarantor_ids[], product_id, plan_id,
 *   plan_version, cash_price, down_payment, months, first_due_date, charge,
 *   upfront_fee (plan fee + product one-time charges), regular_installment,
 *   final_installment, calculation_version, documents_collected[],
 *   post_dated_cheques, snapshot
 */
CREATE OR REPLACE FUNCTION public.create_contract_application(p_application jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
-- public: legacy contract triggers use unqualified names. All references here are qualified.
SET search_path = public
AS $$
DECLARE
  a jsonb := p_application;
  v_key uuid := (a ->> 'application_key')::uuid;
  v_existing uuid;
  v_plan public.financing_plans%ROWTYPE;
  v_product public.products%ROWTYPE;
  v_customer_shop uuid;
  v_guarantors uuid[];
  v_documents text[];
  v_cheques integer := coalesce((a ->> 'post_dated_cheques')::integer, 0);
  v_months integer := (a ->> 'months')::integer;
  v_cash bigint := (a ->> 'cash_price')::bigint;
  v_down bigint := (a ->> 'down_payment')::bigint;
  v_charge bigint := (a ->> 'charge')::bigint;
  v_fee bigint := (a ->> 'upfront_fee')::bigint;
  v_regular bigint := (a ->> 'regular_installment')::bigint;
  v_final bigint := (a ->> 'final_installment')::bigint;
  v_first_due date := (a ->> 'first_due_date')::date;
  v_principal bigint;
  v_financed bigint;
  v_expected_charge bigint;
  v_listed bigint;
  v_unit bigint;
  v_expected_regular bigint;
  v_expected_final bigint;
  v_contract_id uuid;
BEGIN
  IF v_key IS NULL THEN
    RAISE EXCEPTION 'application_key is required' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_plan FROM public.financing_plans WHERE plan_id = (a ->> 'plan_id')::uuid;
  IF NOT FOUND OR NOT public.app_has_shop_role(v_plan.shop_id,
       ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']) THEN
    RAISE EXCEPTION 'Not allowed to create applications for this shop' USING ERRCODE = '42501';
  END IF;

  -- Idempotency: a retried submission returns the original application.
  SELECT contract_id INTO v_existing FROM public.contracts
  WHERE application_key = v_key AND shop_id = v_plan.shop_id;
  IF v_existing IS NOT NULL THEN
    RETURN v_existing;
  END IF;

  IF NOT v_plan.is_active OR v_plan.version <> (a ->> 'plan_version')::integer THEN
    RAISE EXCEPTION 'The financing plan changed; quote again' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_product FROM public.products
  WHERE product_id = (a ->> 'product_id')::uuid AND shop_id = v_plan.shop_id AND is_active;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product is not available' USING ERRCODE = '22023';
  END IF;
  IF v_plan.category IS NOT NULL AND v_plan.category <> v_product.category THEN
    RAISE EXCEPTION 'Plan does not apply to this product' USING ERRCODE = '22023';
  END IF;
  IF v_plan.requires_pta_approved AND v_product.category = 'mobile' AND v_product.pta_status <> 'approved' THEN
    RAISE EXCEPTION 'This plan only finances PTA-approved phones' USING ERRCODE = '22023';
  END IF;

  SELECT shop_id INTO v_customer_shop FROM public.customers WHERE customer_id = (a ->> 'customer_id')::uuid;
  IF v_customer_shop IS DISTINCT FROM v_plan.shop_id THEN
    RAISE EXCEPTION 'Customer belongs to another shop' USING ERRCODE = '23514';
  END IF;

  -- Terms -------------------------------------------------------------------
  IF v_cash IS DISTINCT FROM public.app_paisa(v_product.cash_price) THEN
    RAISE EXCEPTION 'Cash price does not match the catalogue' USING ERRCODE = '22023';
  END IF;
  IF v_months IS NULL OR NOT (v_months = ANY (v_plan.allowed_months)) THEN
    RAISE EXCEPTION 'Tenure is not offered by this plan' USING ERRCODE = '22023';
  END IF;
  IF v_first_due IS NULL OR v_first_due < (now() AT TIME ZONE 'Asia/Karachi')::date THEN
    RAISE EXCEPTION 'First due date must be today or later' USING ERRCODE = '22023';
  END IF;
  IF v_down IS NULL OR v_down < 0 OR v_down >= v_cash
     OR v_down < greatest(public.app_paisa(v_plan.min_advance_amount),
                          public.app_mul_div_round(v_cash, v_plan.min_advance_basis_points, 10000)) THEN
    RAISE EXCEPTION 'Advance is outside the plan limits' USING ERRCODE = '22023';
  END IF;

  v_principal := v_cash - v_down;
  v_unit := v_plan.rounding_unit_paisa;
  v_expected_charge := CASE v_plan.pricing_method
    WHEN 'zero_charge' THEN 0
    WHEN 'fixed_markup' THEN public.app_paisa(v_plan.fixed_charge)
    WHEN 'percent_of_cash_price' THEN public.app_mul_div_round(v_cash, v_plan.rate_basis_points, 10000)
    WHEN 'percent_of_balance' THEN public.app_mul_div_round(v_principal, v_plan.rate_basis_points, 10000)
    WHEN 'flat_monthly_percent' THEN public.app_mul_div_round(v_principal, v_plan.rate_basis_points * v_months, 10000)
  END;
  IF v_plan.pricing_method = 'installment_price' THEN
    SELECT public.app_paisa(installment_price) INTO v_listed FROM public.product_installment_prices
    WHERE product_id = v_product.product_id AND months = v_months;
    IF v_listed IS NULL OR v_listed < v_cash THEN
      RAISE EXCEPTION 'No valid installment price for this tenure' USING ERRCODE = '22023';
    END IF;
    v_expected_charge := v_listed - v_cash;
  END IF;
  IF v_plan.pricing_method = 'reducing_balance_monthly' THEN
    SELECT s.regular, s.final, s.charge INTO v_expected_regular, v_expected_final, v_expected_charge
    FROM public.app_reducing_schedule(v_principal, v_plan.rate_basis_points, v_months, v_unit) s;
    IF v_expected_charge IS NULL THEN
      RAISE EXCEPTION 'Installment schedule does not match the plan' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF v_charge IS DISTINCT FROM v_expected_charge THEN
    RAISE EXCEPTION 'Charge does not match the plan' USING ERRCODE = '22023';
  END IF;
  IF v_charge * 10000 > v_principal * v_plan.max_charge_basis_points THEN
    RAISE EXCEPTION 'Charge exceeds the plan cap' USING ERRCODE = '22023';
  END IF;
  IF v_fee IS DISTINCT FROM public.app_paisa(v_plan.upfront_fee_amount)
       + public.app_mul_div_round(v_cash, v_plan.upfront_fee_basis_points, 10000)
       + public.app_paisa(v_product.one_time_charges) THEN
    RAISE EXCEPTION 'Upfront fee does not match the plan' USING ERRCODE = '22023';
  END IF;

  v_financed := v_principal + v_charge;
  IF v_plan.pricing_method <> 'reducing_balance_monthly' THEN
    -- Same split as the engine: regular rounded half-up to the unit, remainder last.
    v_expected_regular := CASE WHEN v_months = 1 THEN v_financed
      ELSE ((2 * v_financed + v_months * v_unit) / (2 * v_months * v_unit)) * v_unit END;
    v_expected_final := v_financed - v_expected_regular * (v_months - 1);
  END IF;
  IF v_regular IS DISTINCT FROM v_expected_regular OR v_final IS DISTINCT FROM v_expected_final
     OR v_regular <= 0 OR v_final <= 0 THEN
    RAISE EXCEPTION 'Installment schedule does not match the plan' USING ERRCODE = '22023';
  END IF;

  -- Verification ------------------------------------------------------------
  SELECT coalesce(array_agg(DISTINCT g::uuid), '{}') INTO v_guarantors
  FROM jsonb_array_elements_text(coalesce(a -> 'guarantor_ids', '[]'::jsonb)) AS g;
  IF cardinality(v_guarantors) < v_plan.guarantors_required THEN
    RAISE EXCEPTION 'This plan requires % guarantor(s)', v_plan.guarantors_required USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(v_guarantors) AS gid
    WHERE NOT EXISTS (
      SELECT 1 FROM public.guarantors g
      WHERE g.guarantor_id = gid AND g.customer_id = (a ->> 'customer_id')::uuid AND g.shop_id = v_plan.shop_id)
  ) THEN
    RAISE EXCEPTION 'Guarantor does not belong to this customer' USING ERRCODE = '22023';
  END IF;

  SELECT coalesce(array_agg(DISTINCT d), '{}') INTO v_documents
  FROM jsonb_array_elements_text(coalesce(a -> 'documents_collected', '[]'::jsonb)) AS d;
  IF NOT (v_documents @> v_plan.documents_required) THEN
    RAISE EXCEPTION 'Not every required document was collected' USING ERRCODE = '22023';
  END IF;
  IF v_cheques < v_plan.post_dated_cheques_required THEN
    RAISE EXCEPTION 'This plan requires % post-dated cheque(s)', v_plan.post_dated_cheques_required
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.contracts (
    customer_id, guarantor_id, shop_id, created_by, product_name, product_price, down_payment,
    financed_amount, interest_rate, monthly_installment, total_months, total_amount, contract_status,
    product_id, plan_id, plan_version, financing_method, charge_amount, upfront_fee, final_installment,
    first_due_date, calculation_version, quote_snapshot, application_key,
    one_time_charges, documents_collected, post_dated_cheques)
  VALUES (
    (a ->> 'customer_id')::uuid, v_guarantors[1], v_plan.shop_id, auth.uid(), v_product.name,
    v_cash / 100.0, v_down / 100.0, v_principal / 100.0, 0, v_regular / 100.0, v_months,
    (v_down + v_financed) / 100.0, 'pending',
    v_product.product_id, v_plan.plan_id, v_plan.version, v_plan.pricing_method, v_charge / 100.0,
    v_fee / 100.0, v_final / 100.0, v_first_due, a ->> 'calculation_version', a -> 'snapshot', v_key,
    v_product.one_time_charges, v_documents, v_cheques)
  RETURNING contract_id INTO v_contract_id;

  INSERT INTO public.contract_guarantors (contract_id, guarantor_id, shop_id)
  SELECT v_contract_id, gid, v_plan.shop_id FROM unnest(v_guarantors) AS gid;

  RETURN v_contract_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.app_reducing_schedule(bigint, integer, integer, bigint) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.create_contract_application(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_contract_application(jsonb) TO authenticated;

COMMIT;
