import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  ExternalLink,
  KeyRound,
  Lock,
} from 'lucide-react';
import {
  PORTFOLIO_URL,
  getErrorMessage,
  isSafeExternalUrl,
  recordAdminAuditLog,
  supabase,
} from '@/lib/supabase';
import { useComposer } from '@/context/ComposerContext';
import { ThemeToggle } from '@/context/ThemeContext';

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const { pushToast } = useComposer();

  const [checking, setChecking] = useState(true);
  const [recoveryReady, setRecoveryReady] = useState(false);
  const [invalidMessage, setInvalidMessage] = useState<string | null>(null);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [completed, setCompleted] = useState(false);

  useEffect(() => {
    let active = true;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY' || (event === 'SIGNED_IN' && session)) {
        setRecoveryReady(true);
        setInvalidMessage(null);
        setChecking(false);
      }
    });

    async function initRecoverySession() {
      try {
        const searchParams = new URLSearchParams(window.location.search);
        const hashRaw = window.location.hash.startsWith('#')
          ? window.location.hash.slice(1)
          : window.location.hash;
        const hashParams = new URLSearchParams(hashRaw);

        const urlError =
          searchParams.get('error_description') ||
          hashParams.get('error_description') ||
          searchParams.get('error') ||
          hashParams.get('error');

        if (urlError) {
          if (active) {
            setInvalidMessage(urlError.replace(/\+/g, ' '));
            setRecoveryReady(false);
            setChecking(false);
          }
          return;
        }

        const pkceCode = searchParams.get('code');
        const hashAccessToken = hashParams.get('access_token');
        const hashRefreshToken = hashParams.get('refresh_token');
        const hashType = hashParams.get('type');
        const hasRecoverySignal =
          Boolean(pkceCode) ||
          hashType === 'recovery' ||
          Boolean(hashAccessToken);

        // 1. Check if Supabase client already hydrated the recovery session automatically
        const { data: initialSessionData } = await supabase.auth.getSession();
        if (initialSessionData.session) {
          if (active) {
            setRecoveryReady(true);
            setChecking(false);
          }
          return;
        }

        // 2. Exchange PKCE code if present
        if (pkceCode) {
          const { data, error } = await supabase.auth.exchangeCodeForSession(pkceCode);
          if (error) {
            throw error;
          }
          if (data.session && active) {
            setRecoveryReady(true);
            setChecking(false);
            return;
          }
        }

        // 3. Hydrate implicit hash tokens (#access_token=...&refresh_token=...&type=recovery)
        if (hashAccessToken && hashRefreshToken) {
          const { data, error } = await supabase.auth.setSession({
            access_token: hashAccessToken,
            refresh_token: hashRefreshToken,
          });
          if (error) {
            throw error;
          }
          if (data.session && active) {
            setRecoveryReady(true);
            setChecking(false);
            return;
          }
        }

        // Give onAuthStateChange a brief moment if recovery params were present
        if (hasRecoverySignal) {
          window.setTimeout(async () => {
            if (!active) return;
            const { data } = await supabase.auth.getSession();
            if (data.session) {
              setRecoveryReady(true);
            } else {
              setInvalidMessage(
                'Your password recovery link is invalid or has expired. Please request a new reset email.'
              );
            }
            setChecking(false);
          }, 500);
          return;
        }

        if (active) {
          setInvalidMessage(
            'No active password recovery session was found. Request a new password reset link from the Admin Sign In page.'
          );
          setChecking(false);
        }
      } catch (err) {
        if (active) {
          setInvalidMessage(
            getErrorMessage(
              err,
              'Invalid or expired recovery link. Please request a new reset email.'
            )
          );
          setRecoveryReady(false);
          setChecking(false);
        }
      }
    }

    initRecoverySession();

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (newPassword.length < 8) {
      setFormError('New password must be at least 8 characters long.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setFormError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (error) {
        throw error;
      }

      await recordAdminAuditLog({
        action: 'password_reset_completed',
        targetTable: 'auth.users',
        details: 'Admin password updated via recovery link',
      });

      setCompleted(true);
      setNewPassword('');
      setConfirmPassword('');
      pushToast('success', 'Password updated successfully. Redirecting to CMS...');

      window.setTimeout(() => {
        navigate('/', { replace: true });
      }, 1500);
    } catch (err) {
      const msg = getErrorMessage(err, 'Failed to update password.');
      setFormError(msg);
      pushToast('error', msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="cms-shell">
      <header className="cms-header sticky top-0 z-30">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-4">
            <span className="whitespace-nowrap text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              Chanukya Portfolio CMS
            </span>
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
            <ThemeToggle />
            <Link
              to="/login"
              className="cms-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Sign In</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:px-8">
        <div className="glass-panel mx-auto max-w-md rounded-xl p-6 sm:p-8">
          {checking ? (
            <div className="py-6 text-center text-sm text-zinc-500 dark:text-zinc-400">
              Verifying password recovery link...
            </div>
          ) : completed ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                <span className="font-mono text-xs uppercase tracking-wider">Password Updated</span>
              </div>
              <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                Your password has been reset
              </h1>
              <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                Your new admin password is active. Redirecting you to the Portfolio CMS dashboard...
              </p>
              <button
                type="button"
                onClick={() => navigate('/', { replace: true })}
                className="cms-btn-primary w-full rounded-md px-4 py-2.5 text-sm font-semibold"
              >
                Continue to CMS Dashboard
              </button>
            </div>
          ) : !recoveryReady ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
                <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                <span className="font-mono text-xs uppercase tracking-wider">Recovery Link Error</span>
              </div>
              <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                Invalid or expired recovery link
              </h1>
              <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                {invalidMessage ||
                  'This password reset link is invalid, expired, or has already been used.'}
              </p>
              <Link
                to="/login"
                className="cms-btn-primary inline-flex w-full items-center justify-center gap-2 rounded-md px-4 py-2.5 text-sm font-semibold"
              >
                <Lock className="h-4 w-4" aria-hidden="true" />
                <span>Return to Admin Sign In</span>
              </Link>
            </div>
          ) : (
            <div>
              <div className="flex items-center gap-2 text-zinc-600 dark:text-zinc-400">
                <KeyRound className="h-4 w-4" aria-hidden="true" />
                <span className="font-mono text-xs uppercase tracking-wider">Password Recovery</span>
              </div>
              <h1 className="mt-3 text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                Set New Admin Password
              </h1>
              <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                Choose a strong password (minimum 8 characters) for your Supabase Admin account.
              </p>

              <form onSubmit={handleUpdatePassword} className="mt-6 space-y-4">
                <div>
                  <label
                    htmlFor="new-password"
                    className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    New Password
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="new-password"
                      type={showNew ? 'text' : 'password'}
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      className="cms-input w-full rounded-md px-3.5 py-2.5 pr-10 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNew((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                      aria-label={showNew ? 'Hide password' : 'Show password'}
                    >
                      {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="confirm-password"
                    className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    Confirm New Password
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="confirm-password"
                      type={showConfirm ? 'text' : 'password'}
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="cms-input w-full rounded-md px-3.5 py-2.5 pr-10 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirm((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                      aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                    >
                      {showConfirm ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                {formError && (
                  <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                    {formError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="cms-btn-primary w-full rounded-md px-4 py-2.5 text-sm font-semibold disabled:opacity-50"
                >
                  {submitting ? 'Updating Password...' : 'Update Password'}
                </button>
              </form>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

export default ResetPasswordPage;
