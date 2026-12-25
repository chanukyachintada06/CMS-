-- ============================================================================
-- Chanukya Portfolio CMS — Relational Skill Graph (Phase 3)
-- ============================================================================
-- Creates normalized many-to-many junction tables linking master `public.skills`
-- to Projects, Blog Posts, Certificates/Achievements, and Experience without
-- dropping or altering any existing `tech_stack` / `tags` text arrays.
-- Safe to run repeatedly (idempotent).

-- ----------------------------------------------------------------------------
-- 1. Junction Tables & Indexes
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.project_skills (
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  skill_id uuid NOT NULL REFERENCES public.skills(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, skill_id)
);

CREATE TABLE IF NOT EXISTS public.blog_skills (
  blog_post_id uuid NOT NULL REFERENCES public.blog_posts(id) ON DELETE CASCADE,
  skill_id uuid NOT NULL REFERENCES public.skills(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blog_post_id, skill_id)
);

CREATE TABLE IF NOT EXISTS public.certificate_skills (
  achievement_id uuid NOT NULL REFERENCES public.achievements(id) ON DELETE CASCADE,
  skill_id uuid NOT NULL REFERENCES public.skills(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (achievement_id, skill_id)
);

CREATE TABLE IF NOT EXISTS public.experience_skills (
  experience_id uuid NOT NULL REFERENCES public.experience(id) ON DELETE CASCADE,
  skill_id uuid NOT NULL REFERENCES public.skills(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (experience_id, skill_id)
);

CREATE INDEX IF NOT EXISTS idx_project_skills_skill_id ON public.project_skills (skill_id);
CREATE INDEX IF NOT EXISTS idx_blog_skills_skill_id ON public.blog_skills (skill_id);
CREATE INDEX IF NOT EXISTS idx_certificate_skills_skill_id ON public.certificate_skills (skill_id);
CREATE INDEX IF NOT EXISTS idx_experience_skills_skill_id ON public.experience_skills (skill_id);

-- ----------------------------------------------------------------------------
-- 2. Row-Level Security (RLS)
-- ----------------------------------------------------------------------------
ALTER TABLE public.project_skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blog_skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificate_skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.experience_skills ENABLE ROW LEVEL SECURITY;

-- project_skills
DROP POLICY IF EXISTS "Public read visible project_skills" ON public.project_skills;
CREATE POLICY "Public read visible project_skills"
  ON public.project_skills
  FOR SELECT
  TO anon, authenticated
  USING (
    auth.role() = 'authenticated'
    OR EXISTS (
      SELECT 1
      FROM public.projects p
      WHERE p.id = project_skills.project_id
        AND p.is_visible = true
        AND p.is_published = true
    )
  );

DROP POLICY IF EXISTS "Authenticated manage project_skills" ON public.project_skills;
CREATE POLICY "Authenticated manage project_skills"
  ON public.project_skills
  FOR ALL
  TO authenticated
  USING (auth.role() = 'authenticated')
  WITH CHECK (auth.role() = 'authenticated');

-- blog_skills
DROP POLICY IF EXISTS "Public read visible blog_skills" ON public.blog_skills;
CREATE POLICY "Public read visible blog_skills"
  ON public.blog_skills
  FOR SELECT
  TO anon, authenticated
  USING (
    auth.role() = 'authenticated'
    OR EXISTS (
      SELECT 1
      FROM public.blog_posts bp
      WHERE bp.id = blog_skills.blog_post_id
        AND bp.is_hidden = false
        AND (
          bp.status = 'published'
          OR bp.is_published = true
          OR (bp.status = 'scheduled' AND bp.scheduled_for IS NOT NULL AND bp.scheduled_for <= now())
        )
    )
  );

DROP POLICY IF EXISTS "Authenticated manage blog_skills" ON public.blog_skills;
CREATE POLICY "Authenticated manage blog_skills"
  ON public.blog_skills
  FOR ALL
  TO authenticated
  USING (auth.role() = 'authenticated')
  WITH CHECK (auth.role() = 'authenticated');

-- certificate_skills
DROP POLICY IF EXISTS "Public read visible certificate_skills" ON public.certificate_skills;
CREATE POLICY "Public read visible certificate_skills"
  ON public.certificate_skills
  FOR SELECT
  TO anon, authenticated
  USING (
    auth.role() = 'authenticated'
    OR EXISTS (
      SELECT 1
      FROM public.achievements a
      WHERE a.id = certificate_skills.achievement_id
        AND a.is_visible = true
    )
  );

DROP POLICY IF EXISTS "Authenticated manage certificate_skills" ON public.certificate_skills;
CREATE POLICY "Authenticated manage certificate_skills"
  ON public.certificate_skills
  FOR ALL
  TO authenticated
  USING (auth.role() = 'authenticated')
  WITH CHECK (auth.role() = 'authenticated');

-- experience_skills
DROP POLICY IF EXISTS "Public read visible experience_skills" ON public.experience_skills;
CREATE POLICY "Public read visible experience_skills"
  ON public.experience_skills
  FOR SELECT
  TO anon, authenticated
  USING (
    auth.role() = 'authenticated'
    OR EXISTS (
      SELECT 1
      FROM public.experience e
      WHERE e.id = experience_skills.experience_id
        AND e.is_visible = true
    )
  );

DROP POLICY IF EXISTS "Authenticated manage experience_skills" ON public.experience_skills;
CREATE POLICY "Authenticated manage experience_skills"
  ON public.experience_skills
  FOR ALL
  TO authenticated
  USING (auth.role() = 'authenticated')
  WITH CHECK (auth.role() = 'authenticated');

GRANT SELECT ON public.project_skills, public.blog_skills, public.certificate_skills, public.experience_skills TO anon, authenticated;
GRANT ALL ON public.project_skills, public.blog_skills, public.certificate_skills, public.experience_skills TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. Idempotent Backfill (Preserves all existing tech_stack / tags arrays)
-- ----------------------------------------------------------------------------
INSERT INTO public.project_skills (project_id, skill_id)
SELECT DISTINCT p.id, s.id
FROM public.projects p
CROSS JOIN LATERAL unnest(COALESCE(p.tech_stack, '{}'::text[])) AS raw_tag
JOIN public.skills s
  ON lower(trim(s.name)) = lower(trim(raw_tag))
WHERE trim(raw_tag) <> ''
ON CONFLICT (project_id, skill_id) DO NOTHING;

INSERT INTO public.blog_skills (blog_post_id, skill_id)
SELECT DISTINCT bp.id, s.id
FROM public.blog_posts bp
CROSS JOIN LATERAL unnest(COALESCE(bp.tags, '{}'::text[])) AS raw_tag
JOIN public.skills s
  ON lower(trim(s.name)) = lower(trim(raw_tag))
WHERE trim(raw_tag) <> ''
ON CONFLICT (blog_post_id, skill_id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 4. Enable Realtime
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['project_skills', 'blog_skills', 'certificate_skills', 'experience_skills']
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
