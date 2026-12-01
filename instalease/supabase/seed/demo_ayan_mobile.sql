-- ============================================================================
-- DEMO DATA — "Ayan Mobile" (synthetic). For local/staging demos only.
--
-- * Every person, CNIC and phone number is fictitious; prices are
--   illustrative, not market quotes. NEVER load into production.
-- * Mirrors src/lib/domain/demo-scenarios.ts; the golden tests in
--   src/__tests__/financing-scenarios.test.ts check the same numbers.
-- * Requires migrations up to 20261202130000_financing_requirements.sql.
-- * Re-runnable: fixed IDs with ON CONFLICT DO NOTHING.
--
--   psql "$STAGING_DB_URL" -v ON_ERROR_STOP=1 -f supabase/seed/demo_ayan_mobile.sql
--
-- To use it in the app, assign a staff login to the demo shop, e.g.
--   UPDATE public.users SET shop_id = 'a7a00000-0000-4000-8000-000000000001', role = 'shop_owner'
--   WHERE user_id = '<your staging user id>';   -- operator action
-- ============================================================================
BEGIN;

INSERT INTO public.shops (shop_id, shop_name)
VALUES ('a7a00000-0000-4000-8000-000000000001', 'Ayan Mobile (demo)')
ON CONFLICT (shop_id) DO NOTHING;

-- Catalogue ------------------------------------------------------------------
INSERT INTO public.products (product_id, shop_id, name, brand, category, cash_price, pta_status,
  one_time_charges, one_time_charges_label) VALUES
  ('a7a00000-0000-4000-8000-0000000000b1', 'a7a00000-0000-4000-8000-000000000001', 'Redmi 15C (illustrative)', 'Xiaomi', 'mobile', 32000, 'approved', 0, NULL),
  ('a7a00000-0000-4000-8000-0000000000b2', 'a7a00000-0000-4000-8000-000000000001', 'Honda CD 70 (illustrative)', 'Honda', 'motorcycle', 165000, 'not_applicable', 3500, 'Registration and number plate'),
  ('a7a00000-0000-4000-8000-0000000000b3', 'a7a00000-0000-4000-8000-000000000001', 'Refrigerator 14 cu ft (illustrative)', 'Generic', 'appliance', 120000, 'not_applicable', 0, NULL),
  ('a7a00000-0000-4000-8000-0000000000b4', 'a7a00000-0000-4000-8000-000000000001', 'Imported phone, non-PTA (illustrative)', 'Generic', 'mobile', 60000, 'non_pta', 0, NULL),
  ('a7a00000-0000-4000-8000-0000000000b5', 'a7a00000-0000-4000-8000-000000000001', 'Electric scooter (illustrative)', 'Generic EV', 'motorcycle', 280000, 'not_applicable', 3500, 'Registration and number plate')
ON CONFLICT (product_id) DO NOTHING;

-- Price list: Redmi 15C on installments (cash 32,000).
INSERT INTO public.product_installment_prices (product_id, shop_id, months, installment_price) VALUES
  ('a7a00000-0000-4000-8000-0000000000b1', 'a7a00000-0000-4000-8000-000000000001', 3, 38000),
  ('a7a00000-0000-4000-8000-0000000000b1', 'a7a00000-0000-4000-8000-000000000001', 6, 45000),
  ('a7a00000-0000-4000-8000-0000000000b1', 'a7a00000-0000-4000-8000-000000000001', 9, 48000),
  ('a7a00000-0000-4000-8000-0000000000b1', 'a7a00000-0000-4000-8000-000000000001', 12, 52000)
ON CONFLICT (product_id, months) DO NOTHING;

INSERT INTO public.financing_plans (plan_id, shop_id, name, category, pricing_method, rate_basis_points,
  allowed_months, min_advance_basis_points, upfront_fee_amount, max_charge_basis_points, rounding_unit_paisa,
  guarantors_required, documents_required, post_dated_cheques_required, requires_pta_approved, islamic_mode) VALUES
  ('a7a00000-0000-4000-8000-0000000000a1', 'a7a00000-0000-4000-8000-000000000001',
    'Mobile easy installments (price list)', 'mobile', 'installment_price', NULL,
    '{3,6,9,12}', 2500, 0, 10000, 100, 1,
    '{"Customer CNIC copy","Guarantor CNIC copy","Customer photo"}', 0, true, false),
  ('a7a00000-0000-4000-8000-0000000000a2', 'a7a00000-0000-4000-8000-000000000001',
    'Mobile 0% (3 months)', 'mobile', 'zero_charge', NULL,
    '{3}', 3000, 0, 5000, 100, 1,
    '{"Customer CNIC copy","Guarantor CNIC copy"}', 0, false, false),
  ('a7a00000-0000-4000-8000-0000000000a3', 'a7a00000-0000-4000-8000-000000000001',
    'Bike installments (1.5% flat per month)', 'motorcycle', 'flat_monthly_percent', 150,
    '{6,12,18,24,36,48,60}', 2000, 2000, 10000, 1000, 2,
    '{"Customer CNIC copy","Guarantor CNIC copies (2)","Utility bill","Income proof"}', 1, false, false),
  ('a7a00000-0000-4000-8000-0000000000a4', 'a7a00000-0000-4000-8000-000000000001',
    'Appliances (20% of cash price)', 'appliance', 'percent_of_cash_price', 2000,
    '{3,6,12}', 2000, 0, 5000, 100, 1,
    '{"Customer CNIC copy","Guarantor CNIC copy"}', 0, false, false),
  ('a7a00000-0000-4000-8000-0000000000a5', 'a7a00000-0000-4000-8000-000000000001',
    'Bank-style (2% per month reducing)', NULL, 'reducing_balance_monthly', 200,
    '{6,12,18,24}', 1500, 0, 5000, 100, 1,
    '{"Customer CNIC copy","Guarantor CNIC copy","Salary slip or bank statement"}', 6, false, false),
  ('a7a00000-0000-4000-8000-0000000000a6', 'a7a00000-0000-4000-8000-000000000001',
    'Islamic fixed price (Musawamah)', NULL, 'percent_of_cash_price', 2500,
    '{6,12}', 2000, 0, 5000, 100, 1,
    '{"Customer CNIC copy","Guarantor CNIC copy"}', 0, false, true)
ON CONFLICT (plan_id) DO NOTHING;

-- Customers and guarantors (fictitious) -------------------------------------
INSERT INTO public.customers (customer_id, shop_id, full_name, cnic_number, phone, address, monthly_income) VALUES
  ('a7a00000-0000-4000-8000-0000000000c1', 'a7a00000-0000-4000-8000-000000000001', 'Ali (demo customer)', '3520200000001', '03000000101', 'Demo address, Lahore', 60000),
  ('a7a00000-0000-4000-8000-0000000000c2', 'a7a00000-0000-4000-8000-000000000001', 'Bilal (demo customer)', '3520200000002', '03000000102', 'Demo address, Lahore', 95000)
ON CONFLICT (customer_id) DO NOTHING;

INSERT INTO public.guarantors (guarantor_id, customer_id, shop_id, full_name, cnic_number, phone, relationship_to_customer) VALUES
  ('a7a00000-0000-4000-8000-0000000000d1', 'a7a00000-0000-4000-8000-0000000000c1', 'a7a00000-0000-4000-8000-000000000001', 'Usman (demo guarantor)', '3520200000011', '03000000111', 'Brother'),
  ('a7a00000-0000-4000-8000-0000000000d2', 'a7a00000-0000-4000-8000-0000000000c2', 'a7a00000-0000-4000-8000-000000000001', 'Hamza (demo guarantor)', '3520200000012', '03000000112', 'Colleague'),
  ('a7a00000-0000-4000-8000-0000000000d3', 'a7a00000-0000-4000-8000-0000000000c2', 'a7a00000-0000-4000-8000-000000000001', 'Kamran (demo guarantor)', '3520200000013', '03000000113', 'Uncle')
ON CONFLICT (guarantor_id) DO NOTHING;

-- Pending applications (values as installments-v2 quotes them) ---------------
-- Ali: Redmi 15C, cash 32,000; 45,000 on 6 months; advance 10,000 →
--      35,000 financed: 5,833 × 5 + 5,835 (Rs 1 rounding).
-- Bilal: Honda CD 70, cash 165,000; advance 50,000; 12 months at 1.5% flat →
--      charge 20,700; 135,700 financed: 11,310 × 11 + 11,290;
--      at signing: 50,000 + 2,000 file charges + 3,500 registration.
INSERT INTO public.contracts (contract_id, customer_id, guarantor_id, shop_id, product_name, product_price,
  down_payment, financed_amount, interest_rate, monthly_installment, total_months, total_amount, contract_status,
  product_id, plan_id, plan_version, financing_method, charge_amount, upfront_fee, final_installment,
  first_due_date, calculation_version, quote_snapshot, application_key,
  one_time_charges, documents_collected, post_dated_cheques) VALUES
  ('a7a00000-0000-4000-8000-0000000000e1', 'a7a00000-0000-4000-8000-0000000000c1', 'a7a00000-0000-4000-8000-0000000000d1',
    'a7a00000-0000-4000-8000-000000000001', 'Redmi 15C (illustrative)', 32000, 10000, 22000, 0, 5833, 6, 45000, 'pending',
    'a7a00000-0000-4000-8000-0000000000b1', 'a7a00000-0000-4000-8000-0000000000a1', 1, 'installment_price', 13000, 0, 5835,
    '2027-01-10', 'installments-v2', '{"source": "demo seed"}', 'a7a00000-0000-4000-8000-0000000000f1',
    0, '{"Customer CNIC copy","Guarantor CNIC copy","Customer photo"}', 0),
  ('a7a00000-0000-4000-8000-0000000000e2', 'a7a00000-0000-4000-8000-0000000000c2', 'a7a00000-0000-4000-8000-0000000000d2',
    'a7a00000-0000-4000-8000-000000000001', 'Honda CD 70 (illustrative)', 165000, 50000, 115000, 0, 11310, 12, 185700, 'pending',
    'a7a00000-0000-4000-8000-0000000000b2', 'a7a00000-0000-4000-8000-0000000000a3', 1, 'flat_monthly_percent', 20700, 5500, 11290,
    '2027-02-01', 'installments-v2', '{"source": "demo seed"}', 'a7a00000-0000-4000-8000-0000000000f2',
    3500, '{"Customer CNIC copy","Guarantor CNIC copies (2)","Utility bill","Income proof"}', 1)
ON CONFLICT (contract_id) DO NOTHING;

INSERT INTO public.contract_guarantors (contract_id, guarantor_id, shop_id) VALUES
  ('a7a00000-0000-4000-8000-0000000000e1', 'a7a00000-0000-4000-8000-0000000000d1', 'a7a00000-0000-4000-8000-000000000001'),
  ('a7a00000-0000-4000-8000-0000000000e2', 'a7a00000-0000-4000-8000-0000000000d2', 'a7a00000-0000-4000-8000-000000000001'),
  ('a7a00000-0000-4000-8000-0000000000e2', 'a7a00000-0000-4000-8000-0000000000d3', 'a7a00000-0000-4000-8000-000000000001')
ON CONFLICT DO NOTHING;

COMMIT;
