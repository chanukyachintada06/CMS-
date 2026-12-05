-- ============================================================================
-- Chanukya Portfolio CMS — Schema, Granular Visibility & Row Level Security
-- ============================================================================
-- Run this migration in your Supabase SQL Editor (Project: bxjwkdkcklkrgpvfoqiy).
-- Safe to run repeatedly (idempotent).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. site_sections (Section-level & Description-level visibility + copy)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.site_sections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  section_key text UNIQUE NOT NULL CHECK (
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
      'in_site_mail'
    )
  ),
  title text NOT NULL,
  subtitle text,
  description text,
  is_visible boolean NOT NULL DEFAULT true,
  description_visible boolean NOT NULL DEFAULT true,
  display_order int NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.site_sections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read visible site_sections" ON public.site_sections;
CREATE POLICY "Public read visible site_sections"
  ON public.site_sections
  FOR SELECT
  TO anon
  USING (is_visible = true);

DROP POLICY IF EXISTS "Authenticated full access site_sections" ON public.site_sections;
CREATE POLICY "Authenticated full access site_sections"
  ON public.site_sections
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- Seed default section definitions (no-op if already seeded)
INSERT INTO public.site_sections (section_key, title, subtitle, description, is_visible, description_visible, display_order)
VALUES
  ('hero', 'Chanukya Chintada', 'Staff Systems & Full-Stack Engineer', 'Architecting fault-tolerant distributed backends, deterministic data pipelines, and restrained web applications engineered for predictable latency and clarity at scale.', true, true, 1),
  ('about', 'Engineering Philosophy', 'Systems architecture, reliability, and maintainable product delivery', 'Focused on building end-to-end systems where backend invariants, data modeling, and frontend ergonomics reinforce one another without unnecessary complexity.', true, true, 2),
  ('projects', 'Featured Projects', 'Production systems & open-source architectures', 'Selected production architectures, infrastructure tooling, and full-stack platforms.', true, true, 3),
  ('skills', 'Technical Capabilities', 'Interactive capability matrix', 'Select any capability below to highlight matching production builds.', true, true, 4),
  ('achievements', 'Achievements', 'Recognition, honors, and measurable engineering milestones', 'Selected technical awards, architecture milestones, and competitive engineering recognitions.', true, true, 5),
  ('publications', 'Publications', 'Papers, RFCs, and engineering monographs', 'Published technical articles, distributed systems notes, and research write-ups.', true, true, 6),
  ('certifications', 'Certifications', 'Verified credentials & industry standards', 'Cloud architecture, security, and systems engineering credentials.', true, true, 7),
  ('cv', 'Curriculum Vitae', 'Privacy-scrubbed web edition', 'Review Chanukya Chintada''s engineering career summary and print or export as PDF.', true, true, 8),
  ('contact', 'Direct Engineering Inquiry', 'Encrypted submission to private inbox', 'Send a concise project brief, technical architecture question, or role inquiry directly to Chanukya''s private inbox.', true, true, 9),
  ('in_site_mail', 'In-Site Mail', 'Compose Mail', 'Floating dark-mode mail composer with rich formatting and private attachments.', true, true, 10)
ON CONFLICT (section_key) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. projects (Item-level & Description-level visibility + full CRUD)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  slug text,
  category text NOT NULL DEFAULT 'Distributed Systems',
  status text DEFAULT 'Production',
  short_description text NOT NULL DEFAULT '',
  full_description text,
  summary text,
  description text,
  architecture_notes text,
  tech_stack text[] NOT NULL DEFAULT '{}',
  github_url text,
  live_url text,
  image_url text,
  thumbnail_url text,
  gallery_urls text[] DEFAULT '{}',
  is_featured boolean NOT NULL DEFAULT false,
  is_published boolean NOT NULL DEFAULT true,
  is_visible boolean NOT NULL DEFAULT true,
  description_visible boolean NOT NULL DEFAULT true,
  display_order int NOT NULL DEFAULT 0,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Ensure columns exist if projects table was created earlier
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS short_description text;
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS full_description text;
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS image_url text;
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS is_visible boolean NOT NULL DEFAULT true;
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS description_visible boolean NOT NULL DEFAULT true;
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS display_order int NOT NULL DEFAULT 0;
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS is_published boolean NOT NULL DEFAULT true;
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS is_featured boolean NOT NULL DEFAULT false;
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS sort_order int NOT NULL DEFAULT 0;

-- Backfill unified columns where needed
UPDATE public.projects
SET
  short_description = COALESCE(NULLIF(short_description, ''), summary, ''),
  full_description = COALESCE(full_description, description),
  image_url = COALESCE(image_url, thumbnail_url),
  is_visible = COALESCE(is_visible, is_published, true),
  display_order = CASE WHEN display_order = 0 AND sort_order <> 0 THEN sort_order ELSE display_order END;

ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read visible projects" ON public.projects;
CREATE POLICY "Public read visible projects"
  ON public.projects
  FOR SELECT
  TO anon
  USING (is_visible = true AND is_published = true);

DROP POLICY IF EXISTS "Authenticated full access projects" ON public.projects;
CREATE POLICY "Authenticated full access projects"
  ON public.projects
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- ----------------------------------------------------------------------------
-- 3. achievements (Achievements, Certifications, Publications)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.achievements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL DEFAULT 'achievement' CHECK (category IN ('achievement', 'certification', 'publication')),
  title text NOT NULL,
  issuer text,
  date_label text,
  description text,
  credential_url text,
  is_visible boolean NOT NULL DEFAULT true,
  description_visible boolean NOT NULL DEFAULT true,
  display_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.achievements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read visible achievements" ON public.achievements;
CREATE POLICY "Public read visible achievements"
  ON public.achievements
  FOR SELECT
  TO anon
  USING (is_visible = true);

DROP POLICY IF EXISTS "Authenticated full access achievements" ON public.achievements;
CREATE POLICY "Authenticated full access achievements"
  ON public.achievements
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- Keep legacy certifications table aligned if present
CREATE TABLE IF NOT EXISTS public.certifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  issuer text NOT NULL,
  issued_date text,
  credential_id text,
  credential_url text,
  description text,
  is_visible boolean NOT NULL DEFAULT true,
  description_visible boolean NOT NULL DEFAULT true,
  display_order int NOT NULL DEFAULT 0,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.certifications ADD COLUMN IF NOT EXISTS is_visible boolean NOT NULL DEFAULT true;
ALTER TABLE public.certifications ADD COLUMN IF NOT EXISTS description_visible boolean NOT NULL DEFAULT true;
ALTER TABLE public.certifications ADD COLUMN IF NOT EXISTS display_order int NOT NULL DEFAULT 0;
ALTER TABLE public.certifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read visible certifications" ON public.certifications;
CREATE POLICY "Public read visible certifications"
  ON public.certifications
  FOR SELECT
  TO anon
  USING (is_visible = true);

DROP POLICY IF EXISTS "Authenticated full access certifications" ON public.certifications;
CREATE POLICY "Authenticated full access certifications"
  ON public.certifications
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- ----------------------------------------------------------------------------
-- 4. skills (Item-level visibility & ordering)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.skills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL,
  name text NOT NULL,
  proficiency text,
  years_experience int,
  is_visible boolean NOT NULL DEFAULT true,
  display_order int NOT NULL DEFAULT 0,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.skills ADD COLUMN IF NOT EXISTS is_visible boolean NOT NULL DEFAULT true;
ALTER TABLE public.skills ADD COLUMN IF NOT EXISTS display_order int NOT NULL DEFAULT 0;
ALTER TABLE public.skills ADD COLUMN IF NOT EXISTS sort_order int NOT NULL DEFAULT 0;

UPDATE public.skills
SET display_order = CASE WHEN display_order = 0 AND sort_order <> 0 THEN sort_order ELSE display_order END;

ALTER TABLE public.skills ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read visible skills" ON public.skills;
CREATE POLICY "Public read visible skills"
  ON public.skills
  FOR SELECT
  TO anon
  USING (is_visible = true);

DROP POLICY IF EXISTS "Authenticated full access skills" ON public.skills;
CREATE POLICY "Authenticated full access skills"
  ON public.skills
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- ----------------------------------------------------------------------------
-- 5. experience & cv_profiles (Granular visibility + RLS)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.experience (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role text NOT NULL,
  company text NOT NULL,
  location text,
  start_date text NOT NULL,
  end_date text,
  is_current boolean NOT NULL DEFAULT false,
  summary text,
  highlights text[] DEFAULT '{}',
  is_visible boolean NOT NULL DEFAULT true,
  description_visible boolean NOT NULL DEFAULT true,
  display_order int NOT NULL DEFAULT 0,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.experience ADD COLUMN IF NOT EXISTS is_visible boolean NOT NULL DEFAULT true;
ALTER TABLE public.experience ADD COLUMN IF NOT EXISTS description_visible boolean NOT NULL DEFAULT true;
ALTER TABLE public.experience ADD COLUMN IF NOT EXISTS display_order int NOT NULL DEFAULT 0;
ALTER TABLE public.experience ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read visible experience" ON public.experience;
CREATE POLICY "Public read visible experience"
  ON public.experience
  FOR SELECT
  TO anon
  USING (is_visible = true);

DROP POLICY IF EXISTS "Authenticated full access experience" ON public.experience;
CREATE POLICY "Authenticated full access experience"
  ON public.experience
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

CREATE TABLE IF NOT EXISTS public.cv_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_title text,
  pdf_url text,
  scrubbed_html text NOT NULL DEFAULT '',
  redaction_log jsonb DEFAULT '[]'::jsonb,
  custom_blocklist text[] DEFAULT '{}',
  is_published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.cv_profiles ADD COLUMN IF NOT EXISTS profile_title text;
ALTER TABLE public.cv_profiles ADD COLUMN IF NOT EXISTS pdf_url text;
ALTER TABLE public.cv_profiles ADD COLUMN IF NOT EXISTS is_published boolean NOT NULL DEFAULT false;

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

-- ----------------------------------------------------------------------------
-- 6. messages (Contact Form & In-Site Mail Inbox)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel text NOT NULL CHECK (channel IN ('mail', 'contact_form')),
  sender_name text,
  sender_email text NOT NULL,
  cc text,
  bcc text,
  subject text NOT NULL,
  body_html text,
  body_text text,
  attachment_paths text[] DEFAULT '{}',
  is_read boolean NOT NULL DEFAULT false,
  is_archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public insert messages" ON public.messages;
CREATE POLICY "Public insert messages"
  ON public.messages
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    channel IN ('mail', 'contact_form')
    AND length(trim(sender_email)) > 3
    AND length(trim(subject)) > 0
  );

DROP POLICY IF EXISTS "Authenticated manage messages" ON public.messages;
CREATE POLICY "Authenticated manage messages"
  ON public.messages
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- ----------------------------------------------------------------------------
-- 7. Enable Supabase Realtime for instant live sync
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['site_sections', 'projects', 'achievements', 'skills', 'experience', 'certifications', 'cv_profiles']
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
