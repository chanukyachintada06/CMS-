-- ============================================================================
-- Chanukya Portfolio CMS — Blog Scheduling, Visibility & Backblaze B2 Vault
-- ============================================================================
-- Safe to run repeatedly (idempotent).

-- 1. Extend blog_posts with scheduling and hide toggle
ALTER TABLE public.blog_posts
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS scheduled_for timestamptz,
  ADD COLUMN IF NOT EXISTS is_hidden boolean NOT NULL DEFAULT false;

-- Backfill status for any existing published rows
UPDATE public.blog_posts
SET status = CASE WHEN is_published THEN 'published' ELSE 'draft' END
WHERE status = 'draft' AND is_published = true;

CREATE INDEX IF NOT EXISTS idx_blog_posts_visibility_schedule
  ON public.blog_posts (is_hidden, status, scheduled_for, is_featured DESC, published_at DESC NULLS LAST);

-- Public can only read published (or past-due scheduled) posts that are not hidden
DROP POLICY IF EXISTS "Public read published blog posts" ON public.blog_posts;
CREATE POLICY "Public read published blog posts"
  ON public.blog_posts
  FOR SELECT
  TO anon, authenticated
  USING (
    auth.role() = 'authenticated'
    OR (
      is_hidden = false
      AND (
        status = 'published'
        OR (status = 'scheduled' AND scheduled_for IS NOT NULL AND scheduled_for <= now())
      )
    )
  );

-- 2. Vault RPCs for Backblaze B2 credentials (never returned to browser)
DROP FUNCTION IF EXISTS public.set_b2_config(text, text, text, text, text);
CREATE OR REPLACE FUNCTION public.set_b2_config(
  p_key_id text,
  p_app_key text,
  p_bucket_name text,
  p_endpoint text,
  p_public_base_url text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, vault
AS $$
DECLARE
  v_payload text;
  v_existing_id uuid;
  v_now timestamptz := now();
  v_admin_email text := COALESCE(
    NULLIF(trim(coalesce(auth.jwt() ->> 'email', '')), ''),
    (SELECT NULLIF(trim(coalesce(email, '')), '') FROM auth.users WHERE id = auth.uid() LIMIT 1),
    'admin@cms.local'
  );
  v_has_admin_email boolean := false;
  v_has_action boolean := false;
  v_has_target_table boolean := false;
  v_has_details boolean := false;
  v_has_metadata boolean := false;
  v_cols text[] := ARRAY[]::text[];
  v_vals text[] := ARRAY[]::text[];
  v_clean_endpoint text;
  v_clean_public_base text;
BEGIN
  IF coalesce(auth.role(), '') <> 'authenticated' AND auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF trim(COALESCE(p_key_id, '')) = ''
     OR trim(COALESCE(p_app_key, '')) = ''
     OR trim(COALESCE(p_bucket_name, '')) = '' THEN
    RAISE EXCEPTION 'Key ID, Application Key, and Bucket Name are required';
  END IF;

  v_clean_endpoint := regexp_replace(trim(COALESCE(p_endpoint, '')), '^(?:ht)+https?://', 'https://', 'i');
  v_clean_endpoint := regexp_replace(v_clean_endpoint, '/+$', '');
  IF v_clean_endpoint <> '' AND v_clean_endpoint !~* '^https?://' THEN
    v_clean_endpoint := 'https://' || v_clean_endpoint;
  END IF;

  v_clean_public_base := regexp_replace(trim(COALESCE(p_public_base_url, '')), '^(?:ht)+https?://', 'https://', 'i');
  v_clean_public_base := regexp_replace(v_clean_public_base, '/+$', '');
  IF v_clean_public_base <> '' AND v_clean_public_base !~* '^https?://' THEN
    v_clean_public_base := 'https://' || v_clean_public_base;
  END IF;

  v_payload := jsonb_build_object(
    'key_id', trim(p_key_id),
    'app_key', trim(p_app_key),
    'bucket_name', trim(p_bucket_name),
    'endpoint', v_clean_endpoint,
    'public_base_url', v_clean_public_base
  )::text;

  SELECT id
  INTO v_existing_id
  FROM vault.secrets
  WHERE name = 'backblaze_b2_config'
  LIMIT 1;

  IF v_existing_id IS NOT NULL THEN
    PERFORM vault.update_secret(
      v_existing_id,
      v_payload,
      'backblaze_b2_config',
      'Backblaze B2 S3 credentials for blog media and backups'
    );
  ELSE
    PERFORM vault.create_secret(
      v_payload,
      'backblaze_b2_config',
      'Backblaze B2 S3 credentials for blog media and backups'
    );
  END IF;

  BEGIN
    IF to_regclass('public.admin_audit_logs') IS NOT NULL THEN
      SELECT
        coalesce(bool_or(column_name = 'admin_email'), false),
        coalesce(bool_or(column_name = 'action'), false),
        coalesce(bool_or(column_name = 'target_table'), false),
        coalesce(bool_or(column_name = 'details'), false),
        coalesce(bool_or(column_name = 'metadata'), false)
      INTO
        v_has_admin_email,
        v_has_action,
        v_has_target_table,
        v_has_details,
        v_has_metadata
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'admin_audit_logs';

      IF v_has_action THEN
        v_cols := array_append(v_cols, 'action');
        v_vals := array_append(v_vals, quote_literal('update_b2_config'));
      END IF;
      IF v_has_admin_email THEN
        v_cols := array_append(v_cols, 'admin_email');
        v_vals := array_append(v_vals, quote_literal(v_admin_email));
      END IF;
      IF v_has_target_table THEN
        v_cols := array_append(v_cols, 'target_table');
        v_vals := array_append(v_vals, quote_literal('vault.secrets'));
      END IF;
      IF v_has_details THEN
        v_cols := array_append(v_cols, 'details');
        v_vals := array_append(
          v_vals,
          quote_literal('Updated Backblaze B2 credentials for bucket ' || trim(p_bucket_name))
        );
      END IF;
      IF v_has_metadata THEN
        v_cols := array_append(v_cols, 'metadata');
        v_vals := array_append(
          v_vals,
          quote_literal(
            jsonb_build_object('bucket', trim(p_bucket_name), 'updated_at', v_now)::text
          ) || '::jsonb'
        );
      END IF;

      IF coalesce(array_length(v_cols, 1), 0) > 0 THEN
        EXECUTE format(
          'INSERT INTO public.admin_audit_logs (%s) VALUES (%s)',
          array_to_string(v_cols, ', '),
          array_to_string(v_vals, ', ')
        );
      END IF;
    END IF;
  EXCEPTION
    WHEN OTHERS THEN
      NULL;
  END;
END;
$$;

DROP FUNCTION IF EXISTS public.has_b2_config();
CREATE OR REPLACE FUNCTION public.has_b2_config()
RETURNS TABLE (
  is_configured boolean,
  bucket_name text,
  endpoint text,
  public_base_url text,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, vault
AS $$
#variable_conflict use_column
DECLARE
  v_json jsonb;
  v_updated timestamptz;
BEGIN
  IF coalesce(auth.role(), '') <> 'authenticated'
     AND current_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT s.decrypted_secret::jsonb, COALESCE(s.updated_at, s.created_at)
  INTO v_json, v_updated
  FROM vault.decrypted_secrets AS s
  WHERE s.name = 'backblaze_b2_config'
  LIMIT 1;

  IF v_json IS NULL THEN
    RETURN QUERY SELECT false, ''::text, ''::text, ''::text, NULL::timestamptz;
  ELSE
    RETURN QUERY SELECT
      true,
      COALESCE(v_json ->> 'bucket_name', ''),
      COALESCE(v_json ->> 'endpoint', ''),
      COALESCE(v_json ->> 'public_base_url', ''),
      v_updated;
  END IF;
END;
$$;

-- Service-role-only helper for `b2-storage` Edge Function
DROP FUNCTION IF EXISTS public.get_b2_config_for_service();
CREATE OR REPLACE FUNCTION public.get_b2_config_for_service()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, vault
AS $$
DECLARE
  v_secret text;
BEGIN
  SELECT decrypted_secret
  INTO v_secret
  FROM vault.decrypted_secrets
  WHERE name = 'backblaze_b2_config'
  LIMIT 1;

  IF v_secret IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN v_secret::jsonb;
END;
$$;

REVOKE ALL ON FUNCTION public.set_b2_config(text, text, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.has_b2_config() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_b2_config_for_service() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.set_b2_config(text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_b2_config() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_b2_config_for_service() TO service_role;

-- 3. Helper RPC to promote due scheduled blog posts cleanly in Postgres
DROP FUNCTION IF EXISTS public.publish_due_scheduled_blog_posts();
CREATE OR REPLACE FUNCTION public.publish_due_scheduled_blog_posts()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer := 0;
BEGIN
  UPDATE public.blog_posts
  SET
    status = 'published',
    is_published = true,
    published_at = COALESCE(published_at, scheduled_for, now()),
    updated_at = now()
  WHERE status = 'scheduled'
    AND is_hidden = false
    AND scheduled_for IS NOT NULL
    AND scheduled_for <= now();

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.publish_due_scheduled_blog_posts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.publish_due_scheduled_blog_posts() TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
