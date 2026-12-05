import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import {
  Activity,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  getErrorMessage,
  recordAdminAuditLog,
  supabase,
  type AdminAuditLog,
} from '@/lib/supabase';
import { useComposer } from '@/context/ComposerContext';
import { ThemeToggle, useCmsTheme } from '@/context/ThemeContext';
import { GeminiVaultMemorySection } from '@/components/GeminiVaultMemorySection';
import { B2StorageBackupSection } from '@/components/B2StorageBackupSection';

interface AdminProfilePageProps {
  session: Session;
}

function formatDateTime(value?: string | number | null): string {
  if (!value) return '—';
  const date = typeof value === 'number' ? new Date(value * 1000) : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString();
}

export function AdminProfilePage({ session }: AdminProfilePageProps) {
  const { pushToast } = useComposer();
  const { theme, setTheme } = useCmsTheme();

  const [user, setUser] = useState<User>(session.user);
  const [liveSession, setLiveSession] = useState<Session>(session);
  const [loadingAuth, setLoadingAuth] = useState(true);

  // Quick security actions state
  const [sendingReset, setSendingReset] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [updatingPassword, setUpdatingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  // Audit logs state
  const [logs, setLogs] = useState<AdminAuditLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [refreshingLogs, setRefreshingLogs] = useState(false);
  const [logsMissingTable, setLogsMissingTable] = useState(false);
  const [logSearch, setLogSearch] = useState('');
  const [actionFilter, setActionFilter] = useState<string>('all');

  const loadAuthDetails = useCallback(async () => {
    setLoadingAuth(true);
    try {
      const [userRes, sessionRes] = await Promise.all([
        supabase.auth.getUser(),
        supabase.auth.getSession(),
      ]);
      if (userRes.data.user) {
        setUser(userRes.data.user);
      }
      if (sessionRes.data.session) {
        setLiveSession(sessionRes.data.session);
      }
    } finally {
      setLoadingAuth(false);
    }
  }, []);

  const loadAuditLogs = useCallback(
    async (manual = false) => {
      if (manual) {
        setRefreshingLogs(true);
      } else {
        setLoadingLogs(true);
      }

      try {
        const { data, error } = await supabase
          .from('admin_audit_logs')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(100);

        if (error) {
          const code = (error as { code?: string }).code;
          if (
            code === '42P01' ||
            code === 'PGRST205' ||
            /admin_audit_logs/i.test(error.message)
          ) {
            setLogsMissingTable(true);
            setLogs([]);
            return;
          }
          pushToast('error', getErrorMessage(error, 'Failed to load audit logs.'));
          return;
        }

        setLogsMissingTable(false);
        setLogs((data as AdminAuditLog[]) || []);
        if (manual) {
          pushToast('info', 'Security logs refreshed.');
        }
      } catch (err) {
        pushToast('error', getErrorMessage(err, 'Failed to load audit logs.'));
      } finally {
        setLoadingLogs(false);
        setRefreshingLogs(false);
      }
    },
    [pushToast]
  );

  useEffect(() => {
    loadAuthDetails();
    loadAuditLogs(false);
  }, [loadAuthDetails, loadAuditLogs]);

  const handleSendResetLink = async () => {
    const email = user.email?.trim();
    if (!email) {
      pushToast('error', 'No email address associated with this admin account.');
      return;
    }

    setSendingReset(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error) throw error;

      await recordAdminAuditLog({
        action: 'password_reset_requested',
        targetTable: 'auth.users',
        details: `Password reset email requested from Profile & Security for ${email}`,
        adminEmail: email,
      });
      pushToast('success', `Password reset link sent to ${email}.`);
      loadAuditLogs(false);
    } catch (err) {
      pushToast('error', getErrorMessage(err, 'Failed to send password reset email.'));
    } finally {
      setSendingReset(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);

    if (newPassword.length < 8) {
      setPasswordError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Passwords do not match.');
      return;
    }

    setUpdatingPassword(true);
    try {
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (error) throw error;

      await recordAdminAuditLog({
        action: 'password_changed',
        targetTable: 'auth.users',
        details: 'Admin password updated inline from Profile & Security',
        adminEmail: user.email,
      });

      setNewPassword('');
      setConfirmPassword('');
      pushToast('success', 'Admin password updated.');
      await loadAuthDetails();
      await loadAuditLogs(false);
    } catch (err) {
      const msg = getErrorMessage(err, 'Failed to update password.');
      setPasswordError(msg);
      pushToast('error', msg);
    } finally {
      setUpdatingPassword(false);
    }
  };

  const distinctActions = useMemo(() => {
    const set = new Set<string>();
    for (const row of logs) {
      if (row.action) set.add(row.action);
    }
    return Array.from(set).sort();
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return logs.filter((row) => {
      if (actionFilter !== 'all' && row.action !== actionFilter) return false;
      if (!q) return true;
      return (
        row.action.toLowerCase().includes(q) ||
        row.admin_email.toLowerCase().includes(q) ||
        (row.target_table || '').toLowerCase().includes(q) ||
        (row.details || '').toLowerCase().includes(q)
      );
    });
  }, [logs, actionFilter, logSearch]);

  const provider =
    (user.app_metadata?.provider as string | undefined) || 'email';
  const sessionExpiresAtMs = liveSession.expires_at
    ? liveSession.expires_at * 1000
    : null;
  const sessionMinutesRemaining = sessionExpiresAtMs
    ? Math.max(0, Math.round((sessionExpiresAtMs - Date.now()) / 60000))
    : null;

  return (
    <div className="space-y-6">
      {/* Top Row: Identity & Session Telemetry */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Account Identity & Metadata */}
        <section className="glass-panel rounded-xl p-6 lg:col-span-7 space-y-5">
          <div className="flex items-center justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-white/10">
            <div className="flex items-center gap-2.5">
              <UserCheck className="h-4 w-4 text-zinc-700 dark:text-zinc-300" aria-hidden="true" />
              <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Account Identity &amp; Metadata
              </h2>
            </div>
            <button
              type="button"
              onClick={loadAuthDetails}
              disabled={loadingAuth}
              className="cms-btn-secondary inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-[11px] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3 w-3 ${loadingAuth ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Sync User</span>
            </button>
          </div>

          <dl className="grid gap-3.5 text-xs sm:grid-cols-2">
            <div className="cms-surface-subtle rounded-lg p-3">
              <dt className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">Email Address</dt>
              <dd className="mt-1 font-medium text-zinc-900 break-all dark:text-zinc-100">
                {user.email || '—'}
              </dd>
            </div>
            <div className="cms-surface-subtle rounded-lg p-3">
              <dt className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">User UID</dt>
              <dd className="mt-1 font-mono text-[11px] text-zinc-700 break-all dark:text-zinc-300">
                {user.id}
              </dd>
            </div>
            <div className="cms-surface-subtle rounded-lg p-3">
              <dt className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">Role &amp; Provider</dt>
              <dd className="mt-1 font-mono font-medium text-zinc-900 dark:text-zinc-100">
                {user.role || 'authenticated'} · {provider}
              </dd>
            </div>
            <div className="cms-surface-subtle rounded-lg p-3">
              <dt className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">Email Confirmed</dt>
              <dd className="mt-1 font-mono text-zinc-700 dark:text-zinc-300">
                {formatDateTime(user.email_confirmed_at)}
              </dd>
            </div>
            <div className="cms-surface-subtle rounded-lg p-3">
              <dt className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">Account Created</dt>
              <dd className="mt-1 font-mono text-zinc-700 dark:text-zinc-300">
                {formatDateTime(user.created_at)}
              </dd>
            </div>
            <div className="cms-surface-subtle rounded-lg p-3">
              <dt className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">Last Updated</dt>
              <dd className="mt-1 font-mono text-zinc-700 dark:text-zinc-300">
                {formatDateTime(user.updated_at)}
              </dd>
            </div>
          </dl>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <p className="mb-1.5 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">app_metadata</p>
              <pre className="cms-surface-subtle max-h-32 overflow-auto rounded-lg p-3 font-mono text-[11px] text-zinc-700 dark:text-zinc-300">
                {JSON.stringify(user.app_metadata ?? {}, null, 2)}
              </pre>
            </div>
            <div>
              <p className="mb-1.5 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">user_metadata</p>
              <pre className="cms-surface-subtle max-h-32 overflow-auto rounded-lg p-3 font-mono text-[11px] text-zinc-700 dark:text-zinc-300">
                {JSON.stringify(user.user_metadata ?? {}, null, 2)}
              </pre>
            </div>
          </div>
        </section>

        {/* Session Telemetry, Appearance & Quick Security Actions */}
        <div className="space-y-6 lg:col-span-5">
          {/* Session Telemetry */}
          <section className="glass-panel rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-zinc-200 pb-3.5 dark:border-white/10">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-zinc-700 dark:text-zinc-300" aria-hidden="true" />
                <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                  Session Telemetry
                </h2>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-600/25 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[11px] text-emerald-800 dark:border-emerald-400/25 dark:text-emerald-300">
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                <span>Active Session</span>
              </span>
            </div>

            <dl className="space-y-3 text-xs">
              <div className="cms-surface-subtle flex items-center justify-between gap-3 rounded-lg px-3.5 py-2.5">
                <dt className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">Last Sign-In</dt>
                <dd className="font-mono text-zinc-900 dark:text-zinc-100">
                  {formatDateTime(user.last_sign_in_at)}
                </dd>
              </div>
              <div className="cms-surface-subtle flex items-center justify-between gap-3 rounded-lg px-3.5 py-2.5">
                <dt className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">Session Expires</dt>
                <dd className="text-right font-mono text-zinc-900 dark:text-zinc-100">
                  <div>{formatDateTime(liveSession.expires_at)}</div>
                  {sessionMinutesRemaining !== null && (
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      ~{sessionMinutesRemaining}m remaining
                    </div>
                  )}
                </dd>
              </div>
            </dl>
          </section>

          {/* CMS Appearance Switcher */}
          <section className="glass-panel rounded-xl p-5 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                CMS Appearance
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                Choose Light (Alabaster) or Dark (Charcoal Ink) for this admin console.
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                  theme === 'light' ? 'cms-tab-active' : 'cms-tab'
                }`}
              >
                Light
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                  theme === 'dark' ? 'cms-tab-active' : 'cms-tab'
                }`}
              >
                Dark
              </button>
              <ThemeToggle compact />
            </div>
          </section>

          {/* Quick Security Actions */}
          <section className="glass-panel rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2 border-b border-zinc-200 pb-3.5 dark:border-white/10">
              <KeyRound className="h-4 w-4 text-zinc-700 dark:text-zinc-300" aria-hidden="true" />
              <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Security &amp; Password
              </h2>
            </div>

            <button
              type="button"
              onClick={handleSendResetLink}
              disabled={sendingReset}
              className="cms-btn-secondary inline-flex w-full items-center justify-center gap-2 rounded-md px-4 py-2 text-xs font-medium disabled:opacity-50"
            >
              <Mail className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {sendingReset
                  ? 'Sending Reset Link...'
                  : 'Send Password Reset Link to My Email'}
              </span>
            </button>

            <form
              onSubmit={handleChangePassword}
              className="space-y-3 border-t border-zinc-200 pt-4 dark:border-white/10"
            >
              <p className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                Change Password Now
              </p>

              <div className="relative">
                <input
                  type={showNewPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (min 8 chars)"
                  className="cms-input w-full rounded-md px-3 py-2 pr-9 text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                  aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                >
                  {showNewPassword ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>

              <div className="relative">
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm new password"
                  className="cms-input w-full rounded-md px-3 py-2 pr-9 text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                  aria-label={
                    showConfirmPassword
                      ? 'Hide confirm password'
                      : 'Show confirm password'
                  }
                >
                  {showConfirmPassword ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>

              {passwordError && (
                <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                  {passwordError}
                </p>
              )}

              <button
                type="submit"
                disabled={updatingPassword}
                className="cms-btn-primary w-full rounded-md px-4 py-2 text-xs font-semibold disabled:opacity-50"
              >
                {updatingPassword ? 'Updating...' : 'Update Password'}
              </button>
            </form>
          </section>
        </div>
      </div>

      {/* Gemini API Key (Vault) & AI Memory Bank */}
      <GeminiVaultMemorySection />

      {/* Backblaze B2 Storage & Full CMS Backups */}
      <B2StorageBackupSection />

      {/* Security & Activity Audit Log Table */}
      <section className="glass-panel rounded-xl p-6 space-y-4">
        <div className="flex flex-col gap-3 border-b border-zinc-200 pb-4 dark:border-white/10 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-2.5">
            <Activity className="h-4 w-4 text-zinc-700 dark:text-zinc-300" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Security &amp; Activity Log
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Authenticated admin sign-ins, password updates, visibility changes, and CMS edits.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              aria-label="Filter by action"
              className="cms-input rounded-md px-2.5 py-1.5 font-mono text-xs"
            >
              <option value="all">All Actions</option>
              {distinctActions.map((act) => (
                <option key={act} value={act}>
                  {act}
                </option>
              ))}
            </select>

            <div className="relative w-full sm:w-60">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500 dark:text-zinc-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Filter activity logs..."
                className="cms-input w-full rounded-md py-1.5 pl-8 pr-3 text-xs"
              />
            </div>

            <button
              type="button"
              onClick={() => loadAuditLogs(true)}
              disabled={refreshingLogs || loadingLogs}
              className="cms-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 font-mono text-xs disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshingLogs ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{refreshingLogs ? 'Refreshing...' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        {logsMissingTable ? (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-200">
            <p className="font-semibold">
              `admin_audit_logs` table is not initialized yet.
            </p>
            <p className="mt-1 opacity-90">
              Run <code className="font-mono">supabase/migrations/202612020007_admin_audit_logs.sql</code>{' '}
              in your Supabase SQL Editor to enable persistent security &amp; activity audit logs.
            </p>
          </div>
        ) : loadingLogs ? (
          <div className="py-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
            Loading security &amp; activity logs...
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="py-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
            No activity log entries match the current filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 font-mono text-[11px] text-zinc-500 dark:border-white/10 dark:text-zinc-400">
                <tr>
                  <th className="py-2.5 pr-4">Timestamp</th>
                  <th className="py-2.5 pr-4">Action</th>
                  <th className="py-2.5 pr-4">Target</th>
                  <th className="py-2.5 pr-4">Admin</th>
                  <th className="py-2.5 pr-4">Details</th>
                  <th className="py-2.5">Client</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-white/[0.06]">
                {filteredLogs.map((entry) => (
                  <tr key={entry.id} className="hover:bg-zinc-50 dark:hover:bg-white/[0.02]">
                    <td className="whitespace-nowrap py-2.5 pr-4 font-mono text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">
                      {new Date(entry.created_at).toLocaleString()}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-4">
                      <span className="inline-flex items-center gap-1 rounded border border-zinc-200 bg-zinc-100 px-2 py-0.5 font-mono text-[11px] text-zinc-800 dark:border-white/10 dark:bg-white/[0.06] dark:text-zinc-200">
                        <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                        {entry.action}
                      </span>
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-4 font-mono text-[11px] text-zinc-700 dark:text-zinc-300">
                      {entry.target_table || '—'}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pr-4 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      {entry.admin_email}
                    </td>
                    <td className="max-w-xs py-2.5 pr-4 text-zinc-700 dark:text-zinc-300">
                      {entry.details || '—'}
                    </td>
                    <td
                      className="max-w-[180px] truncate py-2.5 font-mono text-[11px] text-zinc-500 dark:text-zinc-400"
                      title={entry.user_agent || ''}
                    >
                      {entry.user_agent || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export default AdminProfilePage;
