-- ============================================================================
-- Chanukya Portfolio CMS — Hero Availability / Status Badge Columns
-- ============================================================================
-- Adds `badge_text` and `badge_visible` to `public.site_sections` so the
-- Hero availability pill is customizable from the CMS.
-- Safe to run repeatedly (idempotent).

ALTER TABLE public.site_sections
  ADD COLUMN IF NOT EXISTS badge_text text DEFAULT 'Available for Staff & Principal Systems Roles',
  ADD COLUMN IF NOT EXISTS badge_visible boolean NOT NULL DEFAULT true;

UPDATE public.site_sections
SET
  badge_text = COALESCE(badge_text, 'Available for Staff & Principal Systems Roles'),
  badge_visible = COALESCE(badge_visible, true)
WHERE section_key = 'hero'
  AND badge_text IS NULL;

NOTIFY pgrst, 'reload schema';
