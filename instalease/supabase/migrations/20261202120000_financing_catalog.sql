-- ============================================================================
-- Financing catalogue and authoritative contract applications (FIN-02).
--
-- * products                    — shop catalogue with cash prices.
-- * product_installment_prices  — shop price list: installment price per tenure.
-- * financing_plans             — shop-owned pricing method, tenures, minimum
--                                  advance, fees, charge cap, rounding and
--                                  guarantor/document requirements. Versioned:
--                                  any pricing change bumps `version`.
-- * contract_guarantors         — one or more guarantors per contract.
-- * create_contract_application — the ONLY way API roles create contracts. It
--   re-verifies the server quote (installments-v2) against the plan: tenure,
--   advance, charge method and cap, fee, rounding and schedule totals,
--   guarantors. Idempotent per application key.
--
-- Money columns are PKR DECIMAL(12,2); checks compare exact paisa (bigint).
-- Requires 20261130120000 (app_has_shop_role) and 20261201140000.
-- ============================================================================
BEGIN;

-- ----------------------------------------------------------------------------
-- Catalogue tables
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.products (
  product_id  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id     uuid NOT NULL REFERENCES public.shops(shop_id) ON DELETE RESTRICT,
  name        text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 200),
  brand       text CHECK (brand IS NULL OR length(brand) <= 100),
  category    text NOT NULL
              CHECK (category IN ('mobile', 'motorcycle', 'appliance', 'electronics', 'furniture', 'other')),
  cash_price  numeric(12, 2) NOT NULL CHECK (cash_price > 0),
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, product_id)
);

CREATE TABLE IF NOT EXISTS public.product_installment_prices (
  product_id        uuid NOT NULL,
  shop_id           uuid NOT NULL,
  months            integer NOT NULL CHECK (months BETWEEN 1 AND 60),
  installment_price numeric(12, 2) NOT NULL CHECK (installment_price > 0),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (product_id, months),
  FOREIGN KEY (shop_id, product_id) REFERENCES public.products(shop_id, product_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.financing_plans (
  plan_id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id                  uuid NOT NULL REFERENCES public.shops(shop_id) ON DELETE RESTRICT,
  name                     text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 120),
  category                 text
                           CHECK (category IN ('mobile', 'motorcycle', 'appliance', 'electronics', 'furniture', 'other')),
  pricing_method           text NOT NULL CHECK (pricing_method IN ('zero_charge', 'fixed_markup', 'installment_price',
                             'percent_of_cash_price', 'percent_of_balance', 'flat_monthly_percent')),
  rate_basis_points        integer CHECK (rate_basis_points BETWEEN 1 AND 100000),
  fixed_charge             numeric(12, 2) CHECK (fixed_charge > 0),
  allowed_months           integer[] NOT NULL CHECK (
                             cardinality(allowed_months) BETWEEN 1 AND 60
                             AND 1 <= ALL (allowed_months) AND 60 >= ALL (allowed_months)),
  min_advance_basis_points integer NOT NULL DEFAULT 0 CHECK (min_advance_basis_points BETWEEN 0 AND 10000),
  min_advance_amount       numeric(12, 2) NOT NULL DEFAULT 0 CHECK (min_advance_amount >= 0),
  upfront_fee_amount       numeric(12, 2) NOT NULL DEFAULT 0 CHECK (upfront_fee_amount >= 0),
  upfront_fee_basis_points integer NOT NULL DEFAULT 0 CHECK (upfront_fee_basis_points BETWEEN 0 AND 2000),
  max_charge_basis_points  integer NOT NULL DEFAULT 5000 CHECK (max_charge_basis_points BETWEEN 0 AND 20000),
  rounding_unit_paisa      integer NOT NULL DEFAULT 1 CHECK (rounding_unit_paisa IN (1, 100, 500, 1000, 5000, 10000)),
  guarantors_required      integer NOT NULL DEFAULT 0 CHECK (guarantors_required BETWEEN 0 AND 3),
  documents_required       text[] NOT NULL DEFAULT '{}',
  version                  integer NOT NULL DEFAULT 1,
  is_active                boolean NOT NULL DEFAULT true,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, plan_id),
  CHECK ((pricing_method IN ('percent_of_cash_price', 'percent_of_balance', 'flat_monthly_percent'))
         = (rate_basis_points IS NOT NULL)),
  CHECK ((pricing_method = 'fixed_markup') = (fixed_charge IS NOT NULL))
);

-- Pricing changes create a new plan version; quotes carry the version they used.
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
      NEW.guarantors_required, NEW.category)
     IS DISTINCT FROM
     (OLD.pricing_method, OLD.rate_basis_points, OLD.fixed_charge, OLD.allowed_months,
      OLD.min_advance_basis_points, OLD.min_advance_amount, OLD.upfront_fee_amount,
      OLD.upfront_fee_basis_points, OLD.max_charge_basis_points, OLD.rounding_unit_paisa,
      OLD.guarantors_required, OLD.category) THEN
    NEW.version := OLD.version + 1;
  ELSE
    NEW.version := OLD.version;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS financing_plan_versioning ON public.financing_plans;
CREATE TRIGGER financing_plan_versioning BEFORE UPDATE ON public.financing_plans
  FOR EACH ROW EXECUTE FUNCTION public.financing_plan_versioning();

CREATE OR REPLACE FUNCTION public.catalogue_touch()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  NEW.shop_id := OLD.shop_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS products_touch ON public.products;
CREATE TRIGGER products_touch BEFORE UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.catalogue_touch();
DROP TRIGGER IF EXISTS product_prices_touch ON public.product_installment_prices;
CREATE TRIGGER product_prices_touch BEFORE UPDATE ON public.product_installment_prices
  FOR EACH ROW EXECUTE FUNCTION public.catalogue_touch();

-- ----------------------------------------------------------------------------
-- Contract columns for the quote snapshot
-- ----------------------------------------------------------------------------
ALTER TABLE public.contracts
  ADD COLUMN IF NOT EXISTS product_id          uuid,
  ADD COLUMN IF NOT EXISTS plan_id             uuid,
  ADD COLUMN IF NOT EXISTS plan_version        integer,
  ADD COLUMN IF NOT EXISTS financing_method    text,
  ADD COLUMN IF NOT EXISTS charge_amount       numeric(12, 2),
  ADD COLUMN IF NOT EXISTS upfront_fee         numeric(12, 2),
  ADD COLUMN IF NOT EXISTS final_installment   numeric(12, 2),
  ADD COLUMN IF NOT EXISTS first_due_date      date,
  ADD COLUMN IF NOT EXISTS calculation_version text,
  ADD COLUMN IF NOT EXISTS quote_snapshot      jsonb,
  ADD COLUMN IF NOT EXISTS application_key     uuid;

CREATE UNIQUE INDEX IF NOT EXISTS contracts_application_key ON public.contracts (application_key)
  WHERE application_key IS NOT NULL;

ALTER TABLE public.contracts DROP CONSTRAINT IF EXISTS contracts_product_same_shop;
ALTER TABLE public.contracts ADD CONSTRAINT contracts_product_same_shop
  FOREIGN KEY (shop_id, product_id) REFERENCES public.products(shop_id, product_id);
ALTER TABLE public.contracts DROP CONSTRAINT IF EXISTS contracts_plan_same_shop;
ALTER TABLE public.contracts ADD CONSTRAINT contracts_plan_same_shop
  FOREIGN KEY (shop_id, plan_id) REFERENCES public.financing_plans(shop_id, plan_id);

CREATE TABLE IF NOT EXISTS public.contract_guarantors (
  contract_id  uuid NOT NULL REFERENCES public.contracts(contract_id) ON DELETE RESTRICT,
  guarantor_id uuid NOT NULL REFERENCES public.guarantors(guarantor_id) ON DELETE RESTRICT,
  shop_id      uuid NOT NULL REFERENCES public.shops(shop_id) ON DELETE RESTRICT,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (contract_id, guarantor_id)
);

-- ----------------------------------------------------------------------------
-- Privileges and RLS
-- ----------------------------------------------------------------------------
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_installment_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financing_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contract_guarantors ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.products, public.product_installment_prices, public.financing_plans,
  public.contract_guarantors FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.products, public.financing_plans TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_installment_prices TO authenticated;
GRANT SELECT ON public.contract_guarantors TO authenticated;
GRANT ALL ON public.products, public.product_installment_prices, public.financing_plans,
  public.contract_guarantors TO service_role;

-- Contracts are created only through create_contract_application().
REVOKE INSERT ON public.contracts FROM anon, authenticated;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['products', 'product_installment_prices', 'financing_plans'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_select_staff', t);
    EXECUTE format($p$CREATE POLICY %I ON public.%I FOR SELECT
      USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']))$p$,
      t || '_select_staff', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_insert_owner', t);
    EXECUTE format($p$CREATE POLICY %I ON public.%I FOR INSERT
      WITH CHECK (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner']))$p$, t || '_insert_owner', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_update_owner', t);
    EXECUTE format($p$CREATE POLICY %I ON public.%I FOR UPDATE
      USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner']))
      WITH CHECK (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner']))$p$, t || '_update_owner', t);
  END LOOP;
END $$;

DROP POLICY IF EXISTS "product_installment_prices_delete_owner" ON public.product_installment_prices;
CREATE POLICY "product_installment_prices_delete_owner" ON public.product_installment_prices
  FOR DELETE USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner']));

DROP POLICY IF EXISTS "contract_guarantors_select_staff" ON public.contract_guarantors;
CREATE POLICY "contract_guarantors_select_staff" ON public.contract_guarantors
  FOR SELECT USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));

-- ----------------------------------------------------------------------------
-- Authoritative application creation
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_paisa(p_amount numeric)
RETURNS bigint
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$ SELECT (p_amount * 100)::bigint $$;

-- round-half-up(value × numerator / denominator) on non-negative integers.
CREATE OR REPLACE FUNCTION public.app_mul_div_round(p_value bigint, p_numerator bigint, p_denominator bigint)
RETURNS bigint
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$ SELECT div(p_value::numeric * p_numerator * 2 + p_denominator, 2 * p_denominator::numeric)::bigint $$;

/*
 * p_application (amounts in paisa as JSON numbers):
 *   application_key, customer_id, guarantor_ids[], product_id, plan_id,
 *   plan_version, cash_price, down_payment, months, first_due_date,
 *   installment_price (price-list plans), charge, upfront_fee,
 *   regular_installment, final_installment, calculation_version, snapshot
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
  IF v_charge IS DISTINCT FROM v_expected_charge THEN
    RAISE EXCEPTION 'Charge does not match the plan' USING ERRCODE = '22023';
  END IF;
  IF v_charge * 10000 > v_principal * v_plan.max_charge_basis_points THEN
    RAISE EXCEPTION 'Charge exceeds the plan cap' USING ERRCODE = '22023';
  END IF;
  IF v_fee IS DISTINCT FROM public.app_paisa(v_plan.upfront_fee_amount)
       + public.app_mul_div_round(v_cash, v_plan.upfront_fee_basis_points, 10000) THEN
    RAISE EXCEPTION 'Upfront fee does not match the plan' USING ERRCODE = '22023';
  END IF;

  v_financed := v_principal + v_charge;
  v_unit := v_plan.rounding_unit_paisa;
  -- Same split as the engine: regular rounded half-up to the unit, remainder last.
  v_expected_regular := CASE WHEN v_months = 1 THEN v_financed
    ELSE ((2 * v_financed + v_months * v_unit) / (2 * v_months * v_unit)) * v_unit END;
  IF v_regular IS DISTINCT FROM v_expected_regular
     OR v_final IS DISTINCT FROM v_financed - v_regular * (v_months - 1)
     OR v_regular <= 0 OR v_final <= 0 THEN
    RAISE EXCEPTION 'Installment schedule does not match the plan' USING ERRCODE = '22023';
  END IF;

  -- Guarantors --------------------------------------------------------------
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

  INSERT INTO public.contracts (
    customer_id, guarantor_id, shop_id, created_by, product_name, product_price, down_payment,
    financed_amount, interest_rate, monthly_installment, total_months, total_amount, contract_status,
    product_id, plan_id, plan_version, financing_method, charge_amount, upfront_fee, final_installment,
    first_due_date, calculation_version, quote_snapshot, application_key)
  VALUES (
    (a ->> 'customer_id')::uuid, v_guarantors[1], v_plan.shop_id, auth.uid(), v_product.name,
    v_cash / 100.0, v_down / 100.0, v_principal / 100.0, 0, v_regular / 100.0, v_months,
    (v_down + v_financed) / 100.0, 'pending',
    v_product.product_id, v_plan.plan_id, v_plan.version, v_plan.pricing_method, v_charge / 100.0,
    v_fee / 100.0, v_final / 100.0, v_first_due, a ->> 'calculation_version', a -> 'snapshot', v_key)
  RETURNING contract_id INTO v_contract_id;

  INSERT INTO public.contract_guarantors (contract_id, guarantor_id, shop_id)
  SELECT v_contract_id, gid, v_plan.shop_id FROM unnest(v_guarantors) AS gid;

  RETURN v_contract_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION
  public.financing_plan_versioning(), public.catalogue_touch(),
  public.app_paisa(numeric), public.app_mul_div_round(bigint, bigint, bigint),
  public.create_contract_application(jsonb)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_contract_application(jsonb) TO authenticated;

COMMIT;
