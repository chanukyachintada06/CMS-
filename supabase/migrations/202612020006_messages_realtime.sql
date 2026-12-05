-- ============================================================================
-- Chanukya Portfolio CMS — Enable Supabase Realtime on public.messages
-- ============================================================================
-- Ensures authenticated CMS Inbox sessions receive live INSERT, UPDATE, and
-- DELETE events for incoming inquiries and read/archive updates. Safe to run
-- repeatedly.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'messages'
  ) THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.messages';
  END IF;
END $$;
