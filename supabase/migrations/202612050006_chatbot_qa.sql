-- ============================================================================
-- Chanukya Portfolio CMS — Zero-API-Key Q&A Chatbot Knowledge Base & Queue
-- ============================================================================
-- 1. `public.chatbot_kb`: Trained Q&A pairs, keywords, optional CTA, hit counter
-- 2. `public.chatbot_unanswered`: Visitor questions needing training (admin-only)
-- 3. `public.increment_chatbot_hit(p_id uuid)` & `public.log_unanswered_question(p_question text)`
-- Safe to run repeatedly (idempotent).

CREATE TABLE IF NOT EXISTS public.chatbot_kb (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL DEFAULT 'general',
  question text NOT NULL,
  keywords text[] NOT NULL DEFAULT '{}',
  answer text NOT NULL,
  action_label text,
  action_url text,
  hit_count integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chatbot_kb_question_nonempty CHECK (length(trim(question)) > 0),
  CONSTRAINT chatbot_kb_answer_nonempty CHECK (length(trim(answer)) > 0)
);

CREATE TABLE IF NOT EXISTS public.chatbot_unanswered (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  question text NOT NULL,
  normalized_question text UNIQUE NOT NULL,
  ask_count integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'trained', 'ignored')),
  last_asked_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chatbot_unanswered_question_nonempty CHECK (length(trim(question)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_chatbot_kb_active_hits
  ON public.chatbot_kb (is_active, hit_count DESC, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_chatbot_unanswered_queue
  ON public.chatbot_unanswered (status, ask_count DESC, last_asked_at DESC);

CREATE OR REPLACE FUNCTION public.touch_chatbot_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_chatbot_kb_updated_at ON public.chatbot_kb;
CREATE TRIGGER trg_chatbot_kb_updated_at
  BEFORE UPDATE ON public.chatbot_kb
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_chatbot_updated_at();

DROP TRIGGER IF EXISTS trg_chatbot_unanswered_updated_at ON public.chatbot_unanswered;
CREATE TRIGGER trg_chatbot_unanswered_updated_at
  BEFORE UPDATE ON public.chatbot_unanswered
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_chatbot_updated_at();

-- Row-Level Security
ALTER TABLE public.chatbot_kb ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chatbot_unanswered ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read active chatbot_kb" ON public.chatbot_kb;
CREATE POLICY "Public read active chatbot_kb"
  ON public.chatbot_kb
  FOR SELECT
  TO anon, authenticated
  USING (is_active = true OR auth.role() = 'authenticated');

DROP POLICY IF EXISTS "Authenticated manage chatbot_kb" ON public.chatbot_kb;
CREATE POLICY "Authenticated manage chatbot_kb"
  ON public.chatbot_kb
  FOR ALL
  TO authenticated
  USING (auth.role() = 'authenticated')
  WITH CHECK (auth.role() = 'authenticated');

GRANT SELECT ON public.chatbot_kb TO anon, authenticated;
GRANT ALL ON public.chatbot_kb TO authenticated;

DROP POLICY IF EXISTS "Authenticated manage chatbot_unanswered" ON public.chatbot_unanswered;
CREATE POLICY "Authenticated manage chatbot_unanswered"
  ON public.chatbot_unanswered
  FOR ALL
  TO authenticated
  USING (auth.role() = 'authenticated')
  WITH CHECK (auth.role() = 'authenticated');

REVOKE ALL ON TABLE public.chatbot_unanswered FROM PUBLIC, anon;
GRANT ALL ON TABLE public.chatbot_unanswered TO authenticated;

-- Public-safe RPC: Increment hit counter on matched KB entry
DROP FUNCTION IF EXISTS public.increment_chatbot_hit(uuid);
CREATE OR REPLACE FUNCTION public.increment_chatbot_hit(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_id IS NULL THEN
    RETURN;
  END IF;

  UPDATE public.chatbot_kb
  SET hit_count = hit_count + 1
  WHERE id = p_id
    AND is_active = true;
END;
$$;

REVOKE ALL ON FUNCTION public.increment_chatbot_hit(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.increment_chatbot_hit(uuid) TO anon, authenticated;

-- Public-safe RPC: Log or increment an unanswered visitor question
DROP FUNCTION IF EXISTS public.log_unanswered_question(text);
CREATE OR REPLACE FUNCTION public.log_unanswered_question(p_question text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_raw text;
  v_norm text;
BEGIN
  v_raw := left(trim(coalesce(p_question, '')), 500);
  IF length(v_raw) < 3 THEN
    RETURN;
  END IF;

  v_norm := trim(
    regexp_replace(
      regexp_replace(lower(v_raw), '[^a-z0-9\s]+', ' ', 'g'),
      '\s+',
      ' ',
      'g'
    )
  );
  IF length(v_norm) = 0 THEN
    v_norm := lower(v_raw);
  END IF;

  INSERT INTO public.chatbot_unanswered (
    question,
    normalized_question,
    ask_count,
    status,
    last_asked_at
  )
  VALUES (
    v_raw,
    v_norm,
    1,
    'pending',
    now()
  )
  ON CONFLICT (normalized_question) DO UPDATE
  SET
    ask_count = public.chatbot_unanswered.ask_count + 1,
    last_asked_at = now(),
    question = EXCLUDED.question;
END;
$$;

REVOKE ALL ON FUNCTION public.log_unanswered_question(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.log_unanswered_question(text) TO anon, authenticated;

-- Starter Q&A seed rows (idempotent)
INSERT INTO public.chatbot_kb (
  category,
  question,
  keywords,
  answer,
  action_label,
  action_url,
  is_active
)
SELECT
  v.category,
  v.question,
  v.keywords,
  v.answer,
  v.action_label,
  v.action_url,
  true
FROM (
  VALUES
    (
      'about',
      'Who is Chanukya Chintada?',
      ARRAY['chanukya', 'who', 'bio', 'background', 'profile', 'about', 'engineer'],
      'Chanukya Chintada is a Staff Systems & Full-Stack Engineer focused on fault-tolerant distributed backends, security engineering, deterministic data pipelines, and clean web applications.',
      'Read Engineering Philosophy',
      '/#about'
    ),
    (
      'skills',
      'What tech stack and skills does Chanukya specialize in?',
      ARRAY['skills', 'stack', 'tech', 'technologies', 'languages', 'cybersecurity', 'backend', 'typescript', 'go', 'rust', 'postgres', 'linux'],
      'Core focus areas include distributed systems, security architecture, TypeScript/React, Go/Rust backends, PostgreSQL, Linux/network diagnostics, and deterministic edge runtimes.',
      'View Capability Matrix',
      '/#skills'
    ),
    (
      'projects',
      'Where can I explore featured systems and projects?',
      ARRAY['projects', 'builds', 'work', 'architecture', 'systems', 'portfolio', 'github', 'demos'],
      'You can browse production architectures, security tooling, and full-stack platforms—complete with architecture notes and tech stacks—on the Projects page.',
      'Explore Projects',
      '/projects'
    ),
    (
      'blog',
      'Does Chanukya write technical articles or engineering notes?',
      ARRAY['blog', 'articles', 'writing', 'posts', 'notes', 'research', 'essays'],
      'Yes—Chanukya publishes deep dives on cybersecurity, defensive engineering, and systems architecture in the Blog & Technical Notes section.',
      'Open Blog & Notes',
      '/blog'
    ),
    (
      'cv',
      'How can I review Chanukya''s CV and work experience?',
      ARRAY['cv', 'resume', 'experience', 'career', 'roles', 'history', 'pdf'],
      'You can inspect the Experience timeline on the home page or read the privacy-scrubbed web edition of the Curriculum Vitae directly on /cv.',
      'Open Curriculum Vitae',
      '/cv'
    ),
    (
      'contact',
      'How can I contact Chanukya for roles or engineering reviews?',
      ARRAY['contact', 'email', 'hire', 'message', 'reach', 'inquiry', 'availability', 'collaborate', 'consulting'],
      'You can send an encrypted direct inquiry from the Contact section or use the rich Compose Mail composer to include formatted notes and attachments.',
      'Go to Contact Form',
      '/#contact'
    )
) AS v(category, question, keywords, answer, action_label, action_url)
WHERE NOT EXISTS (
  SELECT 1 FROM public.chatbot_kb kb WHERE kb.question = v.question
);

NOTIFY pgrst, 'reload schema';
