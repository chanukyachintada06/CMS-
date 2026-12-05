-- ============================================================================
-- Chanukya Portfolio CMS — Admin Security & Activity Audit Logs
-- ============================================================================
-- Stores authenticated CMS admin actions (sign-in, password changes, content
-- updates, visibility toggles, and deletions). Safe to run repeatedly.

CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_email text NOT NULL,
  action text NOT NULL,
  target_table text,
  details text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT ON TABLE public.admin_audit_logs TO authenticated;

ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated read admin_audit_logs" ON public.admin_audit_logs;
CREATE POLICY "Authenticated read admin_audit_logs"
  ON public.admin_audit_logs
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Authenticated insert admin_audit_logs" ON public.admin_audit_logs;
CREATE POLICY "Authenticated insert admin_audit_logs"
  ON public.admin_audit_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    length(trim(admin_email)) > 0
    AND length(trim(action)) > 0
  );
