export type SiteSectionKey =
  | 'hero'
  | 'about'
  | 'skills'
  | 'projects'
  | 'achievements'
  | 'publications'
  | 'certifications'
  | 'cv'
  | 'contact'
  | 'in_site_mail'
  | 'blog';

export interface SiteSection {
  id: string;
  section_key: SiteSectionKey;
  title: string;
  subtitle?: string | null;
  description?: string | null;
  image_url?: string | null;
  image_visible?: boolean;
  badge_text?: string | null;
  badge_visible?: boolean;
  is_visible: boolean;
  description_visible: boolean;
  display_order: number;
  updated_at?: string;
}

export interface Project {
  id: string;
  title: string;
  slug?: string | null;
  summary: string;
  short_summary?: string;
  short_description: string;
  description?: string | null;
  full_description?: string | null;
  architecture_notes?: string | null;
  category: string;
  status?: string | null;
  tech_stack: string[];
  thumbnail_url?: string | null;
  image_url?: string | null;
  gallery_urls?: string[] | null;
  live_url?: string | null;
  github_url?: string | null;
  is_featured: boolean;
  is_published: boolean;
  is_visible: boolean;
  description_visible: boolean;
  sort_order: number;
  display_order: number;
  created_at?: string;
}

export type AchievementCategory = 'achievement' | 'certification' | 'publication';

export interface Achievement {
  id: string;
  category: AchievementCategory;
  title: string;
  issuer?: string | null;
  date_label?: string | null;
  description?: string | null;
  credential_url?: string | null;
  is_visible: boolean;
  description_visible: boolean;
  display_order: number;
  created_at?: string;
}

export interface Skill {
  id: string;
  name: string;
  category: string;
  proficiency?: string | null;
  years_experience?: number | null;
  is_visible: boolean;
  display_order: number;
  sort_order: number;
  created_at?: string;
}

export interface ExperienceItem {
  id: string;
  role: string;
  company: string;
  organization?: string;
  location?: string | null;
  start_date: string;
  end_date?: string | null;
  period?: string | null;
  is_current?: boolean;
  summary?: string | null;
  highlights?: string[] | null;
  is_visible: boolean;
  description_visible: boolean;
  display_order: number;
  sort_order: number;
  created_at?: string;
}

export interface Certification {
  id: string;
  title: string;
  issuer: string;
  issued_date?: string | null;
  credential_id?: string | null;
  credential_url?: string | null;
  description?: string | null;
  is_visible?: boolean;
  description_visible?: boolean;
  display_order?: number;
  sort_order: number;
  created_at?: string;
}

export interface RedactionLogEntry {
  category: 'email' | 'phone' | 'pin_code' | 'custom_blocklist';
  count: number;
  replacement: string;
  detail: string;
}

export interface CvProfile {
  id: string;
  profile_title?: string | null;
  version_label?: string | null;
  pdf_url?: string | null;
  scrubbed_html: string;
  redaction_log?: RedactionLogEntry[] | null;
  custom_blocklist?: string[] | null;
  is_published: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface MessageRow {
  id: string;
  channel: 'mail' | 'contact_form';
  sender_name?: string | null;
  sender_email: string;
  cc?: string | null;
  bcc?: string | null;
  subject: string;
  body_html?: string | null;
  body_text?: string | null;
  attachment_paths?: string[] | null;
  is_read: boolean;
  is_archived: boolean;
  created_at: string;
}

export interface SubmitMessagePayload {
  channel: 'mail' | 'contact_form';
  source?: 'mail' | 'gmail_composer' | 'in_site_mail' | 'contact_form' | 'contact';
  sender_name?: string | null;
  sender_email: string;
  cc?: string | null;
  bcc?: string | null;
  subject: string;
  body_html?: string | null;
  body_text?: string | null;
  attachment_paths?: string[];
  turnstile_token: string;
  honeypot?: string;
}

export interface AdminAuditLog {
  id: string;
  admin_email: string;
  action: string;
  target_table?: string | null;
  details?: string | null;
  user_agent?: string | null;
  created_at: string;
}

export interface LegalDocument {
  slug: string;
  title: string;
  subtitle?: string | null;
  content: string;
  is_published: boolean;
  updated_at?: string;
}

export type AiMemoryCategory = 'identity' | 'style' | 'experience' | 'project' | 'fact';

export interface CmsAiMemory {
  id: string;
  category: string;
  title: string;
  memory_text: string;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface GeminiKeyStatus {
  configured: boolean;
  updated_at?: string | null;
}

export type BlogPostStatus = 'draft' | 'scheduled' | 'published';

export interface BlogPost {
  id: string;
  slug: string;
  title: string;
  subtitle?: string | null;
  excerpt: string;
  content: string;
  cover_image_url?: string | null;
  tags: string[];
  reading_time_minutes: number;
  allow_comments: boolean;
  is_published: boolean;
  is_featured: boolean;
  status: BlogPostStatus;
  scheduled_for?: string | null;
  is_hidden: boolean;
  published_at?: string | null;
  meta_title?: string | null;
  meta_description?: string | null;
  seo_keywords?: string[];
  og_image?: string | null;
  canonical_url?: string | null;
  seo_locked?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface B2ConfigStatus {
  is_configured: boolean;
  bucket_name: string;
  endpoint: string;
  public_base_url: string;
  updated_at?: string | null;
}

export interface B2BackupItem {
  key: string;
  lastModified: string;
  size: number;
}

export interface BlogGiscusConfig {
  id: number;
  enabled: boolean;
  repo: string;
  repo_id: string;
  category: string;
  category_id: string;
  updated_at?: string;
}

export interface ChatbotKbEntry {
  id: string;
  category: string;
  question: string;
  keywords: string[];
  answer: string;
  action_label?: string | null;
  action_url?: string | null;
  hit_count: number;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export type ChatbotUnansweredStatus = 'pending' | 'trained' | 'ignored';

export interface ChatbotUnansweredEntry {
  id: string;
  question?: string | null;
  question_text?: string | null;
  normalized_question: string;
  ask_count: number;
  status: ChatbotUnansweredStatus;
  last_asked_at: string;
  created_at?: string;
  updated_at?: string;
}

export interface SeoSettings {
  id?: string;
  scope_key: string;
  site_name: string;
  default_title: string;
  title_template: string;
  meta_description: string;
  keywords: string[];
  og_image?: string | null;
  canonical_base_url: string;
  google_site_verification?: string | null;
  bing_site_verification?: string | null;
  robots_index: boolean;
  created_at?: string;
  updated_at?: string;
}
