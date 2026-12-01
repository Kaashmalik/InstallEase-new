-- ============================================================================
-- Collections for monthly and harvest contracts.
--
-- * notification_settings gains a grace period before the late fee
--   (late_fee_grace_days) and a harvest schedule: reminders before the due
--   date (harvest_reminder_days_before, default 30/7/1 days so farmers can
--   plan the crop sale), follow-ups after it (harvest_reminder_days_after)
--   and a longer grace period (harvest_grace_days).
-- * apply_late_fees(shop): marks open installments past their due date
--   overdue, then applies the shop's late fee (late_fee_percentage of the
--   installment) once per installment after the grace period for that
--   contract's payment interval. A fee is never applied twice, and a waived
--   fee is never re-applied. Every fee is logged in late_fees.
--   Owners, credit managers and admins may run it (the reminders run calls it).
--
-- Requires 20261202170000_harvest_installments.sql (contracts.payment_interval_months).
-- ============================================================================
BEGIN;

ALTER TABLE public.notification_settings
  ADD COLUMN IF NOT EXISTS late_fee_grace_days smallint NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS harvest_reminder_days_before integer[] NOT NULL DEFAULT '{30,7,1}',
  ADD COLUMN IF NOT EXISTS harvest_reminder_days_after integer[] NOT NULL DEFAULT '{7,15,30}',
  ADD COLUMN IF NOT EXISTS harvest_grace_days smallint NOT NULL DEFAULT 15;
ALTER TABLE public.notification_settings
  DROP CONSTRAINT IF EXISTS notification_settings_collection_rules,
  ADD CONSTRAINT notification_settings_collection_rules CHECK (
    late_fee_grace_days BETWEEN 0 AND 60
    AND harvest_grace_days BETWEEN 0 AND 90
    AND cardinality(harvest_reminder_days_before) BETWEEN 1 AND 5
    AND 1 <= ALL (harvest_reminder_days_before) AND 90 >= ALL (harvest_reminder_days_before)
    AND cardinality(harvest_reminder_days_after) BETWEEN 1 AND 5
    AND 1 <= ALL (harvest_reminder_days_after) AND 120 >= ALL (harvest_reminder_days_after)
    AND (late_fee_percentage IS NULL OR late_fee_percentage BETWEEN 0 AND 25));

GRANT SELECT (late_fee_grace_days, harvest_reminder_days_before, harvest_reminder_days_after, harvest_grace_days)
  ON public.notification_settings TO authenticated;

CREATE OR REPLACE FUNCTION public.apply_late_fees(p_shop_id uuid)
RETURNS TABLE (marked_overdue integer, fees_applied integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Karachi')::date;
  v_settings public.notification_settings%ROWTYPE;
BEGIN
  IF NOT public.app_has_shop_role(p_shop_id, ARRAY['admin', 'shop_owner', 'credit_manager']) THEN
    RAISE EXCEPTION 'Not allowed to run collections for this shop' USING ERRCODE = '42501';
  END IF;

  UPDATE public.installments i
  SET payment_status = 'overdue', updated_at = now()
  WHERE i.shop_id = p_shop_id AND i.payment_status IN ('pending', 'partial') AND i.due_date < v_today;
  GET DIAGNOSTICS marked_overdue = ROW_COUNT;

  fees_applied := 0;
  SELECT * INTO v_settings FROM public.notification_settings WHERE shop_id = p_shop_id;
  IF FOUND AND coalesce(v_settings.auto_late_fee, false) AND coalesce(v_settings.late_fee_percentage, 0) > 0 THEN
    WITH due AS (
      SELECT i.installment_id, i.amount_due, v_today - i.due_date AS days_overdue
      FROM public.installments i
      JOIN public.contracts c ON c.contract_id = i.contract_id
      WHERE i.shop_id = p_shop_id
        AND i.payment_status = 'overdue'
        AND coalesce(i.late_fee, 0) = 0
        AND NOT EXISTS (SELECT 1 FROM public.late_fees lf WHERE lf.installment_id = i.installment_id)
        AND v_today - i.due_date > CASE WHEN c.payment_interval_months = 6
                                        THEN v_settings.harvest_grace_days
                                        ELSE v_settings.late_fee_grace_days END
      FOR UPDATE OF i
    ), charged AS (
      UPDATE public.installments i
      SET late_fee = round(d.amount_due * v_settings.late_fee_percentage / 100, 2), updated_at = now()
      FROM due d
      WHERE i.installment_id = d.installment_id
      RETURNING i.installment_id, i.late_fee, d.days_overdue
    ), logged AS (
      INSERT INTO public.late_fees (installment_id, shop_id, fee_amount, fee_percentage, days_overdue)
      SELECT installment_id, p_shop_id, late_fee, v_settings.late_fee_percentage, days_overdue FROM charged
      RETURNING 1
    )
    SELECT count(*)::integer INTO fees_applied FROM logged;
  END IF;

  RETURN NEXT;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.apply_late_fees(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_late_fees(uuid) TO authenticated;

COMMIT;
