-- ============================================================================
-- Chanukya Portfolio CMS — Sync `chatbot_unanswered.updated_at` & Trigger
-- ============================================================================
-- Ensures `public.chatbot_unanswered` has `updated_at`, backfills existing rows,
-- attaches a BEFORE UPDATE trigger to keep `updated_at` fresh, and reloads
-- the PostgREST schema cache. Safe to run repeatedly (idempotent).

ALTER TABLE public.chatbot_unanswered
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

UPDATE public.chatbot_unanswered
SET updated_at = COALESCE(updated_at, last_asked_at, created_at, now())
WHERE updated_at IS NULL;

CREATE OR REPLACE FUNCTION public.touch_chatbot_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_chatbot_unanswered_updated_at ON public.chatbot_unanswered;
CREATE TRIGGER trg_chatbot_unanswered_updated_at
  BEFORE UPDATE ON public.chatbot_unanswered
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_chatbot_updated_at();

NOTIFY pgrst, 'reload schema';
