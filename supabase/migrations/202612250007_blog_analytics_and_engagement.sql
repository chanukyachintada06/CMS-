-- ============================================================================
-- Chanukya Portfolio CMS — Phase 4: Blog Analytics, Likes & Page Visits
-- ============================================================================
-- Privacy-preserving engagement tracking using SHA-256 hashed anonymous
-- client IDs (zero IP addresses, emails, or PII stored).
-- Safe to run repeatedly (idempotent).

-- ----------------------------------------------------------------------------
-- 1. Aggregate per-post counters (public read for live posts)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.blog_post_stats (
  post_id uuid PRIMARY KEY REFERENCES public.blog_posts(id) ON DELETE CASCADE,
  views_count bigint NOT NULL DEFAULT 0 CHECK (views_count >= 0),
  likes_count bigint NOT NULL DEFAULT 0 CHECK (likes_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 2. Deduplicated per-visitor post engagements (admin read-only)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.blog_post_engagements (
  post_id uuid NOT NULL REFERENCES public.blog_posts(id) ON DELETE CASCADE,
  visitor_hash text NOT NULL,
  action text NOT NULL CHECK (action IN ('view', 'like')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, visitor_hash, action),
  CONSTRAINT blog_post_engagements_hash_format CHECK (visitor_hash ~ '^[a-fA-F0-9_-]{16,128}$')
);

CREATE INDEX IF NOT EXISTS idx_blog_post_engagements_post_action
  ON public.blog_post_engagements (post_id, action);

-- ----------------------------------------------------------------------------
-- 3. Privacy-safe daily unique /blog page visits (admin read-only)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.blog_page_visits (
  visit_date date NOT NULL DEFAULT current_date,
  visitor_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (visit_date, visitor_hash),
  CONSTRAINT blog_page_visits_hash_format CHECK (visitor_hash ~ '^[a-fA-F0-9_-]{16,128}$')
);

CREATE INDEX IF NOT EXISTS idx_blog_page_visits_date
  ON public.blog_page_visits (visit_date DESC);

-- ----------------------------------------------------------------------------
-- 4. Row-Level Security & Least-Privilege Grants
-- ----------------------------------------------------------------------------
ALTER TABLE public.blog_post_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blog_post_engagements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blog_page_visits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read live blog_post_stats" ON public.blog_post_stats;
CREATE POLICY "Public read live blog_post_stats"
  ON public.blog_post_stats
  FOR SELECT
  TO anon, authenticated
  USING (
    auth.role() = 'authenticated'
    OR EXISTS (
      SELECT 1
      FROM public.blog_posts bp
      WHERE bp.id = blog_post_stats.post_id
        AND bp.is_hidden = false
        AND (
          bp.status = 'published'
          OR bp.is_published = true
          OR (bp.status = 'scheduled' AND bp.scheduled_for IS NOT NULL AND bp.scheduled_for <= now())
        )
    )
  );

DROP POLICY IF EXISTS "Authenticated admin read blog_post_engagements" ON public.blog_post_engagements;
CREATE POLICY "Authenticated admin read blog_post_engagements"
  ON public.blog_post_engagements
  FOR SELECT
  TO authenticated
  USING (auth.role() = 'authenticated');

DROP POLICY IF EXISTS "Authenticated admin read blog_page_visits" ON public.blog_page_visits;
CREATE POLICY "Authenticated admin read blog_page_visits"
  ON public.blog_page_visits
  FOR SELECT
  TO authenticated
  USING (auth.role() = 'authenticated');

REVOKE ALL ON TABLE public.blog_post_stats FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.blog_post_stats TO anon, authenticated;

REVOKE ALL ON TABLE public.blog_post_engagements FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.blog_post_engagements TO authenticated;

REVOKE ALL ON TABLE public.blog_page_visits FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.blog_page_visits TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. Atomic SECURITY DEFINER RPCs
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.increment_blog_view(
  p_post_id uuid,
  p_visitor_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hash text := trim(COALESCE(p_visitor_hash, ''));
  v_is_live boolean := false;
  v_inserted integer := 0;
  v_views bigint := 0;
BEGIN
  IF p_post_id IS NULL THEN
    RAISE EXCEPTION 'post_id is required';
  END IF;
  IF v_hash !~ '^[a-fA-F0-9_-]{16,128}$' THEN
    RAISE EXCEPTION 'Invalid visitor_hash format';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.blog_posts bp
    WHERE bp.id = p_post_id
      AND (
        auth.role() = 'authenticated'
        OR (
          bp.is_hidden = false
          AND (
            bp.status = 'published'
            OR bp.is_published = true
            OR (bp.status = 'scheduled' AND bp.scheduled_for IS NOT NULL AND bp.scheduled_for <= now())
          )
        )
      )
  ) INTO v_is_live;

  IF NOT v_is_live THEN
    RETURN jsonb_build_object('views_count', 0, 'incremented', false);
  END IF;

  INSERT INTO public.blog_post_stats (post_id, views_count, likes_count, updated_at)
  VALUES (p_post_id, 0, 0, now())
  ON CONFLICT (post_id) DO NOTHING;

  INSERT INTO public.blog_post_engagements (post_id, visitor_hash, action)
  VALUES (p_post_id, v_hash, 'view')
  ON CONFLICT (post_id, visitor_hash, action) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  IF v_inserted > 0 THEN
    UPDATE public.blog_post_stats
    SET views_count = views_count + 1,
        updated_at = now()
    WHERE post_id = p_post_id
    RETURNING views_count INTO v_views;
  ELSE
    SELECT views_count INTO v_views
    FROM public.blog_post_stats
    WHERE post_id = p_post_id;
  END IF;

  RETURN jsonb_build_object(
    'views_count', COALESCE(v_views, 0),
    'incremented', (v_inserted > 0)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.toggle_blog_like(
  p_post_id uuid,
  p_visitor_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hash text := trim(COALESCE(p_visitor_hash, ''));
  v_is_live boolean := false;
  v_deleted integer := 0;
  v_inserted integer := 0;
  v_likes bigint := 0;
  v_liked boolean := false;
BEGIN
  IF p_post_id IS NULL THEN
    RAISE EXCEPTION 'post_id is required';
  END IF;
  IF v_hash !~ '^[a-fA-F0-9_-]{16,128}$' THEN
    RAISE EXCEPTION 'Invalid visitor_hash format';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.blog_posts bp
    WHERE bp.id = p_post_id
      AND (
        auth.role() = 'authenticated'
        OR (
          bp.is_hidden = false
          AND (
            bp.status = 'published'
            OR bp.is_published = true
            OR (bp.status = 'scheduled' AND bp.scheduled_for IS NOT NULL AND bp.scheduled_for <= now())
          )
        )
      )
  ) INTO v_is_live;

  IF NOT v_is_live THEN
    RAISE EXCEPTION 'Post not available for likes';
  END IF;

  INSERT INTO public.blog_post_stats (post_id, views_count, likes_count, updated_at)
  VALUES (p_post_id, 0, 0, now())
  ON CONFLICT (post_id) DO NOTHING;

  DELETE FROM public.blog_post_engagements
  WHERE post_id = p_post_id
    AND visitor_hash = v_hash
    AND action = 'like';

  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  IF v_deleted > 0 THEN
    UPDATE public.blog_post_stats
    SET likes_count = GREATEST(likes_count - 1, 0),
        updated_at = now()
    WHERE post_id = p_post_id
    RETURNING likes_count INTO v_likes;
    v_liked := false;
  ELSE
    INSERT INTO public.blog_post_engagements (post_id, visitor_hash, action)
    VALUES (p_post_id, v_hash, 'like')
    ON CONFLICT (post_id, visitor_hash, action) DO NOTHING;

    GET DIAGNOSTICS v_inserted = ROW_COUNT;

    IF v_inserted > 0 THEN
      UPDATE public.blog_post_stats
      SET likes_count = likes_count + 1,
          updated_at = now()
      WHERE post_id = p_post_id
      RETURNING likes_count INTO v_likes;
      v_liked := true;
    ELSE
      SELECT likes_count INTO v_likes
      FROM public.blog_post_stats
      WHERE post_id = p_post_id;
      v_liked := true;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'likes_count', COALESCE(v_likes, 0),
    'liked', v_liked
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.record_blog_visit(
  p_visitor_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hash text := trim(COALESCE(p_visitor_hash, ''));
  v_inserted integer := 0;
BEGIN
  IF v_hash !~ '^[a-fA-F0-9_-]{16,128}$' THEN
    RAISE EXCEPTION 'Invalid visitor_hash format';
  END IF;

  INSERT INTO public.blog_page_visits (visit_date, visitor_hash)
  VALUES (current_date, v_hash)
  ON CONFLICT (visit_date, visitor_hash) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  RETURN jsonb_build_object('recorded', (v_inserted > 0));
END;
$$;

CREATE OR REPLACE FUNCTION public.get_blog_visitor_state(
  p_post_id uuid,
  p_visitor_hash text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hash text := trim(COALESCE(p_visitor_hash, ''));
  v_is_live boolean := false;
  v_views bigint := 0;
  v_likes bigint := 0;
  v_liked boolean := false;
BEGIN
  IF p_post_id IS NULL THEN
    RETURN jsonb_build_object('views_count', 0, 'likes_count', 0, 'liked', false);
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.blog_posts bp
    WHERE bp.id = p_post_id
      AND (
        auth.role() = 'authenticated'
        OR (
          bp.is_hidden = false
          AND (
            bp.status = 'published'
            OR bp.is_published = true
            OR (bp.status = 'scheduled' AND bp.scheduled_for IS NOT NULL AND bp.scheduled_for <= now())
          )
        )
      )
  ) INTO v_is_live;

  IF NOT v_is_live THEN
    RETURN jsonb_build_object('views_count', 0, 'likes_count', 0, 'liked', false);
  END IF;

  SELECT s.views_count, s.likes_count
  INTO v_views, v_likes
  FROM public.blog_post_stats s
  WHERE s.post_id = p_post_id;

  IF v_hash ~ '^[a-fA-F0-9_-]{16,128}$' THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.blog_post_engagements e
      WHERE e.post_id = p_post_id
        AND e.visitor_hash = v_hash
        AND e.action = 'like'
    ) INTO v_liked;
  END IF;

  RETURN jsonb_build_object(
    'views_count', COALESCE(v_views, 0),
    'likes_count', COALESCE(v_likes, 0),
    'liked', COALESCE(v_liked, false)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.increment_blog_view(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.toggle_blog_like(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_blog_visit(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_blog_visitor_state(uuid, text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.increment_blog_view(uuid, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.toggle_blog_like(uuid, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_blog_visit(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_blog_visitor_state(uuid, text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
