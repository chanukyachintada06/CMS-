-- ============================================================================
-- Chanukya Portfolio CMS — Hero/Section Media Support (Image, Audio, Video)
-- ============================================================================
-- 1. Adds `image_url` and `image_visible` columns to `public.site_sections`
--    so the CMS Hero/About editor can attach a custom image, .mp3, or .mp4.
-- 2. Updates `portfolio-assets` bucket limits (50 MB) and MIME types to allow
--    `audio/mpeg`, `audio/mp3`, and `video/mp4` alongside images and PDFs.
-- Safe to run repeatedly (idempotent).

ALTER TABLE public.site_sections
  ADD COLUMN IF NOT EXISTS image_url text,
  ADD COLUMN IF NOT EXISTS image_visible boolean NOT NULL DEFAULT true;

DO $$
BEGIN
  UPDATE storage.buckets
  SET
    file_size_limit = 52428800, -- 50MB
    allowed_mime_types = ARRAY[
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
  WHERE id = 'portfolio-assets';
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipped storage.buckets UPDATE due to RLS (42501). Update "portfolio-assets" in Dashboard -> Storage -> Buckets (50MB limit, add audio/mpeg, audio/mp3, video/mp4).';
END $$;
