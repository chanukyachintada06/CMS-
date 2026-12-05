-- ============================================================================
-- Chanukya Portfolio CMS — SEO Settings & Blog Post SEO Metadata
-- ============================================================================
-- 1. Adds SEO columns (`meta_title`, `meta_description`, `seo_keywords`,
--    `og_image`, `canonical_url`, `seo_locked`) to `public.blog_posts`.
-- 2. Creates/aligns `public.seo_settings` using `scope_key` (`'global'`,
--    `'home'`, `'blog'`), Search Console verification tokens, canonical base URL,
--    and indexing controls. Safe to run repeatedly (idempotent).

ALTER TABLE public.blog_posts
  ADD COLUMN IF NOT EXISTS meta_title text,
  ADD COLUMN IF NOT EXISTS meta_description text,
  ADD COLUMN IF NOT EXISTS seo_keywords text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS og_image text,
  ADD COLUMN IF NOT EXISTS canonical_url text,
  ADD COLUMN IF NOT EXISTS seo_locked boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.seo_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_key text UNIQUE NOT NULL DEFAULT 'global',
  site_name text NOT NULL DEFAULT 'Chanukya Chintada',
  default_title text NOT NULL DEFAULT 'Chanukya Chintada — Cybersecurity & Systems Portfolio',
  title_template text NOT NULL DEFAULT '%s | Chanukya Chintada',
  meta_description text NOT NULL DEFAULT 'B.Tech CSE student and cybersecurity engineer focused on application/network security, post-quantum cryptography tooling, Linux automation, and full-stack systems.',
  keywords text[] NOT NULL DEFAULT ARRAY[
    'Chanukya Chintada',
    'cybersecurity',
    'SOC',
    'network security',
    'post-quantum cryptography',
    'Linux',
    'portfolio'
  ],
  og_image text,
  canonical_base_url text NOT NULL DEFAULT 'https://www.chanukyachintada.xyz',
  google_site_verification text,
  bing_site_verification text,
  robots_index boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- If an earlier draft created `scope` instead of `scope_key`, rename it safely
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'seo_settings' AND column_name = 'scope'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'seo_settings' AND column_name = 'scope_key'
  ) THEN
    ALTER TABLE public.seo_settings RENAME COLUMN scope TO scope_key;
  END IF;
END
$$;

ALTER TABLE public.seo_settings
  ADD COLUMN IF NOT EXISTS google_site_verification text,
  ADD COLUMN IF NOT EXISTS bing_site_verification text,
  ADD COLUMN IF NOT EXISTS robots_index boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE OR REPLACE FUNCTION public.touch_seo_settings_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_seo_settings_updated_at ON public.seo_settings;
CREATE TRIGGER trg_seo_settings_updated_at
  BEFORE UPDATE ON public.seo_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_seo_settings_updated_at();

ALTER TABLE public.seo_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read seo_settings" ON public.seo_settings;
CREATE POLICY "Public read seo_settings"
  ON public.seo_settings
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Authenticated manage seo_settings" ON public.seo_settings;
CREATE POLICY "Authenticated manage seo_settings"
  ON public.seo_settings
  FOR ALL
  TO authenticated
  USING (auth.role() = 'authenticated')
  WITH CHECK (auth.role() = 'authenticated');

GRANT SELECT ON public.seo_settings TO anon, authenticated;
GRANT ALL ON public.seo_settings TO authenticated;

INSERT INTO public.seo_settings (scope_key)
VALUES ('global'), ('home'), ('blog')
ON CONFLICT (scope_key) DO NOTHING;

NOTIFY pgrst, 'reload schema';
