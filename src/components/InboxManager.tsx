import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Download,
  Eye,
  MailOpen,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import {
  STORAGE_BUCKETS,
  getErrorMessage,
  recordAdminAuditLog,
  supabase,
  type MessageRow,
} from '@/lib/supabase';
import { sanitizeRichHtml } from '@/utils/cvScrubber';
import { useComposer } from '@/context/ComposerContext';
import { MediaViewerModal, type MediaViewerItem } from '@/components/MediaViewerModal';

type InboxFilter = 'all' | 'mail' | 'contact_form' | 'unread' | 'archived';

export function InboxManager() {
  const { pushToast } = useComposer();
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [filter, setFilter] = useState<InboxFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [downloadingPath, setDownloadingPath] = useState<string | null>(null);
  const [previewMedia, setPreviewMedia] = useState<MediaViewerItem | null>(null);

  const knownIdsRef = useRef<Set<string>>(new Set());

  const loadMessages = useCallback(
    async (options?: { manual?: boolean }) => {
      const manual = Boolean(options?.manual);
      if (manual) {
        setIsRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        const { data, error } = await supabase
          .from('messages')
          .select('*')
          .order('created_at', { ascending: false });

        if (error) {
          pushToast('error', getErrorMessage(error, 'Failed to load messages.'));
          return;
        }

        if (data) {
          const rows = data as MessageRow[];
          knownIdsRef.current = new Set(rows.map((r) => r.id));
          setMessages(rows);
          setLastSyncedAt(new Date());
          if (manual) {
            pushToast('info', 'Inbox refreshed.');
          }
        }
      } catch (err) {
        pushToast('error', getErrorMessage(err, 'Failed to refresh inbox.'));
      } finally {
        setLoading(false);
        setIsRefreshing(false);
      }
    },
    [pushToast]
  );

  useEffect(() => {
    loadMessages();

    const channel = supabase
      .channel('cms-inbox-messages')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages' },
        (payload) => {
          const incoming = payload.new as MessageRow | null;
          if (!incoming?.id) return;

          const isNew = !knownIdsRef.current.has(incoming.id);
          knownIdsRef.current.add(incoming.id);

          setMessages((prev) => {
            if (prev.some((m) => m.id === incoming.id)) {
              return prev.map((m) => (m.id === incoming.id ? incoming : m));
            }
            return [incoming, ...prev];
          });
          setLastSyncedAt(new Date());

          if (isNew) {
            pushToast(
              'info',
              `New message received: ${incoming.subject || incoming.sender_email}`
            );
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages' },
        (payload) => {
          const updated = payload.new as MessageRow | null;
          if (!updated?.id) return;

          knownIdsRef.current.add(updated.id);
          setMessages((prev) =>
            prev.map((m) => (m.id === updated.id ? { ...m, ...updated } : m))
          );
          setLastSyncedAt(new Date());
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'messages' },
        (payload) => {
          const deletedId = (payload.old as { id?: string } | null)?.id;
          if (!deletedId) return;

          knownIdsRef.current.delete(deletedId);
          setMessages((prev) => prev.filter((m) => m.id !== deletedId));
          setSelectedId((prevSelected) =>
            prevSelected === deletedId ? null : prevSelected
          );
          setLastSyncedAt(new Date());
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadMessages, pushToast]);

  const isMailChannel = (channel?: string) =>
    channel === 'mail' || channel === 'gmail_composer' || channel === 'in_site_mail';
  const isContactChannel = (channel?: string) =>
    channel === 'contact_form' || channel === 'contact';

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return messages.filter((m) => {
      if (filter === 'mail' && !isMailChannel(m.channel)) return false;
      if (filter === 'contact_form' && !isContactChannel(m.channel)) return false;
      if (filter === 'unread' && m.is_read) return false;
      if (filter === 'archived' && !m.is_archived) return false;
      if (filter !== 'archived' && m.is_archived) return false;

      if (!q) return true;
      return (
        (m.sender_name || '').toLowerCase().includes(q) ||
        m.sender_email.toLowerCase().includes(q) ||
        m.subject.toLowerCase().includes(q) ||
        (m.body_text || '').toLowerCase().includes(q)
      );
    });
  }, [messages, filter, search]);

  const selectedMessage = useMemo(
    () => messages.find((m) => m.id === selectedId) || filtered[0] || null,
    [messages, selectedId, filtered]
  );

  const handleToggleFlag = async (
    msg: MessageRow,
    field: 'is_read' | 'is_archived'
  ) => {
    const nextVal = !msg[field];
    const { error } = await supabase
      .from('messages')
      .update({ [field]: nextVal })
      .eq('id', msg.id);

    if (error) {
      pushToast('error', getErrorMessage(error, 'Failed to update message.'));
      return;
    }

    void recordAdminAuditLog({
      action: 'message_flagged',
      targetTable: 'messages',
      details: `Message "${msg.subject}" ${field}=${nextVal}`,
    });
    setMessages((prev) =>
      prev.map((m) => (m.id === msg.id ? { ...m, [field]: nextVal } : m))
    );
  };

  const handleSelectMessage = async (msg: MessageRow) => {
    setSelectedId(msg.id);
    if (!msg.is_read) {
      await supabase.from('messages').update({ is_read: true }).eq('id', msg.id);
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, is_read: true } : m))
      );
    }
  };

  const handleDeleteMessage = async (id: string) => {
    const target = messages.find((m) => m.id === id);
    const { error } = await supabase.from('messages').delete().eq('id', id);
    if (error) {
      pushToast('error', getErrorMessage(error, 'Failed to delete message.'));
      return;
    }
    if (target?.attachment_paths && target.attachment_paths.length > 0) {
      await supabase.storage
        .from(STORAGE_BUCKETS.MAIL_ATTACHMENTS)
        .remove(target.attachment_paths);
    }
    void recordAdminAuditLog({
      action: 'message_deleted',
      targetTable: 'messages',
      details: `Deleted message "${target?.subject || id}"`,
    });
    knownIdsRef.current.delete(id);
    setMessages((prev) => prev.filter((m) => m.id !== id));
    if (selectedId === id) setSelectedId(null);
    pushToast('success', 'Message removed.');
  };

  const handleAttachmentAction = async (path: string, mode: 'preview' | 'download') => {
    setDownloadingPath(path);
    try {
      const { data, error } = await supabase.storage
        .from(STORAGE_BUCKETS.MAIL_ATTACHMENTS)
        .createSignedUrl(
          path,
          60,
          mode === 'download'
            ? { download: path.split('/').pop() || 'attachment' }
            : undefined
        );

      if (error || !data?.signedUrl) {
        throw error || new Error('Unable to generate signed URL.');
      }

      if (mode === 'preview') {
        setPreviewMedia({
          url: data.signedUrl,
          title: path.split('/').pop() || 'Attachment',
          subtitle: 'Signed private attachment preview',
        });
      } else {
        const anchor = document.createElement('a');
        anchor.href = data.signedUrl;
        anchor.download = path.split('/').pop() || 'attachment';
        anchor.rel = 'noopener noreferrer';
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
      }
    } catch (err) {
      pushToast(
        'error',
        getErrorMessage(err, 'Failed to access attachment')
      );
    } finally {
      setDownloadingPath(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Filter, Search & Refresh Bar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['all', 'All'],
              ['mail', 'Gmail Composer'],
              ['contact_form', 'Contact Form'],
              ['unread', 'Unread'],
              ['archived', 'Archived'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 font-mono text-xs ${
                filter === key ? 'cms-tab-active' : 'cms-tab'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500 dark:text-zinc-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search inbox..."
              className="cms-input w-full rounded-md py-1.5 pl-8 pr-3 text-xs"
            />
          </div>

          <button
            type="button"
            disabled={isRefreshing || loading}
            onClick={() => loadMessages({ manual: true })}
            className="cms-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 font-mono text-xs disabled:opacity-50"
            title="Refresh inbox"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>

          {lastSyncedAt && (
            <span className="whitespace-nowrap font-mono text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">
              Synced{' '}
              {lastSyncedAt.toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })}
            </span>
          )}
        </div>
      </div>

      {loading ? (
        <div className="glass-panel rounded-xl p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
          Loading inbox messages...
        </div>
      ) : filtered.length === 0 ? (
        <div className="glass-panel rounded-xl p-10 text-center text-sm text-zinc-500 dark:text-zinc-400">
          No messages found in this view.
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Message List */}
          <div className="lg:col-span-5 space-y-2">
            {filtered.map((msg) => {
              const active = selectedMessage?.id === msg.id;
              return (
                <button
                  key={msg.id}
                  type="button"
                  onClick={() => handleSelectMessage(msg)}
                  className={`glass-panel flex w-full flex-col rounded-xl p-4 text-left transition-engineered ${
                    active
                      ? 'border-zinc-900 bg-zinc-50 dark:border-white/30 dark:bg-white/[0.06]'
                      : 'hover:border-zinc-300 dark:hover:border-white/20'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                    <span className="inline-flex items-center gap-1.5">
                      {!msg.is_read && (
                        <span
                          aria-label="Unread"
                          className="h-2 w-2 rounded-full bg-zinc-900 dark:bg-zinc-100"
                        />
                      )}
                      <span>
                        {isMailChannel(msg.channel) ? 'Gmail Composer' : 'Contact Form'}
                      </span>
                    </span>
                    <span className="tabular-nums">
                      {new Date(msg.created_at).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="mt-1.5 truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {msg.subject}
                  </p>
                  <p className="mt-0.5 truncate font-mono text-xs text-zinc-500 dark:text-zinc-400">
                    {msg.sender_name ? `${msg.sender_name} · ` : ''}
                    {msg.sender_email}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Message Detail Pane */}
          <div className="lg:col-span-7">
            {selectedMessage && (
              <div className="glass-panel rounded-xl p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-white/10">
                  <div className="min-w-0">
                    <p className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      {isMailChannel(selectedMessage.channel)
                        ? 'In-Site Mail'
                        : 'Contact Form'}{' '}
                      ·{' '}
                      {new Date(selectedMessage.created_at).toLocaleString()}
                    </p>
                    <h3 className="mt-1 text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                      {selectedMessage.subject}
                    </h3>
                    <p className="mt-1 font-mono text-xs text-zinc-500 dark:text-zinc-400">
                      From:{' '}
                      {selectedMessage.sender_name
                        ? `${selectedMessage.sender_name} <${selectedMessage.sender_email}>`
                        : selectedMessage.sender_email}
                    </p>
                    {(selectedMessage.cc || selectedMessage.bcc) && (
                      <p className="mt-0.5 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                        {selectedMessage.cc ? `Cc: ${selectedMessage.cc}` : ''}
                        {selectedMessage.cc && selectedMessage.bcc ? ' · ' : ''}
                        {selectedMessage.bcc ? `Bcc: ${selectedMessage.bcc}` : ''}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleFlag(selectedMessage, 'is_read')}
                      className="cms-btn-secondary inline-flex items-center gap-1 rounded px-2.5 py-1.5 text-xs"
                    >
                      {selectedMessage.is_read ? (
                        <MailOpen className="h-3.5 w-3.5" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                      )}
                      <span>
                        {selectedMessage.is_read ? 'Mark Unread' : 'Mark Read'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleToggleFlag(selectedMessage, 'is_archived')}
                      className="cms-btn-secondary inline-flex items-center gap-1 rounded px-2.5 py-1.5 text-xs"
                    >
                      <Archive className="h-3.5 w-3.5" />
                      <span>
                        {selectedMessage.is_archived ? 'Unarchive' : 'Archive'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteMessage(selectedMessage.id)}
                      className="cms-btn-secondary rounded p-1.5 hover:text-red-600 dark:hover:text-red-400"
                      title="Delete message"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Sanitized Message Body */}
                {selectedMessage.body_html ? (
                  <div
                    className="prose-engineered"
                    dangerouslySetInnerHTML={{
                      __html: sanitizeRichHtml(selectedMessage.body_html),
                    }}
                  />
                ) : (
                  <p className="whitespace-pre-line text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
                    {selectedMessage.body_text}
                  </p>
                )}

                {/* Signed Attachment Downloads */}
                {Array.isArray(selectedMessage.attachment_paths) &&
                  selectedMessage.attachment_paths.length > 0 && (
                    <div className="border-t border-zinc-200 pt-4 dark:border-white/10">
                      <h4 className="font-mono text-xs text-zinc-500 dark:text-zinc-400">
                        Private Attachments
                      </h4>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {selectedMessage.attachment_paths.map((path) => (
                          <div
                            key={path}
                            className="cms-surface-subtle inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 font-mono text-xs text-zinc-900 dark:text-zinc-100"
                          >
                            <span className="mr-1 max-w-[200px] truncate">
                              {path.split('/').pop()}
                            </span>
                            <button
                              type="button"
                              disabled={downloadingPath === path}
                              onClick={() => handleAttachmentAction(path, 'preview')}
                              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-900 disabled:opacity-50 dark:text-zinc-400 dark:hover:bg-white/10 dark:hover:text-zinc-100"
                              title="Preview attachment"
                            >
                              <Eye className="h-3 w-3" />
                              <span>Preview</span>
                            </button>
                            <button
                              type="button"
                              disabled={downloadingPath === path}
                              onClick={() => handleAttachmentAction(path, 'download')}
                              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-zinc-800 hover:bg-zinc-200/70 disabled:opacity-50 dark:text-zinc-200 dark:hover:bg-white/10"
                              title="Download attachment"
                            >
                              <Download className="h-3 w-3" />
                              <span>Download</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
              </div>
            )}
          </div>
        </div>
      )}
      <MediaViewerModal item={previewMedia} onClose={() => setPreviewMedia(null)} />
    </div>
  );
}
