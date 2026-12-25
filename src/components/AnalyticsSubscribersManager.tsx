import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Download,
  Edit3,
  Eye,
  Heart,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';
import {
  getErrorMessage,
  mapBlogPostRow,
  supabase,
  type BlogPost,
} from '@/lib/supabase';
import { useComposer } from '@/context/ComposerContext';

type SubscriberStatusFilter = 'all' | 'confirmed' | 'pending' | 'unsubscribed';
type PostStatusFilter = 'all' | 'published' | 'scheduled' | 'draft' | 'hidden';

interface PostStatRow {
  post_id: string;
  views_count: number;
  likes_count: number;
  updated_at?: string | null;
}

interface SubscriberRow {
  id: string;
  name: string | null;
  email: string;
  status: 'confirmed' | 'pending' | 'unsubscribed';
  consent_version: string | null;
  accepted_privacy_at: string | null;
  accepted_terms_at: string | null;
  accepted_email_policy_at: string | null;
  created_at: string | null;
  confirmed_at: string | null;
  unsubscribed_at: string | null;
}

interface AnalyticsSubscribersManagerProps {
  onOpenPost?: (postId: string) => void;
}

const SUBSCRIBER_SAFE_COLUMNS =
  'id, name, email, status, consent_version, accepted_privacy_at, accepted_terms_at, accepted_email_policy_at, created_at, confirmed_at, unsubscribed_at';

function formatShortDate(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatDateTime(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Neutralizes spreadsheet formula injection (CSV/Excel DDE) by prefixing cells
 * that start with `=`, `+`, `-`, `@`, `\t`, or `\r` with a leading apostrophe,
 * then applies RFC-4180 double-quote escaping.
 */
function sanitizeCsvCell(raw: unknown): string {
  const str = raw === null || raw === undefined ? '' : String(raw);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function AnalyticsSubscribersManager({
  onOpenPost,
}: AnalyticsSubscribersManagerProps) {
  const { pushToast } = useComposer();

  const [loading, setLoading] = useState(true);
  const [analyticsMissing, setAnalyticsMissing] = useState(false);

  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [statsByPost, setStatsByPost] = useState<Record<string, PostStatRow>>({});
  const [totalVisitsAllTime, setTotalVisitsAllTime] = useState(0);
  const [totalVisits30d, setTotalVisits30d] = useState(0);
  const [subscribers, setSubscribers] = useState<SubscriberRow[]>([]);

  const [postSearch, setPostSearch] = useState('');
  const [postFilter, setPostFilter] = useState<PostStatusFilter>('all');
  const [subSearch, setSubSearch] = useState('');
  const [subFilter, setSubFilter] = useState<SubscriberStatusFilter>('all');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 10);

      const [postsRes, statsRes, visitsAllRes, visits30Res, subsRes] = await Promise.all([
        supabase
          .from('blog_posts')
          .select('*')
          .order('published_at', { ascending: false, nullsFirst: false })
          .order('created_at', { ascending: false }),
        supabase
          .from('blog_post_stats')
          .select('post_id, views_count, likes_count, updated_at'),
        supabase
          .from('blog_page_visits')
          .select('visit_date', { count: 'exact', head: true }),
        supabase
          .from('blog_page_visits')
          .select('visit_date', { count: 'exact', head: true })
          .gte('visit_date', thirtyDaysAgo),
        supabase
          .from('subscribers')
          .select(SUBSCRIBER_SAFE_COLUMNS)
          .order('created_at', { ascending: false }),
      ]);

      if (postsRes.error) {
        pushToast('error', getErrorMessage(postsRes.error, 'Failed to load blog posts.'));
      } else if (Array.isArray(postsRes.data)) {
        setPosts(
          postsRes.data.map((row) => mapBlogPostRow(row as Record<string, unknown>))
        );
      }

      const statsErrCode = (statsRes.error as { code?: string } | null)?.code;
      const visitsErrCode = (visitsAllRes.error as { code?: string } | null)?.code;
      const missingTables =
        statsErrCode === '42P01' ||
        statsErrCode === 'PGRST205' ||
        visitsErrCode === '42P01' ||
        visitsErrCode === 'PGRST205' ||
        /blog_post_stats|blog_page_visits/i.test(statsRes.error?.message || '') ||
        /blog_post_stats|blog_page_visits/i.test(visitsAllRes.error?.message || '');

      setAnalyticsMissing(missingTables);

      if (!statsRes.error && Array.isArray(statsRes.data)) {
        const map: Record<string, PostStatRow> = {};
        for (const row of statsRes.data) {
          const r = row as Partial<PostStatRow> & { post_id: string };
          map[String(r.post_id)] = {
            post_id: String(r.post_id),
            views_count: Number(r.views_count || 0),
            likes_count: Number(r.likes_count || 0),
            updated_at: r.updated_at ?? null,
          };
        }
        setStatsByPost(map);
      } else {
        setStatsByPost({});
      }

      setTotalVisitsAllTime(!visitsAllRes.error ? visitsAllRes.count ?? 0 : 0);
      setTotalVisits30d(!visits30Res.error ? visits30Res.count ?? 0 : 0);

      if (subsRes.error) {
        pushToast(
          'error',
          getErrorMessage(subsRes.error, 'Failed to load subscribers list.')
        );
      } else if (Array.isArray(subsRes.data)) {
        setSubscribers(subsRes.data as SubscriberRow[]);
      }
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const totals = useMemo(() => {
    let views = 0;
    let likes = 0;
    for (const s of Object.values(statsByPost)) {
      views += Number(s.views_count || 0);
      likes += Number(s.likes_count || 0);
    }
    const confirmed = subscribers.filter((s) => s.status === 'confirmed').length;
    const pending = subscribers.filter((s) => s.status === 'pending').length;
    const unsubscribed = subscribers.filter((s) => s.status === 'unsubscribed').length;
    return {
      views,
      likes,
      confirmed,
      pending,
      unsubscribed,
      totalSubscribers: subscribers.length,
    };
  }, [statsByPost, subscribers]);

  const postRows = useMemo(() => {
    const q = postSearch.trim().toLowerCase();
    return posts
      .map((post) => {
        const stat = statsByPost[post.id];
        const views = stat?.views_count ?? 0;
        const likes = stat?.likes_count ?? 0;
        const likeRate = views > 0 ? (likes / views) * 100 : 0;
        return { post, views, likes, likeRate };
      })
      .filter(({ post }) => {
        if (postFilter === 'hidden' && !post.is_hidden) return false;
        if (postFilter === 'published' && (post.status !== 'published' || post.is_hidden)) {
          return false;
        }
        if (postFilter === 'scheduled' && post.status !== 'scheduled') return false;
        if (postFilter === 'draft' && post.status !== 'draft') return false;
        if (!q) return true;
        return (
          post.title.toLowerCase().includes(q) ||
          post.slug.toLowerCase().includes(q) ||
          post.tags.some((t) => t.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        if (b.views !== a.views) return b.views - a.views;
        if (b.likes !== a.likes) return b.likes - a.likes;
        const tA = new Date(a.post.published_at || a.post.created_at || 0).getTime();
        const tB = new Date(b.post.published_at || b.post.created_at || 0).getTime();
        return tB - tA;
      });
  }, [posts, statsByPost, postFilter, postSearch]);

  const filteredSubscribers = useMemo(() => {
    const q = subSearch.trim().toLowerCase();
    return subscribers.filter((sub) => {
      if (subFilter !== 'all' && sub.status !== subFilter) return false;
      if (!q) return true;
      return (
        (sub.name || '').toLowerCase().includes(q) ||
        sub.email.toLowerCase().includes(q) ||
        (sub.consent_version || '').toLowerCase().includes(q)
      );
    });
  }, [subscribers, subFilter, subSearch]);

  const handleExportCsv = () => {
    if (filteredSubscribers.length === 0) {
      pushToast('info', 'No subscribers match the current filter to export.');
      return;
    }

    const headers = [
      'name',
      'email',
      'status',
      'consent_version',
      'accepted_privacy_at',
      'accepted_terms_at',
      'accepted_email_policy_at',
      'created_at',
      'confirmed_at',
      'unsubscribed_at',
    ];

    const lines = [
      headers.map((h) => sanitizeCsvCell(h)).join(','),
      ...filteredSubscribers.map((row) =>
        [
          row.name ?? '',
          row.email,
          row.status,
          row.consent_version ?? '',
          row.accepted_privacy_at ?? '',
          row.accepted_terms_at ?? '',
          row.accepted_email_policy_at ?? '',
          row.created_at ?? '',
          row.confirmed_at ?? '',
          row.unsubscribed_at ?? '',
        ]
          .map((cell) => sanitizeCsvCell(cell))
          .join(',')
      ),
    ];

    const blob = new Blob([lines.join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `subscribers-${subFilter}-${dateStamp}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    pushToast(
      'success',
      `Exported ${filteredSubscribers.length} subscriber${
        filteredSubscribers.length === 1 ? '' : 's'
      } (tokens excluded).`
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-xl p-5">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-zinc-900 dark:text-zinc-100">
            <BarChart3 className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <span>Analytics &amp; Subscribers</span>
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
            Privacy-safe blog engagement counters (SHA-256 anonymous hashes) and double opt-in
            subscriber consent records. Raw tokens are never exposed.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className="cms-btn-secondary inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>Refresh</span>
        </button>
      </div>

      {analyticsMissing && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-900 dark:text-amber-200">
          <p className="font-semibold">
            Blog analytics tables are not yet created in Supabase.
          </p>
          <p className="mt-1 opacity-90">
            Apply{' '}
            <code className="font-mono">
              supabase/migrations/202612250007_blog_analytics_and_engagement.sql
            </code>{' '}
            to populate `/blog` visits, post views, and likes. Subscribers management below is
            already live.
          </p>
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="glass-panel rounded-xl p-5 space-y-1">
          <p className="font-mono text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            /blog Unique Visits
          </p>
          <p className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
            {loading ? '—' : totalVisitsAllTime.toLocaleString()}
          </p>
          <p className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
            {loading ? 'Loading...' : `${totalVisits30d.toLocaleString()} in last 30 days`}
          </p>
        </div>

        <div className="glass-panel rounded-xl p-5 space-y-1">
          <p className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Total Post Views</span>
          </p>
          <p className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
            {loading ? '—' : totals.views.toLocaleString()}
          </p>
          <p className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
            Across {posts.length} article{posts.length === 1 ? '' : 's'}
          </p>
        </div>

        <div className="glass-panel rounded-xl p-5 space-y-1">
          <p className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            <Heart className="h-3.5 w-3.5 text-rose-500" aria-hidden="true" />
            <span>Total Likes</span>
          </p>
          <p className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
            {loading ? '—' : totals.likes.toLocaleString()}
          </p>
          <p className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
            {totals.views > 0
              ? `${((totals.likes / totals.views) * 100).toFixed(1)}% overall like rate`
              : '0.0% overall like rate'}
          </p>
        </div>

        <div className="glass-panel rounded-xl p-5 space-y-1">
          <p className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            <Users className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>Confirmed Subscribers</span>
          </p>
          <p className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
            {loading ? '—' : totals.confirmed.toLocaleString()}
          </p>
          <p className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
            {totals.totalSubscribers} total record{totals.totalSubscribers === 1 ? '' : 's'}
          </p>
        </div>
      </div>

      {/* Section A: Per-Post Analytics Table */}
      <section className="glass-panel rounded-xl p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Per-Post Performance
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Sorted by unique views descending.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {(['all', 'published', 'scheduled', 'draft', 'hidden'] as PostStatusFilter[]).map(
                (f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setPostFilter(f)}
                    className={`rounded-md px-2.5 py-1 font-mono text-[10px] capitalize ${
                      postFilter === f ? 'cms-tab-active' : 'cms-tab'
                    }`}
                  >
                    {f}
                  </button>
                )
              )}
            </div>

            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={postSearch}
                onChange={(e) => setPostSearch(e.target.value)}
                placeholder="Search posts..."
                className="cms-input w-48 rounded-md py-1.5 pl-8 pr-2.5 text-xs"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-200 font-mono text-[10px] uppercase tracking-wider text-zinc-500 dark:border-white/10 dark:text-zinc-400">
                <th className="py-2.5 pr-4 font-medium">Title</th>
                <th className="py-2.5 pr-4 font-medium">Status</th>
                <th className="py-2.5 pr-4 text-right font-medium">Views</th>
                <th className="py-2.5 pr-4 text-right font-medium">Likes</th>
                <th className="py-2.5 pr-4 text-right font-medium">Like Rate</th>
                <th className="py-2.5 pr-4 font-medium">Published</th>
                <th className="py-2.5 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200/70 dark:divide-white/10">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-zinc-500 dark:text-zinc-400">
                    Loading post analytics...
                  </td>
                </tr>
              ) : postRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-zinc-500 dark:text-zinc-400">
                    No blog posts match the current filter.
                  </td>
                </tr>
              ) : (
                postRows.map(({ post, views, likes, likeRate }) => {
                  const statusLabel = post.is_hidden ? 'Hidden' : post.status;
                  const statusTone = post.is_hidden
                    ? 'text-red-700 bg-red-500/10 border-red-500/20 dark:text-red-300'
                    : post.status === 'published'
                      ? 'text-emerald-700 bg-emerald-500/10 border-emerald-500/20 dark:text-emerald-300'
                      : post.status === 'scheduled'
                        ? 'text-blue-700 bg-blue-500/10 border-blue-500/20 dark:text-blue-300'
                        : 'text-zinc-600 bg-zinc-500/10 border-zinc-500/20 dark:text-zinc-300';

                  return (
                    <tr key={post.id} className="hover:bg-zinc-50/70 dark:hover:bg-white/[0.02]">
                      <td className="py-3 pr-4">
                        <p className="max-w-[260px] truncate font-medium text-zinc-900 dark:text-zinc-100">
                          {post.title}
                        </p>
                        <p className="max-w-[260px] truncate font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                          /blog/{post.slug}
                        </p>
                      </td>
                      <td className="py-3 pr-4">
                        <span
                          className={`inline-block rounded-full border px-2 py-0.5 font-mono text-[10px] capitalize ${statusTone}`}
                        >
                          {statusLabel}
                        </span>
                      </td>
                      <td className="py-3 pr-4 text-right font-mono text-zinc-900 dark:text-zinc-100">
                        {views.toLocaleString()}
                      </td>
                      <td className="py-3 pr-4 text-right font-mono text-zinc-900 dark:text-zinc-100">
                        {likes.toLocaleString()}
                      </td>
                      <td className="py-3 pr-4 text-right font-mono text-zinc-600 dark:text-zinc-400">
                        {likeRate.toFixed(1)}%
                      </td>
                      <td className="py-3 pr-4 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                        {formatShortDate(post.published_at || post.created_at)}
                      </td>
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          onClick={() => onOpenPost?.(post.id)}
                          className="cms-btn-secondary inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium"
                        >
                          <Edit3 className="h-3 w-3" aria-hidden="true" />
                          <span>Open Post</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section B: Subscribers Management & CSV Export */}
      <section className="glass-panel rounded-xl p-5 space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Newsletter Subscribers
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Read-only audit view with consent timestamps. Tokens (`confirm_token`,
              `unsubscribe_token`) are never queried or exported.
            </p>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={loading || filteredSubscribers.length === 0}
            className="cms-btn-primary inline-flex items-center justify-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export CSV ({filteredSubscribers.length})</span>
          </button>
        </div>

        {/* Status Breakdown Pills & Search */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: 'all', label: 'Total', count: totals.totalSubscribers },
                { key: 'confirmed', label: 'Confirmed', count: totals.confirmed },
                { key: 'pending', label: 'Pending', count: totals.pending },
                { key: 'unsubscribed', label: 'Unsubscribed', count: totals.unsubscribed },
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setSubFilter(item.key)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-mono text-[11px] ${
                  subFilter === item.key ? 'cms-tab-active' : 'cms-tab'
                }`}
              >
                <span>{item.label}</span>
                <span className="opacity-75">({item.count})</span>
              </button>
            ))}
          </div>

          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={subSearch}
              onChange={(e) => setSubSearch(e.target.value)}
              placeholder="Search name, email, consent..."
              className="cms-input w-64 max-w-full rounded-md py-1.5 pl-8 pr-2.5 text-xs"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-200 font-mono text-[10px] uppercase tracking-wider text-zinc-500 dark:border-white/10 dark:text-zinc-400">
                <th className="py-2.5 pr-4 font-medium">Name</th>
                <th className="py-2.5 pr-4 font-medium">Email</th>
                <th className="py-2.5 pr-4 font-medium">Status</th>
                <th className="py-2.5 pr-4 font-medium">Consent</th>
                <th className="py-2.5 pr-4 font-medium">Privacy Accepted</th>
                <th className="py-2.5 pr-4 font-medium">Terms Accepted</th>
                <th className="py-2.5 pr-4 font-medium">Email Policy</th>
                <th className="py-2.5 pr-4 font-medium">Created</th>
                <th className="py-2.5 pr-4 font-medium">Confirmed</th>
                <th className="py-2.5 font-medium">Unsubscribed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200/70 dark:divide-white/10">
              {loading ? (
                <tr>
                  <td colSpan={10} className="py-8 text-center text-zinc-500 dark:text-zinc-400">
                    Loading subscribers...
                  </td>
                </tr>
              ) : filteredSubscribers.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-8 text-center text-zinc-500 dark:text-zinc-400">
                    No subscribers match the current filter.
                  </td>
                </tr>
              ) : (
                filteredSubscribers.map((sub) => {
                  const tone =
                    sub.status === 'confirmed'
                      ? 'text-emerald-700 bg-emerald-500/10 border-emerald-500/20 dark:text-emerald-300'
                      : sub.status === 'pending'
                        ? 'text-amber-700 bg-amber-500/10 border-amber-500/20 dark:text-amber-300'
                        : 'text-zinc-600 bg-zinc-500/10 border-zinc-500/20 dark:text-zinc-300';

                  return (
                    <tr key={sub.id} className="hover:bg-zinc-50/70 dark:hover:bg-white/[0.02]">
                      <td className="py-3 pr-4 font-medium text-zinc-900 dark:text-zinc-100">
                        {sub.name?.trim() || '—'}
                      </td>
                      <td className="py-3 pr-4 font-mono text-[11px] text-zinc-700 dark:text-zinc-300">
                        {sub.email}
                      </td>
                      <td className="py-3 pr-4">
                        <span
                          className={`inline-block rounded-full border px-2 py-0.5 font-mono text-[10px] capitalize ${tone}`}
                        >
                          {sub.status}
                        </span>
                      </td>
                      <td className="py-3 pr-4 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                        {sub.consent_version || '—'}
                      </td>
                      <td className="py-3 pr-4 font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                        {formatDateTime(sub.accepted_privacy_at)}
                      </td>
                      <td className="py-3 pr-4 font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                        {formatDateTime(sub.accepted_terms_at)}
                      </td>
                      <td className="py-3 pr-4 font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                        {formatDateTime(sub.accepted_email_policy_at)}
                      </td>
                      <td className="py-3 pr-4 font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                        {formatDateTime(sub.created_at)}
                      </td>
                      <td className="py-3 pr-4 font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                        {formatDateTime(sub.confirmed_at)}
                      </td>
                      <td className="py-3 font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                        {formatDateTime(sub.unsubscribed_at)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
