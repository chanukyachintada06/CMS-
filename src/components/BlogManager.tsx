import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarClock,
  Clock,
  Edit3,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Lock,
  MessageSquare,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Star,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import {
  PORTFOLIO_URL,
  countWords,
  createDefaultSeoSettings,
  getErrorMessage,
  isSafeExternalUrl,
  isSafeHttpsUrl,
  mapBlogPostRow,
  mapSeoSettingsRow,
  recordAdminAuditLog,
  supabase,
  uploadPublicPortfolioAsset,
  type BlogGiscusConfig,
  type BlogPost,
  type BlogPostStatus,
  type SeoSettings,
} from '@/lib/supabase';
import { uploadBlogMediaToB2 } from '@/lib/b2';
import { extractPlainTextFromBlog, sanitizeBlogHtml } from '@/utils/blogContent';
import { generateBlogPostSeo } from '@/utils/seoGenerator';
import { syncLinkedSkillsByName } from '@/lib/skillGraph';
import { toMaskedMediaUrl } from '@/utils/mediaUrl';
import { useComposer } from '@/context/ComposerContext';
import { usePortfolio } from '@/context/PortfolioContext';
import { ToggleSwitch } from '@/components/ToggleSwitch';
import { EnhanceWithAiControl } from '@/components/EnhanceWithAiControl';
import { BlogRichEditor } from '@/components/BlogRichEditor';
import { SkillCombobox } from '@/components/SkillCombobox';

type BlogSubTab = 'posts' | 'giscus';
type PostFilter = 'all' | 'published' | 'scheduled' | 'draft' | 'hidden';

function slugifyTitle(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function isoToLocalDatetimeInput(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function localDatetimeInputToIso(localValue: string): string | null {
  if (!localValue.trim()) return null;
  const d = new Date(localValue);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

const DEFAULT_GISCUS: BlogGiscusConfig = {
  id: 1,
  enabled: false,
  repo: '',
  repo_id: '',
  category: 'Announcements',
  category_id: '',
};

export interface BlogManagerProps {
  initialEditPostId?: string | null;
  onConsumedInitialPost?: () => void;
}

export function BlogManager({
  initialEditPostId,
  onConsumedInitialPost,
}: BlogManagerProps = {}) {
  const { pushToast } = useComposer();
  const { refreshPortfolio } = usePortfolio();

  const [subTab, setSubTab] = useState<BlogSubTab>('posts');
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(true);
  const [filter, setFilter] = useState<PostFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyToggleKey, setBusyToggleKey] = useState<string | null>(null);

  // Post form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [subtitle, setSubtitle] = useState('');
  const [excerpt, setExcerpt] = useState('');
  const [content, setContent] = useState('');
  const [coverImageUrl, setCoverImageUrl] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [readingMinutes, setReadingMinutes] = useState(3);
  const [status, setStatus] = useState<BlogPostStatus>('draft');
  const [scheduledForLocal, setScheduledForLocal] = useState('');
  const [isHidden, setIsHidden] = useState(false);
  const [allowComments, setAllowComments] = useState(true);
  const [isFeatured, setIsFeatured] = useState(false);
  const [notifySubscribers, setNotifySubscribers] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [savingPost, setSavingPost] = useState(false);

  // Per-post SEO state (auto-filled on save unless seoLocked is true)
  const [globalSeo, setGlobalSeo] = useState<SeoSettings>(() =>
    createDefaultSeoSettings('global')
  );
  const [metaTitle, setMetaTitle] = useState('');
  const [metaDescription, setMetaDescription] = useState('');
  const [seoKeywordsInput, setSeoKeywordsInput] = useState('');
  const [seoOgImage, setSeoOgImage] = useState('');
  const [canonicalUrl, setCanonicalUrl] = useState('');
  const [seoLocked, setSeoLocked] = useState(false);
  const [showSeoPanel, setShowSeoPanel] = useState(false);

  // Giscus state
  const [giscus, setGiscus] = useState<BlogGiscusConfig>(DEFAULT_GISCUS);
  const [loadingGiscus, setLoadingGiscus] = useState(true);
  const [savingGiscus, setSavingGiscus] = useState(false);

  const promoteDueScheduledPosts = useCallback(
    async (currentList: BlogPost[]): Promise<BlogPost[]> => {
      const nowMs = Date.now();
      const duePosts = currentList.filter((p) => {
        if (p.status !== 'scheduled' || p.is_hidden || !p.scheduled_for) return false;
        const schedMs = new Date(p.scheduled_for).getTime();
        return Number.isFinite(schedMs) && schedMs <= nowMs;
      });

      if (duePosts.length === 0) return currentList;

      const updatedById = new Map<string, BlogPost>();
      for (const due of duePosts) {
        const pubAt = due.published_at || due.scheduled_for || new Date().toISOString();
        const nowIso = new Date().toISOString();
        const { error } = await supabase
          .from('blog_posts')
          .update({
            status: 'published',
            is_published: true,
            published_at: pubAt,
            updated_at: nowIso,
          })
          .eq('id', due.id);

        if (!error) {
          updatedById.set(due.id, {
            ...due,
            status: 'published',
            is_published: true,
            published_at: pubAt,
            updated_at: nowIso,
          });
          void recordAdminAuditLog({
            action: 'blog_post_scheduled_published',
            targetTable: 'blog_posts',
            details: `Auto-published scheduled post "${due.title}"`,
          });
        }
      }

      if (updatedById.size === 0) return currentList;

      if (editingId && updatedById.has(editingId)) {
        setStatus('published');
      }

      pushToast(
        'success',
        updatedById.size === 1
          ? `Scheduled post "${Array.from(updatedById.values())[0].title}" is now published.`
          : `${updatedById.size} scheduled posts are now published.`
      );
      void refreshPortfolio();

      return currentList.map((row) => updatedById.get(row.id) || row);
    },
    [editingId, pushToast, refreshPortfolio]
  );

  const loadBlogData = useCallback(async () => {
    setLoadingPosts(true);
    setLoadingGiscus(true);
    try {
      const [postsRes, giscusRes, seoRes] = await Promise.all([
        supabase
          .from('blog_posts')
          .select('*')
          .order('is_featured', { ascending: false })
          .order('created_at', { ascending: false }),
        supabase
          .from('blog_giscus_config')
          .select('*')
          .eq('id', 1)
          .maybeSingle(),
        supabase
          .from('seo_settings')
          .select('*')
          .eq('scope_key', 'global')
          .maybeSingle(),
      ]);

      if (!seoRes.error && seoRes.data) {
        setGlobalSeo(mapSeoSettingsRow(seoRes.data as Record<string, unknown>));
      }

      if (postsRes.error) {
        pushToast('error', getErrorMessage(postsRes.error, 'Failed to load blog posts.'));
      } else if (Array.isArray(postsRes.data)) {
        const mapped = postsRes.data.map((r) =>
          mapBlogPostRow(r as Record<string, unknown>)
        );
        const promoted = await promoteDueScheduledPosts(mapped);
        setPosts(promoted);
      }

      if (giscusRes.error) {
        pushToast('error', getErrorMessage(giscusRes.error, 'Failed to load Giscus config.'));
      } else if (giscusRes.data) {
        const g = giscusRes.data as Partial<BlogGiscusConfig>;
        setGiscus({
          id: 1,
          enabled: Boolean(g.enabled),
          repo: g.repo || '',
          repo_id: g.repo_id || '',
          category: g.category || 'Announcements',
          category_id: g.category_id || '',
          updated_at: g.updated_at,
        });
      }
    } finally {
      setLoadingPosts(false);
      setLoadingGiscus(false);
    }
  }, [promoteDueScheduledPosts, pushToast]);

  useEffect(() => {
    loadBlogData();
  }, [loadBlogData]);

  // Periodically promote scheduled posts whose publish timestamp has arrived
  useEffect(() => {
    const hasPendingScheduled = posts.some(
      (p) => p.status === 'scheduled' && !p.is_hidden && Boolean(p.scheduled_for)
    );
    if (!hasPendingScheduled) return;

    const intervalId = window.setInterval(async () => {
      const next = await promoteDueScheduledPosts(posts);
      if (next !== posts) {
        setPosts(next);
      }
    }, 15000);

    return () => window.clearInterval(intervalId);
  }, [posts, promoteDueScheduledPosts]);

  const resetPostForm = () => {
    setEditingId(null);
    setTitle('');
    setSlug('');
    setSlugTouched(false);
    setSubtitle('');
    setExcerpt('');
    setContent('');
    setCoverImageUrl('');
    setTagsInput('');
    setReadingMinutes(3);
    setStatus('draft');
    setScheduledForLocal('');
    setIsHidden(false);
    setAllowComments(true);
    setIsFeatured(false);
    setNotifySubscribers(false);
    setMetaTitle('');
    setMetaDescription('');
    setSeoKeywordsInput('');
    setSeoOgImage('');
    setCanonicalUrl('');
    setSeoLocked(false);
  };

  const loadPostIntoEditor = useCallback((post: BlogPost) => {
    setEditingId(post.id);
    setTitle(post.title);
    setSlug(post.slug);
    setSlugTouched(true);
    setSubtitle(post.subtitle || '');
    setExcerpt(post.excerpt || '');
    setContent(post.content || '');
    setCoverImageUrl(post.cover_image_url || '');
    setTagsInput(post.tags.join(', '));
    setReadingMinutes(post.reading_time_minutes || 3);
    setStatus(post.status);
    setScheduledForLocal(isoToLocalDatetimeInput(post.scheduled_for));
    setIsHidden(post.is_hidden);
    setAllowComments(post.allow_comments);
    setIsFeatured(post.is_featured);
    setNotifySubscribers(false);
    setMetaTitle(post.meta_title || '');
    setMetaDescription(post.meta_description || '');
    setSeoKeywordsInput((post.seo_keywords ?? []).join(', '));
    setSeoOgImage(post.og_image || '');
    setCanonicalUrl(post.canonical_url || '');
    setSeoLocked(Boolean(post.seo_locked));
    setSubTab('posts');
  }, []);

  useEffect(() => {
    if (!initialEditPostId || loadingPosts) return;
    const match = posts.find((p) => p.id === initialEditPostId);
    if (match) {
      loadPostIntoEditor(match);
      onConsumedInitialPost?.();
    }
  }, [initialEditPostId, loadingPosts, posts, loadPostIntoEditor, onConsumedInitialPost]);

  const handleRegeneratePostSeo = () => {
    const cleanTitle = title.trim();
    const cleanSlug = slugifyTitle(slug || cleanTitle);
    if (!cleanTitle) {
      pushToast('error', 'Enter a post title before generating SEO.');
      return;
    }
    const tags = tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const generated = generateBlogPostSeo({
      title: cleanTitle,
      subtitle: subtitle.trim() || null,
      excerpt: excerpt.trim(),
      content,
      slug: cleanSlug,
      cover_image_url: coverImageUrl.trim() || null,
      tags,
      seoSettings: globalSeo,
      forceRegenerate: true,
    });
    setMetaTitle(generated.meta_title);
    setMetaDescription(generated.meta_description);
    setSeoKeywordsInput(generated.seo_keywords.join(', '));
    setSeoOgImage(generated.og_image || '');
    setCanonicalUrl(generated.canonical_url);
    setShowSeoPanel(true);
    pushToast('info', 'Regenerated SEO metadata for this post.');
  };

  const handleTitleChange = (nextTitle: string) => {
    setTitle(nextTitle);
    if (!slugTouched && !editingId) {
      setSlug(slugifyTitle(nextTitle));
    }
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadingCover(true);
    try {
      const b2Res = await uploadBlogMediaToB2(file, 'cover');
      setCoverImageUrl(b2Res.url);
      pushToast('success', 'Uploaded cover image to Backblaze B2.');
    } catch {
      try {
        const publicUrl = await uploadPublicPortfolioAsset(file, 'blog');
        setCoverImageUrl(publicUrl);
        pushToast(
          'success',
          'Uploaded cover image to Supabase portfolio-assets/blog/ (B2 fallback).'
        );
      } catch (fallbackErr) {
        pushToast('error', getErrorMessage(fallbackErr, 'Cover image upload failed.'));
      }
    } finally {
      setUploadingCover(false);
    }
  };

  const handleEstimateReadingTime = () => {
    const plain = extractPlainTextFromBlog(content);
    const words = countWords(`${title} ${subtitle} ${excerpt} ${plain}`);
    const mins = Math.max(1, Math.ceil(words / 200));
    setReadingMinutes(mins);
    pushToast('info', `Estimated ~${mins} min read (${words} words).`);
  };

  const handleSavePost = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    const cleanSlug = slugifyTitle(slug || cleanTitle);
    if (!cleanTitle || !cleanSlug) {
      pushToast('error', 'Title and valid URL slug are required.');
      return;
    }

    const scheduledIso =
      status === 'scheduled' ? localDatetimeInputToIso(scheduledForLocal) : null;
    if (status === 'scheduled' && !scheduledIso) {
      pushToast('error', 'Select a valid publish date and time when scheduling a post.');
      return;
    }

    const existingPost = editingId ? posts.find((p) => p.id === editingId) : null;
    const tags = tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const sanitizedContent = sanitizeBlogHtml(content);
    const isDueNow =
      status === 'scheduled' &&
      !isHidden &&
      scheduledIso !== null &&
      new Date(scheduledIso).getTime() <= Date.now();
    const effectiveStatus: BlogPostStatus = isDueNow ? 'published' : status;
    const isPublishedBool = effectiveStatus === 'published';

    const existingSeoKeywords = seoKeywordsInput
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);
    const resolvedSeo = generateBlogPostSeo({
      title: cleanTitle,
      subtitle: subtitle.trim() || null,
      excerpt: excerpt.trim(),
      content: sanitizedContent,
      slug: cleanSlug,
      cover_image_url: coverImageUrl.trim() || null,
      tags,
      existing: {
        meta_title: metaTitle,
        meta_description: metaDescription,
        seo_keywords: existingSeoKeywords,
        og_image: seoOgImage,
        canonical_url: canonicalUrl,
        seo_locked: seoLocked,
      },
      seoSettings: globalSeo,
      forceRegenerate: false,
    });

    const payload = {
      title: cleanTitle,
      slug: cleanSlug,
      subtitle: subtitle.trim() || null,
      excerpt: excerpt.trim(),
      content: sanitizedContent,
      cover_image_url: coverImageUrl.trim() || null,
      tags,
      reading_time_minutes: Math.max(1, Number(readingMinutes) || 3),
      allow_comments: allowComments,
      status: effectiveStatus,
      scheduled_for: scheduledIso,
      is_hidden: isHidden,
      is_published: isPublishedBool,
      is_featured: isFeatured,
      published_at: isPublishedBool
        ? existingPost?.published_at || scheduledIso || new Date().toISOString()
        : effectiveStatus === 'scheduled'
          ? scheduledIso
          : null,
      meta_title: resolvedSeo.meta_title || null,
      meta_description: resolvedSeo.meta_description || null,
      seo_keywords: resolvedSeo.seo_keywords,
      og_image: resolvedSeo.og_image,
      canonical_url: resolvedSeo.canonical_url || null,
      seo_locked: seoLocked,
      updated_at: new Date().toISOString(),
    };

    setSavingPost(true);
    try {
      const { data, error } = editingId
        ? await supabase
            .from('blog_posts')
            .update(payload)
            .eq('id', editingId)
            .select()
            .single()
        : await supabase.from('blog_posts').insert(payload).select().single();

      if (error) throw error;

      void recordAdminAuditLog({
        action: editingId ? 'blog_post_updated' : 'blog_post_created',
        targetTable: 'blog_posts',
        details: `${editingId ? 'Updated' : 'Created'} post "${cleanTitle}" (status=${status}, hidden=${isHidden})`,
      });
      pushToast('success', editingId ? 'Blog post updated.' : 'Blog post created.');
      if (data) {
        const savedPost = mapBlogPostRow(data as Record<string, unknown>);
        await syncLinkedSkillsByName(
          { table: 'blog_skills', fkColumn: 'blog_post_id' },
          savedPost.id,
          tags
        );
        if (isPublishedBool && !isHidden && notifySubscribers) {
          try {
            const { data: broadcastData, error: broadcastErr } =
              await supabase.functions.invoke<{
                ok?: boolean;
                sent?: number;
                failed?: number;
                message?: string;
                error?: string;
              }>('notify-subscribers', {
                body: { post_id: savedPost.id },
              });
            if (broadcastErr || broadcastData?.ok === false) {
              pushToast(
                'error',
                broadcastData?.error ||
                  getErrorMessage(
                    broadcastErr,
                    'Post saved, but subscriber email broadcast failed.'
                  )
              );
            } else {
              pushToast(
                'success',
                broadcastData?.message || 'Subscriber email alerts sent.'
              );
            }
          } catch (broadcastEx) {
            pushToast(
              'error',
              getErrorMessage(
                broadcastEx,
                'Post saved, but subscriber email broadcast failed.'
              )
            );
          } finally {
            setNotifySubscribers(false);
          }
        }
        loadPostIntoEditor(savedPost);
      }
      await loadBlogData();
      await refreshPortfolio();
    } catch (err) {
      pushToast('error', getErrorMessage(err, 'Failed to save blog post.'));
    } finally {
      setSavingPost(false);
    }
  };

  const handleQuickToggle = async (
    post: BlogPost,
    field: 'is_hidden' | 'is_featured' | 'allow_comments' | 'publish_toggle'
  ) => {
    const lockKey = `post:${post.id}:${field}`;
    if (busyToggleKey === lockKey) return;

    const patch: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    let optimisticPost: BlogPost;
    if (field === 'publish_toggle') {
      const nextPub = post.status !== 'published';
      const nextStatus: BlogPostStatus = nextPub ? 'published' : 'draft';
      const nextPubAt = nextPub ? post.published_at || new Date().toISOString() : null;
      patch.status = nextStatus;
      patch.is_published = nextPub;
      patch.published_at = nextPubAt;
      patch.scheduled_for = null;
      optimisticPost = {
        ...post,
        status: nextStatus,
        is_published: nextPub,
        published_at: nextPubAt,
        scheduled_for: null,
      };
    } else {
      const nextVal = !post[field];
      patch[field] = nextVal;
      optimisticPost = { ...post, [field]: nextVal };
    }

    setBusyToggleKey(lockKey);
    setPosts((prev) => prev.map((row) => (row.id === post.id ? optimisticPost : row)));
    if (editingId === post.id) {
      setStatus(optimisticPost.status);
      setIsHidden(optimisticPost.is_hidden);
      setAllowComments(optimisticPost.allow_comments);
      setIsFeatured(optimisticPost.is_featured);
      setScheduledForLocal(isoToLocalDatetimeInput(optimisticPost.scheduled_for));
    }

    try {
      const { error } = await supabase
        .from('blog_posts')
        .update(patch)
        .eq('id', post.id);
      if (error) throw error;

      void recordAdminAuditLog({
        action: 'blog_post_toggled',
        targetTable: 'blog_posts',
        details: `Updated "${post.title}" (${field})`,
      });
      pushToast('success', `Updated "${post.title}".`);
      await refreshPortfolio();
    } catch (err) {
      setPosts((prev) => prev.map((row) => (row.id === post.id ? post : row)));
      if (editingId === post.id) {
        setStatus(post.status);
        setIsHidden(post.is_hidden);
        setAllowComments(post.allow_comments);
        setIsFeatured(post.is_featured);
        setScheduledForLocal(isoToLocalDatetimeInput(post.scheduled_for));
      }
      pushToast('error', getErrorMessage(err, 'Failed to update blog post.'));
    } finally {
      setBusyToggleKey(null);
    }
  };

  const handleDeletePost = async (post: BlogPost) => {
    const { error } = await supabase.from('blog_posts').delete().eq('id', post.id);
    if (error) {
      pushToast('error', getErrorMessage(error, 'Failed to delete post.'));
      return;
    }
    if (editingId === post.id) {
      resetPostForm();
    }
    setConfirmDeleteId(null);
    void recordAdminAuditLog({
      action: 'blog_post_deleted',
      targetTable: 'blog_posts',
      details: `Deleted blog post "${post.title}" (${post.slug})`,
    });
    pushToast('info', 'Blog post deleted.');
    await loadBlogData();
    await refreshPortfolio();
  };

  const handleSaveGiscus = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingGiscus(true);
    try {
      const payload = {
        id: 1,
        enabled: giscus.enabled,
        repo: giscus.repo.trim(),
        repo_id: giscus.repo_id.trim(),
        category: giscus.category.trim() || 'Announcements',
        category_id: giscus.category_id.trim(),
        updated_at: new Date().toISOString(),
      };
      const { error } = await supabase
        .from('blog_giscus_config')
        .upsert(payload, { onConflict: 'id' });

      if (error) throw error;

      void recordAdminAuditLog({
        action: 'blog_giscus_saved',
        targetTable: 'blog_giscus_config',
        details: `Updated Giscus config (enabled=${payload.enabled}, repo=${payload.repo || 'unset'})`,
      });
      pushToast('success', 'Saved Giscus comments configuration.');
      await loadBlogData();
      await refreshPortfolio();
    } catch (err) {
      pushToast('error', getErrorMessage(err, 'Failed to save Giscus config.'));
    } finally {
      setSavingGiscus(false);
    }
  };

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return posts.filter((p) => {
      if (filter === 'published' && (p.status !== 'published' || p.is_hidden)) return false;
      if (filter === 'scheduled' && p.status !== 'scheduled') return false;
      if (filter === 'draft' && p.status !== 'draft') return false;
      if (filter === 'hidden' && !p.is_hidden) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        p.excerpt.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [posts, filter, searchQuery]);

  const giscusReadyForPublic =
    giscus.enabled &&
    Boolean(giscus.repo.trim()) &&
    Boolean(giscus.repo_id.trim()) &&
    Boolean(giscus.category_id.trim());

  const maskedCoverPreview = toMaskedMediaUrl(coverImageUrl);

  return (
    <div className="space-y-6">
      {/* Header & Sub-tabs */}
      <div className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-xl p-5">
        <div>
          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            Blog &amp; Technical Writing Manager
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
            Rich formatting editor, Backblaze B2 media, post scheduling, instant hide controls &amp;
            Giscus discussions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('posts')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium ${
              subTab === 'posts' ? 'cms-tab-active' : 'cms-tab'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Articles ({posts.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('giscus')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium ${
              subTab === 'giscus' ? 'cms-tab-active' : 'cms-tab'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Giscus Comments</span>
          </button>
          <button
            type="button"
            onClick={loadBlogData}
            className="cms-btn-secondary inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {subTab === 'posts' ? (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left: Posts List */}
          <div className="lg:col-span-5 space-y-3">
            <div className="glass-panel rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  {(['all', 'published', 'scheduled', 'draft', 'hidden'] as PostFilter[]).map(
                    (f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setFilter(f)}
                        className={`rounded-md px-2 py-1 font-mono text-[10px] capitalize ${
                          filter === f ? 'cms-tab-active' : 'cms-tab'
                        }`}
                      >
                        {f}
                      </button>
                    )
                  )}
                </div>
                <button
                  type="button"
                  onClick={resetPostForm}
                  className="cms-btn-primary inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-semibold"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>New Post</span>
                </button>
              </div>

              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter posts by title, slug, or tag..."
                className="cms-input w-full rounded-md px-3 py-1.5 text-xs"
              />
            </div>

            {loadingPosts ? (
              <div className="glass-panel rounded-xl p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
                Loading blog posts...
              </div>
            ) : filteredPosts.length === 0 ? (
              <div className="glass-panel rounded-xl p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
                No blog posts match the current filter.
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredPosts.map((post) => {
                  const active = editingId === post.id;
                  const statusTone =
                    post.is_hidden
                      ? 'text-red-700 dark:text-red-400'
                      : post.status === 'published'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : post.status === 'scheduled'
                          ? 'text-blue-700 dark:text-blue-400'
                          : 'text-zinc-600 dark:text-zinc-400';

                  return (
                    <div
                      key={post.id}
                      className={`glass-panel rounded-xl p-4 space-y-3 transition-engineered ${
                        active ? 'ring-1 ring-zinc-900 dark:ring-white/30' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
                            <span className={`capitalize ${statusTone}`}>
                              {post.is_hidden ? 'Hidden' : post.status}
                            </span>
                            {post.status === 'scheduled' && post.scheduled_for && (
                              <>
                                <span className="text-zinc-400">·</span>
                                <span className="text-zinc-500 dark:text-zinc-400">
                                  {new Date(post.scheduled_for).toLocaleString()}
                                </span>
                              </>
                            )}
                            <span className="text-zinc-400">·</span>
                            <span className="text-zinc-500 dark:text-zinc-400">
                              {post.reading_time_minutes} min
                            </span>
                            {post.is_featured && (
                              <>
                                <span className="text-zinc-400">·</span>
                                <span className="text-amber-700 dark:text-amber-300">
                                  Featured
                                </span>
                              </>
                            )}
                          </div>
                          <h3 className="mt-1 truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                            {post.title}
                          </h3>
                          <p className="truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                            /blog/{post.slug}
                          </p>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {post.status === 'published' &&
                            !post.is_hidden &&
                            isSafeExternalUrl(PORTFOLIO_URL) && (
                              <a
                                href={`${PORTFOLIO_URL.replace(/\/$/, '')}/blog/${post.slug}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={`Open /blog/${post.slug}`}
                                className="cms-btn-secondary rounded p-1.5"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            )}
                          <button
                            type="button"
                            onClick={() => loadPostIntoEditor(post)}
                            aria-label={`Edit ${post.title}`}
                            className="cms-btn-secondary rounded p-1.5"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          {confirmDeleteId === post.id ? (
                            <button
                              type="button"
                              onClick={() => handleDeletePost(post)}
                              className="rounded border border-red-500/30 bg-red-500/15 px-2 py-1 font-mono text-[11px] text-red-700 dark:text-red-300"
                            >
                              Confirm
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(post.id)}
                              aria-label={`Delete ${post.title}`}
                              className="cms-btn-secondary rounded p-1.5 hover:text-red-600 dark:hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-zinc-200 pt-2.5 dark:border-white/10">
                        <div className="flex flex-wrap items-center gap-3">
                          <ToggleSwitch
                            checked={!post.is_hidden}
                            disabled={busyToggleKey === `post:${post.id}:is_hidden`}
                            onChange={() => handleQuickToggle(post, 'is_hidden')}
                            label={post.is_hidden ? 'Hidden' : 'Visible'}
                          />
                          <ToggleSwitch
                            checked={post.allow_comments}
                            disabled={busyToggleKey === `post:${post.id}:allow_comments`}
                            onChange={() => handleQuickToggle(post, 'allow_comments')}
                            label="Comments"
                          />
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyToggleKey === `post:${post.id}:publish_toggle`}
                            onClick={() => handleQuickToggle(post, 'publish_toggle')}
                            className={`rounded-md px-2 py-1 font-mono text-[11px] ${
                              post.status === 'published' ? 'cms-tab-active' : 'cms-tab'
                            }`}
                          >
                            {post.status === 'published' ? 'Published' : 'Publish'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickToggle(post, 'is_featured')}
                            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-mono text-[11px] ${
                              post.is_featured ? 'cms-tab-active' : 'cms-tab'
                            }`}
                          >
                            <Star className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Rich Post Editor Form */}
          <form
            onSubmit={handleSavePost}
            className="glass-panel lg:col-span-7 rounded-xl p-6 space-y-4 h-fit"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-3 dark:border-white/10">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {editingId ? 'Edit Blog Post' : 'Create Blog Post'}
              </h3>
              {editingId && (
                <button
                  type="button"
                  onClick={resetPostForm}
                  className="cms-btn-secondary inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs"
                >
                  <X className="h-3 w-3" />
                  <span>New Draft</span>
                </button>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs text-zinc-600 dark:text-zinc-400">Title</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => handleTitleChange(e.target.value)}
                  placeholder="Zero-Trust Telemetry at Edge Scale"
                  className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs text-zinc-600 dark:text-zinc-400">
                  URL Slug (/blog/...)
                </label>
                <input
                  type="text"
                  required
                  value={slug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setSlug(e.target.value);
                  }}
                  placeholder="zero-trust-telemetry-edge-scale"
                  className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">
                Subtitle (optional)
              </label>
              <input
                type="text"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                placeholder="Designing deterministic packet inspection without tail-latency spikes"
                className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <SkillCombobox
                  label="Tags & Skills"
                  selected={tagsInput
                    .split(',')
                    .map((t) => t.trim())
                    .filter(Boolean)}
                  onChange={(next) => setTagsInput(next.join(', '))}
                  defaultCategory="Security"
                  placeholder="Search or create skills/tags (e.g., eBPF, Metasploit, Rust)..."
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-1">
                  <label className="text-xs text-zinc-600 dark:text-zinc-400">
                    Read Time (min)
                  </label>
                  <button
                    type="button"
                    onClick={handleEstimateReadingTime}
                    className="inline-flex items-center gap-1 font-mono text-[10px] text-zinc-700 hover:underline dark:text-zinc-300"
                    title="Auto-calculate from word count"
                  >
                    <Clock className="h-2.5 w-2.5" aria-hidden="true" />
                    <span>Auto</span>
                  </button>
                </div>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={readingMinutes}
                  onChange={(e) => setReadingMinutes(Number(e.target.value))}
                  className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs"
                />
              </div>
            </div>

            {/* Cover Image Upload (Backblaze B2 primary + Supabase fallback) */}
            <div className="cms-surface-subtle space-y-2.5 rounded-lg p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Cover Image (Backblaze B2 / `/media/` Masked)
                </label>
                <div className="flex items-center gap-2">
                  {coverImageUrl && (
                    <button
                      type="button"
                      onClick={() => setCoverImageUrl('')}
                      className="cms-btn-secondary inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px]"
                    >
                      <X className="h-3 w-3" />
                      <span>Clear</span>
                    </button>
                  )}
                  <label className="cms-btn-secondary inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium">
                    <Upload className="h-3 w-3" aria-hidden="true" />
                    <span>{uploadingCover ? 'Uploading...' : 'Upload to B2'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      disabled={uploadingCover}
                      onChange={handleCoverUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <input
                type="text"
                value={coverImageUrl}
                onChange={(e) => setCoverImageUrl(e.target.value)}
                placeholder="https://... or /media/blog/..."
                className="cms-input w-full rounded-md px-3 py-1.5 font-mono text-xs"
              />

              {coverImageUrl && (
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {isSafeHttpsUrl(coverImageUrl) && (
                    <img
                      src={coverImageUrl}
                      alt="Cover preview"
                      className="h-16 w-28 rounded-md border border-zinc-200 object-cover dark:border-white/10"
                    />
                  )}
                  <div className="min-w-0 flex-1 text-[11px]">
                    <p className="inline-flex items-center gap-1 font-medium text-zinc-700 dark:text-zinc-300">
                      <ImageIcon className="h-3 w-3" aria-hidden="true" />
                      <span>Resolved public URL:</span>
                    </p>
                    <p className="mt-0.5 truncate font-mono text-zinc-500 dark:text-zinc-400">
                      {maskedCoverPreview || '—'}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Excerpt with Enhance with AI */}
            <div>
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">Excerpt</label>
              <textarea
                rows={2}
                value={excerpt}
                onChange={(e) => setExcerpt(e.target.value)}
                placeholder="Concise summary displayed on /blog cards and link previews..."
                className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
              />
              <EnhanceWithAiControl
                value={excerpt}
                fieldContext={`Blog post excerpt (1-2 crisp sentences)${title ? ` for "${title}"` : ''}`}
                defaultTone="concise"
                onApply={setExcerpt}
              />
            </div>

            {/* Rich Text Formatting Editor + Live Preview + B2 Inline Images + Enhance with AI */}
            <BlogRichEditor value={content} onChange={setContent} postTitle={title} />

            {/* Scheduling, Visibility & Comments Controls */}
            <div className="cms-surface-subtle space-y-3 rounded-lg p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <CalendarClock className="h-3.5 w-3.5 text-zinc-700 dark:text-zinc-300" />
                  <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    Publishing &amp; Scheduling
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  {(['draft', 'scheduled', 'published'] as BlogPostStatus[]).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setStatus(opt)}
                      className={`rounded-md px-3 py-1 font-mono text-[11px] capitalize ${
                        status === opt ? 'cms-tab-active' : 'cms-tab'
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>

              {status === 'scheduled' && (
                <div>
                  <label className="block text-[11px] text-zinc-600 dark:text-zinc-400">
                    Schedule Publish Date &amp; Time (local timezone)
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={scheduledForLocal}
                    onChange={(e) => setScheduledForLocal(e.target.value)}
                    className="cms-input mt-1 w-full rounded-md px-3 py-1.5 font-mono text-xs sm:w-auto"
                  />
                  <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                    Post stays hidden until this timestamp passes (unless &quot;Hide Post&quot; is
                    enabled).
                  </p>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-5 border-t border-zinc-200 pt-3 dark:border-white/10">
                <ToggleSwitch
                  checked={!isHidden}
                  onChange={() => setIsHidden((v) => !v)}
                  label={isHidden ? 'Hidden from Public' : 'Publicly Visible'}
                />
                <ToggleSwitch
                  checked={allowComments}
                  onChange={() => setAllowComments((v) => !v)}
                  label={allowComments ? 'Comments On' : 'Comments Off'}
                />
                <ToggleSwitch
                  checked={isFeatured}
                  onChange={() => setIsFeatured((v) => !v)}
                  label="Featured"
                />
              </div>

              <div className="border-t border-zinc-200 pt-3 dark:border-white/10">
                <ToggleSwitch
                  checked={notifySubscribers}
                  onChange={() => setNotifySubscribers((v) => !v)}
                  disabled={status !== 'published' || isHidden}
                  label="Send email alert to confirmed subscribers"
                />
                <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                  Defaults to OFF on edits to prevent accidental re-sends. Only triggers when
                  status is Published and the post is publicly visible.
                </p>
              </div>
            </div>

            {/* Automatic SEO Metadata (auto-filled on save unless locked) */}
            <div className="cms-surface-subtle space-y-3 rounded-lg p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowSeoPanel((v) => !v)}
                  className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100"
                >
                  <Globe className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                  <span>
                    SEO Metadata ({seoLocked ? 'Locked' : 'Auto-fills on save'})
                  </span>
                </button>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleRegeneratePostSeo}
                    className="cms-btn-secondary inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-medium"
                  >
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                    <span>Regenerate / Auto-Fill SEO</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSeoPanel((v) => !v)}
                    className="font-mono text-[11px] text-zinc-500 hover:underline dark:text-zinc-400"
                  >
                    {showSeoPanel ? 'Hide' : 'Edit'}
                  </button>
                </div>
              </div>

              {showSeoPanel && (
                <div className="space-y-3 border-t border-zinc-200 pt-3 dark:border-white/10">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                      {seoLocked ? (
                        <Lock className="h-3 w-3 text-amber-600 dark:text-amber-400" />
                      ) : (
                        <Unlock className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                      )}
                      Lock SEO to prevent auto-regeneration
                    </span>
                    <ToggleSwitch
                      checked={seoLocked}
                      onChange={() => setSeoLocked((v) => !v)}
                      label={seoLocked ? 'Locked' : 'Auto'}
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] text-zinc-600 dark:text-zinc-400">
                        Meta Title
                      </label>
                      <span className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                        {metaTitle.length}/60
                      </span>
                    </div>
                    <input
                      type="text"
                      value={metaTitle}
                      onChange={(e) => setMetaTitle(e.target.value)}
                      placeholder="Auto-generated from title on save..."
                      className="cms-input mt-1 w-full rounded-md px-3 py-1.5 text-xs"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] text-zinc-600 dark:text-zinc-400">
                        Meta Description
                      </label>
                      <span className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                        {metaDescription.length}/160
                      </span>
                    </div>
                    <textarea
                      rows={2}
                      value={metaDescription}
                      onChange={(e) => setMetaDescription(e.target.value)}
                      placeholder="Auto-generated from excerpt/content on save..."
                      className="cms-input mt-1 w-full rounded-md px-3 py-1.5 text-xs"
                    />
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-[11px] text-zinc-600 dark:text-zinc-400">
                        SEO Keywords (comma-separated)
                      </label>
                      <input
                        type="text"
                        value={seoKeywordsInput}
                        onChange={(e) => setSeoKeywordsInput(e.target.value)}
                        placeholder="Auto-extracted from tags & body..."
                        className="cms-input mt-1 w-full rounded-md px-3 py-1.5 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-600 dark:text-zinc-400">
                        Canonical URL
                      </label>
                      <input
                        type="url"
                        value={canonicalUrl}
                        onChange={(e) => setCanonicalUrl(e.target.value)}
                        placeholder="https://www.chanukyachintada.xyz/blog/..."
                        className="cms-input mt-1 w-full rounded-md px-3 py-1.5 font-mono text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] text-zinc-600 dark:text-zinc-400">
                      OG Image URL
                    </label>
                    <input
                      type="text"
                      value={seoOgImage}
                      onChange={(e) => setSeoOgImage(e.target.value)}
                      placeholder="Defaults to cover image or global OG image..."
                      className="cms-input mt-1 w-full rounded-md px-3 py-1.5 font-mono text-xs"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingPost}
                className="cms-btn-primary inline-flex items-center gap-2 rounded-md px-5 py-2 text-xs font-semibold disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {savingPost
                    ? 'Saving...'
                    : editingId
                      ? 'Update Blog Post'
                      : 'Save Blog Post'}
                </span>
              </button>
            </div>
          </form>
        </div>
      ) : (
        /* Giscus Comments Settings */
        <form
          onSubmit={handleSaveGiscus}
          className="glass-panel rounded-xl p-6 space-y-5 max-w-3xl"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-white/10">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Giscus Comments Configuration (`public.blog_giscus_config`)
              </h3>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                Backed by GitHub Discussions. Comments stay cleanly hidden on portfolio posts until
                enabled and required IDs are set.
              </p>
            </div>

            <ToggleSwitch
              checked={giscus.enabled}
              onChange={() =>
                setGiscus((prev) => ({ ...prev, enabled: !prev.enabled }))
              }
              label={giscus.enabled ? 'Comments Enabled' : 'Comments Disabled'}
            />
          </div>

          <div
            className={`rounded-lg border p-3.5 text-xs ${
              giscusReadyForPublic
                ? 'border-emerald-600/25 bg-emerald-500/10 text-emerald-800 dark:border-emerald-400/25 dark:text-emerald-300'
                : 'border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-zinc-400'
            }`}
          >
            {loadingGiscus
              ? 'Loading Giscus configuration...'
              : giscusReadyForPublic
                ? `Active: Giscus widget will render on posts where "Comments On" is enabled (${giscus.repo}).`
                : 'Standby: Giscus is currently hidden on public articles until Enabled is ON and Repo, Repo ID, and Category ID are populated.'}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">
                GitHub Repository (`owner/repo`)
              </label>
              <input
                type="text"
                value={giscus.repo}
                onChange={(e) => setGiscus((p) => ({ ...p, repo: e.target.value }))}
                placeholder="chanukya/portfolio-discussions"
                className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs"
              />
            </div>

            <div>
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">
                Repository ID (`data-repo-id`)
              </label>
              <input
                type="text"
                value={giscus.repo_id}
                onChange={(e) => setGiscus((p) => ({ ...p, repo_id: e.target.value }))}
                placeholder="R_kgDO..."
                className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs"
              />
            </div>

            <div>
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">
                Discussion Category
              </label>
              <input
                type="text"
                value={giscus.category}
                onChange={(e) => setGiscus((p) => ({ ...p, category: e.target.value }))}
                placeholder="Announcements"
                className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs"
              />
            </div>

            <div>
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">
                Category ID (`data-category-id`)
              </label>
              <input
                type="text"
                value={giscus.category_id}
                onChange={(e) => setGiscus((p) => ({ ...p, category_id: e.target.value }))}
                placeholder="DIC_kwDO..."
                className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 pt-4 dark:border-white/10">
            <a
              href="https://giscus.app"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-mono text-xs text-zinc-600 hover:underline dark:text-zinc-400"
            >
              <span>Generate Repo &amp; Category IDs at giscus.app</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>

            <button
              type="submit"
              disabled={savingGiscus}
              className="cms-btn-primary inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs font-semibold disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{savingGiscus ? 'Saving...' : 'Save Giscus Settings'}</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
