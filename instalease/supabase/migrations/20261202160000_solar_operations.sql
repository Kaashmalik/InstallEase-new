-- ============================================================================
-- Solar operations: per-shop sizing assumptions and installation tracking.
--
-- * shop_solar_settings: each shop's own tariff (Rs/unit), expected generation
--   (units per kW per month) and tubewell panel oversize factor. Staff read;
--   owners/admins write. Shops without a row use the app defaults.
-- * solar_installations: one row per solar/tubewell contract tracking
--   survey → installation → net metering → handover. Staff read and update;
--   the linked customer can read their own (status, dates, customer note).
--   Every status change is logged in solar_installation_events (staff only).
-- Requires 20261202150000.
-- ============================================================================
BEGIN;

-- Sizing settings ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shop_solar_settings (
  shop_id uuid PRIMARY KEY REFERENCES public.shops (shop_id) ON DELETE CASCADE,
  tariff_per_unit numeric(8, 2) NOT NULL DEFAULT 55 CHECK (tariff_per_unit BETWEEN 1 AND 1000),
  units_per_kw_month numeric(6, 1) NOT NULL DEFAULT 120 CHECK (units_per_kw_month BETWEEN 30 AND 300),
  pump_oversize numeric(4, 2) NOT NULL DEFAULT 1.3 CHECK (pump_oversize BETWEEN 1 AND 2.5),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid DEFAULT auth.uid()
);

ALTER TABLE public.shop_solar_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shop_solar_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.shop_solar_settings TO authenticated;
GRANT ALL ON public.shop_solar_settings TO service_role;

DROP POLICY IF EXISTS "shop_solar_settings_select_staff" ON public.shop_solar_settings;
CREATE POLICY "shop_solar_settings_select_staff" ON public.shop_solar_settings FOR SELECT
  USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));
DROP POLICY IF EXISTS "shop_solar_settings_insert_owner" ON public.shop_solar_settings;
CREATE POLICY "shop_solar_settings_insert_owner" ON public.shop_solar_settings FOR INSERT
  WITH CHECK (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner']));
DROP POLICY IF EXISTS "shop_solar_settings_update_owner" ON public.shop_solar_settings;
CREATE POLICY "shop_solar_settings_update_owner" ON public.shop_solar_settings FOR UPDATE
  USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner']))
  WITH CHECK (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner']));

CREATE OR REPLACE FUNCTION public.shop_solar_settings_touch()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := auth.uid();
  IF TG_OP = 'UPDATE' THEN
    NEW.shop_id := OLD.shop_id;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS shop_solar_settings_touch ON public.shop_solar_settings;
CREATE TRIGGER shop_solar_settings_touch BEFORE INSERT OR UPDATE ON public.shop_solar_settings
  FOR EACH ROW EXECUTE FUNCTION public.shop_solar_settings_touch();

-- Installation tracking ----------------------------------------------------
CREATE TABLE IF NOT EXISTS public.solar_installations (
  installation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id uuid NOT NULL UNIQUE REFERENCES public.contracts (contract_id) ON DELETE CASCADE,
  shop_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'survey_pending' CHECK (status IN (
    'survey_pending', 'surveyed', 'installing', 'installed',
    'net_metering_applied', 'net_metering_approved', 'handed_over', 'cancelled')),
  survey_date date,
  installed_date date,
  net_metering_applied_date date,
  net_metering_approved_date date,
  handed_over_date date,
  /** Distribution company application / reference number. */
  net_metering_reference text CHECK (net_metering_reference IS NULL OR length(net_metering_reference) <= 60),
  /** Shown to the customer in the portal. */
  customer_note text CHECK (customer_note IS NULL OR length(customer_note) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid DEFAULT auth.uid(),
  CONSTRAINT solar_installations_date_order CHECK (
    (installed_date IS NULL OR survey_date IS NULL OR installed_date >= survey_date)
    AND (net_metering_applied_date IS NULL OR installed_date IS NULL OR net_metering_applied_date >= installed_date)
    AND (net_metering_approved_date IS NULL OR net_metering_applied_date IS NULL
         OR net_metering_approved_date >= net_metering_applied_date)),
  CONSTRAINT solar_installations_status_dates CHECK (
    (status NOT IN ('surveyed', 'installing') OR survey_date IS NOT NULL)
    AND (status NOT IN ('installed', 'net_metering_applied', 'net_metering_approved', 'handed_over') OR installed_date IS NOT NULL)
    AND (status NOT IN ('net_metering_applied', 'net_metering_approved') OR net_metering_applied_date IS NOT NULL)
    AND (status <> 'net_metering_approved' OR net_metering_approved_date IS NOT NULL)
    AND (status <> 'handed_over' OR handed_over_date IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS public.solar_installation_events (
  event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  installation_id uuid NOT NULL REFERENCES public.solar_installations (installation_id) ON DELETE CASCADE,
  shop_id uuid NOT NULL,
  from_status text,
  to_status text NOT NULL,
  changed_by uuid,
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS solar_installation_events_installation_idx
  ON public.solar_installation_events (installation_id, changed_at);

-- Shop comes from the contract, which must be a solar contract; it never changes.
CREATE OR REPLACE FUNCTION public.solar_installations_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_shop uuid;
  v_category text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT c.shop_id, p.category INTO v_shop, v_category
    FROM public.contracts c LEFT JOIN public.products p ON p.product_id = c.product_id
    WHERE c.contract_id = NEW.contract_id;
    IF v_shop IS NULL THEN
      RAISE EXCEPTION 'Contract not found' USING ERRCODE = '22023';
    END IF;
    IF v_category IS DISTINCT FROM 'solar' THEN
      RAISE EXCEPTION 'Installation tracking is for solar contracts' USING ERRCODE = '22023';
    END IF;
    NEW.shop_id := v_shop;
  ELSE
    NEW.contract_id := OLD.contract_id;
    NEW.shop_id := OLD.shop_id;
    NEW.created_at := OLD.created_at;
    IF OLD.status IN ('handed_over', 'cancelled') AND NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'A closed installation cannot change status' USING ERRCODE = '22023';
    END IF;
  END IF;
  NEW.updated_at := now();
  NEW.updated_by := auth.uid();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS solar_installations_guard ON public.solar_installations;
CREATE TRIGGER solar_installations_guard BEFORE INSERT OR UPDATE ON public.solar_installations
  FOR EACH ROW EXECUTE FUNCTION public.solar_installations_guard();

CREATE OR REPLACE FUNCTION public.solar_installations_log()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.solar_installation_events (installation_id, shop_id, from_status, to_status, changed_by)
    VALUES (NEW.installation_id, NEW.shop_id, CASE WHEN TG_OP = 'UPDATE' THEN OLD.status END, NEW.status, auth.uid());
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS solar_installations_log ON public.solar_installations;
CREATE TRIGGER solar_installations_log AFTER INSERT OR UPDATE ON public.solar_installations
  FOR EACH ROW EXECUTE FUNCTION public.solar_installations_log();

REVOKE EXECUTE ON FUNCTION public.solar_installations_guard(), public.solar_installations_log(),
  public.shop_solar_settings_touch() FROM PUBLIC, anon, authenticated;

ALTER TABLE public.solar_installations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.solar_installation_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.solar_installations, public.solar_installation_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.solar_installations TO authenticated;
GRANT SELECT ON public.solar_installation_events TO authenticated;
GRANT ALL ON public.solar_installations, public.solar_installation_events TO service_role;

DROP POLICY IF EXISTS "solar_installations_select_staff" ON public.solar_installations;
CREATE POLICY "solar_installations_select_staff" ON public.solar_installations FOR SELECT
  USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));
DROP POLICY IF EXISTS "solar_installations_select_self" ON public.solar_installations;
CREATE POLICY "solar_installations_select_self" ON public.solar_installations FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.contracts c
    WHERE c.contract_id = solar_installations.contract_id
      AND c.customer_id IN (SELECT public.app_linked_customer_ids())));
-- The guard sets shop_id from the contract, so the check also uses the contract's shop.
DROP POLICY IF EXISTS "solar_installations_insert_staff" ON public.solar_installations;
CREATE POLICY "solar_installations_insert_staff" ON public.solar_installations FOR INSERT
  WITH CHECK (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));
DROP POLICY IF EXISTS "solar_installations_update_staff" ON public.solar_installations;
CREATE POLICY "solar_installations_update_staff" ON public.solar_installations FOR UPDATE
  USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']))
  WITH CHECK (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));

DROP POLICY IF EXISTS "solar_installation_events_select_staff" ON public.solar_installation_events;
CREATE POLICY "solar_installation_events_select_staff" ON public.solar_installation_events FOR SELECT
  USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));

COMMIT;
