-- ============================================================================
-- Chanukya Portfolio CMS — Supabase Vault (Gemini Key) & AI Memory Bank
-- ============================================================================
-- 1. Enables `supabase_vault` and exposes authenticated-only RPCs to save/check
--    the Gemini API key inside `vault.secrets` (`name = 'gemini_api_key'`)
--    without ever returning the plaintext secret to the browser.
-- 2. Exposes a service-role-only helper `public.get_gemini_api_key_for_service()`
--    for the `enhance-content` Edge Function.
-- 3. Creates `public.cms_ai_memory` with strict authenticated-only RLS and
--    starter `identity` + `style` memories.
-- Safe to run repeatedly (idempotent).

CREATE EXTENSION IF NOT EXISTS supabase_vault;

-- ---------------------------------------------------------------------------
-- Vault RPC: Save or update Gemini API key (authenticated admin only)
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.set_gemini_api_key(text);
CREATE OR REPLACE FUNCTION public.set_gemini_api_key(p_api_key text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, vault
AS $$
DECLARE
  v_clean_key text;
  v_secret_id uuid;
  v_now timestamptz := now();
  v_has_admin_email boolean := false;
  v_has_action boolean := false;
  v_has_target_table boolean := false;
  v_has_details boolean := false;
  v_has_metadata boolean := false;
  v_admin_email text;
  v_cols text[] := ARRAY[]::text[];
  v_vals text[] := ARRAY[]::text[];
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_clean_key := trim(coalesce(p_api_key, ''));
  IF length(v_clean_key) < 10 THEN
    RAISE EXCEPTION 'A valid Gemini API key is required.';
  END IF;

  SELECT id
  INTO v_secret_id
  FROM vault.secrets
  WHERE name = 'gemini_api_key'
  LIMIT 1;

  IF v_secret_id IS NULL THEN
    PERFORM vault.create_secret(
      v_clean_key,
      'gemini_api_key',
      'Gemini API key for Portfolio CMS Enhance with AI'
    );
  ELSE
    PERFORM vault.update_secret(
      v_secret_id,
      v_clean_key,
      'gemini_api_key',
      'Gemini API key for Portfolio CMS Enhance with AI'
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

      v_admin_email := NULLIF(trim(coalesce(auth.jwt() ->> 'email', '')), '');
      IF v_admin_email IS NULL THEN
        SELECT NULLIF(trim(coalesce(email, '')), '')
        INTO v_admin_email
        FROM auth.users
        WHERE id = auth.uid()
        LIMIT 1;
      END IF;
      v_admin_email := COALESCE(v_admin_email, 'authenticated-admin');

      IF v_has_action THEN
        v_cols := array_append(v_cols, 'action');
        v_vals := array_append(v_vals, quote_literal('gemini_api_key_updated'));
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
          quote_literal('Saved or rotated Gemini API key in Supabase Vault')
        );
      END IF;
      IF v_has_metadata THEN
        v_cols := array_append(v_cols, 'metadata');
        v_vals := array_append(
          v_vals,
          quote_literal(
            jsonb_build_object('secret_name', 'gemini_api_key', 'updated_at', v_now)::text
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

  RETURN jsonb_build_object(
    'configured', true,
    'updated_at', v_now
  );
END;
$$;

REVOKE ALL ON FUNCTION public.set_gemini_api_key(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_gemini_api_key(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- Vault RPC: Check whether Gemini API key exists (never returns secret)
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.has_gemini_api_key();
CREATE OR REPLACE FUNCTION public.has_gemini_api_key()
RETURNS TABLE (
  is_configured boolean,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, vault
AS $$
BEGIN
  IF coalesce(auth.role(), '') <> 'authenticated'
     AND current_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  RETURN QUERY
  SELECT
    (s.id IS NOT NULL) AS is_configured,
    COALESCE(s.updated_at, s.created_at) AS updated_at
  FROM (SELECT 1) AS anchor
  LEFT JOIN vault.secrets AS s
    ON s.name = 'gemini_api_key'
  ORDER BY COALESCE(s.updated_at, s.created_at) DESC NULLS LAST
  LIMIT 1;
END;
$$;

REVOKE ALL ON FUNCTION public.has_gemini_api_key() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_gemini_api_key() TO authenticated;

-- ---------------------------------------------------------------------------
-- Service-role-only helper for Edge Function (`enhance-content`)
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_gemini_api_key_for_service();
CREATE OR REPLACE FUNCTION public.get_gemini_api_key_for_service()
RETURNS text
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
  WHERE name = 'gemini_api_key'
  LIMIT 1;

  RETURN v_secret;
END;
$$;

REVOKE ALL ON FUNCTION public.get_gemini_api_key_for_service() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_gemini_api_key_for_service() TO service_role;

-- ---------------------------------------------------------------------------
-- AI Memory Bank table (`public.cms_ai_memory`)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cms_ai_memory (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL DEFAULT 'fact',
  title text NOT NULL,
  memory_text text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cms_ai_memory_title_nonempty CHECK (length(trim(title)) > 0),
  CONSTRAINT cms_ai_memory_text_nonempty CHECK (length(trim(memory_text)) > 0)
);

CREATE OR REPLACE FUNCTION public.touch_cms_ai_memory_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cms_ai_memory_updated_at ON public.cms_ai_memory;
CREATE TRIGGER trg_cms_ai_memory_updated_at
  BEFORE UPDATE ON public.cms_ai_memory
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_cms_ai_memory_updated_at();

ALTER TABLE public.cms_ai_memory ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.cms_ai_memory FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.cms_ai_memory TO authenticated;
GRANT SELECT ON TABLE public.cms_ai_memory TO service_role;

DROP POLICY IF EXISTS "Authenticated manage cms_ai_memory" ON public.cms_ai_memory;
CREATE POLICY "Authenticated manage cms_ai_memory"
  ON public.cms_ai_memory
  FOR ALL
  TO authenticated
  USING (auth.role() = 'authenticated' AND (select auth.uid()) IS NOT NULL)
  WITH CHECK (auth.role() = 'authenticated' AND (select auth.uid()) IS NOT NULL);

-- Starter identity + style memories (idempotent)
INSERT INTO public.cms_ai_memory (category, title, memory_text, is_active)
SELECT
  v.category,
  v.title,
  v.memory_text,
  true
FROM (
  VALUES
    (
      'identity',
      'Engineer Identity & Focus',
      'Chanukya Chintada is a Staff Systems & Full-Stack Engineer focused on fault-tolerant distributed backends, deterministic data pipelines, security engineering, and crisp web applications engineered for predictable latency and clarity at scale.'
    ),
    (
      'style',
      'Editorial Engineering Voice',
      'Write in a direct, understated, high-craft technical voice. Lead with concrete architectural mechanisms, system invariants, and real trade-offs rather than buzzwords or promotional superlatives.'
    ),
    (
      'style',
      'Factual & Precision Guardrail',
      'Never fabricate employers, credentials, benchmarks, or metrics that are not present in the source draft or saved memories. Keep sentences concise, scannable, and technically accurate.'
    )
) AS v(category, title, memory_text)
WHERE NOT EXISTS (
  SELECT 1 FROM public.cms_ai_memory m WHERE m.title = v.title
);

NOTIFY pgrst, 'reload schema';
