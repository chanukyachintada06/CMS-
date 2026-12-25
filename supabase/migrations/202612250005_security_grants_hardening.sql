-- ============================================================================
-- Chanukya Portfolio CMS — Least-Privilege `anon` Grant Hardening (Phase 5)
-- ============================================================================
-- While RLS already blocks unauthorized rows, Supabase default grants leave
-- unused DELETE/TRUNCATE/UPDATE/INSERT table privileges assigned to `anon`.
-- This migration tightens SQL-level privileges to least privilege without
-- altering any public read or admin workflows.
-- Safe to run repeatedly (idempotent).

-- Admin-only tables: revoke ALL from anon (RLS already restricts to authenticated)
DO $$
DECLARE
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY['admin_audit_logs', 'subscribers', 'chatbot_unanswered', 'cms_ai_memory']
  LOOP
    IF to_regclass(format('public.%I', v_tbl)) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', v_tbl);
    END IF;
  END LOOP;
END $$;

-- Messages: anon may ONLY INSERT (never SELECT/UPDATE/DELETE/TRUNCATE)
DO $$
BEGIN
  IF to_regclass('public.messages') IS NOT NULL THEN
    REVOKE ALL ON TABLE public.messages FROM anon;
    GRANT INSERT ON TABLE public.messages TO anon;
  END IF;
END $$;

-- Public read-only content & junction tables: anon gets SELECT only
DO $$
DECLARE
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'site_sections',
    'projects',
    'achievements',
    'certifications',
    'skills',
    'experience',
    'legal_documents',
    'blog_posts',
    'blog_giscus_config',
    'chatbot_kb',
    'seo_settings',
    'project_skills',
    'blog_skills',
    'certificate_skills',
    'experience_skills'
  ]
  LOOP
    IF to_regclass(format('public.%I', v_tbl)) IS NOT NULL THEN
      EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLE public.%I FROM anon', v_tbl);
      EXECUTE format('GRANT SELECT ON TABLE public.%I TO anon', v_tbl);
    END IF;
  END LOOP;
END $$;

-- Ensure cv_profiles anon remains restricted strictly to non-PDF columns
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLE public.cv_profiles FROM anon;

NOTIFY pgrst, 'reload schema';
