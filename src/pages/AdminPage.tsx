import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { Session } from '@supabase/supabase-js';
import {
  Award,
  BarChart3,
  BookOpen,
  Bot,
  ExternalLink,
  Eye,
  FolderKanban,
  Globe,
  Inbox,
  Lock,
  LogOut,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  UserCog,
} from 'lucide-react';
import {
  CMS_AUTH_STORAGE_KEY,
  CMS_TAB_CLOSED_KEY,
  PORTFOLIO_URL,
  getErrorMessage,
  isSafeExternalUrl,
  recordAdminAuditLog,
  supabase,
} from '@/lib/supabase';
import { useComposer } from '@/context/ComposerContext';
import { ThemeToggle } from '@/context/ThemeContext';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { NotificationsCenter } from '@/components/NotificationsCenter';
import { useIdleTimeout } from '@/hooks/useIdleTimeout';

const VisibilityManager = lazy(() =>
  import('@/components/VisibilityManager').then((m) => ({ default: m.VisibilityManager }))
);
const ProjectsManager = lazy(() =>
  import('@/components/ProjectsManager').then((m) => ({ default: m.ProjectsManager }))
);
const AchievementsManager = lazy(() =>
  import('@/components/AchievementsManager').then((m) => ({
    default: m.AchievementsManager,
  }))
);
const ProfileSkillsManager = lazy(() =>
  import('@/components/ProfileSkillsManager').then((m) => ({
    default: m.ProfileSkillsManager,
  }))
);
const InboxManager = lazy(() =>
  import('@/components/InboxManager').then((m) => ({ default: m.InboxManager }))
);
const CmsPreviewSandbox = lazy(() =>
  import('@/components/CmsPreviewSandbox').then((m) => ({ default: m.CmsPreviewSandbox }))
);
const LegalManager = lazy(() =>
  import('@/components/LegalManager').then((m) => ({ default: m.LegalManager }))
);
const BlogManager = lazy(() =>
  import('@/components/BlogManager').then((m) => ({ default: m.BlogManager }))
);
const AnalyticsSubscribersManager = lazy(() =>
  import('@/components/AnalyticsSubscribersManager').then((m) => ({
    default: m.AnalyticsSubscribersManager,
  }))
);
const ChatbotTrainerManager = lazy(() =>
  import('@/components/ChatbotTrainerManager').then((m) => ({
    default: m.ChatbotTrainerManager,
  }))
);
const SeoManager = lazy(() =>
  import('@/components/SeoManager').then((m) => ({ default: m.SeoManager }))
);
const AdminProfilePage = lazy(() =>
  import('@/pages/AdminProfilePage').then((m) => ({ default: m.AdminProfilePage }))
);

function ManagerLoadingFallback() {
  return (
    <div className="glass-panel rounded-xl p-8 space-y-3 animate-pulse">
      <div className="h-4 w-48 rounded bg-zinc-200 dark:bg-white/10" />
      <div className="h-28 rounded-lg bg-zinc-100 dark:bg-white/5" />
    </div>
  );
}

type Workspace =
  | 'visibility'
  | 'projects'
  | 'achievements'
  | 'profile'
  | 'blog'
  | 'analytics'
  | 'chatbot'
  | 'seo'
  | 'legal'
  | 'inbox'
  | 'security';

export function AdminPage() {
  const navigate = useNavigate();
  const { pushToast } = useComposer();
  const [searchParams, setSearchParams] = useSearchParams();
  const [session, setSession] = useState<Session | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [previewMode, setPreviewMode] = useState(
    () => searchParams.get('preview') === '1'
  );
  const [workspace, setWorkspace] = useState<Workspace>('visibility');
  const [blogEditPostId, setBlogEditPostId] = useState<string | null>(null);

  // Auth form state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    // Tab-close / Ctrl+Shift+T protection:
    // On pagehide we mark the tab as closed. Chrome restores sessionStorage on Ctrl+Shift+T,
    // so if the navigation type is not 'reload' and the closed marker is present, force re-auth.
    const handleUnloadMark = () => {
      try {
        window.sessionStorage.setItem(CMS_TAB_CLOSED_KEY, '1');
      } catch {
        // ignore storage errors
      }
    };

    const initializeSession = async () => {
      try {
        const navEntries = performance.getEntriesByType?.(
          'navigation'
        ) as PerformanceNavigationTiming[];
        const navType = navEntries?.[0]?.type || 'navigate';
        const wasClosed = window.sessionStorage.getItem(CMS_TAB_CLOSED_KEY) === '1';
        window.sessionStorage.removeItem(CMS_TAB_CLOSED_KEY);

        if (wasClosed && navType !== 'reload') {
          window.sessionStorage.removeItem(CMS_AUTH_STORAGE_KEY);
          await supabase.auth.signOut({ scope: 'local' });
          if (active) {
            setSession(null);
            setCheckingSession(false);
          }
          return;
        }
      } catch {
        // proceed to standard session check
      }

      const { data } = await supabase.auth.getSession();
      if (active) {
        setSession(data.session);
        setCheckingSession(false);
      }
    };

    window.addEventListener('pagehide', handleUnloadMark);
    window.addEventListener('beforeunload', handleUnloadMark);
    void initializeSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      if (event === 'PASSWORD_RECOVERY') {
        navigate('/reset-password', { replace: true });
      }
    });

    return () => {
      active = false;
      window.removeEventListener('pagehide', handleUnloadMark);
      window.removeEventListener('beforeunload', handleUnloadMark);
      subscription.unsubscribe();
    };
  }, [navigate]);

  const handleIdleSignOut = useCallback(async () => {
    await recordAdminAuditLog({
      action: 'admin_idle_timeout',
      targetTable: 'auth.sessions',
      details: 'Signed out automatically after 15 minutes of inactivity',
    });
    try {
      window.sessionStorage.removeItem(CMS_AUTH_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    await supabase.auth.signOut();
    setSession(null);
    pushToast('info', 'Signed out after 15 minutes of inactivity.');
    navigate('/login', { replace: true });
  }, [navigate, pushToast]);

  const handleExtendSession = useCallback(async () => {
    try {
      await supabase.auth.refreshSession();
    } catch {
      // best-effort token renewal
    }
    pushToast('success', 'Session extended.');
  }, [pushToast]);

  const {
    showWarning: showIdleWarning,
    remainingSeconds: idleRemainingSeconds,
    staySignedIn,
  } = useIdleTimeout({
    enabled: Boolean(session),
    onTimeout: handleIdleSignOut,
    onExtend: handleExtendSession,
  });

  const enterPreview = () => {
    setPreviewMode(true);
    setSearchParams({ preview: '1' }, { replace: true });
  };

  const exitPreview = () => {
    setPreviewMode(false);
    setSearchParams({}, { replace: true });
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setResetMessage(null);
    setSigningIn(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) {
        throw error;
      }
      setPassword('');
      setPreviewMode(false);
      void recordAdminAuditLog({
        action: 'admin_sign_in',
        targetTable: 'auth.sessions',
        details: 'Signed in via email/password',
        adminEmail: email.trim(),
      });
      pushToast('success', 'Signed in to Admin CMS.');
    } catch (err) {
      setAuthError(getErrorMessage(err, 'Authentication failed.'));
    } finally {
      setSigningIn(false);
    }
  };

  const handleForgotPassword = async () => {
    setAuthError(null);
    setResetMessage(null);
    const trimmedEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      const msg = 'Enter your valid Admin Email first to receive a password reset link.';
      setAuthError(msg);
      pushToast('error', msg);
      return;
    }

    setSendingReset(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(trimmedEmail, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error) {
        throw error;
      }
      const msg = `Password reset link sent to ${trimmedEmail}. Check your inbox.`;
      setResetMessage(msg);
      pushToast('success', msg);
    } catch (err) {
      const msg = getErrorMessage(err, 'Failed to send password reset email.');
      setAuthError(msg);
      pushToast('error', msg);
    } finally {
      setSendingReset(false);
    }
  };

  const handleSignOut = async () => {
    await recordAdminAuditLog({
      action: 'admin_sign_out',
      targetTable: 'auth.sessions',
      details: 'Signed out of Admin CMS',
      adminEmail: session?.user?.email,
    });
    await supabase.auth.signOut();
    pushToast('info', 'Signed out.');
  };

  const cmsTopBar = (
    <header className="cms-header sticky top-0 z-30">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3 sm:gap-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-zinc-200 bg-zinc-900 font-mono text-[11px] font-semibold text-white dark:border-white/15 dark:bg-zinc-100 dark:text-zinc-900">
              C
            </span>
            <span className="whitespace-nowrap text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              Chanukya Portfolio CMS
            </span>
          </div>
          {isSafeExternalUrl(PORTFOLIO_URL) && (
            <>
              <span className="text-zinc-300 dark:text-white/20" aria-hidden="true">
                /
              </span>
              <a
                href={PORTFOLIO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-zinc-500 transition-engineered hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
              >
                <span>View Live Portfolio</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          {session && (
            <NotificationsCenter
              onNavigateWorkspace={(target) => setWorkspace(target)}
            />
          )}
          <ThemeToggle />

          {session ? (
            <button
              type="button"
              onClick={handleSignOut}
              className="cms-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          ) : (
            previewMode && (
              <button
                type="button"
                onClick={exitPreview}
                className="cms-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>Admin Sign In</span>
              </button>
            )
          )}
        </div>
      </div>
    </header>
  );

  if (checkingSession) {
    return (
      <div className="cms-shell">
        {cmsTopBar}
        <main className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:px-8">
          <div className="glass-panel mx-auto max-w-md rounded-xl p-8 text-center text-sm text-zinc-500 dark:text-zinc-400">
            Verifying session...
          </div>
        </main>
      </div>
    );
  }

  if (!session && previewMode) {
    return (
      <div className="cms-shell">
        {cmsTopBar}
        <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
          <ErrorBoundary>
            <Suspense fallback={<ManagerLoadingFallback />}>
              <CmsPreviewSandbox onExitPreview={exitPreview} />
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="cms-shell">
        {cmsTopBar}
        <main className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:px-8">
          <div className="glass-panel mx-auto max-w-md rounded-xl p-6 sm:p-8">
            <div className="flex items-center gap-2 text-zinc-600 dark:text-zinc-400">
              <Lock className="h-4 w-4" aria-hidden="true" />
              <span className="font-mono text-xs uppercase tracking-wider">Protected CMS Gate</span>
            </div>
            <h1 className="mt-3 text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              Admin Sign In
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
              Authenticate with your Supabase Admin credentials to manage portfolio
              visibility, projects, achievements, profile copy, and inbox messages.
            </p>

            <form onSubmit={handleSignIn} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="admin-email"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Admin Email
                </label>
                <input
                  id="admin-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@domain.com"
                  className="cms-input mt-1.5 w-full rounded-md px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="admin-password"
                    className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    Password
                  </label>
                </div>
                <input
                  id="admin-password"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="cms-input mt-1.5 w-full rounded-md px-3.5 py-2.5 text-sm"
                />
                <div className="mt-2 flex justify-end">
                  <button
                    type="button"
                    disabled={sendingReset}
                    onClick={handleForgotPassword}
                    className="font-mono text-[11px] text-zinc-600 underline-offset-4 transition-engineered hover:text-zinc-900 hover:underline disabled:opacity-50 dark:text-zinc-400 dark:hover:text-zinc-100"
                  >
                    {sendingReset ? 'Sending reset link...' : 'Forgot Password?'}
                  </button>
                </div>
              </div>

              {resetMessage && (
                <p role="status" className="text-xs text-emerald-700 dark:text-emerald-400">
                  {resetMessage}
                </p>
              )}

              {authError && (
                <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                  {authError}
                </p>
              )}

              <button
                type="submit"
                disabled={signingIn}
                className="cms-btn-primary w-full rounded-md px-4 py-2.5 text-sm font-semibold disabled:opacity-50"
              >
                {signingIn ? 'Authenticating...' : 'Sign In'}
              </button>
            </form>

            <div className="mt-6 border-t border-zinc-200 pt-5 dark:border-white/10">
              <button
                type="button"
                onClick={enterPreview}
                className="cms-btn-secondary inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-md px-4 py-2.5 text-xs font-medium"
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Preview CMS Dashboard (Demo UI)</span>
              </button>
              <p className="mt-2 text-center font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                Read-only local UI sandbox · No database access
              </p>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="cms-shell">
      {cmsTopBar}
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-12 lg:px-8">
        <div className="mb-8 flex flex-col justify-between gap-4 border-b border-zinc-200 pb-6 dark:border-white/10">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
              Portfolio CMS
            </h1>
            <p className="mt-1 font-mono text-xs text-zinc-500 dark:text-zinc-400">
              Authenticated session · {session.user.email}
            </p>
          </div>

          {/* 6 Dashboard Tabs */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setWorkspace('visibility')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-medium ${
                workspace === 'visibility' ? 'cms-tab-active' : 'cms-tab'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Visibility &amp; Layout</span>
            </button>

            <button
              type="button"
              onClick={() => setWorkspace('projects')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-medium ${
                workspace === 'projects' ? 'cms-tab-active' : 'cms-tab'
              }`}
            >
              <FolderKanban className="h-3.5 w-3.5" />
              <span>Projects</span>
            </button>

            <button
              type="button"
              onClick={() => setWorkspace('achievements')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-medium ${
                workspace === 'achievements' ? 'cms-tab-active' : 'cms-tab'
              }`}
            >
              <Award className="h-3.5 w-3.5" />
              <span>Achievements &amp; Publications</span>
            </button>

            <button
              type="button"
              onClick={() => setWorkspace('profile')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-medium ${
                workspace === 'profile' ? 'cms-tab-active' : 'cms-tab'
              }`}
            >
              <UserCog className="h-3.5 w-3.5" />
              <span>Profile, Bio &amp; Skills</span>
            </button>

            <button
              type="button"
              onClick={() => setWorkspace('blog')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-medium ${
                workspace === 'blog' ? 'cms-tab-active' : 'cms-tab'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>Blog</span>
            </button>

            <button
              type="button"
              onClick={() => setWorkspace('analytics')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-medium ${
                workspace === 'analytics' ? 'cms-tab-active' : 'cms-tab'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              <span>Analytics &amp; Subscribers</span>
            </button>

            <button
              type="button"
              onClick={() => setWorkspace('chatbot')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-medium ${
                workspace === 'chatbot' ? 'cms-tab-active' : 'cms-tab'
              }`}
            >
              <Bot className="h-3.5 w-3.5" />
              <span>Chatbot Trainer</span>
            </button>

            <button
              type="button"
              onClick={() => setWorkspace('seo')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-medium ${
                workspace === 'seo' ? 'cms-tab-active' : 'cms-tab'
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              <span>SEO &amp; Search Console</span>
            </button>

            <button
              type="button"
              onClick={() => setWorkspace('legal')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-medium ${
                workspace === 'legal' ? 'cms-tab-active' : 'cms-tab'
              }`}
            >
              <Scale className="h-3.5 w-3.5" />
              <span>Legal &amp; Policies</span>
            </button>

            <button
              type="button"
              onClick={() => setWorkspace('inbox')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-medium ${
                workspace === 'inbox' ? 'cms-tab-active' : 'cms-tab'
              }`}
            >
              <Inbox className="h-3.5 w-3.5" />
              <span>In-Site Mail Inbox</span>
            </button>

            <button
              type="button"
              onClick={() => setWorkspace('security')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-medium ${
                workspace === 'security' ? 'cms-tab-active' : 'cms-tab'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Profile &amp; Security</span>
            </button>
          </div>
        </div>

        <ErrorBoundary>
          <Suspense fallback={<ManagerLoadingFallback />}>
            {workspace === 'visibility' && <VisibilityManager />}
            {workspace === 'projects' && <ProjectsManager />}
            {workspace === 'achievements' && <AchievementsManager />}
            {workspace === 'profile' && <ProfileSkillsManager />}
            {workspace === 'blog' && (
              <BlogManager
                initialEditPostId={blogEditPostId}
                onConsumedInitialPost={() => setBlogEditPostId(null)}
              />
            )}
            {workspace === 'analytics' && (
              <AnalyticsSubscribersManager
                onOpenPost={(postId) => {
                  setBlogEditPostId(postId);
                  setWorkspace('blog');
                }}
              />
            )}
            {workspace === 'chatbot' && <ChatbotTrainerManager />}
            {workspace === 'seo' && <SeoManager />}
            {workspace === 'legal' && <LegalManager />}
            {workspace === 'inbox' && <InboxManager />}
            {workspace === 'security' && <AdminProfilePage session={session} />}
          </Suspense>
        </ErrorBoundary>
      </main>

      {showIdleWarning && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="idle-warning-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
        >
          <div className="glass-panel w-full max-w-md rounded-xl p-6 shadow-2xl space-y-4">
            <div className="space-y-1">
              <h2
                id="idle-warning-title"
                className="text-base font-semibold text-zinc-900 dark:text-zinc-100"
              >
                Session Expiring Soon
              </h2>
              <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                You have been inactive for 14 minutes. For security, you will be signed out
                automatically in{' '}
                <strong className="font-mono text-zinc-900 dark:text-zinc-100">
                  {idleRemainingSeconds}s
                </strong>
                .
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={handleSignOut}
                className="cms-btn-secondary rounded-md px-3.5 py-2 text-xs font-medium"
              >
                Sign Out Now
              </button>
              <button
                type="button"
                onClick={staySignedIn}
                className="cms-btn-primary rounded-md px-4 py-2 text-xs font-semibold"
              >
                Stay Signed In
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default AdminPage;
