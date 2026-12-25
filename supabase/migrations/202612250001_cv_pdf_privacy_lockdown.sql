-- ============================================================================
-- Chanukya Portfolio CMS — CV PDF Privacy & RLS Lockdown (Phase 1)
-- ============================================================================
-- 1. Restricts public (`anon`) SELECT on `storage.objects` in `portfolio-assets`
--    so objects under `cv/` cannot be read publicly. Authenticated admins retain
--    full read/write access to `cv/*`.
-- 2. Revokes `anon` SELECT on `public.cv_profiles` (which includes `pdf_url`)
--    and grants column-level SELECT to `anon` EXCLUDING `pdf_url`.
-- Safe to run repeatedly (idempotent).

-- ----------------------------------------------------------------------------
-- 1. Storage RLS: Block public reads on `portfolio-assets/cv/*`
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 2. Table Column-Level Privilege Lockdown on `public.cv_profiles`
-- ----------------------------------------------------------------------------
ALTER TABLE public.cv_profiles ENABLE ROW LEVEL SECURITY;

REVOKE SELECT ON TABLE public.cv_profiles FROM anon;

DO $$
DECLARE
  v_cols text[];
  v_col text;
BEGIN
  FOREACH v_col IN ARRAY ARRAY[
    'id',
    'profile_title',
    'version_label',
    'scrubbed_html',
    'is_published',
    'created_at',
    'updated_at'
  ]
  LOOP
    IF EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'cv_profiles'
        AND column_name = v_col
    ) THEN
      v_cols := array_append(v_cols, format('%I', v_col));
    END IF;
  END LOOP;

  IF array_length(v_cols, 1) > 0 THEN
    EXECUTE format(
      'GRANT SELECT (%s) ON TABLE public.cv_profiles TO anon',
      array_to_string(v_cols, ', ')
    );
  END IF;
END $$;

GRANT ALL ON TABLE public.cv_profiles TO authenticated;

NOTIFY pgrst, 'reload schema';
