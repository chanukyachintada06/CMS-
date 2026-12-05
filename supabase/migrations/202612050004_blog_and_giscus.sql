-- ============================================================================
-- Chanukya Portfolio CMS — Blog Posts, Giscus Comments & `blog` Section Row
-- ============================================================================
-- Safe to run repeatedly (idempotent).

CREATE TABLE IF NOT EXISTS public.blog_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE NOT NULL,
  title text NOT NULL,
  subtitle text,
  excerpt text NOT NULL DEFAULT '',
  content text NOT NULL DEFAULT '',
  cover_image_url text,
  tags text[] NOT NULL DEFAULT '{}',
  reading_time_minutes integer NOT NULL DEFAULT 3,
  allow_comments boolean NOT NULL DEFAULT true,
  is_published boolean NOT NULL DEFAULT false,
  is_featured boolean NOT NULL DEFAULT false,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.blog_posts
  ADD COLUMN IF NOT EXISTS allow_comments boolean NOT NULL DEFAULT true;

CREATE OR REPLACE FUNCTION public.touch_blog_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_blog_posts_updated_at ON public.blog_posts;
CREATE TRIGGER trg_blog_posts_updated_at
  BEFORE UPDATE ON public.blog_posts
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_blog_updated_at();

ALTER TABLE public.blog_posts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read published blog posts" ON public.blog_posts;
CREATE POLICY "Public read published blog posts"
  ON public.blog_posts
  FOR SELECT
  TO anon, authenticated
  USING (is_published = true OR auth.role() = 'authenticated');

DROP POLICY IF EXISTS "Authenticated manage blog posts" ON public.blog_posts;
CREATE POLICY "Authenticated manage blog posts"
  ON public.blog_posts
  FOR ALL
  TO authenticated
  USING (auth.role() = 'authenticated')
  WITH CHECK (auth.role() = 'authenticated');

GRANT SELECT ON public.blog_posts TO anon, authenticated;
GRANT ALL ON public.blog_posts TO authenticated;

CREATE INDEX IF NOT EXISTS idx_blog_posts_published_order
  ON public.blog_posts (is_published, is_featured DESC, published_at DESC NULLS LAST, created_at DESC);

-- Ensure site_sections.section_key CHECK constraint (if present) permits 'blog'
DO $$
DECLARE
  v_conname text;
BEGIN
  SELECT c.conname
  INTO v_conname
  FROM pg_constraint c
  JOIN pg_class t ON t.oid = c.conrelid
  JOIN pg_namespace n ON n.oid = t.relnamespace
  WHERE n.nspname = 'public'
    AND t.relname = 'site_sections'
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) ILIKE '%section_key%'
  LIMIT 1;

  IF v_conname IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.site_sections DROP CONSTRAINT %I', v_conname);
  END IF;

  ALTER TABLE public.site_sections
    ADD CONSTRAINT site_sections_section_key_check CHECK (
      section_key IN (
        'hero',
        'about',
        'skills',
        'projects',
        'achievements',
        'publications',
        'certifications',
        'cv',
        'contact',
        'in_site_mail',
        'blog'
      )
    );
END;
$$;

INSERT INTO public.site_sections (
  section_key,
  title,
  subtitle,
  description,
  badge_text,
  badge_visible,
  is_visible,
  description_visible,
  display_order
)
VALUES (
  'blog',
  'Writing & Technical Notes',
  'Deep dives into cybersecurity, defensive engineering, and systems architecture.',
  'Articles, research notes, and engineering breakdowns.',
  'Blog & Notes',
  true,
  true,
  true,
  11
)
ON CONFLICT (section_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.blog_giscus_config (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  enabled boolean NOT NULL DEFAULT false,
  repo text NOT NULL DEFAULT '',
  repo_id text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT 'Announcements',
  category_id text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_blog_giscus_config_updated_at ON public.blog_giscus_config;
CREATE TRIGGER trg_blog_giscus_config_updated_at
  BEFORE UPDATE ON public.blog_giscus_config
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_blog_updated_at();

ALTER TABLE public.blog_giscus_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read blog_giscus_config" ON public.blog_giscus_config;
CREATE POLICY "Public read blog_giscus_config"
  ON public.blog_giscus_config
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Authenticated manage blog_giscus_config" ON public.blog_giscus_config;
CREATE POLICY "Authenticated manage blog_giscus_config"
  ON public.blog_giscus_config
  FOR ALL
  TO authenticated
  USING (auth.role() = 'authenticated')
  WITH CHECK (auth.role() = 'authenticated');

GRANT SELECT ON public.blog_giscus_config TO anon, authenticated;
GRANT ALL ON public.blog_giscus_config TO authenticated;

INSERT INTO public.blog_giscus_config (id, enabled, repo, repo_id, category, category_id)
VALUES (
  1,
  true,
  'chanukyach/insights-comments',
  'R_kgDORbInZg',
  'Announcements',
  'DIC_kwDORbInZs4C3Z5h'
)
ON CONFLICT (id) DO UPDATE
SET
  enabled = EXCLUDED.enabled,
  repo = EXCLUDED.repo,
  repo_id = EXCLUDED.repo_id,
  category = EXCLUDED.category,
  category_id = EXCLUDED.category_id,
  updated_at = now()
WHERE trim(coalesce(public.blog_giscus_config.repo, '')) = '';

NOTIFY pgrst, 'reload schema';
