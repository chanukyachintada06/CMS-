import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Check,
  CheckCheck,
  Inbox,
  Mail,
  MessageSquare,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useComposer } from '@/context/ComposerContext';

export type NotificationType = 'mail' | 'form' | 'giscus' | 'subscriber';

export interface CmsNotification {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  link_path: string | null;
  metadata: Record<string, unknown>;
  is_read: boolean;
  created_at: string;
}

interface NotificationsCenterProps {
  onNavigateWorkspace?: (workspace: 'inbox' | 'blog') => void;
}

function formatRelativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function NotificationIcon({ type }: { type: NotificationType }) {
  if (type === 'mail') {
    return <Mail className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />;
  }
  if (type === 'form') {
    return <Inbox className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />;
  }
  if (type === 'giscus') {
    return (
      <MessageSquare className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
    );
  }
  return <UserPlus className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />;
}

export function NotificationsCenter({ onNavigateWorkspace }: NotificationsCenterProps) {
  const { pushToast } = useComposer();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<CmsNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [tableMissing, setTableMissing] = useState(false);
  const [busyAll, setBusyAll] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('notifications')
      .select('id, type, title, body, link_path, metadata, is_read, created_at')
      .order('created_at', { ascending: false })
      .limit(40);

    if (error) {
      const code = (error as { code?: string }).code;
      if (
        code === '42P01' ||
        code === 'PGRST205' ||
        /notifications/i.test(error.message)
      ) {
        setTableMissing(true);
      }
      setLoading(false);
      return;
    }

    setTableMissing(false);
    setItems((data as CmsNotification[]) || []);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadNotifications();

    const channel = supabase
      .channel('cms-notifications-feed')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications' },
        (payload) => {
          if (payload.eventType === 'INSERT' && payload.new) {
            const incoming = payload.new as CmsNotification;
            setTableMissing(false);
            setItems((prev) => {
              if (prev.some((row) => row.id === incoming.id)) return prev;
              return [incoming, ...prev].slice(0, 40);
            });
          } else if (payload.eventType === 'UPDATE' && payload.new) {
            const updated = payload.new as CmsNotification;
            setItems((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
          } else if (payload.eventType === 'DELETE' && payload.old) {
            const removedId = String((payload.old as { id?: string }).id || '');
            setItems((prev) => prev.filter((row) => row.id !== removedId));
          }
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loadNotifications]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onClickOutside);
    };
  }, [open]);

  const unreadCount = useMemo(() => items.filter((n) => !n.is_read).length, [items]);

  const toggleRead = async (item: CmsNotification) => {
    const nextRead = !item.is_read;
    setItems((prev) =>
      prev.map((row) => (row.id === item.id ? { ...row, is_read: nextRead } : row))
    );
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: nextRead })
      .eq('id', item.id);
    if (error) {
      setItems((prev) =>
        prev.map((row) => (row.id === item.id ? { ...row, is_read: item.is_read } : row))
      );
      pushToast('error', 'Failed to update notification status.');
    }
  };

  const handleMarkAllRead = async () => {
    if (unreadCount === 0 || busyAll) return;
    setBusyAll(true);
    const previous = items;
    setItems((prev) => prev.map((row) => ({ ...row, is_read: true })));
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('is_read', false);
    setBusyAll(false);
    if (error) {
      setItems(previous);
      pushToast('error', 'Failed to mark all notifications as read.');
      return;
    }
    pushToast('success', 'All notifications marked as read.');
  };

  const handleDelete = async (id: string) => {
    const previous = items;
    setItems((prev) => prev.filter((row) => row.id !== id));
    const { error } = await supabase.from('notifications').delete().eq('id', id);
    if (error) {
      setItems(previous);
      pushToast('error', 'Failed to remove notification.');
    }
  };

  const handleOpenLink = async (item: CmsNotification) => {
    if (!item.is_read) {
      void toggleRead(item);
    }
    if (item.link_path === 'inbox' || item.link_path === 'blog') {
      onNavigateWorkspace?.(item.link_path);
      setOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Open notifications"
        aria-expanded={open}
        className="cms-btn-secondary relative inline-flex h-8 w-8 items-center justify-center rounded-md"
      >
        <Bell className="h-3.5 w-3.5" aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 inline-flex min-w-[16px] items-center justify-center rounded-full bg-blue-600 px-1 font-mono text-[9px] font-bold leading-4 text-white">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="glass-panel absolute right-0 top-10 z-50 w-[340px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl shadow-2xl"
        >
          <div className="flex items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-white/10">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Notifications
              </span>
              {unreadCount > 0 && (
                <span className="rounded-full bg-blue-600/15 px-2 py-0.5 font-mono text-[10px] font-medium text-blue-700 dark:text-blue-300">
                  {unreadCount} new
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              {unreadCount > 0 && (
                <button
                  type="button"
                  disabled={busyAll}
                  onClick={handleMarkAllRead}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 font-mono text-[10px] text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-50 dark:text-zinc-400 dark:hover:bg-white/10 dark:hover:text-zinc-100"
                >
                  <CheckCheck className="h-3 w-3" aria-hidden="true" />
                  <span>Mark all read</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close notifications"
                className="rounded p-1 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/10 dark:hover:text-zinc-100"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="max-h-[380px] overflow-y-auto divide-y divide-zinc-200/80 dark:divide-white/10">
            {tableMissing ? (
              <div className="p-4 text-xs text-zinc-600 dark:text-zinc-400 space-y-1">
                <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                  Notifications table not initialized
                </p>
                <p>
                  Apply <code className="font-mono text-[11px]">202612250006_phase6_notifications_consent_policy.sql</code>{' '}
                  in Supabase SQL Editor to enable live alerts.
                </p>
              </div>
            ) : loading ? (
              <div className="p-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
                Loading notifications...
              </div>
            ) : items.length === 0 ? (
              <div className="p-8 text-center space-y-1">
                <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  All caught up
                </p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  New mail, form submissions, Giscus comments, and subscribers will appear here.
                </p>
              </div>
            ) : (
              items.map((item) => (
                <div
                  key={item.id}
                  className={`flex items-start gap-2.5 px-4 py-3 text-xs transition-colors ${
                    item.is_read
                      ? 'bg-transparent opacity-80'
                      : 'bg-blue-500/[0.06] dark:bg-blue-500/[0.08]'
                  }`}
                >
                  <div className="mt-0.5 shrink-0 rounded-md border border-zinc-200 bg-white p-1.5 dark:border-white/10 dark:bg-white/5">
                    <NotificationIcon type={item.type} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => handleOpenLink(item)}
                      className="block w-full text-left"
                    >
                      <p className="truncate font-semibold text-zinc-900 dark:text-zinc-100">
                        {item.title}
                      </p>
                      {item.body && (
                        <p className="mt-0.5 line-clamp-2 text-[11px] text-zinc-600 dark:text-zinc-400">
                          {item.body}
                        </p>
                      )}
                      <p className="mt-1 font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                        {item.type} · {formatRelativeTime(item.created_at)}
                      </p>
                    </button>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => toggleRead(item)}
                      title={item.is_read ? 'Mark unread' : 'Mark read'}
                      aria-label={item.is_read ? 'Mark unread' : 'Mark read'}
                      className="rounded p-1 text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/10 dark:hover:text-zinc-100"
                    >
                      <Check
                        className={`h-3 w-3 ${item.is_read ? 'text-emerald-600 dark:text-emerald-400' : ''}`}
                        aria-hidden="true"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(item.id)}
                      title="Delete notification"
                      aria-label="Delete notification"
                      className="rounded p-1 text-zinc-500 hover:bg-red-500/10 hover:text-red-600 dark:text-zinc-400 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
