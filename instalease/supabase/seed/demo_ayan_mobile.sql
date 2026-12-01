-- ============================================================================
-- DEMO DATA — "Ayan Mobile" (synthetic). For local/staging demos only.
--
-- * Every person, CNIC and phone number is fictitious; prices are
--   illustrative, not market quotes. NEVER load into production.
-- * Mirrors src/lib/domain/demo-scenarios.ts; the golden tests in
--   src/__tests__/financing-scenarios.test.ts check the same numbers.
-- * Requires migrations up to 20261202170000_harvest_installments.sql.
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

-- Solar systems (specs in attributes; sizes and prices illustrative).
INSERT INTO public.products (product_id, shop_id, name, brand, category, cash_price, pta_status, attributes) VALUES
  ('a7a00000-0000-4000-8000-0000000000b6', 'a7a00000-0000-4000-8000-000000000001', '3 kW hybrid solar with lithium battery (illustrative)', 'Generic', 'solar', 540000, 'not_applicable',
    '{"system_size_kw": 3, "system_type": "hybrid", "net_metering_included": false, "battery_included": true, "ideal_load": "1 inverter AC, 1 fridge, 5 fans, 10 LED lights"}'),
  ('a7a00000-0000-4000-8000-0000000000b7', 'a7a00000-0000-4000-8000-000000000001', '5 kW hybrid + net metering (illustrative)', 'Generic', 'solar', 820000, 'not_applicable',
    '{"system_size_kw": 5, "system_type": "hybrid", "net_metering_included": true, "battery_included": true, "ideal_load": "2 inverter ACs, fridge, washing machine, water pump, fans and lights"}'),
  ('a7a00000-0000-4000-8000-0000000000b8', 'a7a00000-0000-4000-8000-000000000001', '10 kW on-grid net metering (illustrative)', 'Generic', 'solar', 1350000, 'not_applicable',
    '{"system_size_kw": 10, "system_type": "on_grid", "net_metering_included": true, "battery_included": false, "roof_area_sqft": 700, "ideal_load": "4 inverter ACs and full house load"}')
ON CONFLICT (product_id) DO NOTHING;

-- Solar tubewells (pump HP, motor type, VFD, cable) and appliances with specs.
INSERT INTO public.products (product_id, shop_id, name, brand, category, cash_price, pta_status, attributes) VALUES
  ('a7a00000-0000-4000-8000-0000000000b9', 'a7a00000-0000-4000-8000-000000000001', '3 HP DC submersible solar pump (illustrative)', 'Generic', 'solar', 380000, 'not_applicable',
    '{"system_size_kw":3,"system_type":"off_grid","net_metering_included":false,"battery_included":false,"application":"tubewell","tubewell":{"pump_hp":3,"motor_type":"submersible","motor_supply":"dc","vfd_included":false,"cable_meters":60,"max_head_ft":150}}'),
  ('a7a00000-0000-4000-8000-0000000000ba', 'a7a00000-0000-4000-8000-000000000001', '5 HP monoblock solar tubewell with VFD (illustrative)', 'Generic', 'solar', 650000, 'not_applicable',
    '{"system_size_kw":5,"system_type":"off_grid","net_metering_included":false,"battery_included":false,"application":"tubewell","tubewell":{"pump_hp":5,"motor_type":"monoblock","motor_supply":"ac","vfd_included":true,"max_head_ft":40}}'),
  ('a7a00000-0000-4000-8000-0000000000bb', 'a7a00000-0000-4000-8000-000000000001', '10 HP submersible solar tubewell with VFD (illustrative)', 'Generic', 'solar', 1450000, 'not_applicable',
    '{"system_size_kw":10,"system_type":"off_grid","net_metering_included":false,"battery_included":false,"application":"tubewell","tubewell":{"pump_hp":10,"motor_type":"submersible","motor_supply":"ac","vfd_included":true,"cable_meters":100,"max_head_ft":250}}'),
  ('a7a00000-0000-4000-8000-0000000000bc', 'a7a00000-0000-4000-8000-000000000001', '7.5 HP submersible pump set, no VFD (illustrative)', 'Generic', 'solar', 520000, 'not_applicable',
    '{"system_size_kw":8,"system_type":"off_grid","net_metering_included":false,"battery_included":false,"application":"tubewell","tubewell":{"pump_hp":7.5,"motor_type":"submersible","motor_supply":"ac","vfd_included":false,"cable_meters":80}}'),
  ('a7a00000-0000-4000-8000-0000000000bd', 'a7a00000-0000-4000-8000-000000000001', '12 cu ft inverter refrigerator (illustrative)', 'Haier', 'appliance', 91000, 'not_applicable', '{"appliance_type":"refrigerator","capacity":"12 cu ft","inverter":true,"warranty":"10-year compressor"}'),
  ('a7a00000-0000-4000-8000-0000000000be', 'a7a00000-0000-4000-8000-000000000001', '8 kg twin-tub washing machine (illustrative)', 'Dawlance', 'appliance', 31900, 'not_applicable', '{"appliance_type":"washing_machine","capacity":"8 kg","notes":"Water inlet pipe included"}'),
  ('a7a00000-0000-4000-8000-0000000000bf', 'a7a00000-0000-4000-8000-000000000001', '9 kg front-load automatic washer (illustrative)', 'Haier', 'appliance', 145000, 'not_applicable', '{"appliance_type":"washing_machine","capacity":"9 kg","inverter":true}'),
  ('a7a00000-0000-4000-8000-0000000000b0', 'a7a00000-0000-4000-8000-000000000001', 'Room air cooler (illustrative)', 'Super Asia', 'appliance', 32500, 'not_applicable', '{"appliance_type":"air_cooler","capacity":"45 L tank","notes":"Stand sold separately"}')
ON CONFLICT (product_id) DO NOTHING;

-- Price list: Redmi 15C on installments (cash 32,000).
INSERT INTO public.product_installment_prices (product_id, shop_id, months, installment_price) VALUES
  ('a7a00000-0000-4000-8000-0000000000b1', 'a7a00000-0000-4000-8000-000000000001', 3, 38000),
  ('a7a00000-0000-4000-8000-0000000000b1', 'a7a00000-0000-4000-8000-000000000001', 6, 45000),
  ('a7a00000-0000-4000-8000-0000000000b1', 'a7a00000-0000-4000-8000-000000000001', 9, 48000),
  ('a7a00000-0000-4000-8000-0000000000b1', 'a7a00000-0000-4000-8000-000000000001', 12, 52000),
  -- Solar vendor price list (about 33% advance, 12–24 months).
  ('a7a00000-0000-4000-8000-0000000000b6', 'a7a00000-0000-4000-8000-000000000001', 12, 604800),
  ('a7a00000-0000-4000-8000-0000000000b6', 'a7a00000-0000-4000-8000-000000000001', 18, 633600),
  ('a7a00000-0000-4000-8000-0000000000b7', 'a7a00000-0000-4000-8000-000000000001', 12, 917200),
  ('a7a00000-0000-4000-8000-0000000000b7', 'a7a00000-0000-4000-8000-000000000001', 24, 995200),
  ('a7a00000-0000-4000-8000-0000000000b8', 'a7a00000-0000-4000-8000-000000000001', 12, 1512000),
  ('a7a00000-0000-4000-8000-0000000000b8', 'a7a00000-0000-4000-8000-000000000001', 24, 1638000)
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

-- Solar: shop price list, and a partner-bank plan that is quote/referral only
-- (a trigger refuses contracts on partner-bank plans).
INSERT INTO public.financing_plans (plan_id, shop_id, name, category, pricing_method, rate_basis_points,
  allowed_months, min_advance_basis_points, upfront_fee_amount, max_charge_basis_points, rounding_unit_paisa,
  guarantors_required, documents_required, post_dated_cheques_required, requires_pta_approved, islamic_mode, financed_by) VALUES
  ('a7a00000-0000-4000-8000-0000000000a7', 'a7a00000-0000-4000-8000-000000000001',
    'Solar easy installments (price list)', 'solar', 'installment_price', NULL,
    '{12,18,24}', 3000, 0, 5000, 100, 1,
    '{"Customer CNIC copy","Guarantor CNIC copy","Paid electricity bill","Roof ownership proof or landlord NOC"}', 0, false, false, 'shop'),
  ('a7a00000-0000-4000-8000-0000000000a8', 'a7a00000-0000-4000-8000-000000000001',
    'Solar bank financing (partner bank)', 'solar', 'reducing_balance_monthly', 130,
    '{36,60}', 2500, 0, 10000, 100, 0,
    '{"Customer CNIC copy","Last 6 electricity bills","Bank statement or salary slip","Property ownership proof"}', 0, false, false, 'partner_bank')
ON CONFLICT (plan_id) DO NOTHING;

-- Appliance dealer formula (20% advance, 3.5%/month flat; 2 cheques above Rs 100,000)
-- and solar tubewells (30% advance, 2%/month flat, land record, 2 cheques).
INSERT INTO public.financing_plans (plan_id, shop_id, name, category, pricing_method, rate_basis_points,
  allowed_months, min_advance_basis_points, upfront_fee_amount, max_charge_basis_points, rounding_unit_paisa,
  guarantors_required, documents_required, post_dated_cheques_required, high_value_amount, high_value_cheques) VALUES
  ('a7a00000-0000-4000-8000-0000000000a9', 'a7a00000-0000-4000-8000-000000000001',
    'Appliance dealer (3.5% per month flat)', 'appliance', 'flat_monthly_percent', 350,
    '{3,6,9,12}', 2000, 0, 5000, 1000, 1,
    '{"Customer CNIC copy","Guarantor CNIC copy","Utility bill","Income proof or 3-month bank statement"}', 0, 100000, 2),
  ('a7a00000-0000-4000-8000-0000000000aa', 'a7a00000-0000-4000-8000-000000000001',
    'Solar tubewell (2% per month flat)', 'solar', 'flat_monthly_percent', 200,
    '{6,12,18,24}', 3000, 0, 5000, 1000, 1,
    '{"Customer CNIC copy","Guarantor CNIC copy","Land record (fard) or lease agreement"}', 2, NULL, 0)
ON CONFLICT (plan_id) DO NOTHING;

-- Tubewell harvest plan: one qist every 6 months (after Rabi/Kharif), 2% for
-- every month of the term (4 payments = 24 months = 48% of the balance).
INSERT INTO public.financing_plans (plan_id, shop_id, name, category, pricing_method, rate_basis_points,
  allowed_months, payment_interval_months, min_advance_basis_points, max_charge_basis_points, rounding_unit_paisa,
  guarantors_required, documents_required, post_dated_cheques_required) VALUES
  ('a7a00000-0000-4000-8000-0000000000ab', 'a7a00000-0000-4000-8000-000000000001',
    'Tubewell harvest plan (pay every 6 months)', 'solar', 'flat_monthly_percent', 200,
    '{2,3,4}', 6, 3000, 5000, 1000, 1,
    '{"Customer CNIC copy","Guarantor CNIC copy","Land record (fard) or lease agreement"}', 2)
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
