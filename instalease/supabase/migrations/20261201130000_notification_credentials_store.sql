-- ============================================================================
-- Server-only notification credential store (replaces the interim
-- write-only columns from 20261201120000).
--
-- * public.notification_credentials has NO privileges for anon/authenticated:
--   browser sessions can neither read nor write it directly.
-- * Shop admins/owners set or clear a key only through
--   set_notification_credential(); configured/not-configured flags come from
--   notification_credentials_status().
-- * Only service_role (a trusted server-side sender) can read secrets.
-- * Existing keys are copied, then the legacy columns are cleared and kept
--   empty by a CHECK constraint. Dropping them is a later, separate step.
-- ============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.notification_credentials (
  shop_id    uuid        NOT NULL REFERENCES public.shops(shop_id) ON DELETE CASCADE,
  channel    text        NOT NULL CHECK (channel IN ('whatsapp', 'sms')),
  secret     text        NOT NULL CHECK (length(secret) BETWEEN 1 AND 4096),
  updated_by uuid        REFERENCES public.users(user_id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (shop_id, channel)
);

ALTER TABLE public.notification_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_credentials FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.notification_credentials TO service_role;

-- Move existing keys out of the staff-visible table.
INSERT INTO public.notification_credentials (shop_id, channel, secret)
SELECT shop_id, 'whatsapp', whatsapp_api_key FROM public.notification_settings
WHERE coalesce(whatsapp_api_key, '') <> ''
ON CONFLICT (shop_id, channel) DO NOTHING;

INSERT INTO public.notification_credentials (shop_id, channel, secret)
SELECT shop_id, 'sms', sms_api_key FROM public.notification_settings
WHERE coalesce(sms_api_key, '') <> ''
ON CONFLICT (shop_id, channel) DO NOTHING;

UPDATE public.notification_settings
SET whatsapp_api_key = NULL, sms_api_key = NULL
WHERE whatsapp_api_key IS NOT NULL OR sms_api_key IS NOT NULL;

ALTER TABLE public.notification_settings
  DROP CONSTRAINT IF EXISTS notification_settings_no_inline_secrets;
ALTER TABLE public.notification_settings
  ADD CONSTRAINT notification_settings_no_inline_secrets
  CHECK (whatsapp_api_key IS NULL AND sms_api_key IS NULL);

-- Set (non-blank) or clear (NULL/blank) one channel's key.
CREATE OR REPLACE FUNCTION public.set_notification_credential(
  p_shop_id uuid, p_channel text, p_secret text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_secret text := nullif(btrim(p_secret), '');
BEGIN
  IF NOT public.app_has_shop_role(p_shop_id, ARRAY['admin', 'shop_owner']) THEN
    RAISE EXCEPTION 'Not allowed to manage notification credentials' USING ERRCODE = '42501';
  END IF;
  IF p_channel IS NULL OR p_channel NOT IN ('whatsapp', 'sms') THEN
    RAISE EXCEPTION 'Unknown notification channel' USING ERRCODE = '22023';
  END IF;

  IF v_secret IS NULL THEN
    DELETE FROM public.notification_credentials WHERE shop_id = p_shop_id AND channel = p_channel;
  ELSE
    INSERT INTO public.notification_credentials (shop_id, channel, secret, updated_by, updated_at)
    VALUES (p_shop_id, p_channel, v_secret, auth.uid(), now())
    ON CONFLICT (shop_id, channel)
    DO UPDATE SET secret = EXCLUDED.secret, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.notification_credentials_status(p_shop_id uuid)
RETURNS TABLE (whatsapp_configured boolean, sms_configured boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    EXISTS (SELECT 1 FROM public.notification_credentials c WHERE c.shop_id = p_shop_id AND c.channel = 'whatsapp'),
    EXISTS (SELECT 1 FROM public.notification_credentials c WHERE c.shop_id = p_shop_id AND c.channel = 'sms')
  WHERE public.app_has_shop_role(p_shop_id, ARRAY['admin', 'shop_owner']);
$$;

REVOKE EXECUTE ON FUNCTION public.set_notification_credential(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.notification_credentials_status(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_notification_credential(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.notification_credentials_status(uuid) TO authenticated;

COMMIT;
