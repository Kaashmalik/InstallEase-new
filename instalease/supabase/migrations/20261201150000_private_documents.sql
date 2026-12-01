-- ============================================================================
-- PRIV-01 / F14: private identity, signature and payment documents.
--
-- * customer-documents, guarantor-signatures and payment-slips are private
--   buckets; the app stores object paths and serves short-lived signed URLs.
-- * New objects live under a tenant folder:
--     customer-documents   / {shop_id}/customers/...
--     guarantor-signatures / {shop_id}/signatures/...
--     payment-slips        / {user_id}/...   (shop applicants have no shop yet)
-- * Shop staff read/upload only their own shop's folder. Objects are never
--   updated or deleted through the API (retention; removal is an operator task).
-- * Legacy objects uploaded before tenant folders stay readable only by staff
--   of the shop whose customer/guarantor row references them.
-- * avatars stays public by design.
-- Requires 20261130120000 (app_has_shop_role, app_is_super_admin).
-- ============================================================================
BEGIN;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES
  ('customer-documents', 'customer-documents', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('guarantor-signatures', 'guarantor-signatures', false, 1048576, ARRAY['image/png']),
  ('payment-slips', 'payment-slips', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- First path segment as a UUID, or NULL when it is not one (never errors).
CREATE OR REPLACE FUNCTION public.app_storage_owner_id(p_name text)
RETURNS uuid
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN split_part(p_name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN split_part(p_name, '/', 1)::uuid
  END;
$$;

-- Does a stored reference (bare path or legacy public URL) point at bucket/name?
CREATE OR REPLACE FUNCTION public.app_document_ref_matches(p_ref text, p_bucket text, p_name text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT p_ref IS NOT NULL AND (
    p_ref = p_name
    OR right(p_ref, length(p_bucket) + length(p_name) + 2) = '/' || p_bucket || '/' || p_name
  );
$$;

-- Legacy bridge: is this un-foldered object referenced by a row the caller's
-- shop staff may see? Matches stored public URLs ending in "/<name>" or the
-- bare path itself.
CREATE OR REPLACE FUNCTION public.app_can_read_legacy_document(p_bucket text, p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE p_bucket
    WHEN 'customer-documents' THEN EXISTS (
      SELECT 1 FROM public.customers c
      WHERE public.app_has_shop_role(c.shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep'])
        AND (public.app_document_ref_matches(c.cnic_front_image_url, p_bucket, p_name)
          OR public.app_document_ref_matches(c.cnic_back_image_url, p_bucket, p_name)))
    WHEN 'guarantor-signatures' THEN EXISTS (
      SELECT 1 FROM public.guarantors g
      WHERE public.app_has_shop_role(g.shop_id, ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep'])
        AND public.app_document_ref_matches(g.digital_signature_url, p_bucket, p_name))
    ELSE false
  END
  AND public.app_storage_owner_id(p_name) IS NULL;
$$;

REVOKE EXECUTE ON FUNCTION public.app_storage_owner_id(text), public.app_document_ref_matches(text, text, text),
  public.app_can_read_legacy_document(text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_storage_owner_id(text), public.app_document_ref_matches(text, text, text),
  public.app_can_read_legacy_document(text, text)
  TO authenticated;

-- Replace legacy payment-slip policies (unqualified table, no is_active check).
DROP POLICY IF EXISTS "Users can upload payment slips" ON storage.objects;
DROP POLICY IF EXISTS "Users can view own payment slips" ON storage.objects;
DROP POLICY IF EXISTS "Super admin can view all payment slips" ON storage.objects;

DROP POLICY IF EXISTS "documents_select_staff" ON storage.objects;
CREATE POLICY "documents_select_staff" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id IN ('customer-documents', 'guarantor-signatures')
    AND (
      public.app_has_shop_role(public.app_storage_owner_id(name),
        ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep'])
      OR public.app_can_read_legacy_document(bucket_id, name)
    )
  );

DROP POLICY IF EXISTS "documents_insert_staff" ON storage.objects;
CREATE POLICY "documents_insert_staff" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id IN ('customer-documents', 'guarantor-signatures')
    AND public.app_has_shop_role(public.app_storage_owner_id(name),
      ARRAY['admin', 'shop_owner', 'credit_manager', 'sales_rep'])
  );

DROP POLICY IF EXISTS "payment_slips_insert_own" ON storage.objects;
CREATE POLICY "payment_slips_insert_own" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'payment-slips' AND public.app_storage_owner_id(name) = auth.uid());

DROP POLICY IF EXISTS "payment_slips_select_own_or_admin" ON storage.objects;
CREATE POLICY "payment_slips_select_own_or_admin" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'payment-slips'
    AND (public.app_storage_owner_id(name) = auth.uid() OR public.app_is_super_admin())
  );

COMMIT;
