import { createClient } from '@supabase/supabase-js';
import type {
  BlogPost,
  ExperienceItem,
  LegalDocument,
  Project,
  SiteSection,
  Skill,
  SubmitMessagePayload,
} from '@/types/portfolio';

export * from '@/types/portfolio';

export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').trim();

export const SUPABASE_ANON_KEY = (
  import.meta.env.VITE_SUPABASE_ANON_KEY || ''
).trim();

export const SUPABASE_PROJECT_ID = (() => {
  if (!SUPABASE_URL) return '';
  try {
    return new URL(SUPABASE_URL).hostname.split('.')[0] || '';
  } catch {
    return '';
  }
})();

export const TURNSTILE_SITE_KEY = (
  import.meta.env.VITE_TURNSTILE_SITE_KEY || ''
).trim();

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

if (!isSupabaseConfigured && typeof console !== 'undefined') {
  console.error(
    '[Supabase] Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY environment variables.'
  );
}

export function getErrorMessage(err: unknown, fallback = 'Operation failed.'): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim()) {
      const details =
        'details' in err && typeof (err as { details?: unknown }).details === 'string'
          ? (err as { details: string }).details.trim()
          : '';
      return details ? `${msg} (${details})` : msg;
    }
  }
  return fallback;
}

export const PORTFOLIO_URL = (import.meta.env.VITE_PORTFOLIO_URL || '').trim();

export const STORAGE_BUCKETS = {
  MAIL_ATTACHMENTS: 'mail-attachments',
  PORTFOLIO_ASSETS: 'portfolio-assets',
} as const;

export async function recordAdminAuditLog(params: {
  action: string;
  targetTable?: string | null;
  details?: string | null;
  adminEmail?: string | null;
}): Promise<void> {
  try {
    let email = params.adminEmail?.trim() || '';
    if (!email) {
      const { data } = await supabase.auth.getUser();
      email = data.user?.email?.trim() || '';
    }
    if (!email) return;

    const userAgent =
      typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 300) : null;

    await supabase.from('admin_audit_logs').insert({
      admin_email: email,
      action: params.action,
      target_table: params.targetTable || null,
      details: params.details || null,
      user_agent: userAgent,
    });
  } catch {
    // Non-blocking audit telemetry
  }
}

export function getMediaKindFromUrl(url?: string | null): 'video' | 'audio' | 'image' {
  if (!url) return 'image';
  const clean = url.trim().split('#')[0].split('?')[0].toLowerCase();
  if (clean.endsWith('.mp4')) return 'video';
  if (clean.endsWith('.mp3')) return 'audio';
  return 'image';
}

export async function uploadPublicPortfolioAsset(
  file: File,
  folder: 'projects' | 'achievements' | 'cv' | 'profile' | 'blog'
): Promise<string> {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const uniqueId =
    folder === 'profile'
      ? String(Date.now())
      : typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : String(Date.now());
  const path = `${folder}/${uniqueId}-${safeName}`;

  const { error } = await supabase.storage
    .from(STORAGE_BUCKETS.PORTFOLIO_ASSETS)
    .upload(path, file, {
      upsert: false,
      contentType: file.type || undefined,
    });

  if (error) {
    throw error;
  }

  const { data } = supabase.storage
    .from(STORAGE_BUCKETS.PORTFOLIO_ASSETS)
    .getPublicUrl(path);

  return data.publicUrl;
}

export const CMS_AUTH_STORAGE_KEY = 'chanukya-cms-auth-session';
export const CMS_TAB_CLOSED_KEY = 'chanukya-cms-tab-closed';

// Purge legacy persistent localStorage Supabase tokens so Chrome profile sync
// cannot carry an older CMS session across devices.
if (typeof window !== 'undefined') {
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith('sb-') && k.endsWith('-auth-token')) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // Ignore storage access errors in restricted browsing modes
  }
}

export const supabase = createClient(
  SUPABASE_URL || 'https://placeholder.supabase.co',
  SUPABASE_ANON_KEY || 'missing-anon-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storage: typeof window !== 'undefined' ? window.sessionStorage : undefined,
      storageKey: CMS_AUTH_STORAGE_KEY,
    },
  }
);

export const DEFAULT_SITE_SECTIONS: SiteSection[] = [
  {
    id: 'default-hero',
    section_key: 'hero',
    title: 'Chanukya Chintada',
    subtitle: 'Staff Systems & Full-Stack Engineer',
    description:
      'Architecting fault-tolerant distributed backends, deterministic data pipelines, and restrained web applications engineered for predictable latency and clarity at scale.',
    image_url: null,
    image_visible: true,
    badge_text: 'Available for Staff & Principal Systems Roles',
    badge_visible: true,
    is_visible: true,
    description_visible: true,
    display_order: 1,
  },
  {
    id: 'default-about',
    section_key: 'about',
    title: 'Engineering Philosophy',
    subtitle: 'Systems architecture, reliability, and maintainable product delivery',
    description:
      'Focused on building end-to-end systems where backend invariants, data modeling, and frontend ergonomics reinforce one another without unnecessary complexity.',
    badge_text: 'Architecture & Background',
    badge_visible: true,
    is_visible: true,
    description_visible: true,
    display_order: 2,
  },
  {
    id: 'default-projects',
    section_key: 'projects',
    title: 'Featured Projects',
    subtitle: 'Production systems & open-source architectures',
    description:
      'Selected production architectures, infrastructure tooling, and full-stack platforms.',
    badge_text: 'Production Systems',
    badge_visible: true,
    is_visible: true,
    description_visible: true,
    display_order: 3,
  },
  {
    id: 'default-skills',
    section_key: 'skills',
    title: 'Technical Capabilities',
    subtitle: 'Interactive capability matrix',
    description: 'Select any capability below to highlight matching production builds.',
    badge_text: 'Capability Matrix',
    badge_visible: true,
    is_visible: true,
    description_visible: true,
    display_order: 4,
  },
  {
    id: 'default-achievements',
    section_key: 'achievements',
    title: 'Achievements',
    subtitle: 'Recognition, honors, and measurable engineering milestones',
    description:
      'Selected technical awards, architecture milestones, and competitive engineering recognitions.',
    is_visible: true,
    description_visible: true,
    display_order: 5,
  },
  {
    id: 'default-publications',
    section_key: 'publications',
    title: 'Publications',
    subtitle: 'Papers, RFCs, and engineering monographs',
    description:
      'Published technical articles, distributed systems notes, and research write-ups.',
    is_visible: true,
    description_visible: true,
    display_order: 6,
  },
  {
    id: 'default-certifications',
    section_key: 'certifications',
    title: 'Certifications',
    subtitle: 'Verified credentials & industry standards',
    description: 'Cloud architecture, security, and systems engineering credentials.',
    is_visible: true,
    description_visible: true,
    display_order: 7,
  },
  {
    id: 'default-cv',
    section_key: 'cv',
    title: 'Curriculum Vitae',
    subtitle: 'Privacy-scrubbed web edition',
    description:
      "Review Chanukya Chintada's engineering career summary and print or export as PDF.",
    is_visible: true,
    description_visible: true,
    display_order: 8,
  },
  {
    id: 'default-contact',
    section_key: 'contact',
    title: 'Direct Engineering Inquiry',
    subtitle: 'Encrypted submission to private inbox',
    description:
      "Send a concise project brief, technical architecture question, or role inquiry directly to Chanukya's private inbox.",
    badge_text: 'Direct Channel',
    badge_visible: true,
    is_visible: true,
    description_visible: true,
    display_order: 9,
  },
  {
    id: 'default-in-site-mail',
    section_key: 'in_site_mail',
    title: 'In-Site Mail',
    subtitle: 'Compose Mail',
    description:
      'Floating dark-mode mail composer with rich formatting and private attachments.',
    is_visible: true,
    description_visible: true,
    display_order: 10,
  },
  {
    id: 'default-blog',
    section_key: 'blog',
    title: 'Writing & Technical Notes',
    subtitle: 'Deep dives into cybersecurity, defensive engineering, and systems architecture.',
    description: 'Articles, research notes, and engineering breakdowns.',
    badge_text: 'Blog & Notes',
    badge_visible: true,
    is_visible: true,
    description_visible: true,
    display_order: 11,
  },
];

export const DEFAULT_LEGAL_DOCUMENTS: LegalDocument[] = [
  {
    slug: 'privacy-policy',
    title: 'Data Privacy Policy',
    subtitle:
      "How visitor inquiries, attachments, and telemetry are handled on Chanukya Chintada's portfolio.",
    content:
      '## Overview\nThis portfolio collects only the information you intentionally submit through the Compose Mail modal or the Direct Engineering Inquiry form.\n\n## Information Collected\n- Sender name (when provided) and email address\n- Message subject, body text, optional Cc/Bcc recipients, and uploaded inquiry attachments\n- Anti-abuse verification tokens processed via Cloudflare Turnstile\n\n## How Your Data Is Used\nSubmitted messages and attachments are stored privately inside Supabase solely so Chanukya Chintada can review and respond to your inquiry. Your email address and message contents are never sold, rented, or shared for marketing purposes.\n\n## Retention & Deletion Requests\nYou may request correction or deletion of any inquiry you previously submitted by reaching out through the Compose Mail channel on this site.',
    is_published: true,
  },
  {
    slug: 'terms-and-conditions',
    title: 'Terms and Conditions',
    subtitle:
      'Conditions governing use of this public engineering showcase, content, and communication tools.',
    content:
      '## Acceptable Use\nBy accessing this website or sending an inquiry, you agree to use the interactive messaging tools strictly for legitimate professional, academic, research, or engineering inquiries.\n\n## Prohibited Conduct\n- Automated scraping, credential stuffing, or denial-of-service attempts\n- Submitting malicious files, phishing links, unsolicited bulk spam, or abusive content\n- Redistributing watermarked or view-only portfolio assets without explicit permission\n\n## Intellectual Property\nUnless explicitly linked under an open-source repository license, architectural write-ups, case studies, visual media, and CV editions remain the intellectual property of Chanukya Chintada.\n\n## Availability\nContent and media on this portfolio are provided on an "as-is" basis and may be updated or removed at any time without prior notice.',
    is_published: true,
  },
  {
    slug: 'information-sharing',
    title: 'Information Sharing Policy',
    subtitle:
      'Third-party infrastructure processors and strict non-disclosure standards for inquiry data.',
    content:
      '## Strict Non-Disclosure\nPersonal details and private attachments sent through this portfolio are never sold to third parties, data brokers, or advertising networks.\n\n## Infrastructure Service Providers\nTo operate reliably and prevent automated abuse, this site relies on strictly scoped infrastructure providers:\n- Supabase: Encrypted database persistence and private bucket storage for inquiry messages and attachments.\n- Cloudflare Turnstile: Privacy-preserving human verification prior to form submission.\n\n## Legal Compliance\nInformation may be disclosed only if strictly required to comply with applicable law, valid legal process, or to protect against active security abuse targeting this site.',
    is_published: true,
  },
  {
    slug: 'email-notifications-policy',
    title: 'Email Notifications Policy',
    subtitle:
      'Double opt-in consent, Resend email delivery, one-click unsubscribe, and subscriber data retention.',
    content:
      '## Subscription Consent & Double Opt-In\nYou will only receive blog alert emails if you explicitly provide your name and email address, accept all required policies, complete human verification, and click the confirmation link sent to your inbox.\n\n## What Emails We Send\n- One-time subscription confirmation email to verify you own the inbox\n- Occasional article alerts when a new published blog post has subscriber notifications enabled\n- No third-party promotions, affiliate blasts, or automated marketing drips\n\n## Delivery Infrastructure\nEmail delivery is processed securely through **Resend** using authenticated sending domains (SPF, DKIM, and DMARC). Your email address is never sold, rented, or shared with advertisers.\n\n## One-Click Unsubscribe\nEvery confirmation and article alert email includes a signed one-click **Unsubscribe** link (`List-Unsubscribe` header supported). Unsubscribing immediately marks your record inactive and halts all future alerts.\n\n## Data Retention & Deletion\nSubscriber records retain your name, email address, subscription status, and timestamped policy consent strictly for compliance and delivery verification. You may request permanent deletion anytime via the Compose Mail tool on this portfolio.',
    is_published: true,
  },
];

export function mapProjectRow(row: Record<string, unknown>): Project {
  const shortDesc = String(row.short_description ?? row.short_summary ?? row.summary ?? '');
  const fullDesc = (row.full_description ?? row.description ?? null) as string | null;
  const imgUrl = (row.image_url ?? row.thumbnail_url ?? null) as string | null;
  const visible =
    typeof row.is_visible === 'boolean'
      ? row.is_visible
      : typeof row.is_published === 'boolean'
        ? row.is_published
        : true;
  const order = Number(row.display_order ?? row.sort_order ?? 0);

  return {
    id: String(row.id),
    title: String(row.title ?? ''),
    slug: (row.slug as string | null) ?? null,
    summary: shortDesc,
    short_summary: shortDesc,
    short_description: shortDesc,
    description: fullDesc,
    full_description: fullDesc,
    architecture_notes: (row.architecture_notes as string | null) ?? null,
    category: String(row.category ?? 'Distributed Systems'),
    status: (row.status as string | null) ?? null,
    tech_stack: normalizeTechStack(row.tech_stack),
    thumbnail_url: imgUrl,
    image_url: imgUrl,
    gallery_urls: Array.isArray(row.gallery_urls)
      ? row.gallery_urls.map(String)
      : null,
    live_url: (row.live_url as string | null) ?? null,
    github_url: (row.github_url as string | null) ?? null,
    is_featured: Boolean(row.is_featured),
    is_published: visible,
    is_visible: visible,
    description_visible:
      typeof row.description_visible === 'boolean' ? row.description_visible : true,
    sort_order: order,
    display_order: order,
    created_at: (row.created_at as string | undefined) ?? undefined,
  };
}

export function mapSkillRow(row: Record<string, unknown>): Skill {
  const order = Number(row.display_order ?? row.sort_order ?? 0);
  return {
    id: String(row.id),
    name: String(row.name ?? ''),
    category: String(row.category ?? 'Core Engineering'),
    proficiency: (row.proficiency as string | null) ?? null,
    years_experience:
      typeof row.years_experience === 'number' ? row.years_experience : null,
    is_visible: typeof row.is_visible === 'boolean' ? row.is_visible : true,
    display_order: order,
    sort_order: order,
    created_at: (row.created_at as string | undefined) ?? undefined,
  };
}

export function formatExperiencePeriod(exp: {
  start_date?: string | null;
  end_date?: string | null;
  is_current?: boolean;
  period?: string | null;
}): string {
  const start = (exp.start_date || '').trim();
  const end = exp.is_current ? 'Present' : (exp.end_date || '').trim() || 'Present';
  if (start) {
    return `${start} – ${end}`;
  }
  return (exp.period || '').trim() || end;
}

export function mapExperienceRow(row: Record<string, unknown>): ExperienceItem {
  const org = String(row.company ?? row.organization ?? '');
  const order = Number(row.display_order ?? row.sort_order ?? 0);
  const startDate = String(row.start_date ?? '');
  const endDate = (row.end_date as string | null) ?? null;
  const isCurrent = Boolean(row.is_current);
  const rawPeriod = (row.period as string | null) ?? null;
  return {
    id: String(row.id),
    role: String(row.role ?? ''),
    company: org,
    organization: org,
    location: (row.location as string | null) ?? null,
    start_date: startDate,
    end_date: endDate,
    period:
      rawPeriod ||
      formatExperiencePeriod({
        start_date: startDate,
        end_date: endDate,
        is_current: isCurrent,
      }),
    is_current: isCurrent,
    summary: (row.summary as string | null) ?? null,
    highlights: Array.isArray(row.highlights) ? row.highlights.map(String) : null,
    is_visible: typeof row.is_visible === 'boolean' ? row.is_visible : true,
    description_visible:
      typeof row.description_visible === 'boolean' ? row.description_visible : true,
    display_order: order,
    sort_order: order,
    created_at: (row.created_at as string | undefined) ?? undefined,
  };
}

export function mapBlogPostRow(row: Record<string, unknown>): BlogPost {
  const tags = Array.isArray(row.tags)
    ? row.tags.map((t) => String(t).trim()).filter(Boolean)
    : [];
  const rawMinutes = Number(row.reading_time_minutes ?? 3);
  const isPublished = typeof row.is_published === 'boolean' ? row.is_published : false;
  const rawStatus = String(row.status ?? '').trim().toLowerCase();
  const status: BlogPost['status'] =
    rawStatus === 'published' || rawStatus === 'scheduled' || rawStatus === 'draft'
      ? rawStatus
      : isPublished
        ? 'published'
        : 'draft';

  return {
    id: String(row.id),
    slug: String(row.slug ?? ''),
    title: String(row.title ?? ''),
    subtitle: (row.subtitle as string | null) ?? null,
    excerpt: String(row.excerpt ?? ''),
    content: String(row.content ?? ''),
    cover_image_url: (row.cover_image_url as string | null) ?? null,
    tags,
    reading_time_minutes: Number.isFinite(rawMinutes) && rawMinutes > 0 ? Math.round(rawMinutes) : 3,
    allow_comments: typeof row.allow_comments === 'boolean' ? row.allow_comments : true,
    is_published: isPublished || status === 'published',
    is_featured: typeof row.is_featured === 'boolean' ? row.is_featured : false,
    status,
    scheduled_for: (row.scheduled_for as string | null) ?? null,
    is_hidden: typeof row.is_hidden === 'boolean' ? row.is_hidden : false,
    published_at: (row.published_at as string | null) ?? null,
    meta_title: (row.meta_title as string | null) ?? null,
    meta_description: (row.meta_description as string | null) ?? null,
    seo_keywords: Array.isArray(row.seo_keywords)
      ? row.seo_keywords.map((k) => String(k).trim()).filter(Boolean)
      : [],
    og_image: (row.og_image as string | null) ?? null,
    canonical_url: (row.canonical_url as string | null) ?? null,
    seo_locked: typeof row.seo_locked === 'boolean' ? row.seo_locked : false,
    created_at: (row.created_at as string | undefined) ?? undefined,
    updated_at: (row.updated_at as string | undefined) ?? undefined,
  };
}

export function createDefaultSeoSettings(scopeKey = 'global'): import('@/types/portfolio').SeoSettings {
  const isBlog = scopeKey === 'blog';
  const isHome = scopeKey === 'home';
  return {
    scope_key: scopeKey,
    site_name: 'Chanukya Chintada',
    default_title: isBlog
      ? 'Blog & Engineering Notes | Chanukya Chintada'
      : 'Chanukya Chintada — Staff Systems & Full-Stack Engineer',
    title_template: '%s | Chanukya Chintada',
    meta_description: isBlog
      ? 'Technical deep dives on distributed systems, security architecture, deterministic backends, and full-stack engineering.'
      : isHome
        ? 'Personal engineering portfolio, systems architecture showcase, technical writing, and privacy-scrubbed web CV for Chanukya Chintada.'
        : 'Staff Systems & Full-Stack Engineer building fault-tolerant distributed backends, security tooling, and deterministic web platforms.',
    keywords: isBlog
      ? ['Chanukya Chintada Blog', 'Engineering Notes', 'Distributed Systems', 'Cybersecurity']
      : ['Chanukya Chintada', 'Staff Systems Engineer', 'Full-Stack Engineer', 'Distributed Systems'],
    og_image: null,
    canonical_base_url:
      (import.meta.env.VITE_CANONICAL_BASE_URL || '').trim() ||
      'https://www.chanukyachintada.xyz',
    google_site_verification: null,
    bing_site_verification: null,
    robots_index: true,
  };
}

export function mapSeoSettingsRow(
  row: Record<string, unknown>
): import('@/types/portfolio').SeoSettings {
  const scopeKey = String(row.scope_key ?? row.scope ?? 'global').trim() || 'global';
  const defaults = createDefaultSeoSettings(scopeKey);
  return {
    id: row.id ? String(row.id) : undefined,
    scope_key: scopeKey,
    site_name: String(row.site_name ?? defaults.site_name),
    default_title: String(row.default_title ?? defaults.default_title),
    title_template: String(row.title_template ?? defaults.title_template),
    meta_description: String(row.meta_description ?? defaults.meta_description),
    keywords: Array.isArray(row.keywords)
      ? row.keywords.map((k) => String(k).trim()).filter(Boolean)
      : defaults.keywords,
    og_image: (row.og_image as string | null) ?? null,
    canonical_base_url:
      String(row.canonical_base_url ?? defaults.canonical_base_url).trim() ||
      defaults.canonical_base_url,
    google_site_verification: (row.google_site_verification as string | null) ?? null,
    bing_site_verification: (row.bing_site_verification as string | null) ?? null,
    robots_index: typeof row.robots_index === 'boolean' ? row.robots_index : true,
    created_at: (row.created_at as string | undefined) ?? undefined,
    updated_at: (row.updated_at as string | undefined) ?? undefined,
  };
}

async function extractEdgeFunctionError(error: unknown): Promise<string> {
  if (error && typeof error === 'object') {
    const context = (error as { context?: unknown }).context;
    if (context && typeof (context as Response).clone === 'function') {
      try {
        const res = (context as Response).clone();
        const body = (await res.json()) as { error?: string; message?: string };
        if (body?.error) return body.error;
        if (body?.message) return body.message;
      } catch {
        // ignore non-JSON error body
      }
    }
    if ('message' in error && typeof (error as { message?: unknown }).message === 'string') {
      return (error as { message: string }).message;
    }
  }
  return 'Failed to submit message.';
}

export async function submitPortfolioMessage(payload: SubmitMessagePayload) {
  if (payload.honeypot && payload.honeypot.trim().length > 0) {
    return;
  }

  const requestBody = {
    ...payload,
    source: payload.source ?? payload.channel,
  };

  let edgeErrorMessage: string | null = null;
  let shouldFallbackToDirectInsert = false;

  try {
    const { data, error } = await supabase.functions.invoke<{
      ok?: boolean;
      error?: string;
    }>('submit-message', {
      body: requestBody,
    });

    if (!error && !data?.error) {
      return;
    }

    if (data?.error) {
      console.error('[submit-message] Validation error:', data.error);
      throw new Error(data.error);
    }

    if (error) {
      const status = (error as { context?: { status?: number } })?.context?.status;
      if (status === 404 || status === undefined) {
        shouldFallbackToDirectInsert = true;
        edgeErrorMessage = await extractEdgeFunctionError(error);
      } else {
        const detailedMessage = await extractEdgeFunctionError(error);
        console.error('[submit-message] Edge Function error:', detailedMessage, error);
        throw new Error(detailedMessage);
      }
    }
  } catch (err) {
    if (!shouldFallbackToDirectInsert) {
      const status = (err as { context?: { status?: number } })?.context?.status;
      if (status === 404 || status === undefined) {
        shouldFallbackToDirectInsert = true;
        edgeErrorMessage = await extractEdgeFunctionError(err);
      } else {
        throw err;
      }
    }
  }

  if (!shouldFallbackToDirectInsert) {
    return;
  }

  const insertRow: Record<string, unknown> = {
    channel: payload.channel,
    sender_name: payload.sender_name || null,
    sender_email: payload.sender_email,
    subject: payload.subject,
    body_html: payload.body_html || null,
    body_text: payload.body_text || null,
    attachment_paths: payload.attachment_paths || [],
  };
  if (payload.cc?.trim()) insertRow.cc = payload.cc.trim();
  if (payload.bcc?.trim()) insertRow.bcc = payload.bcc.trim();

  const { error: insertError } = await supabase.from('messages').insert(insertRow);

  if (insertError) {
    console.error('[submit-message] Direct insert fallback failed:', insertError, edgeErrorMessage);
    throw new Error(insertError.message || edgeErrorMessage || 'Failed to submit message.');
  }
}

export function isSafeHttpsUrl(value?: string | null): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  if (trimmed.startsWith('/src/assets/')) return true;
  if (trimmed.startsWith('/media/') && !trimmed.includes('..')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isSafeExternalUrl(value?: string | null): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') return true;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function normalizeTechStack(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof raw === 'string') {
    return raw
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

export function countWords(text: string): number {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 0;
  return cleaned.split(' ').length;
}
