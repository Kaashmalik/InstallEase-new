-- ============================================================================
-- Phase 1 security hardening (MASTER_ROADMAP_2026 DB-01 / SEC-02)
-- Findings: F02 privilege columns, F03/F04 unsafe RPC grants, F05 broad
-- tenant policies, plus tenant-consistent references (§10.2).
--
-- Assumes the schema from legacy-sql/COMPLETE_SCHEMA_V2.sql +
-- SCHEMA_V2_ADDITIONS.sql. Before applying anywhere:
--   1. Back up the target database.
--   2. `supabase db pull` the deployed schema into a baseline migration and
--      diff it against those files; adjust this migration if they differ.
--   3. Apply to staging and run supabase/tests/phase1_security.test.sql.
--
-- Non-destructive: changes functions, grants, triggers and policies only.
-- No table, column or row is dropped or rewritten. Runs in one transaction,
-- so any failure leaves the database unchanged.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Caller-context helpers (no arguments: they only describe the caller).
--    Inactive users get NULL/false, so deactivation revokes access (ACC-08).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_current_role()
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.users WHERE user_id = auth.uid() AND is_active;
$$;

CREATE OR REPLACE FUNCTION public.app_current_shop_id()
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT shop_id FROM public.users WHERE user_id = auth.uid() AND is_active;
$$;

CREATE OR REPLACE FUNCTION public.app_has_shop_role(p_shop_id uuid, p_roles text[])
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users
    WHERE user_id = auth.uid()
      AND is_active
      AND shop_id IS NOT NULL
      AND shop_id = p_shop_id
      AND role = ANY (p_roles)
  );
$$;

CREATE OR REPLACE FUNCTION public.app_is_super_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users
    WHERE user_id = auth.uid() AND is_active AND role = 'super_admin'
  );
$$;

-- Legacy helpers took any user ID, letting a caller look up other users'
-- roles/shops. Policies only ever pass auth.uid(), so restrict to self.
CREATE OR REPLACE FUNCTION public.get_user_role(p_user_id uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.users WHERE user_id = p_user_id AND p_user_id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.get_user_shop_id(p_user_id uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT shop_id FROM public.users WHERE user_id = p_user_id AND p_user_id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin(p_user_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_user_id = auth.uid() AND public.app_is_super_admin();
$$;

-- ----------------------------------------------------------------------------
-- 2. F03/F04: function grants.
--    PostgreSQL grants EXECUTE to PUBLIC by default, so anonymous callers
--    could invoke SECURITY DEFINER RPCs. Revoke everything from anon/PUBLIC,
--    then remove signup/admin-setup RPCs from signed-in users too.
-- ----------------------------------------------------------------------------
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon;

DO $$
DECLARE
  fn record;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS signature
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND (
        -- Profiles are created only by the on_auth_user_created trigger.
        p.proname IN ('create_user_profile', 'setup_admin_user', 'archive_old_audit_logs')
        -- Legacy overloads with weaker checks than the V2 versions.
        OR p.oid::regprocedure::text IN (
          'assign_user_to_shop(uuid,uuid)',
          'change_user_role(uuid,text)'
        )
      )
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM authenticated', fn.signature);
  END LOOP;
END;
$$;

-- Pin search_path on SECURITY DEFINER functions that lacked it.
DO $$
DECLARE
  fn record;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS signature
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef
      AND NOT EXISTS (
        SELECT 1 FROM unnest(coalesce(p.proconfig, '{}')) cfg WHERE cfg LIKE 'search_path=%'
      )
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = public', fn.signature);
  END LOOP;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. F02: privileged columns on users and shops.
--    Triggers run as the caller (SECURITY INVOKER): API roles are restricted,
--    while trusted SECURITY DEFINER functions, service_role and operators
--    (any other current_user) keep working.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_user_privileges()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.role IS DISTINCT FROM 'customer' OR NEW.shop_id IS NOT NULL THEN
      IF NOT public.app_is_super_admin() THEN
        RAISE EXCEPTION 'Not allowed to create privileged profiles' USING ERRCODE = '42501';
      END IF;
    END IF;
  ELSE
    IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'user_id cannot be changed' USING ERRCODE = '42501';
    END IF;
    IF (NEW.role, NEW.shop_id, NEW.is_active) IS DISTINCT FROM (OLD.role, OLD.shop_id, OLD.is_active) THEN
      IF NOT public.app_is_super_admin() THEN
        RAISE EXCEPTION 'Not allowed to change role, shop or status' USING ERRCODE = '42501';
      END IF;
      IF OLD.user_id = auth.uid() THEN
        RAISE EXCEPTION 'Administrators cannot change their own access' USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  -- super_admin is granted only by an operator (SQL/service role).
  IF NEW.role = 'super_admin' AND (TG_OP = 'INSERT' OR OLD.role IS DISTINCT FROM 'super_admin') THEN
    RAISE EXCEPTION 'super_admin can only be granted by an operator' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_user_privileges ON public.users;
CREATE TRIGGER guard_user_privileges
  BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.guard_user_privileges();

-- Shop owners may edit their profile fields, not billing or entitlements.
CREATE OR REPLACE FUNCTION public.guard_shop_entitlements()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  protected text[] := ARRAY[
    'shop_id', 'subscription_status', 'subscription_plan', 'subscription_expires_at',
    'max_users', 'max_customers', 'is_active'
  ];
  col text;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') OR public.app_is_super_admin() THEN
    RETURN NEW;
  END IF;
  -- jsonb lookups tolerate columns that do not exist in a given deployment.
  FOREACH col IN ARRAY protected LOOP
    IF to_jsonb(NEW) -> col IS DISTINCT FROM to_jsonb(OLD) -> col THEN
      RAISE EXCEPTION 'Only platform operators can change %', col USING ERRCODE = '42501';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_shop_entitlements ON public.shops;
CREATE TRIGGER guard_shop_entitlements
  BEFORE UPDATE ON public.shops
  FOR EACH ROW EXECUTE FUNCTION public.guard_shop_entitlements();

-- ----------------------------------------------------------------------------
-- 4. Tenant-consistent references (§10.2): a child row's shop_id must match
--    the shop of the row it references. Args: parent table, parent key,
--    child foreign-key column. SECURITY DEFINER so RLS cannot hide a mismatch.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_same_shop()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  parent_shop uuid;
  ref_value uuid := (to_jsonb(NEW) ->> TG_ARGV[2])::uuid;
BEGIN
  IF ref_value IS NULL THEN
    RETURN NEW;
  END IF;
  EXECUTE format('SELECT shop_id FROM public.%I WHERE %I = $1', TG_ARGV[0], TG_ARGV[1])
    INTO parent_shop USING ref_value;
  IF parent_shop IS DISTINCT FROM NEW.shop_id THEN
    RAISE EXCEPTION '%.% must belong to the same shop', TG_TABLE_NAME, TG_ARGV[2]
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.enforce_same_shop() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS same_shop_customer ON public.guarantors;
CREATE TRIGGER same_shop_customer BEFORE INSERT OR UPDATE ON public.guarantors
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_shop('customers', 'customer_id', 'customer_id');

DROP TRIGGER IF EXISTS same_shop_customer ON public.contracts;
CREATE TRIGGER same_shop_customer BEFORE INSERT OR UPDATE ON public.contracts
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_shop('customers', 'customer_id', 'customer_id');

DROP TRIGGER IF EXISTS same_shop_contract ON public.installments;
CREATE TRIGGER same_shop_contract BEFORE INSERT OR UPDATE ON public.installments
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_shop('contracts', 'contract_id', 'contract_id');

DROP TRIGGER IF EXISTS same_shop_contract ON public.payments;
CREATE TRIGGER same_shop_contract BEFORE INSERT OR UPDATE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.enforce_same_shop('contracts', 'contract_id', 'contract_id');

-- ----------------------------------------------------------------------------
-- 5. F05: operation-specific policies.
--    staff    = admin, shop_owner, credit_manager, sales_rep
--    credit   = admin, shop_owner, credit_manager
--    managers = admin, shop_owner
--    Customers do NOT get shop-wide access. The transitional customer policies
--    keep the existing portal linkage (customers.customer_id = auth.uid())
--    until PORTAL-01 adds verified customer links.
--    Super-admin FOR ALL policies are kept for platform operations.
-- ----------------------------------------------------------------------------

-- users ----------------------------------------------------------------------
DROP POLICY IF EXISTS "users_select_shop_admin" ON public.users;
CREATE POLICY "users_select_shop_admin" ON public.users
  FOR SELECT USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner']));

-- Self-updates stay allowed; the guard trigger blocks privileged columns.
DROP POLICY IF EXISTS "users_update_own" ON public.users;
CREATE POLICY "users_update_own" ON public.users
  FOR UPDATE USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- shops ----------------------------------------------------------------------
DROP POLICY IF EXISTS "shops_select_own" ON public.shops;
CREATE POLICY "shops_select_own" ON public.shops
  FOR SELECT USING (shop_id = public.app_current_shop_id());

DROP POLICY IF EXISTS "shops_update_own" ON public.shops;
CREATE POLICY "shops_update_own" ON public.shops
  FOR UPDATE
  USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner']))
  WITH CHECK (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner']));

-- shop_applications: applicants edit only while pending, never review fields.
DROP POLICY IF EXISTS "shop_applications_update_own" ON public.shop_applications;
CREATE POLICY "shop_applications_update_own" ON public.shop_applications
  FOR UPDATE
  USING (user_id = auth.uid() AND status = 'pending')
  WITH CHECK (user_id = auth.uid() AND status = 'pending' AND reviewed_by IS NULL AND reviewed_at IS NULL);

-- notification_settings -------------------------------------------------------
DROP POLICY IF EXISTS "notification_settings_shop" ON public.notification_settings;
CREATE POLICY "notification_settings_select" ON public.notification_settings
  FOR SELECT USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));
CREATE POLICY "notification_settings_insert" ON public.notification_settings
  FOR INSERT WITH CHECK (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner']));
CREATE POLICY "notification_settings_update" ON public.notification_settings
  FOR UPDATE
  USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner']))
  WITH CHECK (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner']));

-- customers ------------------------------------------------------------------
DROP POLICY IF EXISTS "customers_shop_isolation" ON public.customers;
CREATE POLICY "customers_select_staff" ON public.customers
  FOR SELECT USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));
CREATE POLICY "customers_select_self" ON public.customers
  FOR SELECT USING (customer_id = auth.uid() AND public.app_current_role() = 'customer');
CREATE POLICY "customers_insert_staff" ON public.customers
  FOR INSERT WITH CHECK (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));
CREATE POLICY "customers_update_staff" ON public.customers
  FOR UPDATE
  USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']))
  WITH CHECK (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));
CREATE POLICY "customers_delete_managers" ON public.customers
  FOR DELETE USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner']));

-- guarantors -----------------------------------------------------------------
DROP POLICY IF EXISTS "guarantors_shop_isolation" ON public.guarantors;
CREATE POLICY "guarantors_select_staff" ON public.guarantors
  FOR SELECT USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));
CREATE POLICY "guarantors_insert_staff" ON public.guarantors
  FOR INSERT WITH CHECK (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));
CREATE POLICY "guarantors_update_staff" ON public.guarantors
  FOR UPDATE
  USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']))
  WITH CHECK (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));
CREATE POLICY "guarantors_delete_staff" ON public.guarantors
  FOR DELETE USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));

-- contracts ------------------------------------------------------------------
DROP POLICY IF EXISTS "contracts_shop_isolation" ON public.contracts;
CREATE POLICY "contracts_select_staff" ON public.contracts
  FOR SELECT USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));
CREATE POLICY "contracts_select_self" ON public.contracts
  FOR SELECT USING (customer_id = auth.uid() AND public.app_current_role() = 'customer');
-- New applications always start pending.
CREATE POLICY "contracts_insert_staff" ON public.contracts
  FOR INSERT WITH CHECK (
    contract_status = 'pending'
    AND public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep'])
  );
-- Credit decisions and lifecycle changes.
CREATE POLICY "contracts_update_credit" ON public.contracts
  FOR UPDATE
  USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager']))
  WITH CHECK (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager']));
-- Sales reps may edit applications only while pending, and cannot decide them.
CREATE POLICY "contracts_update_sales_pending" ON public.contracts
  FOR UPDATE
  USING (contract_status = 'pending' AND public.app_has_shop_role(shop_id, ARRAY['sales_rep']))
  WITH CHECK (contract_status = 'pending' AND public.app_has_shop_role(shop_id, ARRAY['sales_rep']));
-- Only unexecuted contracts can be deleted.
CREATE POLICY "contracts_delete_managers" ON public.contracts
  FOR DELETE USING (
    contract_status IN ('pending', 'cancelled')
    AND public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner'])
  );

-- installments: no client deletes; posted schedules change via credit roles.
DROP POLICY IF EXISTS "installments_shop_isolation" ON public.installments;
CREATE POLICY "installments_select_staff" ON public.installments
  FOR SELECT USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));
CREATE POLICY "installments_select_self" ON public.installments
  FOR SELECT USING (
    public.app_current_role() = 'customer'
    AND EXISTS (SELECT 1 FROM public.contracts c WHERE c.contract_id = installments.contract_id AND c.customer_id = auth.uid())
  );
CREATE POLICY "installments_insert_credit" ON public.installments
  FOR INSERT WITH CHECK (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager']));
CREATE POLICY "installments_update_credit" ON public.installments
  FOR UPDATE
  USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager']))
  WITH CHECK (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager']));

-- payments: append-only for shop users (corrections via reversal, PAY-01).
DROP POLICY IF EXISTS "payments_shop_isolation" ON public.payments;
CREATE POLICY "payments_select_staff" ON public.payments
  FOR SELECT USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));
CREATE POLICY "payments_select_self" ON public.payments
  FOR SELECT USING (
    public.app_current_role() = 'customer'
    AND EXISTS (SELECT 1 FROM public.contracts c WHERE c.contract_id = payments.contract_id AND c.customer_id = auth.uid())
  );
CREATE POLICY "payments_insert_staff" ON public.payments
  FOR INSERT WITH CHECK (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));

-- late_fees: computed by the scheduled job (service role); credit roles may waive.
DROP POLICY IF EXISTS "late_fees_shop_isolation" ON public.late_fees;
CREATE POLICY "late_fees_select_staff" ON public.late_fees
  FOR SELECT USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));
CREATE POLICY "late_fees_update_credit" ON public.late_fees
  FOR UPDATE
  USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager']))
  WITH CHECK (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager']));

-- notifications --------------------------------------------------------------
DROP POLICY IF EXISTS "notifications_shop_isolation" ON public.notifications;
CREATE POLICY "notifications_select_staff" ON public.notifications
  FOR SELECT USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));
CREATE POLICY "notifications_insert_staff" ON public.notifications
  FOR INSERT WITH CHECK (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));
CREATE POLICY "notifications_update_staff" ON public.notifications
  FOR UPDATE
  USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']))
  WITH CHECK (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));

-- reminders_log: append-only audit of reminder attempts.
DROP POLICY IF EXISTS "reminders_shop_isolation" ON public.reminders_log;
CREATE POLICY "reminders_select_staff" ON public.reminders_log
  FOR SELECT USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));
CREATE POLICY "reminders_insert_credit" ON public.reminders_log
  FOR INSERT WITH CHECK (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager']));

-- ----------------------------------------------------------------------------
-- 6. Grants for the new helpers (policies evaluate them as the caller).
-- ----------------------------------------------------------------------------
GRANT EXECUTE ON FUNCTION
  public.app_current_role(),
  public.app_current_shop_id(),
  public.app_has_shop_role(uuid, text[]),
  public.app_is_super_admin()
TO authenticated;

COMMIT;
