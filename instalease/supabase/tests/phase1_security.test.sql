-- ============================================================================
-- Phase 1 security acceptance tests (roadmap ACC-01, ACC-08; F02–F05).
--
-- Runs entirely inside one transaction that is ROLLED BACK: it creates
-- synthetic users/shops, impersonates API roles, records results and leaves
-- no data behind. Safe for a staging database; do not run on production.
--
--   psql "$STAGING_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/phase1_security.test.sql
--
-- Exits non-zero if any check fails.
-- ============================================================================
\set QUIET on
BEGIN;

-- ---------------------------------------------------------------------------
-- Test harness (temporary, dropped with the transaction)
-- ---------------------------------------------------------------------------
CREATE TEMP TABLE results (id serial, label text, passed boolean, detail text);
GRANT SELECT, INSERT ON results TO anon, authenticated, service_role;
GRANT USAGE ON SEQUENCE results_id_seq TO anon, authenticated, service_role;

-- Impersonate an API caller. Pass NULL for an anonymous request.
CREATE FUNCTION pg_temp.act(p_uid uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims',
    CASE WHEN p_uid IS NULL THEN '{"role":"anon"}'
         ELSE json_build_object('sub', p_uid, 'role', 'authenticated')::text END, true);
  EXECUTE CASE WHEN p_uid IS NULL THEN 'SET LOCAL ROLE anon' ELSE 'SET LOCAL ROLE authenticated' END;
END $$;

-- Statement must fail with the given SQLSTATE (42501 = insufficient privilege
-- or RLS violation). The failed statement is rolled back.
CREATE FUNCTION pg_temp.expect_error(p_label text, p_sql text, p_state text DEFAULT '42501')
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO results (label, passed, detail)
    VALUES (p_label, SQLSTATE = p_state, SQLSTATE || ': ' || SQLERRM);
    RETURN;
  END;
  INSERT INTO results (label, passed, detail) VALUES (p_label, false, 'statement succeeded');
END $$;

-- DML must succeed and affect exactly p_rows rows (0 = silently filtered by RLS).
CREATE FUNCTION pg_temp.expect_rows(p_label text, p_sql text, p_rows int)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE n int;
BEGIN
  EXECUTE p_sql;
  GET DIAGNOSTICS n = ROW_COUNT;
  INSERT INTO results (label, passed, detail) VALUES (p_label, n = p_rows, format('%s rows, expected %s', n, p_rows));
EXCEPTION WHEN OTHERS THEN
  INSERT INTO results (label, passed, detail) VALUES (p_label, false, SQLSTATE || ': ' || SQLERRM);
END $$;

-- Query returning one value must equal p_expected (as text; NULL compares equal).
CREATE FUNCTION pg_temp.expect_value(p_label text, p_sql text, p_expected text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  EXECUTE p_sql INTO v;
  INSERT INTO results (label, passed, detail)
  VALUES (p_label, v IS NOT DISTINCT FROM p_expected, format('got %s, expected %s', coalesce(v, 'NULL'), coalesce(p_expected, 'NULL')));
EXCEPTION WHEN OTHERS THEN
  INSERT INTO results (label, passed, detail) VALUES (p_label, false, SQLSTATE || ': ' || SQLERRM);
END $$;

-- Access must yield nothing: either zero rows or a permission error.
CREATE FUNCTION pg_temp.expect_no_access(p_label text, p_sql text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  EXECUTE 'SELECT count(*) FROM (' || p_sql || ') q' INTO n;
  INSERT INTO results (label, passed, detail) VALUES (p_label, n = 0, format('%s rows visible', n));
EXCEPTION WHEN insufficient_privilege THEN
  INSERT INTO results (label, passed, detail) VALUES (p_label, true, 'permission denied');
END $$;

-- ---------------------------------------------------------------------------
-- Fixtures (as the migration owner; synthetic IDs only)
-- ---------------------------------------------------------------------------
\set SA  '''0000000a-0000-4000-8000-000000000001'''
\set OA  '''0000000a-0000-4000-8000-000000000002'''
\set RA  '''0000000a-0000-4000-8000-000000000003'''
\set CMA '''0000000a-0000-4000-8000-000000000004'''
\set XA  '''0000000a-0000-4000-8000-000000000005'''
\set OB  '''0000000b-0000-4000-8000-000000000002'''
\set CU  '''0000000c-0000-4000-8000-000000000001'''
\set CU2 '''0000000c-0000-4000-8000-000000000002'''
\set SHOPA '''5a000000-0000-4000-8000-00000000000a'''
\set SHOPB '''5b000000-0000-4000-8000-00000000000b'''
\set CUSTA2 '''c2000000-0000-4000-8000-0000000000a2'''
\set CUSTB '''cb000000-0000-4000-8000-0000000000b1'''
\set CONA '''ca000000-0000-4000-8000-0000000000a1'''
\set CONACT '''ca000000-0000-4000-8000-0000000000a2'''
\set CONB '''cb000000-0000-4000-8000-0000000000b1'''

INSERT INTO auth.users (id, email) VALUES
  (:SA, 'sa@test.invalid'), (:OA, 'oa@test.invalid'), (:RA, 'ra@test.invalid'),
  (:CMA, 'cma@test.invalid'), (:XA, 'xa@test.invalid'), (:OB, 'ob@test.invalid'),
  (:CU, 'cu@test.invalid'), (:CU2, 'cu2@test.invalid');

-- Profiles may already exist via the on_auth_user_created trigger.
INSERT INTO public.users (user_id, username) VALUES
  (:SA, 't_sa'), (:OA, 't_oa'), (:RA, 't_ra'), (:CMA, 't_cma'), (:XA, 't_xa'), (:OB, 't_ob'), (:CU, 't_cu'), (:CU2, 't_cu2')
ON CONFLICT (user_id) DO NOTHING;

INSERT INTO public.shops (shop_id, shop_name) VALUES (:SHOPA, 'Test Shop A'), (:SHOPB, 'Test Shop B');

UPDATE public.users SET role = 'super_admin', shop_id = NULL WHERE user_id = :SA;
UPDATE public.users SET role = 'shop_owner', shop_id = :SHOPA WHERE user_id = :OA;
UPDATE public.users SET role = 'sales_rep', shop_id = :SHOPA WHERE user_id = :RA;
UPDATE public.users SET role = 'credit_manager', shop_id = :SHOPA WHERE user_id = :CMA;
UPDATE public.users SET role = 'admin', shop_id = :SHOPA, is_active = false WHERE user_id = :XA;
UPDATE public.users SET role = 'shop_owner', shop_id = :SHOPB WHERE user_id = :OB;
-- A customer account that (as in the legacy data model) carries a shop_id.
UPDATE public.users SET role = 'customer', shop_id = :SHOPA WHERE user_id = :CU;
-- A customer login with no verified link to any customer record.
UPDATE public.users SET role = 'customer', shop_id = NULL WHERE user_id = :CU2;

INSERT INTO public.customers (customer_id, shop_id, full_name, cnic_number, phone) VALUES
  (:CU, :SHOPA, 'Linked Customer', '3520100000001', '03000000001'),
  (:CUSTA2, :SHOPA, 'Other Customer A', '3520100000002', '03000000002'),
  (:CUSTB, :SHOPB, 'Customer B', '3520100000003', '03000000003');

INSERT INTO public.contracts (contract_id, customer_id, shop_id, product_name, product_price, down_payment,
  financed_amount, interest_rate, monthly_installment, total_months, total_amount, contract_status) VALUES
  (:CONA, :CU, :SHOPA, 'Phone', 120000, 30000, 90000, 0, 7500, 12, 120000, 'pending'),
  (:CONACT, :CU, :SHOPA, 'Fridge', 120000, 30000, 90000, 0, 7500, 12, 120000, 'active'),
  (:CONB, :CUSTB, :SHOPB, 'TV', 60000, 0, 60000, 0, 5000, 12, 60000, 'active');

INSERT INTO public.payments (contract_id, shop_id, amount, paid_by_type, payment_method) VALUES
  (:CONACT, :SHOPA, 7500, 'customer', 'cash'),
  (:CONB, :SHOPB, 5000, 'customer', 'cash');

INSERT INTO public.shop_applications (user_id, shop_name, status) VALUES (:CU, 'Pending Shop', 'pending');

-- Financing catalogue (FIN-02). Guarded so the legacy baseline run continues.
DO $$
BEGIN
  INSERT INTO public.products (product_id, shop_id, name, category, cash_price) VALUES
    ('b1000000-0000-4000-8000-0000000000a1', '5a000000-0000-4000-8000-00000000000a', 'Redmi 15C', 'mobile', 32000);
  INSERT INTO public.product_installment_prices (product_id, shop_id, months, installment_price) VALUES
    ('b1000000-0000-4000-8000-0000000000a1', '5a000000-0000-4000-8000-00000000000a', 6, 45000),
    ('b1000000-0000-4000-8000-0000000000a1', '5a000000-0000-4000-8000-00000000000a', 12, 60000);
  INSERT INTO public.financing_plans (plan_id, shop_id, name, category, pricing_method, allowed_months,
    min_advance_basis_points, max_charge_basis_points, rounding_unit_paisa, guarantors_required) VALUES
    ('b2000000-0000-4000-8000-0000000000a1', '5a000000-0000-4000-8000-00000000000a', 'Mobile price list',
      'mobile', 'installment_price', '{3,6,9,12}', 2500, 10000, 100, 1),
    ('b2000000-0000-4000-8000-0000000000a2', '5a000000-0000-4000-8000-00000000000a', 'Mobile 0%',
      'mobile', 'zero_charge', '{3}', 3000, 5000, 100, 0);
  -- Requirements (20261202130000): bank-style plan with documents and cheques,
  -- an EV with registration charges, a non-PTA phone and a PTA-only plan.
  INSERT INTO public.products (product_id, shop_id, name, category, cash_price, one_time_charges, pta_status) VALUES
    ('b1000000-0000-4000-8000-0000000000a2', '5a000000-0000-4000-8000-00000000000a', 'EV scooter', 'motorcycle', 280000, 3500, 'not_applicable'),
    ('b1000000-0000-4000-8000-0000000000a3', '5a000000-0000-4000-8000-00000000000a', 'Imported phone', 'mobile', 60000, 0, 'non_pta');
  INSERT INTO public.financing_plans (plan_id, shop_id, name, pricing_method, rate_basis_points, allowed_months,
    min_advance_basis_points, max_charge_basis_points, rounding_unit_paisa, guarantors_required,
    documents_required, post_dated_cheques_required) VALUES
    ('b2000000-0000-4000-8000-0000000000a3', '5a000000-0000-4000-8000-00000000000a', 'Bank-style 2% reducing',
      'reducing_balance_monthly', 200, '{12}', 1500, 5000, 100, 0, '{"Salary slip"}', 6);
  INSERT INTO public.financing_plans (plan_id, shop_id, name, category, pricing_method, allowed_months,
    min_advance_basis_points, max_charge_basis_points, rounding_unit_paisa, guarantors_required, requires_pta_approved) VALUES
    ('b2000000-0000-4000-8000-0000000000a4', '5a000000-0000-4000-8000-00000000000a', 'PTA-only 0%',
      'mobile', 'zero_charge', '{3}', 2500, 5000, 100, 0, true);
  -- Solar (20261202140000): a solar system and a partner-bank plan.
  INSERT INTO public.products (product_id, shop_id, name, category, cash_price, attributes) VALUES
    ('b1000000-0000-4000-8000-0000000000a4', '5a000000-0000-4000-8000-00000000000a', '5 kW hybrid', 'solar', 820000,
      '{"system_size_kw": 5, "system_type": "hybrid", "net_metering_included": true, "battery_included": true}');
  INSERT INTO public.financing_plans (plan_id, shop_id, name, category, pricing_method, rate_basis_points, allowed_months,
    min_advance_basis_points, max_charge_basis_points, rounding_unit_paisa, guarantors_required, financed_by) VALUES
    ('b2000000-0000-4000-8000-0000000000a5', '5a000000-0000-4000-8000-00000000000a', 'Solar partner bank',
      'solar', 'reducing_balance_monthly', 130, '{60}', 2500, 10000, 100, 0, 'partner_bank');
EXCEPTION WHEN undefined_table OR undefined_column THEN
  RAISE NOTICE 'financing catalogue not installed';
END $$;
INSERT INTO public.guarantors (guarantor_id, customer_id, shop_id, full_name, cnic_number, phone) VALUES
  ('b3000000-0000-4000-8000-0000000000a1', :CUSTA2, :SHOPA, 'Guarantor A2', '3520100000011', '03000000011'),
  ('b3000000-0000-4000-8000-0000000000a2', :CU, :SHOPA, 'Guarantor CU', '3520100000012', '03000000012');

-- Ali's Redmi deal as the server would quote it (paisa); tests override fields.
CREATE FUNCTION pg_temp.app(p_overrides jsonb) RETURNS jsonb LANGUAGE sql AS $f$
  SELECT jsonb_build_object(
    'application_key', gen_random_uuid(),
    'customer_id', 'c2000000-0000-4000-8000-0000000000a2',
    'guarantor_ids', jsonb_build_array('b3000000-0000-4000-8000-0000000000a1'),
    'product_id', 'b1000000-0000-4000-8000-0000000000a1',
    'plan_id', 'b2000000-0000-4000-8000-0000000000a1',
    'plan_version', 1, 'cash_price', 3200000, 'down_payment', 1000000, 'months', 6,
    'first_due_date', '2099-01-10', 'charge', 1300000, 'upfront_fee', 0,
    'regular_installment', 583300, 'final_installment', 583500,
    'calculation_version', 'installments-v2', 'snapshot', '{}'::jsonb) || p_overrides
$f$;

-- ---------------------------------------------------------------------------
-- F02: privilege columns
-- ---------------------------------------------------------------------------
SELECT pg_temp.act(:RA);
SELECT pg_temp.expect_error('F02 sales rep cannot make self super_admin',
  format('UPDATE public.users SET role = %L WHERE user_id = %L', 'super_admin', :RA));
SELECT pg_temp.expect_error('F02 sales rep cannot move self to another shop',
  format('UPDATE public.users SET shop_id = %L WHERE user_id = %L', :SHOPB, :RA));
SELECT pg_temp.expect_rows('F02 user can edit own profile fields',
  format('UPDATE public.users SET full_name = %L WHERE user_id = %L', 'Renamed', :RA), 1);
SELECT pg_temp.expect_rows('F02 user cannot edit another user',
  format('UPDATE public.users SET full_name = %L WHERE user_id = %L', 'Hacked', :OA), 0);
RESET ROLE;

SELECT pg_temp.act(:CU);
SELECT pg_temp.expect_error('F02 customer cannot promote self',
  format('UPDATE public.users SET role = %L WHERE user_id = %L', 'admin', :CU));
SELECT pg_temp.expect_error('F02 applicant cannot self-approve application',
  format('UPDATE public.shop_applications SET status = %L WHERE user_id = %L', 'approved', :CU));
RESET ROLE;

SELECT pg_temp.act(:OA);
SELECT pg_temp.expect_error('F02 shop owner cannot change own subscription plan',
  format('UPDATE public.shops SET subscription_plan = %L WHERE shop_id = %L', 'enterprise', :SHOPA));
SELECT pg_temp.expect_rows('F02 shop owner can edit shop contact details',
  format('UPDATE public.shops SET phone = %L WHERE shop_id = %L', '0420000000', :SHOPA), 1);
SELECT pg_temp.expect_rows('F05 shop owner cannot edit another shop',
  format('UPDATE public.shops SET phone = %L WHERE shop_id = %L', '0420000000', :SHOPB), 0);
RESET ROLE;

SELECT pg_temp.act(:SA);
SELECT pg_temp.expect_rows('F02 super admin can change another user''s role',
  format('UPDATE public.users SET role = %L WHERE user_id = %L', 'credit_manager', :XA), 1);
SELECT pg_temp.expect_error('F02 super admin cannot grant super_admin via API',
  format('UPDATE public.users SET role = %L WHERE user_id = %L', 'super_admin', :OA));
SELECT pg_temp.expect_error('F02 super admin cannot change own access',
  format('UPDATE public.users SET is_active = false WHERE user_id = %L', :SA));
RESET ROLE;

-- ---------------------------------------------------------------------------
-- F03/F04: RPC exposure
-- ---------------------------------------------------------------------------
SELECT pg_temp.act(NULL);
SELECT pg_temp.expect_error('F04 anonymous cannot call create_user_profile',
  format('SELECT public.create_user_profile(%L::uuid, %L::varchar)', :OA, 'hijack'));
SELECT pg_temp.expect_error('F03 anonymous cannot call approve_shop_application',
  format('SELECT public.approve_shop_application(%L::uuid, NULL)', :SA));
SELECT pg_temp.expect_error('F03 anonymous cannot call change_user_role',
  format('SELECT public.change_user_role(%L::uuid, %L::varchar)', :CU, 'admin'));
SELECT pg_temp.expect_no_access('ACC-01 anonymous cannot read customers', 'SELECT 1 FROM public.customers');
SELECT pg_temp.expect_no_access('ACC-01 anonymous cannot read payments', 'SELECT 1 FROM public.payments');
RESET ROLE;

SELECT pg_temp.act(:RA);
SELECT pg_temp.expect_error('F04 signed-in user cannot call create_user_profile',
  format('SELECT public.create_user_profile(%L::uuid, %L::varchar)', :OA, 'hijack'));
SELECT pg_temp.expect_value('F03 get_user_role does not reveal other users',
  format('SELECT public.get_user_role(%L::uuid)', :OA), NULL);
SELECT pg_temp.expect_value('F03 get_user_role still works for self',
  format('SELECT public.get_user_role(%L::uuid)', :RA), 'sales_rep');
RESET ROLE;

-- ---------------------------------------------------------------------------
-- F05: tenant isolation and operation-specific permissions
-- ---------------------------------------------------------------------------
SELECT pg_temp.act(:OB);
SELECT pg_temp.expect_no_access('ACC-01 shop B owner cannot read shop A customers',
  format('SELECT 1 FROM public.customers WHERE shop_id = %L', :SHOPA));
SELECT pg_temp.expect_no_access('ACC-01 shop B owner cannot read shop A payments',
  format('SELECT 1 FROM public.payments WHERE shop_id = %L', :SHOPA));
SELECT pg_temp.expect_error('ACC-01 shop B owner cannot insert into shop A',
  format('INSERT INTO public.customers (shop_id, full_name, cnic_number, phone) VALUES (%L, %L, %L, %L)',
    :SHOPA, 'Injected', '3520100000009', '03000000009'));
RESET ROLE;

SELECT pg_temp.act(:RA);
SELECT pg_temp.expect_value('F05 sales rep sees own shop customers',
  format('SELECT count(*) FROM public.customers WHERE shop_id = %L', :SHOPA), '2');
SELECT pg_temp.expect_rows('F05 sales rep cannot delete payments',
  'DELETE FROM public.payments', 0);
SELECT pg_temp.expect_rows('F05 sales rep cannot edit payments',
  'UPDATE public.payments SET amount = 1', 0);
SELECT pg_temp.expect_error('F05 sales rep cannot approve a contract',
  format('UPDATE public.contracts SET contract_status = %L WHERE contract_id = %L', 'approved', :CONA));
SELECT pg_temp.expect_rows('F05 sales rep cannot edit an active contract',
  format('UPDATE public.contracts SET product_name = %L WHERE contract_id = %L', 'X', :CONACT), 0);
SELECT pg_temp.expect_error('F05 new contracts must start pending',
  format('INSERT INTO public.contracts (customer_id, shop_id, product_name, product_price, down_payment, financed_amount, interest_rate, monthly_installment, total_months, total_amount, contract_status) VALUES (%L, %L, %L, 1000, 0, 1000, 0, 100, 10, 1000, %L)',
    :CUSTA2, :SHOPA, 'Laptop', 'active'));
SELECT pg_temp.expect_value('F05 sales rep can create a pending application',
  format('SELECT (public.create_contract_application(pg_temp.app(%L)) IS NOT NULL)::text',
    '{"application_key": "d0000000-0000-4000-8000-000000000002", "plan_id": "b2000000-0000-4000-8000-0000000000a2",
      "guarantor_ids": [], "months": 3, "charge": 0, "regular_installment": 733300, "final_installment": 733400}'), 'true');
SELECT pg_temp.expect_value('F05 new applications start pending',
  'SELECT contract_status FROM public.contracts WHERE application_key = ''d0000000-0000-4000-8000-000000000002''', 'pending');
SELECT pg_temp.expect_rows('F05 sales rep cannot delete customers',
  'DELETE FROM public.customers', 0);
RESET ROLE;

SELECT pg_temp.act(:CMA);
SELECT pg_temp.expect_rows('F05 credit manager can approve a contract',
  format('UPDATE public.contracts SET contract_status = %L WHERE contract_id = %L', 'approved', :CONA), 1);
RESET ROLE;

SELECT pg_temp.act(:OA);
SELECT pg_temp.expect_rows('F05 shop owner cannot delete payments',
  'DELETE FROM public.payments', 0);
SELECT pg_temp.expect_rows('F05 shop owner cannot delete an active contract',
  format('DELETE FROM public.contracts WHERE contract_id = %L', :CONACT), 0);
SELECT pg_temp.expect_error('§10.2 contract cannot reference another shop''s customer',
  format('SELECT public.create_contract_application(pg_temp.app(%L))',
    json_build_object('customer_id', :CUSTB, 'guarantor_ids', '[]'::json)), '23514');
SELECT pg_temp.expect_error('§10.2 payment cannot reference another shop''s contract',
  format('INSERT INTO public.payments (contract_id, shop_id, amount, paid_by_type, payment_method) VALUES (%L, %L, 1, %L, %L)',
    :CONB, :SHOPA, 'customer', 'cash'), '23514');
RESET ROLE;

-- PORTAL-01: credit staff verify the customer's login before portal access.
SELECT pg_temp.act(:CMA);
SELECT pg_temp.expect_value('PORTAL credit manager links a customer account',
  format('SELECT (public.link_customer_account(%L, %L) IS NOT NULL)::text', :CU, 'CU@test.invalid'), 'true');
RESET ROLE;

-- Customer account with a shop_id must not get shop-wide access.
SELECT pg_temp.act(:CU);
SELECT pg_temp.expect_value('F05 customer sees only own customer record',
  'SELECT count(*) FROM public.customers', '1');
SELECT pg_temp.expect_value('F05 customer sees only own contracts',
  'SELECT count(*) FROM public.contracts', '2');
SELECT pg_temp.expect_value('F05 customer sees only own payments',
  'SELECT count(*) FROM public.payments', '1');
SELECT pg_temp.expect_error('F05 customer cannot record payments',
  format('INSERT INTO public.payments (contract_id, shop_id, amount, paid_by_type, payment_method) VALUES (%L, %L, 1, %L, %L)',
    :CONACT, :SHOPA, 'customer', 'cash'));
SELECT pg_temp.expect_value('PORTAL customer sees own active link',
  'SELECT count(*) FROM public.customer_accounts', '1');
SELECT pg_temp.expect_error('PORTAL customer cannot create links directly',
  format('INSERT INTO public.customer_accounts (user_id, customer_id, shop_id, verified_by) VALUES (%L, %L, %L, %L)',
    :CU, :CUSTA2, :SHOPA, :CU));
SELECT pg_temp.expect_error('PORTAL customer cannot link self via RPC',
  format('SELECT public.link_customer_account(%L, %L)', :CUSTA2, 'cu@test.invalid'));
RESET ROLE;

SELECT pg_temp.act(:CU2);
SELECT pg_temp.expect_value('PORTAL unlinked customer sees no customer records',
  'SELECT count(*) FROM public.customers', '0');
SELECT pg_temp.expect_value('PORTAL unlinked customer sees no contracts',
  'SELECT count(*) FROM public.contracts', '0');
RESET ROLE;

SELECT pg_temp.act(:RA);
SELECT pg_temp.expect_error('PORTAL sales rep cannot link accounts',
  format('SELECT public.link_customer_account(%L, %L)', :CUSTA2, 'cu2@test.invalid'));
RESET ROLE;

SELECT pg_temp.act(:OB);
SELECT pg_temp.expect_error('PORTAL other-shop owner cannot link shop A customer',
  format('SELECT public.link_customer_account(%L, %L)', :CUSTA2, 'cu2@test.invalid'));
RESET ROLE;

SELECT pg_temp.act(:OA);
SELECT pg_temp.expect_error('PORTAL staff accounts cannot be linked as customers',
  format('SELECT public.link_customer_account(%L, %L)', :CUSTA2, 'ra@test.invalid'), '22023');
SELECT pg_temp.expect_error('PORTAL one active account per customer record',
  format('SELECT public.link_customer_account(%L, %L)', :CU, 'cu2@test.invalid'), '23505');
SELECT pg_temp.expect_value('PORTAL owner revokes the link',
  format('SELECT %L FROM (SELECT public.revoke_customer_account(link_id) FROM public.customer_accounts WHERE customer_id = %L AND revoked_at IS NULL) s',
    'ok', :CU), 'ok');
RESET ROLE;

SELECT pg_temp.act(:CU);
SELECT pg_temp.expect_value('PORTAL revoked customer loses contract access',
  'SELECT count(*) FROM public.contracts', '0');
SELECT pg_temp.expect_value('PORTAL revoked customer loses payment access',
  'SELECT count(*) FROM public.payments', '0');
RESET ROLE;

-- ACC-08: deactivated staff lose access even with a valid session.
UPDATE public.users SET role = 'admin' WHERE user_id = :XA;
SELECT pg_temp.act(:XA);
SELECT pg_temp.expect_no_access('ACC-08 inactive admin cannot read customers', 'SELECT 1 FROM public.customers');
SELECT pg_temp.expect_no_access('ACC-08 inactive admin cannot read payments', 'SELECT 1 FROM public.payments');
RESET ROLE;

-- ---------------------------------------------------------------------------
-- Notification provider credentials: server-only store, set via RPC.
-- ---------------------------------------------------------------------------
INSERT INTO public.notification_settings (shop_id) VALUES (:SHOPA) ON CONFLICT (shop_id) DO NOTHING;

SELECT pg_temp.act(:OA);
SELECT pg_temp.expect_value('SECRET owner can set a WhatsApp key via RPC',
  format('SELECT %L FROM (SELECT public.set_notification_credential(%L, %L, %L)) s', 'ok', :SHOPA, 'whatsapp', 'wa-secret'), 'ok');
SELECT pg_temp.expect_value('SECRET owner can set then clear an SMS key',
  format('SELECT %L FROM (SELECT public.set_notification_credential(%L, %L, %L), public.set_notification_credential(%L, %L, NULL)) s',
    'ok', :SHOPA, 'sms', 'sms-secret', :SHOPA, 'sms'), 'ok');
SELECT pg_temp.expect_value('SECRET owner sees configured flags only',
  format('SELECT whatsapp_configured::text || sms_configured::text FROM public.notification_credentials_status(%L)', :SHOPA),
  'truefalse');
SELECT pg_temp.expect_error('SECRET owner cannot read the credential store',
  'SELECT secret FROM public.notification_credentials');
SELECT pg_temp.expect_error('SECRET owner cannot write the credential store directly',
  format('INSERT INTO public.notification_credentials (shop_id, channel, secret) VALUES (%L, %L, %L)', :SHOPA, 'sms', 'x'));
SELECT pg_temp.expect_error('SECRET owner cannot read legacy WhatsApp key column',
  'SELECT whatsapp_api_key FROM public.notification_settings');
SELECT pg_temp.expect_error('SECRET legacy inline key columns stay empty',
  format('UPDATE public.notification_settings SET sms_api_key = %L WHERE shop_id = %L', 'inline', :SHOPA), '23514');
SELECT pg_temp.expect_value('SECRET owner can read non-secret settings',
  format('SELECT whatsapp_enabled::text FROM public.notification_settings WHERE shop_id = %L', :SHOPA), 'false');
RESET ROLE;

SELECT pg_temp.act(:RA);
SELECT pg_temp.expect_error('SECRET sales rep cannot set a key',
  format('SELECT public.set_notification_credential(%L, %L, %L)', :SHOPA, 'sms', 'x'));
SELECT pg_temp.expect_value('SECRET sales rep gets no credential status',
  format('SELECT count(*)::text FROM public.notification_credentials_status(%L)', :SHOPA), '0');
RESET ROLE;

SELECT pg_temp.act(:OB);
SELECT pg_temp.expect_error('SECRET other-shop owner cannot set a key',
  format('SELECT public.set_notification_credential(%L, %L, %L)', :SHOPA, 'whatsapp', 'x'));
SELECT pg_temp.expect_value('SECRET other-shop owner gets no credential status',
  format('SELECT count(*)::text FROM public.notification_credentials_status(%L)', :SHOPA), '0');
RESET ROLE;

SELECT pg_temp.act(NULL);
SELECT pg_temp.expect_error('SECRET anonymous cannot call credential status',
  format('SELECT 1 FROM public.notification_credentials_status(%L)', :SHOPA));
RESET ROLE;

SET LOCAL ROLE service_role;
SELECT pg_temp.expect_value('SECRET server role can read the stored key',
  format('SELECT secret FROM public.notification_credentials WHERE shop_id = %L AND channel = %L', :SHOPA, 'whatsapp'),
  'wa-secret');
RESET ROLE;

-- ---------------------------------------------------------------------------
-- PRIV-01: private documents, tenant folders, legacy bridge.
-- ---------------------------------------------------------------------------
\set DOCA   '''5a000000-0000-4000-8000-00000000000a/customers/a-front.jpg'''
\set DOCB   '''5b000000-0000-4000-8000-00000000000b/customers/b-front.jpg'''
\set LEGACY '''customers/cnic/legacy_front.jpg'''
\set ORPHAN '''customers/cnic/orphan.jpg'''
\set SLIPCU '''0000000c-0000-4000-8000-000000000001/slip.png'''
\set SLIPOA '''0000000a-0000-4000-8000-000000000002/slip.png'''

INSERT INTO storage.objects (id, bucket_id, name) VALUES
  (gen_random_uuid(), 'customer-documents', :DOCA),
  (gen_random_uuid(), 'customer-documents', :DOCB),
  (gen_random_uuid(), 'customer-documents', :LEGACY),
  (gen_random_uuid(), 'customer-documents', :ORPHAN),
  (gen_random_uuid(), 'payment-slips', :SLIPCU),
  (gen_random_uuid(), 'payment-slips', :SLIPOA);
UPDATE public.customers
SET cnic_front_image_url = 'https://example.supabase.co/storage/v1/object/public/customer-documents/' || :LEGACY
WHERE customer_id = :CUSTA2;

SELECT pg_temp.expect_value('PRIV document buckets are private',
  'SELECT bool_or(public)::text FROM storage.buckets WHERE id IN (''customer-documents'', ''guarantor-signatures'', ''payment-slips'')',
  'false');

SELECT pg_temp.act(:RA);
SELECT pg_temp.expect_value('PRIV staff read own shop documents',
  format('SELECT count(*) FROM storage.objects WHERE name = %L', :DOCA), '1');
SELECT pg_temp.expect_value('PRIV staff cannot read another shop''s documents',
  format('SELECT count(*) FROM storage.objects WHERE name = %L', :DOCB), '0');
SELECT pg_temp.expect_value('PRIV staff read legacy documents their shop references',
  format('SELECT count(*) FROM storage.objects WHERE name = %L', :LEGACY), '1');
SELECT pg_temp.expect_value('PRIV unreferenced legacy documents stay hidden',
  format('SELECT count(*) FROM storage.objects WHERE name = %L', :ORPHAN), '0');
SELECT pg_temp.expect_rows('PRIV staff upload into own shop folder',
  format('INSERT INTO storage.objects (id, bucket_id, name) VALUES (gen_random_uuid(), %L, %L)',
    'customer-documents', :SHOPA || '/customers/new.jpg'), 1);
SELECT pg_temp.expect_error('PRIV staff cannot upload into another shop folder',
  format('INSERT INTO storage.objects (id, bucket_id, name) VALUES (gen_random_uuid(), %L, %L)',
    'customer-documents', :SHOPB || '/customers/x.jpg'));
SELECT pg_temp.expect_error('PRIV staff cannot upload outside a tenant folder',
  format('INSERT INTO storage.objects (id, bucket_id, name) VALUES (gen_random_uuid(), %L, %L)',
    'customer-documents', 'customers/cnic/new.jpg'));
SELECT pg_temp.expect_rows('PRIV staff cannot delete documents',
  format('DELETE FROM storage.objects WHERE name = %L', :DOCA), 0);
RESET ROLE;

SELECT pg_temp.act(:OB);
SELECT pg_temp.expect_value('PRIV other shop cannot read referenced legacy documents',
  format('SELECT count(*) FROM storage.objects WHERE name = %L', :LEGACY), '0');
RESET ROLE;

SELECT pg_temp.act(NULL);
SELECT pg_temp.expect_no_access('PRIV anonymous cannot read documents or slips',
  'SELECT 1 FROM storage.objects WHERE bucket_id IN (''customer-documents'', ''payment-slips'')');
RESET ROLE;

SELECT pg_temp.act(:CU);
SELECT pg_temp.expect_value('PRIV applicant reads only own payment slips',
  'SELECT count(*) FROM storage.objects WHERE bucket_id = ''payment-slips''', '1');
SELECT pg_temp.expect_error('PRIV applicant cannot upload into another user''s slip folder',
  format('INSERT INTO storage.objects (id, bucket_id, name) VALUES (gen_random_uuid(), %L, %L)',
    'payment-slips', :OA || '/forged.png'));
SELECT pg_temp.expect_value('PRIV customer cannot read shop documents',
  format('SELECT count(*) FROM storage.objects WHERE name = %L', :DOCA), '0');
RESET ROLE;

SELECT pg_temp.act(:SA);
SELECT pg_temp.expect_value('PRIV super admin reviews all payment slips',
  'SELECT count(*) FROM storage.objects WHERE bucket_id = ''payment-slips''', '2');
RESET ROLE;

-- ---------------------------------------------------------------------------
-- FIN-02: catalogue privileges and authoritative applications.
-- ---------------------------------------------------------------------------
\set APPKEY '''d0000000-0000-4000-8000-000000000001'''

SELECT pg_temp.act(:RA);
SELECT pg_temp.expect_value('FIN sales rep creates Ali''s Redmi application',
  format('SELECT (public.create_contract_application(pg_temp.app(%L)) IS NOT NULL)::text',
    json_build_object('application_key', :APPKEY)), 'true');
SELECT pg_temp.expect_value('FIN application stores the verified quote',
  format('SELECT c.charge_amount::text || ''/'' || c.monthly_installment || ''/'' || c.final_installment || ''/'' || c.total_amount || ''/'' || c.plan_version
          FROM public.contracts c WHERE c.application_key = %L', :APPKEY), '13000.00/5833.00/5835.00/45000.00/1');
SELECT pg_temp.expect_value('FIN retried submission returns the same contract',
  format('SELECT (public.create_contract_application(pg_temp.app(%L)) = (SELECT contract_id FROM public.contracts WHERE application_key = %L))::text
          || (SELECT count(*) FROM public.contracts WHERE application_key = %L)',
    json_build_object('application_key', :APPKEY), :APPKEY, :APPKEY), 'true1');
SELECT pg_temp.expect_value('FIN guarantor recorded on the application',
  format('SELECT count(*) FROM public.contract_guarantors cg JOIN public.contracts c USING (contract_id) WHERE c.application_key = %L', :APPKEY), '1');
SELECT pg_temp.expect_error('FIN tampered charge is rejected',
  format('SELECT public.create_contract_application(pg_temp.app(%L))', '{"charge": 1000000}'), '22023');
SELECT pg_temp.expect_error('FIN tampered schedule is rejected',
  format('SELECT public.create_contract_application(pg_temp.app(%L))', '{"regular_installment": 583333, "final_installment": 583335}'), '22023');
SELECT pg_temp.expect_error('FIN tenure not offered is rejected',
  format('SELECT public.create_contract_application(pg_temp.app(%L))', '{"months": 5}'), '22023');
SELECT pg_temp.expect_error('FIN advance below plan minimum is rejected',
  format('SELECT public.create_contract_application(pg_temp.app(%L))',
    '{"down_payment": 700000, "regular_installment": 600000, "final_installment": 600000}'), '22023');
SELECT pg_temp.expect_error('FIN charge above plan cap is rejected',
  format('SELECT public.create_contract_application(pg_temp.app(%L))',
    '{"months": 12, "charge": 2800000, "regular_installment": 416700, "final_installment": 416300}'), '22023');
SELECT pg_temp.expect_error('FIN stale plan version is rejected',
  format('SELECT public.create_contract_application(pg_temp.app(%L))', '{"plan_version": 0}'), '22023');
SELECT pg_temp.expect_error('FIN required guarantor is enforced',
  format('SELECT public.create_contract_application(pg_temp.app(%L))', '{"guarantor_ids": []}'), '22023');
SELECT pg_temp.expect_error('FIN another customer''s guarantor is rejected',
  format('SELECT public.create_contract_application(pg_temp.app(%L))',
    '{"guarantor_ids": ["b3000000-0000-4000-8000-0000000000a2"]}'), '22023');
SELECT pg_temp.expect_error('FIN past first due date is rejected',
  format('SELECT public.create_contract_application(pg_temp.app(%L))', '{"first_due_date": "2020-01-01"}'), '22023');
SELECT pg_temp.expect_error('FIN contracts cannot be inserted directly',
  format('INSERT INTO public.contracts (customer_id, shop_id, product_name, product_price, down_payment, financed_amount, interest_rate, monthly_installment, total_months, total_amount) VALUES (%L, %L, %L, 1000, 0, 1000, 0, 100, 10, 1000)',
    :CUSTA2, :SHOPA, 'Direct'));
SELECT pg_temp.expect_error('FIN sales rep cannot create financing plans',
  format('INSERT INTO public.financing_plans (shop_id, name, pricing_method, allowed_months) VALUES (%L, %L, %L, %L)',
    :SHOPA, 'Rogue', 'zero_charge', '{60}'));
SELECT pg_temp.expect_rows('FIN sales rep cannot change product prices',
  format('UPDATE public.products SET cash_price = 1 WHERE shop_id = %L', :SHOPA), 0);
RESET ROLE;

SELECT pg_temp.act(:OB);
SELECT pg_temp.expect_error('FIN other shop cannot use shop A plans',
  format('SELECT public.create_contract_application(pg_temp.app(%L))', '{}'));
SELECT pg_temp.expect_value('FIN other shop cannot see shop A plans',
  'SELECT count(*) FROM public.financing_plans', '0');
RESET ROLE;

SELECT pg_temp.act(:OA);
SELECT pg_temp.expect_rows('FIN owner adds a product',
  format('INSERT INTO public.products (shop_id, name, category, cash_price) VALUES (%L, %L, %L, 165000)',
    :SHOPA, 'Honda CD 70', 'motorcycle'), 1);
SELECT pg_temp.expect_error('FIN products cannot be deleted (deactivate instead)',
  format('DELETE FROM public.products WHERE shop_id = %L', :SHOPA));
SELECT pg_temp.expect_rows('FIN owner changes a plan''s pricing',
  format('UPDATE public.financing_plans SET max_charge_basis_points = 9000 WHERE plan_id = %L',
    'b2000000-0000-4000-8000-0000000000a1'), 1);
SELECT pg_temp.expect_value('FIN pricing change bumps the plan version',
  format('SELECT version::text FROM public.financing_plans WHERE plan_id = %L',
    'b2000000-0000-4000-8000-0000000000a1'), '2');
RESET ROLE;

-- Requirements: reducing balance, one-time charges, documents, cheques, PTA, Islamic.
\set EVAPP '''{"product_id": "b1000000-0000-4000-8000-0000000000a2", "plan_id": "b2000000-0000-4000-8000-0000000000a3", "guarantor_ids": [], "cash_price": 28000000, "down_payment": 4200000, "months": 12, "charge": 3206245, "upfront_fee": 350000, "regular_installment": 2250500, "final_installment": 2250745, "documents_collected": ["Salary slip"], "post_dated_cheques": 6}'''
SELECT pg_temp.act(:RA);
SELECT pg_temp.expect_value('REQ bank-style 2% reducing-balance EV application verifies',
  format('SELECT (public.create_contract_application(pg_temp.app(%L::jsonb || %L)) IS NOT NULL)::text',
    :EVAPP, '{"application_key": "d0000000-0000-4000-8000-000000000003"}'), 'true');
SELECT pg_temp.expect_value('REQ reducing-balance contract stores charges and checklist',
  'SELECT charge_amount || ''/'' || one_time_charges || ''/'' || post_dated_cheques || ''/'' || array_to_string(documents_collected, '','')
   FROM public.contracts WHERE application_key = ''d0000000-0000-4000-8000-000000000003''',
  '32062.45/3500.00/6/Salary slip');
SELECT pg_temp.expect_error('REQ tampered reducing-balance interest is rejected',
  format('SELECT public.create_contract_application(pg_temp.app(%L::jsonb || %L))', :EVAPP,
    '{"charge": 3200000, "final_installment": 2244500}'), '22023');
SELECT pg_temp.expect_error('REQ registration charges must be collected at signing',
  format('SELECT public.create_contract_application(pg_temp.app(%L::jsonb || %L))', :EVAPP, '{"upfront_fee": 0}'), '22023');
SELECT pg_temp.expect_error('REQ missing required document is rejected',
  format('SELECT public.create_contract_application(pg_temp.app(%L::jsonb || %L))', :EVAPP, '{"documents_collected": []}'), '22023');
SELECT pg_temp.expect_error('REQ too few post-dated cheques is rejected',
  format('SELECT public.create_contract_application(pg_temp.app(%L::jsonb || %L))', :EVAPP, '{"post_dated_cheques": 5}'), '22023');
SELECT pg_temp.expect_error('REQ PTA-only plan refuses a non-PTA phone',
  format('SELECT public.create_contract_application(pg_temp.app(%L))',
    '{"product_id": "b1000000-0000-4000-8000-0000000000a3", "plan_id": "b2000000-0000-4000-8000-0000000000a4",
      "guarantor_ids": [], "cash_price": 6000000, "down_payment": 1500000, "months": 3, "charge": 0,
      "regular_installment": 1500000, "final_installment": 1500000}'), '22023');
RESET ROLE;

SELECT pg_temp.act(:OA);
SELECT pg_temp.expect_error('REQ Islamic plans cannot use reducing-balance pricing',
  format('INSERT INTO public.financing_plans (shop_id, name, pricing_method, rate_basis_points, allowed_months, islamic_mode) VALUES (%L, %L, %L, 200, %L, true)',
    :SHOPA, 'Islamic reducing', 'reducing_balance_monthly', '{12}'), '23514');
SELECT pg_temp.expect_rows('REQ owner adds an Islamic fixed-price plan',
  format('INSERT INTO public.financing_plans (shop_id, name, pricing_method, rate_basis_points, allowed_months, islamic_mode) VALUES (%L, %L, %L, 2500, %L, true)',
    :SHOPA, 'Islamic fixed', 'percent_of_cash_price', '{6,12}'), 1);
SELECT pg_temp.expect_rows('REQ changing required documents bumps the plan version',
  format('UPDATE public.financing_plans SET documents_required = %L WHERE plan_id = %L AND version = 1',
    '{"Salary slip","Utility bill"}', 'b2000000-0000-4000-8000-0000000000a3'), 1);
SELECT pg_temp.expect_value('REQ new plan version recorded',
  format('SELECT version::text FROM public.financing_plans WHERE plan_id = %L', 'b2000000-0000-4000-8000-0000000000a3'), '2');
RESET ROLE;

-- Solar: specs required; partner-bank plans never become shop contracts.
SELECT pg_temp.act(:OA);
SELECT pg_temp.expect_error('SOLAR products need system size and type',
  format('INSERT INTO public.products (shop_id, name, category, cash_price) VALUES (%L, %L, %L, 500000)',
    :SHOPA, 'Solar kit', 'solar'), '23514');
SELECT pg_temp.expect_error('SOLAR system type must be on-grid, hybrid or off-grid',
  format('INSERT INTO public.products (shop_id, name, category, cash_price, attributes) VALUES (%L, %L, %L, 500000, %L)',
    :SHOPA, 'Solar kit', 'solar', '{"system_size_kw": 3, "system_type": "wind"}'), '23514');
SELECT pg_temp.expect_rows('SOLAR owner adds a 10 kW on-grid system',
  format('INSERT INTO public.products (shop_id, name, category, cash_price, attributes) VALUES (%L, %L, %L, 1350000, %L)',
    :SHOPA, '10 kW on-grid', 'solar', '{"system_size_kw": 10, "system_type": "on_grid", "roof_area_sqft": 700}'), 1);
SELECT pg_temp.expect_rows('SOLAR switching a plan to partner-bank financing bumps its version',
  format('UPDATE public.financing_plans SET financed_by = %L WHERE plan_id = %L', 'partner_bank',
    'b2000000-0000-4000-8000-0000000000a2'), 1);
RESET ROLE;

-- Even a privileged direct insert cannot book a contract on a partner-bank plan.
SELECT pg_temp.expect_error('SOLAR partner-bank plans cannot become shop contracts',
  format('INSERT INTO public.contracts (customer_id, shop_id, product_name, product_price, down_payment, financed_amount,
            interest_rate, monthly_installment, total_months, total_amount, plan_id, product_id)
          VALUES (%L, %L, %L, 820000, 205000, 615000, 0, 14825, 60, 1094500, %L, %L)',
    :CUSTA2, :SHOPA, '5 kW hybrid', 'b2000000-0000-4000-8000-0000000000a5', 'b1000000-0000-4000-8000-0000000000a4'), '22023');

SELECT pg_temp.act(:RA);
SELECT pg_temp.expect_error('SOLAR application on a partner-bank plan is refused',
  format('SELECT public.create_contract_application(pg_temp.app(%L))',
    '{"plan_id": "b2000000-0000-4000-8000-0000000000a2", "guarantor_ids": [], "months": 3, "charge": 0,
      "plan_version": 2, "regular_installment": 733300, "final_installment": 733400}'), '22023');
RESET ROLE;

-- Tubewells, appliances and the high-value cheque rule.
SELECT pg_temp.act(:OA);
SELECT pg_temp.expect_error('TUBE tubewell needs pump HP, motor type and supply',
  format('INSERT INTO public.products (shop_id, name, category, cash_price, attributes) VALUES (%L, %L, %L, 650000, %L)',
    :SHOPA, '5 HP pump', 'solar', '{"system_size_kw": 5, "system_type": "off_grid", "application": "tubewell", "tubewell": {"pump_hp": 5}}'), '23514');
SELECT pg_temp.expect_rows('TUBE owner adds a 10 HP submersible tubewell with VFD',
  format('INSERT INTO public.products (shop_id, name, category, cash_price, attributes) VALUES (%L, %L, %L, 1450000, %L)',
    :SHOPA, '10 HP tubewell', 'solar', '{"system_size_kw": 10, "system_type": "off_grid", "application": "tubewell",
      "tubewell": {"pump_hp": 10, "motor_type": "submersible", "motor_supply": "ac", "vfd_included": true, "cable_meters": 100}}'), 1);
SELECT pg_temp.expect_error('APPL appliance type must be a known type',
  format('INSERT INTO public.products (shop_id, name, category, cash_price, attributes) VALUES (%L, %L, %L, 30000, %L)',
    :SHOPA, 'Cooler', 'appliance', '{"appliance_type": "spaceship"}'), '23514');
SELECT pg_temp.expect_error('HV a high-value threshold needs a cheque count',
  format('UPDATE public.financing_plans SET high_value_amount = 100000 WHERE plan_id = %L',
    'b2000000-0000-4000-8000-0000000000a3'), '23514');
SELECT pg_temp.expect_rows('HV owner sets 2 cheques above Rs 100,000',
  format('UPDATE public.financing_plans SET high_value_amount = 100000, high_value_cheques = 2 WHERE plan_id = %L',
    'b2000000-0000-4000-8000-0000000000a3'), 1);
SELECT pg_temp.expect_value('HV the rule bumps the plan version',
  format('SELECT version::text FROM public.financing_plans WHERE plan_id = %L', 'b2000000-0000-4000-8000-0000000000a3'), '3');
RESET ROLE;

SELECT pg_temp.expect_error('HV a high-value contract without the cheques is refused',
  format('INSERT INTO public.contracts (customer_id, shop_id, product_name, product_price, down_payment, financed_amount,
            interest_rate, monthly_installment, total_months, total_amount, plan_id, post_dated_cheques)
          VALUES (%L, %L, %L, 145000, 29000, 116000, 0, 12000, 12, 145000, %L, 1)',
    :CUSTA2, :SHOPA, 'Front-load washer', 'b2000000-0000-4000-8000-0000000000a3'), '22023');

-- Solar operations: shop sizing settings and installation tracking.
DO $fx$ BEGIN
  INSERT INTO public.contracts (contract_id, customer_id, shop_id, product_name, product_price, down_payment,
    financed_amount, interest_rate, monthly_installment, total_months, total_amount, product_id)
  VALUES ('ca000000-0000-4000-8000-0000000000c5', '0000000c-0000-4000-8000-000000000001',
    '5a000000-0000-4000-8000-00000000000a', '5 kW hybrid', 820000, 273000, 547000, 0, 45600, 12,
    820000, 'b1000000-0000-4000-8000-0000000000a4');
EXCEPTION WHEN undefined_table OR undefined_column OR foreign_key_violation THEN NULL;  -- legacy schema
END $fx$;

SELECT pg_temp.act(:RA);
SELECT pg_temp.expect_error('OPS sales rep cannot change sizing settings',
  format('INSERT INTO public.shop_solar_settings (shop_id, tariff_per_unit) VALUES (%L, 60)', :SHOPA));
SELECT pg_temp.expect_rows('OPS sales rep starts tracking a solar installation',
  format('INSERT INTO public.solar_installations (contract_id, shop_id) VALUES (%L, %L)',
    'ca000000-0000-4000-8000-0000000000c5', :SHOPB), 1);
SELECT pg_temp.expect_value('OPS installation takes the contract''s shop, not the one sent',
  'SELECT shop_id::text FROM public.solar_installations', '5a000000-0000-4000-8000-00000000000a');
SELECT pg_temp.expect_error('OPS only solar contracts are tracked',
  format('INSERT INTO public.solar_installations (contract_id) VALUES (%L)', :CONA), '22023');
SELECT pg_temp.expect_error('OPS installed needs an installation date',
  'UPDATE public.solar_installations SET status = ''installed''', '23514');
SELECT pg_temp.expect_error('OPS dates must be in order',
  'UPDATE public.solar_installations SET status = ''installed'', survey_date = ''2027-01-10'', installed_date = ''2027-01-05''', '23514');
SELECT pg_temp.expect_rows('OPS sales rep records the survey',
  'UPDATE public.solar_installations SET status = ''surveyed'', survey_date = ''2027-01-10'', customer_note = ''Installation team visits next week''', 1);
SELECT pg_temp.expect_value('OPS every status change is logged',
  'SELECT string_agg(to_status, '','' ORDER BY event_id) FROM public.solar_installation_events', 'survey_pending,surveyed');
SELECT pg_temp.expect_rows('OPS cancelling closes the installation',
  'UPDATE public.solar_installations SET status = ''cancelled''', 1);
SELECT pg_temp.expect_error('OPS a closed installation cannot reopen',
  'UPDATE public.solar_installations SET status = ''surveyed''', '22023');
RESET ROLE;

SELECT pg_temp.act(:OA);
SELECT pg_temp.expect_rows('OPS owner sets the shop tariff and generation',
  format('INSERT INTO public.shop_solar_settings (shop_id, tariff_per_unit, units_per_kw_month, pump_oversize) VALUES (%L, 62.5, 110, 1.4)', :SHOPA), 1);
SELECT pg_temp.expect_error('OPS settings are range-checked',
  format('UPDATE public.shop_solar_settings SET units_per_kw_month = 5 WHERE shop_id = %L', :SHOPA), '23514');
RESET ROLE;

-- Harvest installments: one payment every 6 months, markup per month of the term.
\set HARVKEY '''d0000000-0000-4000-8000-000000000009'''
\set HARVAPP '''{"product_id": "b1000000-0000-4000-8000-0000000000a4", "plan_id": "b2000000-0000-4000-8000-0000000000a6", "guarantor_ids": [], "cash_price": 82000000, "down_payment": 24600000, "months": 4, "charge": 27552000, "regular_installment": 21240000, "final_installment": 21232000}'''
SELECT pg_temp.act(:OA);
SELECT pg_temp.expect_error('HARV a harvest plan cannot use reducing balance',
  format('UPDATE public.financing_plans SET payment_interval_months = 6 WHERE plan_id = %L',
    'b2000000-0000-4000-8000-0000000000a3'), '23514');
SELECT pg_temp.expect_error('HARV payments are monthly or every 6 months',
  format('INSERT INTO public.financing_plans (shop_id, name, pricing_method, allowed_months, payment_interval_months) VALUES (%L, %L, %L, %L, 3)',
    :SHOPA, 'Quarterly', 'zero_charge', '{4}'), '23514');
SELECT pg_temp.expect_rows('HARV owner adds a tubewell harvest plan (2% a month, 2 or 4 payments)',
  format('INSERT INTO public.financing_plans (plan_id, shop_id, name, category, pricing_method, rate_basis_points,
            allowed_months, payment_interval_months, min_advance_basis_points, max_charge_basis_points, rounding_unit_paisa)
          VALUES (%L, %L, %L, %L, %L, 200, %L, 6, 3000, 10000, 10000)',
    'b2000000-0000-4000-8000-0000000000a6', :SHOPA, 'Harvest 2%', 'solar', 'flat_monthly_percent', '{2,4}'), 1);
RESET ROLE;

SELECT pg_temp.act(:RA);
SELECT pg_temp.expect_error('HARV markup for only 4 months (not the 24-month term) is refused',
  format('SELECT public.create_contract_application(pg_temp.app(%L::jsonb || %L))', :HARVAPP,
    '{"charge": 4592000, "regular_installment": 15468000, "final_installment": 15468000}'), '22023');
SELECT pg_temp.expect_value('HARV sales rep creates a 4-payment harvest application',
  format('SELECT (public.create_contract_application(pg_temp.app(%L::jsonb || %L)) IS NOT NULL)::text', :HARVAPP,
    json_build_object('application_key', :HARVKEY)), 'true');
SELECT pg_temp.expect_value('HARV contract records the 6-month interval and the 24-month markup',
  format('SELECT payment_interval_months || ''/'' || total_months || ''/'' || charge_amount || ''/'' || monthly_installment
          FROM public.contracts WHERE application_key = %L', :HARVKEY), '6/4/275520.00/212400.00');
RESET ROLE;

SELECT pg_temp.act(:OA);
SELECT pg_temp.expect_rows('HARV owner switches the plan to monthly',
  format('UPDATE public.financing_plans SET payment_interval_months = 1 WHERE plan_id = %L',
    'b2000000-0000-4000-8000-0000000000a6'), 1);
SELECT pg_temp.expect_value('HARV changing the interval bumps the plan version',
  format('SELECT version::text FROM public.financing_plans WHERE plan_id = %L', 'b2000000-0000-4000-8000-0000000000a6'), '2');
RESET ROLE;

-- Handover video statements (customer required, guarantor optional).
SELECT pg_temp.expect_value('VID handover video bucket is private',
  'SELECT public::text FROM storage.buckets WHERE id = ''handover-videos''', 'false');
SELECT pg_temp.act(:RA);
SELECT pg_temp.expect_error('VID video must be in the contract''s shop folder',
  'INSERT INTO public.contract_videos (contract_id, speaker, guarantor_id, storage_path, content_type, duration_seconds) SELECT contract_id, ' || format('%L, NULL, %L, %L, 75 FROM public.contracts WHERE application_key = ''d0000000-0000-4000-8000-000000000001''', 'customer', '5b000000-0000-4000-8000-00000000000b/handover/x.webm', 'video/webm'), '22023');
SELECT pg_temp.expect_error('VID statement must be at least 30 seconds',
  'INSERT INTO public.contract_videos (contract_id, speaker, guarantor_id, storage_path, content_type, duration_seconds) SELECT contract_id, ' || format('%L, NULL, %L, %L, 10 FROM public.contracts WHERE application_key = ''d0000000-0000-4000-8000-000000000001''', 'customer', '5a000000-0000-4000-8000-00000000000a/handover/short.webm', 'video/webm'), '23514');
SELECT pg_temp.expect_error('VID guarantor must be on the contract',
  'INSERT INTO public.contract_videos (contract_id, speaker, guarantor_id, storage_path, content_type, duration_seconds) SELECT contract_id, ' || format('%L, %L, %L, %L, 60 FROM public.contracts WHERE application_key = ''d0000000-0000-4000-8000-000000000001''', 'guarantor', 'b3000000-0000-4000-8000-0000000000a2', '5a000000-0000-4000-8000-00000000000a/handover/g2.webm', 'video/webm'), '22023');
SELECT pg_temp.expect_rows('VID sales rep records the customer statement',
  'INSERT INTO public.contract_videos (contract_id, speaker, guarantor_id, storage_path, content_type, duration_seconds) SELECT contract_id, ' || format('%L, NULL, %L, %L, 95 FROM public.contracts WHERE application_key = ''d0000000-0000-4000-8000-000000000001''', 'customer', '5a000000-0000-4000-8000-00000000000a/handover/c.webm', 'video/webm'), 1);
SELECT pg_temp.expect_rows('VID sales rep records the guarantor statement',
  'INSERT INTO public.contract_videos (contract_id, speaker, guarantor_id, storage_path, content_type, duration_seconds) SELECT contract_id, ' || format('%L, %L, %L, %L, 60 FROM public.contracts WHERE application_key = ''d0000000-0000-4000-8000-000000000001''', 'guarantor', 'b3000000-0000-4000-8000-0000000000a1', '5a000000-0000-4000-8000-00000000000a/handover/g.mp4', 'video/mp4'), 1);
SELECT pg_temp.expect_error('VID statements cannot be edited',
  'UPDATE public.contract_videos SET duration_seconds = 31');
SELECT pg_temp.expect_error('VID statements cannot be deleted',
  'DELETE FROM public.contract_videos');
RESET ROLE;

SELECT pg_temp.act(:CMA);
SELECT pg_temp.expect_error('VID no handover without the customer''s statement',
  format('UPDATE public.contracts SET contract_status = %L WHERE application_key = %L', 'active', 'd0000000-0000-4000-8000-000000000009'), '22023');
SELECT pg_temp.expect_rows('VID credit manager hands over once the statement is on file',
  format('UPDATE public.contracts SET contract_status = %L WHERE application_key = %L', 'active', 'd0000000-0000-4000-8000-000000000001'), 1);
RESET ROLE;

SELECT pg_temp.act(:OB);
SELECT pg_temp.expect_value('VID other shops see no statements',
  'SELECT count(*) FROM public.contract_videos', '0');
SELECT pg_temp.expect_error('VID other shops cannot upload into shop A''s folder',
  format('INSERT INTO storage.objects (id, bucket_id, name) VALUES (gen_random_uuid(), %L, %L)',
    'handover-videos', '5a000000-0000-4000-8000-00000000000a/handover/rogue.webm'));
RESET ROLE;

-- Installment schedule created at handover; contract terms fixed.
SELECT pg_temp.expect_value('SCHED month-end first due dates stay at month end',
  'SELECT public.app_schedule_date(''2027-01-31'', 1, 1) || '','' || public.app_schedule_date(''2027-01-31'', 2, 1)
     || '','' || public.app_schedule_date(''2027-08-31'', 1, 6) || '','' || public.app_schedule_date(''2027-01-30'', 1, 1)',
  '2027-02-28,2027-03-31,2028-02-29,2027-02-28');
SELECT pg_temp.expect_value('SCHED handover created the monthly schedule (6 payments, remainder last)',
  'SELECT count(*) || ''/'' || sum(amount_due) || ''/'' || min(due_date) || ''/'' || max(due_date) || ''/''
     || (SELECT amount_due FROM public.installments i2 JOIN public.contracts c2 USING (contract_id)
         WHERE c2.application_key = ''d0000000-0000-4000-8000-000000000001'' AND i2.installment_number = 6)
   FROM public.installments i JOIN public.contracts c USING (contract_id)
   WHERE c.application_key = ''d0000000-0000-4000-8000-000000000001''',
  '6/35000.00/2099-01-10/2099-06-10/5835.00');

SELECT pg_temp.act(:RA);
SELECT pg_temp.expect_rows('SCHED customer statement recorded for the harvest contract',
  'INSERT INTO public.contract_videos (contract_id, speaker, storage_path, content_type, duration_seconds)
   SELECT contract_id, ''customer'', ''5a000000-0000-4000-8000-00000000000a/handover/h.webm'', ''video/webm'', 70
   FROM public.contracts WHERE application_key = ''d0000000-0000-4000-8000-000000000009''', 1);
RESET ROLE;

SELECT pg_temp.act(:CMA);
SELECT pg_temp.expect_rows('SCHED harvest contract handed over',
  format('UPDATE public.contracts SET contract_status = %L WHERE application_key = %L', 'active', 'd0000000-0000-4000-8000-000000000009'), 1);
SELECT pg_temp.expect_value('SCHED harvest schedule: 4 payments, 6 months apart',
  'SELECT string_agg(due_date || '':'' || amount_due, '','' ORDER BY installment_number)
   FROM public.installments i JOIN public.contracts c USING (contract_id)
   WHERE c.application_key = ''d0000000-0000-4000-8000-000000000009''',
  '2099-01-10:212400.00,2099-07-10:212400.00,2100-01-10:212400.00,2100-07-10:212320.00');
SELECT pg_temp.expect_error('SCHED financed contract terms cannot be changed',
  format('UPDATE public.contracts SET monthly_installment = 1 WHERE application_key = %L', 'd0000000-0000-4000-8000-000000000001'), '22023');
SELECT pg_temp.expect_rows('SCHED status can still change',
  format('UPDATE public.contracts SET contract_status = %L WHERE application_key = %L', 'defaulted', 'd0000000-0000-4000-8000-000000000009'), 1);
SELECT pg_temp.expect_rows('SCHED status change back does not duplicate the schedule',
  format('UPDATE public.contracts SET contract_status = %L WHERE application_key = %L', 'active', 'd0000000-0000-4000-8000-000000000009'), 1);
SELECT pg_temp.expect_value('SCHED still 4 installments',
  'SELECT count(*) FROM public.installments i JOIN public.contracts c USING (contract_id)
   WHERE c.application_key = ''d0000000-0000-4000-8000-000000000009''', '4');
RESET ROLE;

-- Collections: overdue marking and late fees, monthly vs harvest grace.
DO $fx$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Karachi')::date;
  v_monthly uuid;
  v_harvest uuid;
BEGIN
  SELECT contract_id INTO v_monthly FROM public.contracts WHERE application_key = 'd0000000-0000-4000-8000-000000000001';
  SELECT contract_id INTO v_harvest FROM public.contracts WHERE application_key = 'd0000000-0000-4000-8000-000000000009';
  UPDATE public.notification_settings SET auto_late_fee = true, late_fee_percentage = 5
  WHERE shop_id = '5a000000-0000-4000-8000-00000000000a';
  INSERT INTO public.installments (installment_id, contract_id, shop_id, installment_number, due_date, amount_due, payment_status) VALUES
    ('e1000000-0000-4000-8000-0000000000a1', v_monthly, '5a000000-0000-4000-8000-00000000000a', 101, v_today - 10, 5833, 'pending'),
    ('e1000000-0000-4000-8000-0000000000a2', v_monthly, '5a000000-0000-4000-8000-00000000000a', 102, v_today - 2, 5833, 'pending'),
    ('e1000000-0000-4000-8000-0000000000a3', v_monthly, '5a000000-0000-4000-8000-00000000000a', 103, v_today + 5, 5833, 'pending'),
    ('e1000000-0000-4000-8000-0000000000a4', v_monthly, '5a000000-0000-4000-8000-00000000000a', 104, v_today - 30, 5833, 'partial'),
    ('e1000000-0000-4000-8000-0000000000b1', v_harvest, '5a000000-0000-4000-8000-00000000000a', 101, v_today - 10, 212400, 'pending'),
    ('e1000000-0000-4000-8000-0000000000b2', v_harvest, '5a000000-0000-4000-8000-00000000000a', 102, v_today - 20, 212400, 'pending');
  -- A fee that staff already waived must not come back.
  INSERT INTO public.late_fees (installment_id, shop_id, fee_amount, fee_percentage, days_overdue, waived)
  VALUES ('e1000000-0000-4000-8000-0000000000a4', '5a000000-0000-4000-8000-00000000000a', 291.65, 5, 25, true);
EXCEPTION WHEN undefined_table OR undefined_column OR not_null_violation OR foreign_key_violation THEN NULL;  -- legacy schema
END $fx$;

SELECT pg_temp.act(:RA);
SELECT pg_temp.expect_error('COLL sales rep cannot run late fees',
  format('SELECT * FROM public.apply_late_fees(%L)', :SHOPA));
RESET ROLE;

SELECT pg_temp.act(:OB);
SELECT pg_temp.expect_error('COLL other shop cannot run shop A''s late fees',
  format('SELECT * FROM public.apply_late_fees(%L)', :SHOPA));
RESET ROLE;

SELECT pg_temp.act(:CMA);
SELECT pg_temp.expect_value('COLL marks 5 overdue, charges 2 fees after the grace period',
  format('SELECT marked_overdue || ''/'' || fees_applied FROM public.apply_late_fees(%L)', :SHOPA), '5/2');
SELECT pg_temp.expect_value('COLL monthly: 5% fee after 3 days; within grace and not yet due: none',
  'SELECT string_agg(installment_number || '':'' || payment_status || '':'' || coalesce(late_fee, 0), '','' ORDER BY installment_number)
   FROM public.installments WHERE installment_id::text LIKE ''e1000000-%-0000000000a%''',
  '101:overdue:291.65,102:overdue:0.00,103:pending:0.00,104:overdue:0.00');
SELECT pg_temp.expect_value('COLL harvest: no fee within 15 days, 5% after',
  'SELECT string_agg(installment_number || '':'' || coalesce(late_fee, 0), '','' ORDER BY installment_number)
   FROM public.installments WHERE installment_id::text LIKE ''e1000000-%-0000000000b%''',
  '101:0.00,102:10620.00');
SELECT pg_temp.expect_value('COLL running again changes nothing',
  format('SELECT marked_overdue || ''/'' || fees_applied FROM public.apply_late_fees(%L)', :SHOPA), '0/0');
SELECT pg_temp.expect_value('COLL every fee is logged',
  'SELECT count(*) FROM public.late_fees WHERE NOT waived', '2');
RESET ROLE;

SELECT pg_temp.act(:OA);
SELECT pg_temp.expect_error('COLL harvest grace is capped at 90 days',
  format('UPDATE public.notification_settings SET harvest_grace_days = 200 WHERE shop_id = %L', :SHOPA), '23514');
SELECT pg_temp.expect_rows('COLL owner sets the harvest reminder schedule',
  format('UPDATE public.notification_settings SET harvest_reminder_days_before = %L, harvest_grace_days = 20 WHERE shop_id = %L',
    '{45,10,2}', :SHOPA), 1);
RESET ROLE;

SELECT pg_temp.act(:OB);
SELECT pg_temp.expect_value('OPS other shops see no installations',
  'SELECT count(*) FROM public.solar_installations', '0');
SELECT pg_temp.expect_value('OPS other shops see no sizing settings',
  'SELECT count(*) FROM public.shop_solar_settings', '0');
RESET ROLE;

SELECT pg_temp.act(:CU);
SELECT pg_temp.expect_value('OPS customers cannot read the status log',
  'SELECT count(*) FROM public.solar_installation_events', '0');
SELECT pg_temp.expect_value('FIN customers cannot read shop pricing',
  'SELECT count(*) FROM public.financing_plans', '0');
RESET ROLE;

-- ---------------------------------------------------------------------------
-- Report
-- ---------------------------------------------------------------------------
\set QUIET off
SELECT CASE WHEN passed THEN 'ok  ' ELSE 'FAIL' END AS result, label, detail
FROM results ORDER BY id;

DO $$
DECLARE failed int; total int;
BEGIN
  SELECT count(*) FILTER (WHERE NOT passed), count(*) INTO failed, total FROM results;
  IF failed > 0 THEN
    RAISE EXCEPTION '% of % security checks failed', failed, total;
  END IF;
  RAISE NOTICE 'All % security checks passed', total;
END $$;

ROLLBACK;
