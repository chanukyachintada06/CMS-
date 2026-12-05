-- ============================================================================
-- Chanukya Portfolio CMS — Supabase Storage Buckets & RLS Policies
-- ============================================================================
-- Sets up:
--   1. mail-attachments (Private, 5MB limit, visitor inquiry attachments)
--   2. portfolio-assets (Public read, authenticated admin write)
-- Safe to run repeatedly (idempotent).
--
-- Note: On Supabase Cloud, `storage.buckets` is owned by `supabase_storage_admin`
-- with RLS enabled, so running `INSERT INTO storage.buckets` in the SQL Editor
-- as `postgres` raises SQLSTATE 42501. The DO block below catches 42501 so all
-- `storage.objects` RLS policies still apply cleanly; if buckets do not exist
-- yet, create them in Supabase Dashboard -> Storage -> New bucket:
--   - `mail-attachments` (Public: OFF, File size limit: 5 MB)
--   - `portfolio-assets` (Public: ON,  File size limit: 50 MB)

-- ----------------------------------------------------------------------------
-- 1. Create / Update Storage Buckets (skipped gracefully if role lacks 42501)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  VALUES (
    'mail-attachments',
    'mail-attachments',
    false,
    5242880, -- 5MB
    ARRAY[
      'application/pdf',
      'image/png',
      'image/jpeg',
      'image/webp',
      'text/plain',
      'application/zip',
      'application/x-zip-compressed',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ]
  )
  ON CONFLICT (id) DO UPDATE SET
    public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

  INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  VALUES (
    'portfolio-assets',
    'portfolio-assets',
    true,
    52428800, -- 50MB
    ARRAY[
      'image/png',
      'image/jpeg',
      'image/webp',
      'image/gif',
      'image/svg+xml',
      'application/pdf',
      'audio/mpeg',
      'audio/mp3',
      'video/mp4'
    ]
  )
  ON CONFLICT (id) DO UPDATE SET
    public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipped storage.buckets INSERT due to RLS (42501). Create "mail-attachments" (Private, 5MB) and "portfolio-assets" (Public, 50MB) in Dashboard -> Storage -> New bucket.';
END $$;

-- ----------------------------------------------------------------------------
-- 2. RLS Policies on storage.objects
-- ----------------------------------------------------------------------------

-- Bucket 1: mail-attachments (Private)
-- Visitors (anon/authenticated) may only INSERT under attachments/ (no SELECT/LIST for anon)
DROP POLICY IF EXISTS "Public insert mail-attachments" ON storage.objects;
CREATE POLICY "Public insert mail-attachments"
  ON storage.objects
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    bucket_id = 'mail-attachments'
    AND name LIKE 'attachments/%'
  );

-- Authenticated admin may view/create signed URLs and delete mail-attachments
DROP POLICY IF EXISTS "Authenticated select mail-attachments" ON storage.objects;
CREATE POLICY "Authenticated select mail-attachments"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (bucket_id = 'mail-attachments');

DROP POLICY IF EXISTS "Authenticated delete mail-attachments" ON storage.objects;
CREATE POLICY "Authenticated delete mail-attachments"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (bucket_id = 'mail-attachments');

-- Bucket 2: portfolio-assets (Public read, authenticated admin write)
DROP POLICY IF EXISTS "Public read portfolio-assets" ON storage.objects;
CREATE POLICY "Public read portfolio-assets"
  ON storage.objects
  FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'portfolio-assets');

DROP POLICY IF EXISTS "Authenticated insert portfolio-assets" ON storage.objects;
CREATE POLICY "Authenticated insert portfolio-assets"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'portfolio-assets');

DROP POLICY IF EXISTS "Authenticated update portfolio-assets" ON storage.objects;
CREATE POLICY "Authenticated update portfolio-assets"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (bucket_id = 'portfolio-assets')
  WITH CHECK (bucket_id = 'portfolio-assets');

DROP POLICY IF EXISTS "Authenticated delete portfolio-assets" ON storage.objects;
CREATE POLICY "Authenticated delete portfolio-assets"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (bucket_id = 'portfolio-assets');
