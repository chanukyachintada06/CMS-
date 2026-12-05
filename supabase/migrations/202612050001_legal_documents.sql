-- ============================================================================
-- Chanukya Portfolio CMS — Legal & Policy Documents Table
-- ============================================================================
-- Stores CMS-managed legal & policy documents (`privacy-policy`,
-- `terms-and-conditions`, `information-sharing`, plus custom policy slugs).
-- Safe to run repeatedly (idempotent).

CREATE TABLE IF NOT EXISTS public.legal_documents (
  slug text PRIMARY KEY,
  title text NOT NULL,
  subtitle text,
  content text NOT NULL DEFAULT '',
  is_published boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.legal_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read published legal_documents" ON public.legal_documents;
CREATE POLICY "Public read published legal_documents"
  ON public.legal_documents
  FOR SELECT
  TO anon, authenticated
  USING (is_published = true);

DROP POLICY IF EXISTS "Authenticated full access legal_documents" ON public.legal_documents;
CREATE POLICY "Authenticated full access legal_documents"
  ON public.legal_documents
  FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

GRANT SELECT ON public.legal_documents TO anon, authenticated;
GRANT ALL ON public.legal_documents TO authenticated;

INSERT INTO public.legal_documents (slug, title, subtitle, content, is_published)
VALUES
  (
    'privacy-policy',
    'Data Privacy Policy',
    'How visitor inquiries, attachments, and telemetry are handled on Chanukya Chintada''s portfolio.',
    E'## Overview\nThis portfolio collects only the information you intentionally submit through the Compose Mail modal or the Direct Engineering Inquiry form.\n\n## Information Collected\n- Sender name (when provided) and email address\n- Message subject, body text, optional Cc/Bcc recipients, and uploaded inquiry attachments\n- Anti-abuse verification tokens processed via Cloudflare Turnstile\n\n## How Your Data Is Used\nSubmitted messages and attachments are stored privately inside Supabase solely so Chanukya Chintada can review and respond to your inquiry. Your email address and message contents are never sold, rented, or shared for marketing purposes.\n\n## Retention & Deletion Requests\nYou may request correction or deletion of any inquiry you previously submitted by reaching out through the Compose Mail channel on this site.',
    true
  ),
  (
    'terms-and-conditions',
    'Terms and Conditions',
    'Conditions governing use of this public engineering showcase, content, and communication tools.',
    E'## Acceptable Use\nBy accessing this website or sending an inquiry, you agree to use the interactive messaging tools strictly for legitimate professional, academic, research, or engineering inquiries.\n\n## Prohibited Conduct\n- Automated scraping, credential stuffing, or denial-of-service attempts\n- Submitting malicious files, phishing links, unsolicited bulk spam, or abusive content\n- Redistributing watermarked or view-only portfolio assets without explicit permission\n\n## Intellectual Property\nUnless explicitly linked under an open-source repository license, architectural write-ups, case studies, visual media, and CV editions remain the intellectual property of Chanukya Chintada.\n\n## Availability\nContent and media on this portfolio are provided on an "as-is" basis and may be updated or removed at any time without prior notice.',
    true
  ),
  (
    'information-sharing',
    'Information Sharing Policy',
    'Third-party infrastructure processors and strict non-disclosure standards for inquiry data.',
    E'## Strict Non-Disclosure\nPersonal details and private attachments sent through this portfolio are never sold to third parties, data brokers, or advertising networks.\n\n## Infrastructure Service Providers\nTo operate reliably and prevent automated abuse, this site relies on strictly scoped infrastructure providers:\n- **Supabase**: Encrypted database persistence and private bucket storage for inquiry messages and attachments.\n- **Cloudflare Turnstile**: Privacy-preserving human verification prior to form submission.\n\n## Legal Compliance\nInformation may be disclosed only if strictly required to comply with applicable law, valid legal process, or to protect against active security abuse targeting this site.',
    true
  )
ON CONFLICT (slug) DO NOTHING;

NOTIFY pgrst, 'reload schema';
