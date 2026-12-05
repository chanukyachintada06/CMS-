-- ============================================================================
-- Chanukya Portfolio CMS — Align cv_profiles columns & RLS
-- ============================================================================
-- Ensures `cv_profiles` uses: profile_title, scrubbed_html, pdf_url,
-- is_published, and updated_at. Safe to run repeatedly.

CREATE TABLE IF NOT EXISTS public.cv_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_title text,
  version_label text NOT NULL DEFAULT 'v1.0',
  scrubbed_html text NOT NULL DEFAULT '',
  pdf_url text,
  is_published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.cv_profiles ADD COLUMN IF NOT EXISTS profile_title text;
ALTER TABLE public.cv_profiles ADD COLUMN IF NOT EXISTS version_label text NOT NULL DEFAULT 'v1.0';
ALTER TABLE public.cv_profiles ADD COLUMN IF NOT EXISTS scrubbed_html text NOT NULL DEFAULT '';
ALTER TABLE public.cv_profiles ADD COLUMN IF NOT EXISTS pdf_url text;
ALTER TABLE public.cv_profiles ADD COLUMN IF NOT EXISTS is_published boolean NOT NULL DEFAULT false;
ALTER TABLE public.cv_profiles ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.cv_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read published cv_profiles" ON public.cv_profiles;
CREATE POLICY "Public read published cv_profiles"
  ON public.cv_profiles
  FOR SELECT
  TO anon
  USING (is_published = true);

DROP POLICY IF EXISTS "Authenticated full access cv_profiles" ON public.cv_profiles;
CREATE POLICY "Authenticated full access cv_profiles"
  ON public.cv_profiles
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);
