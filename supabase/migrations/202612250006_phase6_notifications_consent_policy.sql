-- ============================================================================
-- Chanukya Portfolio CMS — Phase 6: Notifications, Consent Tracking & Policy
-- ============================================================================
-- 1. Creates `public.notifications` for in-app CMS alerts (mail, form, giscus,
--    subscriber) with strict authenticated-only RLS + Realtime enabled.
-- 2. Adds a trigger on `public.messages` to automatically ingest `mail` and
--    `form` notifications without duplicating inserts across Edge/fallback paths.
-- 3. Extends `public.subscribers` with `name` and explicit consent timestamps
--    for the gated double opt-in subscribe flow.
-- 4. Seeds `email-notifications-policy` into `public.legal_documents`.
-- Safe to run repeatedly (idempotent).

-- ----------------------------------------------------------------------------
-- 1. In-App CMS Notifications table
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type text NOT NULL CHECK (type IN ('mail', 'form', 'giscus', 'subscriber')),
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  link_path text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_unread_created
  ON public.notifications (is_read, created_at DESC);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated admin manage notifications" ON public.notifications;
CREATE POLICY "Authenticated admin manage notifications"
  ON public.notifications
  FOR ALL
  TO authenticated
  USING (auth.role() = 'authenticated')
  WITH CHECK (auth.role() = 'authenticated');

REVOKE ALL ON TABLE public.notifications FROM PUBLIC, anon;
GRANT ALL ON TABLE public.notifications TO authenticated;

-- Enable Supabase Realtime for live CMS notification drawer updates
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'notifications'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
    END IF;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Auto-create CMS notification on new message / contact form submission
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_on_new_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_type text;
  v_title text;
  v_sender text;
BEGIN
  v_type := CASE WHEN NEW.channel = 'contact_form' THEN 'form' ELSE 'mail' END;
  v_sender := COALESCE(NULLIF(trim(COALESCE(NEW.sender_name, '')), ''), NEW.sender_email, 'Visitor');
  v_title := CASE
    WHEN v_type = 'form' THEN format('New contact form message from %s', v_sender)
    ELSE format('New mail from %s', v_sender)
  END;

  INSERT INTO public.notifications (type, title, body, link_path, metadata)
  VALUES (
    v_type,
    v_title,
    left(COALESCE(NULLIF(trim(COALESCE(NEW.subject, '')), ''), 'No subject'), 200),
    'inbox',
    jsonb_build_object(
      'message_id', NEW.id,
      'channel', NEW.channel,
      'sender_email', NEW.sender_email
    )
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_messages_create_notification ON public.messages;
CREATE TRIGGER trg_messages_create_notification
  AFTER INSERT ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_on_new_message();

-- ----------------------------------------------------------------------------
-- 3. Extend `public.subscribers` with Name & Consent Audit Columns
-- ----------------------------------------------------------------------------
ALTER TABLE public.subscribers
  ADD COLUMN IF NOT EXISTS name text,
  ADD COLUMN IF NOT EXISTS accepted_privacy_at timestamptz,
  ADD COLUMN IF NOT EXISTS accepted_terms_at timestamptz,
  ADD COLUMN IF NOT EXISTS accepted_email_policy_at timestamptz,
  ADD COLUMN IF NOT EXISTS consent_version text NOT NULL DEFAULT 'v1.0';

-- ----------------------------------------------------------------------------
-- 4. Seed Email Notifications Policy into `public.legal_documents`
-- ----------------------------------------------------------------------------
INSERT INTO public.legal_documents (slug, title, subtitle, content, is_published)
VALUES (
  'email-notifications-policy',
  'Email Notifications Policy',
  'Double opt-in consent, Resend email delivery, one-click unsubscribe, and subscriber data retention.',
  E'## Subscription Consent & Double Opt-In\nYou will only receive blog alert emails if you explicitly provide your name and email address, accept all required policies, complete human verification, and click the confirmation link sent to your inbox.\n\n## What Emails We Send\n- One-time subscription confirmation email to verify you own the inbox\n- Occasional article alerts when a new published blog post has subscriber notifications enabled\n- No third-party promotions, affiliate blasts, or automated marketing drips\n\n## Delivery Infrastructure\nEmail delivery is processed securely through **Resend** using authenticated sending domains (SPF, DKIM, and DMARC). Your email address is never sold, rented, or shared with advertisers.\n\n## One-Click Unsubscribe\nEvery confirmation and article alert email includes a signed one-click **Unsubscribe** link (`List-Unsubscribe` header supported). Unsubscribing immediately marks your record inactive and halts all future alerts.\n\n## Data Retention & Deletion\nSubscriber records retain your name, email address, subscription status, and timestamped policy consent strictly for compliance and delivery verification. You may request permanent deletion anytime via the Compose Mail tool on this portfolio.',
  true
)
ON CONFLICT (slug) DO NOTHING;

NOTIFY pgrst, 'reload schema';
