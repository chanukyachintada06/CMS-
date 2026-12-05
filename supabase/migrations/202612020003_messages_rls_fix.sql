-- ============================================================================
-- Chanukya Portfolio CMS — Ensure public.messages Schema, Grants & RLS
-- ============================================================================
-- Fixes direct insert fallback when the submit-message Edge Function is not
-- deployed yet (e.g. missing Data API GRANTs or missing columns on an older
-- `messages` table). Safe to run repeatedly in Supabase SQL Editor.

ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS channel text;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS sender_name text;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS sender_email text;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS cc text;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS bcc text;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS subject text;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS body_html text;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS body_text text;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS attachment_paths text[] DEFAULT '{}';
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS is_read boolean NOT NULL DEFAULT false;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false;
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

-- Ensure Data API roles have explicit table privileges
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT INSERT ON TABLE public.messages TO anon, authenticated;
GRANT SELECT, UPDATE, DELETE ON TABLE public.messages TO authenticated;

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
