import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Globe,
  Lock,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Unlock,
  Upload,
} from 'lucide-react';
import {
  createDefaultSeoSettings,
  getErrorMessage,
  isSafeHttpsUrl,
  mapBlogPostRow,
  mapSeoSettingsRow,
  recordAdminAuditLog,
  supabase,
  uploadPublicPortfolioAsset,
  type BlogPost,
  type SeoSettings,
} from '@/lib/supabase';
import {
  extractVerificationToken,
  generateBlogPostSeo,
  normalizeCanonicalBaseUrl,
} from '@/utils/seoGenerator';
import { toMaskedMediaUrl } from '@/utils/mediaUrl';
import { useComposer } from '@/context/ComposerContext';
import { usePortfolio } from '@/context/PortfolioContext';
import { ToggleSwitch } from '@/components/ToggleSwitch';

type SeoScope = 'global' | 'home' | 'blog';

const SEO_SCOPES: { key: SeoScope; label: string; hint: string }[] = [
  {
    key: 'global',
    label: 'Global Defaults & Verification',
    hint: 'Default metadata, canonical domain, Google/Bing Search Console tokens, and fallback OG image.',
  },
  {
    key: 'home',
    label: 'Landing Page (/)',
    hint: 'Title, description, and keywords specifically for the main portfolio landing page.',
  },
  {
    key: 'blog',
    label: 'Blog Index (/blog)',
    hint: 'Title, description, and keywords for the /blog listing page.',
  },
];

function isMissingSeoSchema(err: unknown): boolean {
  const msg = getErrorMessage(err, '');
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    /relation .*seo_settings.* does not exist|could not find the table .*seo_settings/i.test(msg)
  );
}

export function SeoManager() {
  const { pushToast } = useComposer();
  const { refreshPortfolio } = usePortfolio();

  const [scope, setScope] = useState<SeoScope>('global');
  const [settingsByScope, setSettingsByScope] = useState<Record<SeoScope, SeoSettings>>({
    global: createDefaultSeoSettings('global'),
    home: createDefaultSeoSettings('home'),
    blog: createDefaultSeoSettings('blog'),
  });
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [schemaMissing, setSchemaMissing] = useState(false);

  // Active scope form state
  const [siteName, setSiteName] = useState('Chanukya Chintada');
  const [defaultTitle, setDefaultTitle] = useState('');
  const [titleTemplate, setTitleTemplate] = useState('%s | Chanukya Chintada');
  const [metaDescription, setMetaDescription] = useState('');
  const [keywordsInput, setKeywordsInput] = useState('');
  const [ogImage, setOgImage] = useState('');
  const [canonicalBaseUrl, setCanonicalBaseUrl] = useState('https://www.chanukyachintada.xyz');
  const [googleVerification, setGoogleVerification] = useState('');
  const [bingVerification, setBingVerification] = useState('');
  const [robotsIndex, setRobotsIndex] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [uploadingOg, setUploadingOg] = useState(false);

  // Blog post SEO inspector state
  const [postSearch, setPostSearch] = useState('');
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [postMetaTitle, setPostMetaTitle] = useState('');
  const [postMetaDescription, setPostMetaDescription] = useState('');
  const [postKeywordsInput, setPostKeywordsInput] = useState('');
  const [postOgImage, setPostOgImage] = useState('');
  const [postCanonicalUrl, setPostCanonicalUrl] = useState('');
  const [postSeoLocked, setPostSeoLocked] = useState(false);
  const [savingPostSeo, setSavingPostSeo] = useState(false);
  const [bulkRegenerating, setBulkRegenerating] = useState(false);

  const hydrateScopeForm = useCallback((item: SeoSettings) => {
    setSiteName(item.site_name || 'Chanukya Chintada');
    setDefaultTitle(item.default_title || '');
    setTitleTemplate(item.title_template || '%s | Chanukya Chintada');
    setMetaDescription(item.meta_description || '');
    setKeywordsInput((item.keywords ?? []).join(', '));
    setOgImage(item.og_image || '');
    setCanonicalBaseUrl(normalizeCanonicalBaseUrl(item.canonical_base_url));
    setGoogleVerification(item.google_site_verification || '');
    setBingVerification(item.bing_site_verification || '');
    setRobotsIndex(item.robots_index !== false);
  }, []);

  const hydratePostForm = useCallback((post: BlogPost) => {
    setSelectedPostId(post.id);
    setPostMetaTitle(post.meta_title || '');
    setPostMetaDescription(post.meta_description || '');
    setPostKeywordsInput((post.seo_keywords ?? []).join(', '));
    setPostOgImage(post.og_image || '');
    setPostCanonicalUrl(post.canonical_url || '');
    setPostSeoLocked(Boolean(post.seo_locked));
  }, []);

  const loadSeoData = useCallback(async () => {
    setLoading(true);
    try {
      const [seoRes, postsRes] = await Promise.all([
        supabase.from('seo_settings').select('*'),
        supabase
          .from('blog_posts')
          .select('*')
          .order('created_at', { ascending: false }),
      ]);

      const nextMap: Record<SeoScope, SeoSettings> = {
        global: createDefaultSeoSettings('global'),
        home: createDefaultSeoSettings('home'),
        blog: createDefaultSeoSettings('blog'),
      };

      if (seoRes.error) {
        if (isMissingSeoSchema(seoRes.error)) {
          setSchemaMissing(true);
        } else {
          pushToast('error', getErrorMessage(seoRes.error, 'Failed to load SEO settings.'));
        }
      } else {
        setSchemaMissing(false);
        if (Array.isArray(seoRes.data)) {
          for (const row of seoRes.data) {
            const mapped = mapSeoSettingsRow(row as Record<string, unknown>);
            if (mapped.scope_key === 'global' || mapped.scope_key === 'home' || mapped.scope_key === 'blog') {
              nextMap[mapped.scope_key] = mapped;
            }
          }
        }
      }

      setSettingsByScope(nextMap);
      hydrateScopeForm(nextMap[scope]);

      if (postsRes.error) {
        pushToast('error', getErrorMessage(postsRes.error, 'Failed to load blog posts.'));
      } else if (Array.isArray(postsRes.data)) {
        const mappedPosts = postsRes.data.map((r) =>
          mapBlogPostRow(r as Record<string, unknown>)
        );
        setPosts(mappedPosts);
        const currentSelected = mappedPosts.find((p) => p.id === selectedPostId) ?? mappedPosts[0];
        if (currentSelected) {
          hydratePostForm(currentSelected);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [hydratePostForm, hydrateScopeForm, pushToast, scope, selectedPostId]);

  useEffect(() => {
    void loadSeoData();
  }, [loadSeoData]);

  const handleScopeSwitch = (nextScope: SeoScope) => {
    setScope(nextScope);
    hydrateScopeForm(settingsByScope[nextScope]);
  };

  const handleUploadGlobalOg = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingOg(true);
    try {
      const publicUrl = await uploadPublicPortfolioAsset(file, 'profile');
      const masked = toMaskedMediaUrl(publicUrl);
      setOgImage(masked);
      pushToast('success', 'Uploaded OG image and applied /media/ URL.');
    } catch (err) {
      pushToast('error', getErrorMessage(err, 'Failed to upload OG image.'));
    } finally {
      setUploadingOg(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanBase = normalizeCanonicalBaseUrl(canonicalBaseUrl);
    const cleanGoogle = extractVerificationToken(googleVerification);
    const cleanBing = extractVerificationToken(bingVerification);
    const parsedKeywords = keywordsInput
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);

    const payload = {
      scope_key: scope,
      site_name: siteName.trim() || 'Chanukya Chintada',
      default_title:
        defaultTitle.trim() || 'Chanukya Chintada — Staff Systems & Full-Stack Engineer',
      title_template: titleTemplate.trim() || '%s | Chanukya Chintada',
      meta_description: metaDescription.trim(),
      keywords: parsedKeywords,
      og_image: ogImage.trim() || null,
      canonical_base_url: cleanBase,
      google_site_verification: cleanGoogle || null,
      bing_site_verification: cleanBing || null,
      robots_index: robotsIndex,
      updated_at: new Date().toISOString(),
    };

    setSavingSettings(true);
    try {
      const { data, error } = await supabase
        .from('seo_settings')
        .upsert(payload, { onConflict: 'scope_key' })
        .select('*')
        .single();
      if (error) throw error;

      const saved = mapSeoSettingsRow((data as Record<string, unknown>) ?? payload);
      setSettingsByScope((prev) => ({ ...prev, [scope]: saved }));
      hydrateScopeForm(saved);

      void recordAdminAuditLog({
        action: 'seo_settings_updated',
        targetTable: 'seo_settings',
        details: `Updated SEO settings for scope "${scope}"`,
      });
      pushToast('success', `Saved "${scope}" SEO & Search Console settings.`);
      await refreshPortfolio();
    } catch (err) {
      pushToast('error', getErrorMessage(err, 'Failed to save SEO settings.'));
    } finally {
      setSavingSettings(false);
    }
  };

  const selectedPost = useMemo(
    () => posts.find((p) => p.id === selectedPostId) ?? null,
    [posts, selectedPostId]
  );

  const filteredPosts = useMemo(() => {
    const q = postSearch.trim().toLowerCase();
    if (!q) return posts;
    return posts.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        (p.meta_title ?? '').toLowerCase().includes(q)
    );
  }, [postSearch, posts]);

  const handleRegenerateSelectedPostSeo = () => {
    if (!selectedPost) return;
    const generated = generateBlogPostSeo({
      title: selectedPost.title,
      subtitle: selectedPost.subtitle,
      excerpt: selectedPost.excerpt,
      content: selectedPost.content,
      slug: selectedPost.slug,
      cover_image_url: selectedPost.cover_image_url,
      tags: selectedPost.tags,
      seoSettings: settingsByScope.global,
      forceRegenerate: true,
    });
    setPostMetaTitle(generated.meta_title);
    setPostMetaDescription(generated.meta_description);
    setPostKeywordsInput(generated.seo_keywords.join(', '));
    setPostOgImage(generated.og_image || '');
    setPostCanonicalUrl(generated.canonical_url);
    pushToast('info', 'Regenerated SEO preview. Click "Save Post SEO" to persist.');
  };

  const handleSaveSelectedPostSeo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPost) return;
    const parsedKeywords = postKeywordsInput
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);

    setSavingPostSeo(true);
    try {
      const { data, error } = await supabase
        .from('blog_posts')
        .update({
          meta_title: postMetaTitle.trim() || null,
          meta_description: postMetaDescription.trim() || null,
          seo_keywords: parsedKeywords,
          og_image: postOgImage.trim() || null,
          canonical_url: postCanonicalUrl.trim() || null,
          seo_locked: postSeoLocked,
          updated_at: new Date().toISOString(),
        })
        .eq('id', selectedPost.id)
        .select('*')
        .single();
      if (error) throw error;

      const updatedPost = mapBlogPostRow(data as Record<string, unknown>);
      setPosts((prev) => prev.map((p) => (p.id === updatedPost.id ? updatedPost : p)));
      hydratePostForm(updatedPost);
      void recordAdminAuditLog({
        action: 'blog_post_seo_updated',
        targetTable: 'blog_posts',
        details: `Updated SEO metadata for "${updatedPost.title}" (locked=${updatedPost.seo_locked})`,
      });
      pushToast('success', `Saved SEO metadata for "${updatedPost.title}".`);
      await refreshPortfolio();
    } catch (err) {
      pushToast('error', getErrorMessage(err, 'Failed to save post SEO metadata.'));
    } finally {
      setSavingPostSeo(false);
    }
  };

  const handleRegenerateAllPostsSeo = async () => {
    if (posts.length === 0 || bulkRegenerating) return;
    setBulkRegenerating(true);
    try {
      let updatedCount = 0;
      let skippedLocked = 0;
      const updatedMap = new Map<string, BlogPost>();

      for (const post of posts) {
        if (post.seo_locked) {
          skippedLocked += 1;
          continue;
        }
        const generated = generateBlogPostSeo({
          title: post.title,
          subtitle: post.subtitle,
          excerpt: post.excerpt,
          content: post.content,
          slug: post.slug,
          cover_image_url: post.cover_image_url,
          tags: post.tags,
          seoSettings: settingsByScope.global,
          forceRegenerate: true,
        });
        const { data, error } = await supabase
          .from('blog_posts')
          .update({
            meta_title: generated.meta_title,
            meta_description: generated.meta_description,
            seo_keywords: generated.seo_keywords,
            og_image: generated.og_image,
            canonical_url: generated.canonical_url,
            updated_at: new Date().toISOString(),
          })
          .eq('id', post.id)
          .select('*')
          .single();
        if (error) throw error;
        const mapped = mapBlogPostRow(data as Record<string, unknown>);
        updatedMap.set(mapped.id, mapped);
        updatedCount += 1;
      }

      setPosts((prev) => prev.map((p) => updatedMap.get(p.id) ?? p));
      if (selectedPost && updatedMap.has(selectedPost.id)) {
        hydratePostForm(updatedMap.get(selectedPost.id)!);
      }

      void recordAdminAuditLog({
        action: 'blog_posts_bulk_seo_regenerated',
        targetTable: 'blog_posts',
        details: `Regenerated SEO for ${updatedCount} posts (${skippedLocked} locked skipped)`,
      });
      pushToast(
        'success',
        `Regenerated SEO for ${updatedCount} post(s)${skippedLocked > 0 ? ` (${skippedLocked} locked skipped)` : ''}.`
      );
      await refreshPortfolio();
    } catch (err) {
      pushToast('error', getErrorMessage(err, 'Failed to bulk regenerate post SEO.'));
    } finally {
      setBulkRegenerating(false);
    }
  };

  const activeCanonicalBase = normalizeCanonicalBaseUrl(canonicalBaseUrl);
  const maskedOgPreview = toMaskedMediaUrl(ogImage);
  const safeOgPreview = isSafeHttpsUrl(maskedOgPreview) ? maskedOgPreview : '';

  return (
    <div className="space-y-6">
      {schemaMissing && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-900 dark:text-amber-200">
          <p className="font-semibold">
            SEO tables/columns (`seo_settings` / `blog_posts` SEO columns) are not initialized yet.
          </p>
          <p className="mt-1 opacity-90">
            Run{' '}
            <code className="font-mono">
              supabase/migrations/202612050008_seo_manager_and_post_meta.sql
            </code>{' '}
            in your Supabase SQL Editor and click Refresh.
          </p>
        </div>
      )}

      {/* Header */}
      <div className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-xl p-5">
        <div>
          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            SEO Manager &amp; Search Console
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
            Configure global &amp; route metadata, Google/Bing Search Console verification, and
            automatic blog post SEO generation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={bulkRegenerating || posts.length === 0}
            onClick={handleRegenerateAllPostsSeo}
            className="cms-btn-primary inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {bulkRegenerating ? 'Regenerating...' : 'Regenerate All Posts SEO'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void loadSeoData()}
            className="cms-btn-secondary inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Site & Search Console Settings */}
      <form onSubmit={handleSaveSettings} className="glass-panel rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-white/10">
          <div className="flex flex-wrap items-center gap-2">
            {SEO_SCOPES.map((s) => (
              <button
                key={s.key}
                type="button"
                onClick={() => handleScopeSwitch(s.key)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                  scope === s.key ? 'cms-tab-active' : 'cms-tab'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
          <ToggleSwitch
            checked={robotsIndex}
            onChange={() => setRobotsIndex((v) => !v)}
            label={robotsIndex ? 'Allow Indexing (index, follow)' : 'Noindex (noindex, nofollow)'}
          />
        </div>

        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          {SEO_SCOPES.find((s) => s.key === scope)?.hint}
        </p>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="block text-xs text-zinc-600 dark:text-zinc-400">Site Name</label>
            <input
              type="text"
              value={siteName}
              onChange={(e) => setSiteName(e.target.value)}
              placeholder="Chanukya Chintada"
              className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs text-zinc-600 dark:text-zinc-400">
              Default Title ({defaultTitle.length}/60)
            </label>
            <input
              type="text"
              value={defaultTitle}
              onChange={(e) => setDefaultTitle(e.target.value)}
              placeholder="Chanukya Chintada — Staff Systems & Full-Stack Engineer"
              className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs text-zinc-600 dark:text-zinc-400">
              Title Template
            </label>
            <input
              type="text"
              value={titleTemplate}
              onChange={(e) => setTitleTemplate(e.target.value)}
              placeholder="%s | Chanukya Chintada"
              className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs"
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label className="block text-xs text-zinc-600 dark:text-zinc-400">
              Meta Description
            </label>
            <span
              className={`font-mono text-[11px] ${
                metaDescription.length > 160
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              {metaDescription.length} / 160 chars
            </span>
          </div>
          <textarea
            rows={2}
            value={metaDescription}
            onChange={(e) => setMetaDescription(e.target.value)}
            placeholder="Concise 150–160 character summary for search snippets..."
            className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs text-zinc-600 dark:text-zinc-400">
              Keywords (comma-separated)
            </label>
            <input
              type="text"
              value={keywordsInput}
              onChange={(e) => setKeywordsInput(e.target.value)}
              placeholder="Chanukya Chintada, Distributed Systems, Security Engineering"
              className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs"
            />
          </div>

          <div>
            <label className="block text-xs text-zinc-600 dark:text-zinc-400">
              Canonical Base URL
            </label>
            <input
              type="url"
              value={canonicalBaseUrl}
              onChange={(e) => setCanonicalBaseUrl(e.target.value)}
              placeholder="https://www.chanukyachintada.xyz"
              className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs"
            />
          </div>
        </div>

        {/* OG Image & Search Console Verification */}
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="cms-surface-subtle space-y-2.5 rounded-lg p-4">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Default Open Graph Image (`/media/...` or HTTPS)
              </label>
              <label className="cms-btn-secondary inline-flex cursor-pointer items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium">
                <Upload className="h-3 w-3" aria-hidden="true" />
                <span>{uploadingOg ? 'Uploading...' : 'Upload Image'}</span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={uploadingOg}
                  onChange={handleUploadGlobalOg}
                  className="hidden"
                />
              </label>
            </div>
            <input
              type="text"
              value={ogImage}
              onChange={(e) => setOgImage(e.target.value)}
              placeholder="https://... or /media/seo-og/..."
              className="cms-input w-full rounded-md px-3 py-2 font-mono text-xs"
            />
            {safeOgPreview && (
              <img
                src={safeOgPreview}
                alt="Default Open Graph preview"
                className="h-24 w-auto rounded border border-zinc-200 object-cover dark:border-white/10"
              />
            )}
          </div>

          <div className="cms-surface-subtle space-y-3 rounded-lg p-4">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Search Console Verification
              </span>
            </div>
            <div>
              <label className="block text-[11px] text-zinc-600 dark:text-zinc-400">
                Google Site Verification (paste token or full &lt;meta&gt; tag)
              </label>
              <input
                type="text"
                value={googleVerification}
                onChange={(e) => setGoogleVerification(e.target.value)}
                onBlur={() =>
                  setGoogleVerification((prev) => extractVerificationToken(prev))
                }
                placeholder='e.g. abc123... or <meta name="google-site-verification" content="abc123..." />'
                className="cms-input mt-1 w-full rounded-md px-3 py-1.5 font-mono text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-600 dark:text-zinc-400">
                Bing Webmaster Verification (optional)
              </label>
              <input
                type="text"
                value={bingVerification}
                onChange={(e) => setBingVerification(e.target.value)}
                onBlur={() =>
                  setBingVerification((prev) => extractVerificationToken(prev))
                }
                placeholder='Token or <meta name="msvalidate.01" content="..." />'
                className="cms-input mt-1 w-full rounded-md px-3 py-1.5 font-mono text-xs"
              />
            </div>
          </div>
        </div>

        {/* Live Search Snippet & Crawler Endpoints */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-zinc-200 pt-4 dark:border-white/10">
          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
            <span className="inline-flex items-center gap-1">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <a
                href={`${activeCanonicalBase}/robots.txt`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 hover:underline"
              >
                <span>robots.txt</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </span>
            <span>·</span>
            <a
              href={`${activeCanonicalBase}/sitemap.xml`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 hover:underline"
            >
              <span>sitemap.xml</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          <button
            type="submit"
            disabled={savingSettings || loading}
            className="cms-btn-primary inline-flex items-center gap-2 rounded-md px-5 py-2 text-xs font-semibold disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{savingSettings ? 'Saving...' : `Save "${scope}" SEO Settings`}</span>
          </button>
        </div>
      </form>

      {/* Per-Post SEO Inspector & Editor */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="glass-panel lg:col-span-5 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              Blog Post SEO ({posts.length})
            </h3>
            <span className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
              Select post to inspect/edit
            </span>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              type="search"
              value={postSearch}
              onChange={(e) => setPostSearch(e.target.value)}
              placeholder="Filter posts by title or slug..."
              className="cms-input w-full rounded-md py-1.5 pl-8 pr-3 text-xs"
            />
          </div>

          <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
            {filteredPosts.map((post) => {
              const isSelected = post.id === selectedPostId;
              const hasSeo = Boolean(post.meta_title?.trim() && post.meta_description?.trim());
              return (
                <button
                  key={post.id}
                  type="button"
                  onClick={() => hydratePostForm(post)}
                  className={`w-full rounded-lg border p-3 text-left transition-colors ${
                    isSelected
                      ? 'border-blue-500/50 bg-blue-500/10'
                      : 'border-zinc-200 hover:bg-zinc-50 dark:border-white/10 dark:hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      {post.title}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px]">
                      {post.seo_locked && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-700 dark:text-amber-300">
                          <Lock className="h-2.5 w-2.5" />
                          Locked
                        </span>
                      )}
                      <span
                        className={`rounded px-1.5 py-0.5 ${
                          hasSeo
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-zinc-200 text-zinc-600 dark:bg-white/10 dark:text-zinc-400'
                        }`}
                      >
                        {hasSeo ? 'SEO Ready' : 'Incomplete'}
                      </span>
                    </div>
                  </div>
                  <p className="mt-1 truncate font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                    /blog/{post.slug}
                  </p>
                </button>
              );
            })}
            {filteredPosts.length === 0 && (
              <p className="py-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
                No blog posts found.
              </p>
            )}
          </div>
        </div>

        <form
          onSubmit={handleSaveSelectedPostSeo}
          className="glass-panel lg:col-span-7 rounded-xl p-6 space-y-4 h-fit"
        >
          {selectedPost ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-3 dark:border-white/10">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {selectedPost.title}
                  </h3>
                  <p className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                    /blog/{selectedPost.slug}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleRegenerateSelectedPostSeo}
                    className="cms-btn-secondary inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Regenerate / Auto-Fill SEO</span>
                  </button>
                </div>
              </div>

              <div className="cms-surface-subtle flex items-center justify-between gap-3 rounded-lg p-3">
                <div className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300">
                  {postSeoLocked ? (
                    <Lock className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                  ) : (
                    <Unlock className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  )}
                  <span>
                    {postSeoLocked
                      ? 'SEO Locked — skipped during auto-fill and bulk regeneration.'
                      : 'Unlocked — empty SEO fields auto-generate when saving this post.'}
                  </span>
                </div>
                <ToggleSwitch
                  checked={postSeoLocked}
                  onChange={() => setPostSeoLocked((v) => !v)}
                  label={postSeoLocked ? 'Locked' : 'Auto'}
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs text-zinc-600 dark:text-zinc-400">Meta Title</label>
                  <span
                    className={`font-mono text-[11px] ${
                      postMetaTitle.length > 60
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    {postMetaTitle.length} / 60 chars
                  </span>
                </div>
                <input
                  type="text"
                  value={postMetaTitle}
                  onChange={(e) => setPostMetaTitle(e.target.value)}
                  placeholder="Concise article title (<= 60 chars)"
                  className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs text-zinc-600 dark:text-zinc-400">
                    Meta Description
                  </label>
                  <span
                    className={`font-mono text-[11px] ${
                      postMetaDescription.length > 160
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    {postMetaDescription.length} / 160 chars
                  </span>
                </div>
                <textarea
                  rows={3}
                  value={postMetaDescription}
                  onChange={(e) => setPostMetaDescription(e.target.value)}
                  placeholder="150–160 character search snippet..."
                  className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs text-zinc-600 dark:text-zinc-400">
                  SEO Keywords (comma-separated)
                </label>
                <input
                  type="text"
                  value={postKeywordsInput}
                  onChange={(e) => setPostKeywordsInput(e.target.value)}
                  placeholder="systems, rust, telemetry, architecture"
                  className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs text-zinc-600 dark:text-zinc-400">
                    OG Image URL
                  </label>
                  <input
                    type="text"
                    value={postOgImage}
                    onChange={(e) => setPostOgImage(e.target.value)}
                    placeholder="/media/b2/blog/covers/..."
                    className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-600 dark:text-zinc-400">
                    Canonical URL
                  </label>
                  <input
                    type="url"
                    value={postCanonicalUrl}
                    onChange={(e) => setPostCanonicalUrl(e.target.value)}
                    placeholder={`${activeCanonicalBase}/blog/${selectedPost.slug}`}
                    className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="flex justify-end border-t border-zinc-200 pt-4 dark:border-white/10">
                <button
                  type="submit"
                  disabled={savingPostSeo}
                  className="cms-btn-primary inline-flex items-center gap-2 rounded-md px-5 py-2 text-xs font-semibold disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{savingPostSeo ? 'Saving...' : 'Save Post SEO'}</span>
                </button>
              </div>
            </>
          ) : (
            <div className="py-12 text-center text-xs text-zinc-500 dark:text-zinc-400">
              Select a blog post on the left to inspect or edit its SEO metadata.
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
