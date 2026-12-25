-- ============================================================================
-- Chanukya Portfolio CMS — Double Opt-In Newsletter Subscribers (Phase 3)
-- ============================================================================
-- Stores blog newsletter subscribers for the Resend double opt-in flow.
-- Strict RLS: NO public SELECT/INSERT/UPDATE/DELETE; public actions execute
-- strictly through Supabase Edge Functions (`subscribe`, `confirm-subscription`,
-- `unsubscribe`) using the server-side service role key.
-- Safe to run repeatedly (idempotent).

CREATE TABLE IF NOT EXISTS public.subscribers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'unsubscribed')),
  confirm_token text UNIQUE,
  unsubscribe_token text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz,
  unsubscribed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT subscribers_email_format CHECK (email ~* '^[^\s@]+@[^\s@]+\.[^\s@]+$')
);

CREATE INDEX IF NOT EXISTS idx_subscribers_status ON public.subscribers (status);

CREATE OR REPLACE FUNCTION public.touch_subscribers_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_subscribers_updated_at ON public.subscribers;
CREATE TRIGGER trg_subscribers_updated_at
  BEFORE UPDATE ON public.subscribers
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_subscribers_updated_at();

ALTER TABLE public.subscribers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated admin manage subscribers" ON public.subscribers;
CREATE POLICY "Authenticated admin manage subscribers"
  ON public.subscribers
  FOR ALL
  TO authenticated
  USING (auth.role() = 'authenticated')
  WITH CHECK (auth.role() = 'authenticated');

REVOKE ALL ON TABLE public.subscribers FROM PUBLIC, anon;
GRANT ALL ON TABLE public.subscribers TO authenticated;

NOTIFY pgrst, 'reload schema';
