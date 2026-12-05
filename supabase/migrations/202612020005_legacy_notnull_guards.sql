-- ============================================================================
-- Chanukya Portfolio CMS — Legacy NOT NULL Column Guards
-- ============================================================================
-- Safely drops NOT NULL constraints on legacy columns (`projects.short_summary`,
-- `experience.organization`, and `experience.period`) if they exist, and
-- backfills them from the unified columns. Safe to run repeatedly.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'projects'
      AND column_name = 'short_summary'
  ) THEN
    EXECUTE 'ALTER TABLE public.projects ALTER COLUMN short_summary DROP NOT NULL';
    EXECUTE 'UPDATE public.projects SET short_summary = COALESCE(short_summary, short_description, '''') WHERE short_summary IS NULL';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'experience'
      AND column_name = 'organization'
  ) THEN
    EXECUTE 'ALTER TABLE public.experience ALTER COLUMN organization DROP NOT NULL';
    EXECUTE 'UPDATE public.experience SET organization = COALESCE(organization, company, '''') WHERE organization IS NULL';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'experience'
      AND column_name = 'period'
  ) THEN
    EXECUTE 'ALTER TABLE public.experience ALTER COLUMN period DROP NOT NULL';
    EXECUTE $sql$
      UPDATE public.experience
      SET period = COALESCE(
        NULLIF(TRIM(start_date), '') || ' – ' || CASE WHEN is_current THEN 'Present' ELSE COALESCE(NULLIF(TRIM(end_date), ''), 'Present') END,
        ''
      )
      WHERE period IS NULL
    $sql$;
  END IF;
END $$;
