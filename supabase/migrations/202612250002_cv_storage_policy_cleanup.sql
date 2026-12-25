-- ============================================================================
-- Chanukya Portfolio CMS — CV Storage & Draft RLS Cleanup (Phase 1 Follow-up)
-- ============================================================================
-- Fixes gaps discovered during read-only verification on `bxjwkdkcklkrgpvfoqiy`:
--   1. Drops legacy dashboard policy `"Public read portfolio-assets 1ls6mjs_0"`
--      which allowed anon SELECT on ALL `portfolio-assets` objects (bypassing
--      the `name NOT LIKE 'cv/%'` guard on `"Public read portfolio-assets"`).
--   2. Drops overly permissive `"Public read cv_profiles"` (`USING (true)`) so
--      unpublished CV drafts are never readable by `anon`.
--   3. Revokes unnecessary write privileges on `public.cv_profiles` from `anon`.
-- Safe to run repeatedly (idempotent).

DROP POLICY IF EXISTS "Public read portfolio-assets 1ls6mjs_0" ON storage.objects;

DROP POLICY IF EXISTS "Public read portfolio-assets" ON storage.objects;
CREATE POLICY "Public read portfolio-assets"
  ON storage.objects
  FOR SELECT
  TO anon, authenticated
  USING (
    bucket_id = 'portfolio-assets'
    AND name NOT LIKE 'cv/%'
  );

DROP POLICY IF EXISTS "Authenticated read cv portfolio-assets" ON storage.objects;
CREATE POLICY "Authenticated read cv portfolio-assets"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'portfolio-assets'
    AND name LIKE 'cv/%'
  );

DROP POLICY IF EXISTS "Public read cv_profiles" ON public.cv_profiles;

DROP POLICY IF EXISTS "Public read published cv_profiles" ON public.cv_profiles;
CREATE POLICY "Public read published cv_profiles"
  ON public.cv_profiles
  FOR SELECT
  TO anon
  USING (is_published = true);

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.cv_profiles FROM anon;

NOTIFY pgrst, 'reload schema';
