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
SELECT pg_temp.expect_rows('F05 sales rep can create a pending contract',
  format('INSERT INTO public.contracts (customer_id, shop_id, product_name, product_price, down_payment, financed_amount, interest_rate, monthly_installment, total_months, total_amount) VALUES (%L, %L, %L, 1000, 0, 1000, 0, 100, 10, 1000)',
    :CUSTA2, :SHOPA, 'Laptop'), 1);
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
  format('INSERT INTO public.contracts (customer_id, shop_id, product_name, product_price, down_payment, financed_amount, interest_rate, monthly_installment, total_months, total_amount) VALUES (%L, %L, %L, 1000, 0, 1000, 0, 100, 10, 1000)',
    :CUSTB, :SHOPA, 'Cross-shop'), '23514');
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
