-- ============================================================================
-- Notification provider credentials become write-only for API roles
-- (Phase 1 discovery: "Secret access" contract mismatch).
--
-- Before: staff could `SELECT *` from notification_settings, returning the
-- WhatsApp/SMS API keys to any browser session of the shop.
-- After:  anon/authenticated may read only non-secret columns. Shop admins and
--         owners can still write keys (UPDATE/INSERT unchanged, RLS applies)
--         and can ask whether a key is configured, never what it is.
--
-- Interim control: keys should move to server-only storage (e.g. Vault) read
-- by a trusted sender. Any column added to this table later is NOT readable
-- by API roles until it is granted explicitly below.
-- Requires the 20261130120000 hardening migration (app_has_shop_role).
-- ============================================================================
BEGIN;

REVOKE SELECT ON public.notification_settings FROM PUBLIC, anon, authenticated;

GRANT SELECT (
  setting_id, shop_id,
  whatsapp_enabled, whatsapp_phone_number,
  sms_enabled, sms_provider, sms_sender_id,
  email_enabled, email_from_name, email_from_address,
  reminder_days_before, reminder_days_after,
  auto_late_fee, late_fee_percentage,
  created_at, updated_at
) ON public.notification_settings TO authenticated;

-- Configured/not-configured flags for the settings screen.
CREATE OR REPLACE FUNCTION public.notification_credentials_status(p_shop_id uuid)
RETURNS TABLE (whatsapp_configured boolean, sms_configured boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    coalesce(length(ns.whatsapp_api_key), 0) > 0,
    coalesce(length(ns.sms_api_key), 0) > 0
  FROM public.notification_settings ns
  WHERE ns.shop_id = p_shop_id
    AND public.app_has_shop_role(p_shop_id, ARRAY['admin', 'shop_owner']);
$$;

REVOKE EXECUTE ON FUNCTION public.notification_credentials_status(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.notification_credentials_status(uuid) TO authenticated;

COMMIT;
