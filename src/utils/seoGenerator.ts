import { extractPlainTextFromBlog } from '@/utils/blogContent';
import type { BlogPost, SeoSettings } from '@/types/portfolio';

const DEFAULT_CANONICAL_BASE = 'https://www.chanukyachintada.xyz';
const DEFAULT_SITE_NAME = 'Chanukya Chintada';

const SEO_STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'for', 'nor', 'on', 'at', 'to', 'from',
  'by', 'in', 'of', 'with', 'about', 'as', 'into', 'like', 'through', 'after',
  'over', 'between', 'out', 'against', 'during', 'without', 'before', 'under',
  'around', 'among', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have',
  'has', 'had', 'do', 'does', 'did', 'will', 'would', 'shall', 'should', 'can',
  'could', 'may', 'might', 'must', 'how', 'why', 'what', 'when', 'where', 'who',
  'which', 'this', 'that', 'these', 'those', 'using', 'via', 'how-to', 'guide',
]);

export function trimAtWordBoundary(raw: string, maxLen: number): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (!clean || clean.length <= maxLen) return clean;
  const slice = clean.slice(0, maxLen).trim();
  const lastSpace = slice.lastIndexOf(' ');
  const trimmed = lastSpace >= Math.floor(maxLen * 0.65) ? slice.slice(0, lastSpace) : slice;
  return `${trimmed.replace(/[,:;.\-]+$/, '').trim()}...`;
}

export function normalizeCanonicalBaseUrl(raw?: string | null): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return DEFAULT_CANONICAL_BASE;
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return withProto.replace(/\/+$/, '');
}

/**
 * Accepts either a raw verification token or a full `<meta ... content="...">` snippet
 * pasted from Google Search Console / Bing Webmaster Tools and returns the clean token.
 */
export function extractVerificationToken(raw?: string | null): string {
  const value = String(raw ?? '').trim();
  if (!value) return '';
  const contentMatch = value.match(/content\s*=\s*["']([^"']+)["']/i);
  if (contentMatch?.[1]) {
    return contentMatch[1].trim();
  }
  return value.replace(/^["']|["']$/g, '').trim();
}

function extractDomainTerms(title: string, subtitle?: string | null, plainBody?: string): string[] {
  const source = `${title} ${subtitle ?? ''} ${(plainBody ?? '').slice(0, 320)}`;
  const words = source
    .toLowerCase()
    .replace(/[^a-z0-9\s+#.-]+/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^[.-]+|[.-]+$/g, '').trim())
    .filter((w) => w.length >= 3 && !SEO_STOP_WORDS.has(w));
  return Array.from(new Set(words));
}

export interface GenerateBlogSeoInput {
  title: string;
  subtitle?: string | null;
  excerpt?: string | null;
  content?: string | null;
  slug: string;
  cover_image_url?: string | null;
  tags?: string[];
  category?: string | null;
  existing?: Partial<
    Pick<
      BlogPost,
      'meta_title' | 'meta_description' | 'seo_keywords' | 'og_image' | 'canonical_url' | 'seo_locked'
    >
  >;
  seoSettings?: Partial<Pick<SeoSettings, 'site_name' | 'canonical_base_url' | 'og_image' | 'keywords'>>;
  forceRegenerate?: boolean;
}

export interface GeneratedBlogSeo {
  meta_title: string;
  meta_description: string;
  seo_keywords: string[];
  og_image: string | null;
  canonical_url: string;
}

export function generateBlogPostSeo(input: GenerateBlogSeoInput): GeneratedBlogSeo {
  const force = Boolean(input.forceRegenerate);
  const existing = input.existing ?? {};

  if (existing.seo_locked && !force) {
    return {
      meta_title: (existing.meta_title ?? '').trim() || trimAtWordBoundary(input.title.trim(), 60),
      meta_description:
        (existing.meta_description ?? '').trim() ||
        trimAtWordBoundary(
          (input.excerpt ?? '').trim() ||
            extractPlainTextFromBlog(input.content ?? '') ||
            (input.subtitle ?? '').trim() ||
            input.title.trim(),
          158
        ),
      seo_keywords: Array.isArray(existing.seo_keywords) ? existing.seo_keywords : [],
      og_image: existing.og_image?.trim() || input.cover_image_url?.trim() || input.seoSettings?.og_image?.trim() || null,
      canonical_url:
        existing.canonical_url?.trim() ||
        `${normalizeCanonicalBaseUrl(input.seoSettings?.canonical_base_url)}/blog/${input.slug.trim()}`,
    };
  }

  const siteName = (input.seoSettings?.site_name ?? '').trim() || DEFAULT_SITE_NAME;
  const cleanTitle = input.title.trim();
  const withBrand = `${cleanTitle} | ${siteName}`;
  const computedMetaTitle =
    withBrand.length <= 60 ? withBrand : trimAtWordBoundary(cleanTitle, 60);

  const plainBody = extractPlainTextFromBlog(input.content ?? '');
  const descriptionSource =
    (input.excerpt ?? '').trim() ||
    plainBody ||
    (input.subtitle ?? '').trim() ||
    cleanTitle;
  const computedMetaDescription = trimAtWordBoundary(descriptionSource, 158);

  const tagList = (input.tags ?? []).map((t) => t.trim()).filter(Boolean);
  const categoryTerm = (input.category ?? '').trim();
  const domainTerms = extractDomainTerms(cleanTitle, input.subtitle, plainBody);
  const seen = new Set<string>();
  const computedKeywords: string[] = [];
  for (const term of [...tagList, ...(categoryTerm ? [categoryTerm] : []), ...domainTerms]) {
    const key = term.toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    computedKeywords.push(term);
    if (computedKeywords.length >= 12) break;
  }

  const computedOgImage =
    (input.cover_image_url ?? '').trim() ||
    (input.seoSettings?.og_image ?? '').trim() ||
    null;

  const cleanSlug = input.slug.trim().replace(/^\/+|\/+$/g, '');
  const canonicalBase = normalizeCanonicalBaseUrl(input.seoSettings?.canonical_base_url);
  const computedCanonical = cleanSlug
    ? `${canonicalBase}/blog/${cleanSlug}`
    : `${canonicalBase}/blog`;

  const existingMetaTitle = (existing.meta_title ?? '').trim();
  const existingMetaDesc = (existing.meta_description ?? '').trim();
  const existingKeywords = Array.isArray(existing.seo_keywords)
    ? existing.seo_keywords.filter((k) => k.trim().length > 0)
    : [];
  const existingOg = (existing.og_image ?? '').trim();
  const existingCanonical = (existing.canonical_url ?? '').trim();

  return {
    meta_title: force || !existingMetaTitle ? computedMetaTitle : existingMetaTitle,
    meta_description: force || !existingMetaDesc ? computedMetaDescription : existingMetaDesc,
    seo_keywords: force || existingKeywords.length === 0 ? computedKeywords : existingKeywords,
    og_image: force || !existingOg ? computedOgImage : existingOg,
    canonical_url: force || !existingCanonical ? computedCanonical : existingCanonical,
  };
}
