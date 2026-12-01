-- ============================================================================
-- Installment schedule at handover, and fixed contract terms.
--
-- * When a financed contract (plan_id set) becomes 'active' (product handed
--   over), its installments are created from the verified terms: total_months
--   payments of monthly_installment, the last one final_installment, due from
--   first_due_date every payment_interval_months months. Dates follow the
--   quote engine: a first due date at month end stays at month end, other
--   days clamp to shorter months. Nothing is created if rows already exist.
-- * The terms create_contract_application verified (prices, schedule, plan,
--   customer, shop) can no longer be changed on a financed contract; status,
--   signatures and documents still can.
--
-- Requires 20261202180000_handover_videos.sql.
-- ============================================================================
BEGIN;

-- Due date of payment p_index (0-based), same rule as installments-v2 scheduleDates().
CREATE OR REPLACE FUNCTION public.app_schedule_date(p_first date, p_index integer, p_interval_months integer)
RETURNS date
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_first = (date_trunc('month', p_first) + interval '1 month' - interval '1 day')::date
    THEN (date_trunc('month', p_first) + make_interval(months => p_index * p_interval_months + 1) - interval '1 day')::date
    ELSE (p_first + make_interval(months => p_index * p_interval_months))::date
  END;
$$;

CREATE OR REPLACE FUNCTION public.contracts_generate_schedule()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.contract_status = 'active' AND OLD.contract_status IS DISTINCT FROM 'active'
     AND NEW.plan_id IS NOT NULL AND NEW.first_due_date IS NOT NULL AND NEW.total_months > 0
     AND NOT EXISTS (SELECT 1 FROM public.installments i WHERE i.contract_id = NEW.contract_id) THEN
    INSERT INTO public.installments (contract_id, shop_id, installment_number, due_date, amount_due, payment_status)
    SELECT NEW.contract_id, NEW.shop_id, n + 1,
      public.app_schedule_date(NEW.first_due_date, n, NEW.payment_interval_months),
      CASE WHEN n = NEW.total_months - 1 THEN coalesce(NEW.final_installment, NEW.monthly_installment)
           ELSE NEW.monthly_installment END,
      'pending'
    FROM generate_series(0, NEW.total_months - 1) AS n;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS contracts_generate_schedule ON public.contracts;
CREATE TRIGGER contracts_generate_schedule AFTER UPDATE OF contract_status ON public.contracts
  FOR EACH ROW EXECUTE FUNCTION public.contracts_generate_schedule();
REVOKE EXECUTE ON FUNCTION public.contracts_generate_schedule() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.contracts_terms_fixed()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF OLD.plan_id IS NOT NULL AND (
       NEW.customer_id, NEW.shop_id, NEW.product_id, NEW.product_name, NEW.product_price, NEW.down_payment,
       NEW.financed_amount, NEW.monthly_installment, NEW.final_installment, NEW.total_months, NEW.total_amount,
       NEW.charge_amount, NEW.upfront_fee, NEW.first_due_date, NEW.payment_interval_months, NEW.plan_id,
       NEW.plan_version, NEW.financing_method, NEW.quote_snapshot, NEW.application_key)
     IS DISTINCT FROM (
       OLD.customer_id, OLD.shop_id, OLD.product_id, OLD.product_name, OLD.product_price, OLD.down_payment,
       OLD.financed_amount, OLD.monthly_installment, OLD.final_installment, OLD.total_months, OLD.total_amount,
       OLD.charge_amount, OLD.upfront_fee, OLD.first_due_date, OLD.payment_interval_months, OLD.plan_id,
       OLD.plan_version, OLD.financing_method, OLD.quote_snapshot, OLD.application_key) THEN
    RAISE EXCEPTION 'Contract terms are fixed once applied for; cancel and create a new application instead'
      USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS contracts_terms_fixed ON public.contracts;
CREATE TRIGGER contracts_terms_fixed BEFORE UPDATE ON public.contracts
  FOR EACH ROW EXECUTE FUNCTION public.contracts_terms_fixed();
REVOKE EXECUTE ON FUNCTION public.contracts_terms_fixed() FROM PUBLIC, anon, authenticated;

COMMIT;
