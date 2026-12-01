-- ============================================================================
-- Handover video statements.
--
-- When the product is handed over (phone, bike, appliance, solar…), staff
-- record a short video of the customer confirming the deal: name, product
-- received, advance paid, installment amount and the promise to pay.
-- Guarantors may record one too (optional).
--
-- * handover-videos is a private bucket; objects live under {shop_id}/… and
--   are never updated or deleted through the API (evidence; retention is an
--   operator task). Viewers get short-lived signed URLs.
-- * contract_videos rows are insert-only. The shop comes from the contract,
--   the path must be in that shop's folder, guarantors must be on the
--   contract, and a statement runs 30 seconds to 2.5 minutes.
-- * A financed contract (plan_id set) cannot become 'active' until the
--   customer's statement is on file.
--
-- Requires 20261202120000_financing_catalog.sql (contract_guarantors) and
-- 20261201150000_private_documents.sql (app_storage_owner_id).
-- ============================================================================
BEGIN;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES
  ('handover-videos', 'handover-videos', false, 52428800, ARRAY['video/webm', 'video/mp4', 'video/quicktime'])
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "handover_videos_select_staff" ON storage.objects;
CREATE POLICY "handover_videos_select_staff" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'handover-videos'
    AND public.app_has_shop_role(public.app_storage_owner_id(name),
      ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));

DROP POLICY IF EXISTS "handover_videos_insert_staff" ON storage.objects;
CREATE POLICY "handover_videos_insert_staff" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'handover-videos'
    AND public.app_has_shop_role(public.app_storage_owner_id(name),
      ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));

CREATE TABLE IF NOT EXISTS public.contract_videos (
  video_id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id      uuid NOT NULL REFERENCES public.contracts(contract_id) ON DELETE RESTRICT,
  shop_id          uuid NOT NULL REFERENCES public.shops(shop_id) ON DELETE RESTRICT,
  speaker          text NOT NULL CHECK (speaker IN ('customer', 'guarantor')),
  guarantor_id     uuid REFERENCES public.guarantors(guarantor_id) ON DELETE RESTRICT,
  storage_path     text NOT NULL CHECK (length(storage_path) BETWEEN 10 AND 300),
  content_type     text NOT NULL CHECK (content_type IN ('video/webm', 'video/mp4', 'video/quicktime')),
  duration_seconds integer NOT NULL CHECK (duration_seconds BETWEEN 30 AND 150),
  recorded_by      uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
  recorded_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT contract_videos_guarantor CHECK ((speaker = 'guarantor') = (guarantor_id IS NOT NULL)),
  UNIQUE (storage_path)
);
CREATE INDEX IF NOT EXISTS contract_videos_contract_idx ON public.contract_videos (contract_id);

CREATE OR REPLACE FUNCTION public.contract_videos_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  SELECT c.shop_id INTO NEW.shop_id FROM public.contracts c WHERE c.contract_id = NEW.contract_id;
  IF NEW.shop_id IS NULL THEN
    RAISE EXCEPTION 'Contract not found' USING ERRCODE = '23503';
  END IF;
  IF split_part(NEW.storage_path, '/', 1) <> NEW.shop_id::text THEN
    RAISE EXCEPTION 'Video must be stored in the contract''s shop folder' USING ERRCODE = '22023';
  END IF;
  IF NEW.speaker = 'guarantor' AND NOT EXISTS (
    SELECT 1 FROM public.contract_guarantors cg
    WHERE cg.contract_id = NEW.contract_id AND cg.guarantor_id = NEW.guarantor_id
  ) THEN
    RAISE EXCEPTION 'Guarantor is not on this contract' USING ERRCODE = '22023';
  END IF;
  NEW.recorded_by := coalesce(auth.uid(), NEW.recorded_by);
  NEW.recorded_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS contract_videos_guard ON public.contract_videos;
CREATE TRIGGER contract_videos_guard BEFORE INSERT ON public.contract_videos
  FOR EACH ROW EXECUTE FUNCTION public.contract_videos_guard();
REVOKE EXECUTE ON FUNCTION public.contract_videos_guard() FROM PUBLIC, anon, authenticated;

ALTER TABLE public.contract_videos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.contract_videos FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.contract_videos TO authenticated;
GRANT ALL ON public.contract_videos TO service_role;

DROP POLICY IF EXISTS "contract_videos_select_staff" ON public.contract_videos;
CREATE POLICY "contract_videos_select_staff" ON public.contract_videos
  FOR SELECT USING (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));
-- shop_id is set by the guard trigger before this check runs.
DROP POLICY IF EXISTS "contract_videos_insert_staff" ON public.contract_videos;
CREATE POLICY "contract_videos_insert_staff" ON public.contract_videos
  FOR INSERT WITH CHECK (public.app_has_shop_role(shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep']));

-- Handover needs the customer's statement on file.
CREATE OR REPLACE FUNCTION public.contracts_handover_video()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.contract_status = 'active' AND OLD.contract_status IS DISTINCT FROM 'active'
     AND NEW.plan_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.contract_videos v
                     WHERE v.contract_id = NEW.contract_id AND v.speaker = 'customer') THEN
    RAISE EXCEPTION 'Record the customer''s video statement before handing over the product'
      USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS contracts_handover_video ON public.contracts;
CREATE TRIGGER contracts_handover_video BEFORE UPDATE OF contract_status ON public.contracts
  FOR EACH ROW EXECUTE FUNCTION public.contracts_handover_video();
REVOKE EXECUTE ON FUNCTION public.contracts_handover_video() FROM PUBLIC, anon, authenticated;

COMMIT;
