-- ============================================================================
-- Migration: 20261208130000_storage_avatars_owner.sql
-- Purpose:   SEC-008 — Restrict storage.objects writes in bucket 'avatars' to
--            authenticated owners under <auth.uid()>/<filename> (plus ceo/manager),
--            preserve public READ for old and new avatar paths, and enforce
--            5 MB + image MIME/extension limits on the bucket.
-- ============================================================================

BEGIN;

-- Drop legacy open policies and any prior versions of these policies
DROP POLICY IF EXISTS "Anyone can upload avatars"   ON storage.objects;
DROP POLICY IF EXISTS "Anyone can update avatars"   ON storage.objects;
DROP POLICY IF EXISTS "Allow avatar updates"        ON storage.objects;
DROP POLICY IF EXISTS "Public avatar read access"   ON storage.objects;
DROP POLICY IF EXISTS avatars_public_read           ON storage.objects;
DROP POLICY IF EXISTS avatars_owner_insert          ON storage.objects;
DROP POLICY IF EXISTS avatars_owner_update          ON storage.objects;
DROP POLICY IF EXISTS avatars_owner_delete          ON storage.objects;

-- Public READ stays open for both legacy paths and <auth.uid()>/<filename> paths
CREATE POLICY avatars_public_read
  ON storage.objects
  FOR SELECT
  TO public
  USING (bucket_id = 'avatars');

-- INSERT: authenticated user into own <auth.uid()>/ folder, or ceo/manager (e.g. site-assets)
CREATE POLICY avatars_owner_insert
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND lower(storage.extension(name)) IN ('jpg', 'jpeg', 'png', 'webp', 'gif')
    AND name !~ '(^|/)\.\.(/|$)'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.current_app_role() IN ('ceo', 'manager')
    )
  );

-- UPDATE: authenticated user on own <auth.uid()>/ folder, or ceo/manager
CREATE POLICY avatars_owner_update
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.current_app_role() IN ('ceo', 'manager')
    )
  )
  WITH CHECK (
    bucket_id = 'avatars'
    AND lower(storage.extension(name)) IN ('jpg', 'jpeg', 'png', 'webp', 'gif')
    AND name !~ '(^|/)\.\.(/|$)'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.current_app_role() IN ('ceo', 'manager')
    )
  );

-- DELETE: authenticated user on own <auth.uid()>/ folder, or ceo/manager
CREATE POLICY avatars_owner_delete
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.current_app_role() IN ('ceo', 'manager')
    )
  );

-- Ensure bucket-level 5 MB limit and image MIME allowlist
UPDATE storage.buckets
SET
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
WHERE id = 'avatars';

COMMIT;
