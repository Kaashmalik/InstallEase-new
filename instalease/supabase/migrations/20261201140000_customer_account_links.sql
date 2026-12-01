-- ============================================================================
-- PORTAL-01 / F13: verified links between login accounts and customer records.
--
-- Before: the portal and the customer "self" policies assumed
--         customers.customer_id = auth.uid().
-- After:  a customer account sees a customer record only through an active
--         row in public.customer_accounts, created by shop credit staff
--         (admin, shop_owner, credit_manager) and revocable by them.
--
-- * No direct writes for API roles; staff use link_customer_account() /
--   revoke_customer_account(). Each customer record has at most one active
--   account; one account may link to records at several shops.
-- * Existing ID-matched records are backfilled with link_source
--   'legacy_id_match' (verified_by NULL) so current portal users keep access.
--   Staff should review those links; revoke any that are not genuine.
-- Requires 20261130120000 (app_has_shop_role, app_current_role).
-- ============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.customer_accounts (
  link_id     uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid        NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  customer_id uuid        NOT NULL REFERENCES public.customers(customer_id) ON DELETE RESTRICT,
  shop_id     uuid        NOT NULL REFERENCES public.shops(shop_id) ON DELETE RESTRICT,
  link_source text        NOT NULL DEFAULT 'staff_verified'
                          CHECK (link_source IN ('staff_verified', 'legacy_id_match')),
  verified_by uuid        REFERENCES public.users(user_id) ON DELETE SET NULL,
  verified_at timestamptz NOT NULL DEFAULT now(),
  revoked_by  uuid        REFERENCES public.users(user_id) ON DELETE SET NULL,
  revoked_at  timestamptz,
  CHECK (link_source = 'legacy_id_match' OR verified_by IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS customer_accounts_one_active_per_customer
  ON public.customer_accounts (customer_id) WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS customer_accounts_one_active_pair
  ON public.customer_accounts (user_id, customer_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS customer_accounts_user_active
  ON public.customer_accounts (user_id) WHERE revoked_at IS NULL;

ALTER TABLE public.customer_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_accounts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.customer_accounts TO authenticated;
GRANT ALL ON public.customer_accounts TO service_role;

CREATE POLICY "customer_accounts_select_self" ON public.customer_accounts
  FOR SELECT USING (user_id = auth.uid());
CREATE POLICY "customer_accounts_select_staff" ON public.customer_accounts
  FOR SELECT USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));

-- Customer records the active caller may see as a customer.
CREATE OR REPLACE FUNCTION public.app_linked_customer_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT ca.customer_id
  FROM public.customer_accounts ca
  JOIN public.users u ON u.user_id = ca.user_id
  WHERE ca.user_id = auth.uid()
    AND ca.revoked_at IS NULL
    AND u.is_active
    AND u.role = 'customer';
$$;

-- Backfill the legacy ID-equality linkage.
INSERT INTO public.customer_accounts (user_id, customer_id, shop_id, link_source)
SELECT u.user_id, c.customer_id, c.shop_id, 'legacy_id_match'
FROM public.customers c
JOIN public.users u ON u.user_id = c.customer_id AND u.role = 'customer'
WHERE NOT EXISTS (
  SELECT 1 FROM public.customer_accounts ca
  WHERE ca.customer_id = c.customer_id AND ca.revoked_at IS NULL
);

-- Replace the transitional customer_id = auth.uid() policies.
DROP POLICY IF EXISTS "customers_select_self" ON public.customers;
CREATE POLICY "customers_select_self" ON public.customers
  FOR SELECT USING (customer_id IN (SELECT public.app_linked_customer_ids()));

DROP POLICY IF EXISTS "contracts_select_self" ON public.contracts;
CREATE POLICY "contracts_select_self" ON public.contracts
  FOR SELECT USING (customer_id IN (SELECT public.app_linked_customer_ids()));

DROP POLICY IF EXISTS "installments_select_self" ON public.installments;
CREATE POLICY "installments_select_self" ON public.installments
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM public.contracts c
    WHERE c.contract_id = installments.contract_id
      AND c.customer_id IN (SELECT public.app_linked_customer_ids())
  ));

DROP POLICY IF EXISTS "payments_select_self" ON public.payments;
CREATE POLICY "payments_select_self" ON public.payments
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM public.contracts c
    WHERE c.contract_id = payments.contract_id
      AND c.customer_id IN (SELECT public.app_linked_customer_ids())
  ));

-- Staff link a customer record to an existing customer login, by email.
CREATE OR REPLACE FUNCTION public.link_customer_account(p_customer_id uuid, p_email text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_shop_id uuid;
  v_user_id uuid;
  v_link_id uuid;
BEGIN
  SELECT shop_id INTO v_shop_id FROM public.customers WHERE customer_id = p_customer_id;
  IF v_shop_id IS NULL
     OR NOT public.app_has_shop_role(v_shop_id, ARRAY['admin', 'shop_owner', 'credit_manager']) THEN
    RAISE EXCEPTION 'Not allowed to link accounts for this customer' USING ERRCODE = '42501';
  END IF;

  SELECT u.user_id INTO v_user_id
  FROM auth.users au
  JOIN public.users u ON u.user_id = au.id
  WHERE lower(au.email) = lower(btrim(p_email))
    AND u.role = 'customer'
    AND u.is_active;
  IF v_user_id IS NULL THEN
    -- Same message whether the email is unknown or not a customer account.
    RAISE EXCEPTION 'No active customer account found for that email' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.customer_accounts (user_id, customer_id, shop_id, link_source, verified_by)
  VALUES (v_user_id, p_customer_id, v_shop_id, 'staff_verified', auth.uid())
  RETURNING link_id INTO v_link_id;
  RETURN v_link_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_customer_account(p_link_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_shop_id uuid;
BEGIN
  SELECT shop_id INTO v_shop_id FROM public.customer_accounts
  WHERE link_id = p_link_id AND revoked_at IS NULL;
  IF v_shop_id IS NULL
     OR NOT public.app_has_shop_role(v_shop_id, ARRAY['admin', 'shop_owner', 'credit_manager']) THEN
    RAISE EXCEPTION 'Not allowed to revoke this link' USING ERRCODE = '42501';
  END IF;

  UPDATE public.customer_accounts
  SET revoked_at = now(), revoked_by = auth.uid()
  WHERE link_id = p_link_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION
  public.app_linked_customer_ids(),
  public.link_customer_account(uuid, text),
  public.revoke_customer_account(uuid)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.app_linked_customer_ids(),
  public.link_customer_account(uuid, text),
  public.revoke_customer_account(uuid)
TO authenticated;

COMMIT;
