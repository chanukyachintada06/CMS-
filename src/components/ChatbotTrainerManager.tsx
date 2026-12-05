import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Edit3,
  EyeOff,
  HelpCircle,
  MessageSquarePlus,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { getErrorMessage, recordAdminAuditLog, supabase } from '@/lib/supabase';
import {
  extractKeywordsFromQuestion,
  matchChatbotQuestion,
} from '@/utils/chatbotMatcher';
import { useComposer } from '@/context/ComposerContext';
import { usePortfolio } from '@/context/PortfolioContext';
import { ToggleSwitch } from '@/components/ToggleSwitch';
import type {
  ChatbotKbEntry,
  ChatbotUnansweredEntry,
  ChatbotUnansweredStatus,
} from '@/types/portfolio';

type TrainerSubTab = 'kb' | 'unanswered';
type KbFilter = 'all' | 'active' | 'inactive';
type UnansweredFilter = 'pending' | 'trained' | 'ignored' | 'all';

const KB_CATEGORIES = [
  'general',
  'about',
  'skills',
  'projects',
  'blog',
  'cv',
  'contact',
  'architecture',
  'availability',
];

function mapKbRow(row: Record<string, unknown>): ChatbotKbEntry {
  return {
    id: String(row.id),
    category: String(row.category ?? 'general'),
    question: String(row.question ?? ''),
    keywords: Array.isArray(row.keywords)
      ? row.keywords.map((k) => String(k).trim()).filter(Boolean)
      : [],
    answer: String(row.answer ?? ''),
    action_label: (row.action_label as string | null) ?? null,
    action_url: (row.action_url as string | null) ?? null,
    hit_count: Number(row.hit_count ?? 0),
    is_active: typeof row.is_active === 'boolean' ? row.is_active : true,
    created_at: (row.created_at as string | undefined) ?? undefined,
    updated_at: (row.updated_at as string | undefined) ?? undefined,
  };
}

function getUnansweredQuestionText(
  item: Pick<ChatbotUnansweredEntry, 'question_text' | 'question' | 'normalized_question'>
): string {
  return (item.question_text ?? item.question ?? item.normalized_question ?? '').trim();
}

function mapUnansweredRow(row: Record<string, unknown>): ChatbotUnansweredEntry {
  const questionText =
    typeof row.question_text === 'string'
      ? row.question_text
      : typeof row.question === 'string'
        ? row.question
        : null;
  const normalized =
    typeof row.normalized_question === 'string' ? row.normalized_question : '';
  return {
    id: String(row.id),
    question: questionText ?? normalized,
    question_text: questionText,
    normalized_question: normalized,
    ask_count: Number(row.ask_count ?? 1),
    status: (row.status as ChatbotUnansweredStatus) || 'pending',
    last_asked_at: String(row.last_asked_at ?? row.created_at ?? new Date().toISOString()),
    created_at: (row.created_at as string | undefined) ?? undefined,
    updated_at: (row.updated_at as string | undefined) ?? undefined,
  };
}

function isMissingChatbotSchema(err: unknown): boolean {
  const msg = getErrorMessage(err, '');
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    /relation .*chatbot_(kb|unanswered).* does not exist|could not find the table .*chatbot_(kb|unanswered)/i.test(
      msg
    )
  );
}

export function ChatbotTrainerManager() {
  const { pushToast } = useComposer();
  const { refreshPortfolio } = usePortfolio();

  const [subTab, setSubTab] = useState<TrainerSubTab>('kb');
  const [kbEntries, setKbEntries] = useState<ChatbotKbEntry[]>([]);
  const [unanswered, setUnanswered] = useState<ChatbotUnansweredEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [schemaMissing, setSchemaMissing] = useState(false);

  // Filters
  const [kbFilter, setKbFilter] = useState<KbFilter>('all');
  const [kbSearch, setKbSearch] = useState('');
  const [unansweredFilter, setUnansweredFilter] = useState<UnansweredFilter>('pending');
  const [unansweredSearch, setUnansweredSearch] = useState('');

  // Form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [trainingUnanswered, setTrainingUnanswered] =
    useState<ChatbotUnansweredEntry | null>(null);
  const [category, setCategory] = useState('general');
  const [question, setQuestion] = useState('');
  const [keywordsInput, setKeywordsInput] = useState('');
  const [answer, setAnswer] = useState('');
  const [actionLabel, setActionLabel] = useState('');
  const [actionUrl, setActionUrl] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [savingKb, setSavingKb] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Live Matcher Preview
  const [testPrompt, setTestPrompt] = useState('');
  const qaFormRef = useRef<HTMLFormElement | null>(null);
  const answerTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const loadChatbotData = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!opts?.silent) {
        setLoading(true);
      }
      try {
        const [kbRes, unRes] = await Promise.all([
          supabase
            .from('chatbot_kb')
            .select('*')
            .order('is_active', { ascending: false })
            .order('hit_count', { ascending: false })
            .order('created_at', { ascending: true }),
          supabase
            .from('chatbot_unanswered')
            .select('*')
            .order('ask_count', { ascending: false })
            .order('last_asked_at', { ascending: false }),
        ]);

        let missing = false;
        if (kbRes.error) {
          if (isMissingChatbotSchema(kbRes.error)) {
            missing = true;
          } else {
            pushToast('error', getErrorMessage(kbRes.error, 'Failed to load chatbot KB.'));
          }
        } else if (Array.isArray(kbRes.data)) {
          setKbEntries(kbRes.data.map((r) => mapKbRow(r as Record<string, unknown>)));
        }

        if (unRes.error) {
          if (isMissingChatbotSchema(unRes.error)) {
            missing = true;
          } else {
            pushToast(
              'error',
              getErrorMessage(unRes.error, 'Failed to load unanswered questions.')
            );
          }
        } else if (Array.isArray(unRes.data)) {
          setUnanswered(
            unRes.data.map((r) => mapUnansweredRow(r as Record<string, unknown>))
          );
        }

        setSchemaMissing(missing);
      } finally {
        if (!opts?.silent) {
          setLoading(false);
        }
      }
    },
    [pushToast]
  );

  useEffect(() => {
    loadChatbotData();
  }, [loadChatbotData]);

  const resetForm = () => {
    setEditingId(null);
    setTrainingUnanswered(null);
    setCategory('general');
    setQuestion('');
    setKeywordsInput('');
    setAnswer('');
    setActionLabel('');
    setActionUrl('');
    setIsActive(true);
  };

  const handleEditEntry = (entry: ChatbotKbEntry) => {
    setEditingId(entry.id);
    setTrainingUnanswered(null);
    setCategory(entry.category || 'general');
    setQuestion(entry.question);
    setKeywordsInput(entry.keywords.join(', '));
    setAnswer(entry.answer);
    setActionLabel(entry.action_label || '');
    setActionUrl(entry.action_url || '');
    setIsActive(entry.is_active);
    setSubTab('kb');
  };

  const handleStartTrainFromUnanswered = (item: ChatbotUnansweredEntry) => {
    const sourceText = getUnansweredQuestionText(item);
    setEditingId(null);
    setTrainingUnanswered(item);
    setCategory('general');
    setQuestion(sourceText);
    setKeywordsInput(extractKeywordsFromQuestion(sourceText).join(', '));
    setAnswer('');
    setActionLabel('');
    setActionUrl('');
    setIsActive(true);
    setSubTab('kb');
    requestAnimationFrame(() => {
      setTimeout(() => {
        qaFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        answerTextareaRef.current?.focus();
      }, 0);
    });
  };

  const handleSaveKb = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanQ = question.trim();
    const cleanA = answer.trim();
    if (!cleanQ || !cleanA) {
      pushToast('error', 'Question and Answer are both required.');
      return;
    }

    const parsedKeywords = keywordsInput
      .split(',')
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean);

    const payload = {
      category: category.trim().toLowerCase() || 'general',
      question: cleanQ,
      keywords:
        parsedKeywords.length > 0 ? parsedKeywords : extractKeywordsFromQuestion(cleanQ),
      answer: cleanA,
      action_label: actionLabel.trim() || null,
      action_url: actionUrl.trim() || null,
      is_active: isActive,
      updated_at: new Date().toISOString(),
    };

    setSavingKb(true);
    try {
      const { error } = editingId
        ? await supabase.from('chatbot_kb').update(payload).eq('id', editingId)
        : await supabase.from('chatbot_kb').insert(payload);

      if (error) throw error;

      if (trainingUnanswered) {
        const { data: updatedQueueRow, error: markErr } = await supabase
          .from('chatbot_unanswered')
          .update({ status: 'trained' })
          .eq('id', trainingUnanswered.id)
          .select('*')
          .single();

        if (markErr) {
          void recordAdminAuditLog({
            action: 'chatbot_kb_created',
            targetTable: 'chatbot_kb',
            details: `Trained chatbot Q&A "${cleanQ}" (queue status update failed: ${getErrorMessage(markErr, 'unknown error')})`,
          });
          resetForm();
          await loadChatbotData({ silent: true });
          await refreshPortfolio();
          pushToast(
            'error',
            `Saved Q&A to knowledge base, but could not mark unanswered question as trained: ${getErrorMessage(markErr, 'Update failed.')}`
          );
          return;
        }

        if (updatedQueueRow) {
          setUnanswered((prev) =>
            prev.map((row) =>
              row.id === trainingUnanswered.id
                ? mapUnansweredRow(updatedQueueRow as Record<string, unknown>)
                : row
            )
          );
        } else {
          setUnanswered((prev) =>
            prev.map((row) =>
              row.id === trainingUnanswered.id ? { ...row, status: 'trained' } : row
            )
          );
        }
      }

      void recordAdminAuditLog({
        action: editingId ? 'chatbot_kb_updated' : 'chatbot_kb_created',
        targetTable: 'chatbot_kb',
        details: `${editingId ? 'Updated' : 'Trained'} chatbot Q&A "${cleanQ}"`,
      });
      pushToast(
        'success',
        trainingUnanswered
          ? 'Trained answer saved and marked resolved in Unanswered Queue.'
          : editingId
            ? 'Q&A entry updated.'
            : 'Added Q&A entry to Chatbot KB.'
      );
      resetForm();
      await loadChatbotData({ silent: true });
      await refreshPortfolio();
    } catch (err) {
      pushToast('error', getErrorMessage(err, 'Failed to save Q&A entry.'));
    } finally {
      setSavingKb(false);
    }
  };

  const handleToggleKbActive = async (entry: ChatbotKbEntry) => {
    if (busyId === entry.id) return;
    const prevVal = entry.is_active;
    const nextVal = !prevVal;

    setBusyId(entry.id);
    setKbEntries((prev) =>
      prev.map((row) => (row.id === entry.id ? { ...row, is_active: nextVal } : row))
    );
    if (editingId === entry.id) {
      setIsActive(nextVal);
    }

    try {
      const { error } = await supabase
        .from('chatbot_kb')
        .update({ is_active: nextVal, updated_at: new Date().toISOString() })
        .eq('id', entry.id);
      if (error) throw error;

      void recordAdminAuditLog({
        action: 'chatbot_kb_toggled',
        targetTable: 'chatbot_kb',
        details: `Set "${entry.question}" active = ${nextVal}`,
      });
      pushToast('success', `${nextVal ? 'Activated' : 'Paused'} Q&A entry.`);
      await refreshPortfolio();
    } catch (err) {
      setKbEntries((prev) =>
        prev.map((row) => (row.id === entry.id ? { ...row, is_active: prevVal } : row))
      );
      if (editingId === entry.id) {
        setIsActive(prevVal);
      }
      pushToast('error', getErrorMessage(err, 'Failed to toggle Q&A status.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteKb = async (entry: ChatbotKbEntry) => {
    const { error } = await supabase.from('chatbot_kb').delete().eq('id', entry.id);
    if (error) {
      pushToast('error', getErrorMessage(error, 'Failed to delete Q&A entry.'));
      return;
    }
    if (editingId === entry.id) resetForm();
    setConfirmDeleteId(null);
    void recordAdminAuditLog({
      action: 'chatbot_kb_deleted',
      targetTable: 'chatbot_kb',
      details: `Deleted chatbot Q&A "${entry.question}"`,
    });
    pushToast('info', 'Q&A entry deleted.');
    await loadChatbotData({ silent: true });
    await refreshPortfolio();
  };

  const handleSetUnansweredStatus = async (
    item: ChatbotUnansweredEntry,
    nextStatus: ChatbotUnansweredStatus
  ) => {
    if (busyId === item.id) return;
    setBusyId(item.id);
    try {
      const { data: updatedRow, error } = await supabase
        .from('chatbot_unanswered')
        .update({ status: nextStatus })
        .eq('id', item.id)
        .select('*')
        .single();
      if (error) throw error;

      setUnanswered((prev) =>
        prev.map((row) =>
          row.id === item.id
            ? updatedRow
              ? mapUnansweredRow(updatedRow as Record<string, unknown>)
              : {
                  ...row,
                  status: nextStatus,
                }
            : row
        )
      );
      void recordAdminAuditLog({
        action: 'chatbot_unanswered_status',
        targetTable: 'chatbot_unanswered',
        details: `Marked "${getUnansweredQuestionText(item) || item.id}" as ${nextStatus}`,
      });
      pushToast(
        'info',
        nextStatus === 'ignored'
          ? 'Question dismissed.'
          : nextStatus === 'pending'
            ? 'Question reopened to Pending.'
            : `Question marked ${nextStatus}.`
      );
      await loadChatbotData({ silent: true });
    } catch (err) {
      pushToast('error', getErrorMessage(err, 'Failed to update question status.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteUnanswered = async (item: ChatbotUnansweredEntry) => {
    const { error } = await supabase
      .from('chatbot_unanswered')
      .delete()
      .eq('id', item.id);
    if (error) {
      pushToast('error', getErrorMessage(error, 'Failed to delete item.'));
      return;
    }
    setConfirmDeleteId(null);
    setUnanswered((prev) => prev.filter((row) => row.id !== item.id));
    pushToast('info', 'Removed from unanswered queue.');
  };

  const unansweredCounts = useMemo(
    () => ({
      pending: unanswered.filter((u) => u.status === 'pending').length,
      trained: unanswered.filter((u) => u.status === 'trained').length,
      ignored: unanswered.filter((u) => u.status === 'ignored').length,
      all: unanswered.length,
    }),
    [unanswered]
  );

  const pendingCount = unansweredCounts.pending;

  const filteredKb = useMemo(() => {
    const q = kbSearch.trim().toLowerCase();
    return kbEntries.filter((entry) => {
      if (kbFilter === 'active' && !entry.is_active) return false;
      if (kbFilter === 'inactive' && entry.is_active) return false;
      if (!q) return true;
      return (
        entry.question.toLowerCase().includes(q) ||
        entry.answer.toLowerCase().includes(q) ||
        entry.category.toLowerCase().includes(q) ||
        entry.keywords.some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [kbEntries, kbFilter, kbSearch]);

  const filteredUnanswered = useMemo(() => {
    const q = unansweredSearch.trim().toLowerCase();
    return unanswered.filter((item) => {
      if (unansweredFilter !== 'all' && item.status !== unansweredFilter) return false;
      if (!q) return true;
      const displayQuestion = getUnansweredQuestionText(item).toLowerCase();
      return (
        displayQuestion.includes(q) ||
        (item.normalized_question ?? '').toLowerCase().includes(q)
      );
    });
  }, [unanswered, unansweredFilter, unansweredSearch]);

  const liveMatchResult = useMemo(() => {
    if (!testPrompt.trim()) return null;
    return matchChatbotQuestion(testPrompt, kbEntries);
  }, [testPrompt, kbEntries]);

  return (
    <div className="space-y-6">
      {schemaMissing && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-900 dark:text-amber-200">
          <p className="font-semibold">
            Chatbot tables (`chatbot_kb` / `chatbot_unanswered`) are not initialized yet.
          </p>
          <p className="mt-1 opacity-90">
            Run{' '}
            <code className="font-mono">
              supabase/migrations/202612050006_chatbot_qa.sql
            </code>{' '}
            in your Supabase SQL Editor to create the Q&amp;A Knowledge Base, Unanswered Queue, and
            RPM-free RPC functions.
          </p>
        </div>
      )}

      {/* Top Header & Sub-tabs */}
      <div className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-xl p-5">
        <div>
          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            Zero-API-Key Q&amp;A Chatbot Trainer
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
            Train deterministic answers, keywords, and navigation actions—plus review questions your
            assistant couldn&apos;t answer yet.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('kb')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium ${
              subTab === 'kb' ? 'cms-tab-active' : 'cms-tab'
            }`}
          >
            <Bot className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Trained Q&amp;A ({kbEntries.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('unanswered')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium ${
              subTab === 'unanswered' ? 'cms-tab-active' : 'cms-tab'
            }`}
          >
            <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Unanswered Queue</span>
            {pendingCount > 0 && (
              <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                {pendingCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => void loadChatbotData()}
            className="cms-btn-secondary inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {subTab === 'kb' ? (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left: Live Matcher Preview + Trained Q&A List */}
          <div className="lg:col-span-5 space-y-4">
            {/* Live Matcher Sandbox */}
            <div className="glass-panel rounded-xl p-4 space-y-2.5">
              <div className="flex items-center gap-2">
                <Sparkles className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Live Deterministic Matcher Preview
                </h3>
              </div>
              <input
                type="text"
                value={testPrompt}
                onChange={(e) => setTestPrompt(e.target.value)}
                placeholder="Type a sample visitor question to test matching..."
                className="cms-input w-full rounded-md px-3 py-1.5 text-xs"
              />
              {testPrompt.trim() && (
                <div className="cms-surface-subtle rounded-lg p-3 text-xs space-y-1.5">
                  {liveMatchResult ? (
                    <>
                      <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                        <span className="text-emerald-700 dark:text-emerald-400">
                          Matched ({liveMatchResult.entry.category})
                        </span>
                        <span className="text-zinc-500 dark:text-zinc-400">
                          Score: {liveMatchResult.score}
                        </span>
                      </div>
                      <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                        {liveMatchResult.entry.question}
                      </p>
                      <p className="text-zinc-600 dark:text-zinc-300">
                        {liveMatchResult.entry.answer}
                      </p>
                      {liveMatchResult.matchedKeywords.length > 0 && (
                        <p className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                          Matched tokens: {liveMatchResult.matchedKeywords.join(', ')}
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="text-amber-700 dark:text-amber-300">
                      No confident match (score &lt; 20). Visitor will be prompted with Contact
                      Chanukya and this question will be logged to Unanswered Queue.
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Filter & List */}
            <div className="glass-panel rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  {(['all', 'active', 'inactive'] as KbFilter[]).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setKbFilter(f)}
                      className={`rounded-md px-2.5 py-1 font-mono text-[11px] capitalize ${
                        kbFilter === f ? 'cms-tab-active' : 'cms-tab'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={resetForm}
                  className="cms-btn-primary inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-semibold"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>New Q&amp;A</span>
                </button>
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                <input
                  type="search"
                  value={kbSearch}
                  onChange={(e) => setKbSearch(e.target.value)}
                  placeholder="Search questions, keywords, or answers..."
                  className="cms-input w-full rounded-md py-1.5 pl-8 pr-3 text-xs"
                />
              </div>
            </div>

            {loading ? (
              <div className="glass-panel rounded-xl p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
                Loading trained Q&amp;A entries...
              </div>
            ) : filteredKb.length === 0 ? (
              <div className="glass-panel rounded-xl p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
                No Q&amp;A entries match the current filter.
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredKb.map((entry) => (
                  <div
                    key={entry.id}
                    className={`glass-panel rounded-xl p-4 space-y-2.5 ${
                      editingId === entry.id
                        ? 'ring-1 ring-zinc-900 dark:ring-white/30'
                        : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
                          <span className="rounded border border-zinc-200 bg-zinc-100 px-1.5 py-0.5 uppercase text-zinc-700 dark:border-white/10 dark:bg-white/[0.06] dark:text-zinc-300">
                            {entry.category}
                          </span>
                          <span className="text-zinc-500 dark:text-zinc-400">
                            {entry.hit_count} hit{entry.hit_count === 1 ? '' : 's'}
                          </span>
                        </div>
                        <h4 className="mt-1.5 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                          {entry.question}
                        </h4>
                        <p className="mt-1 line-clamp-2 text-xs text-zinc-600 dark:text-zinc-300">
                          {entry.answer}
                        </p>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleEditEntry(entry)}
                          aria-label={`Edit Q&A ${entry.question}`}
                          className="cms-btn-secondary rounded p-1.5"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        {confirmDeleteId === entry.id ? (
                          <button
                            type="button"
                            onClick={() => handleDeleteKb(entry)}
                            className="rounded border border-red-500/30 bg-red-500/15 px-2 py-1 font-mono text-[11px] text-red-700 dark:text-red-300"
                          >
                            Confirm
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(entry.id)}
                            aria-label={`Delete Q&A ${entry.question}`}
                            className="cms-btn-secondary rounded p-1.5 hover:text-red-600 dark:hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {entry.keywords.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {entry.keywords.slice(0, 6).map((kw) => (
                          <span
                            key={kw}
                            className="rounded border border-zinc-200 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500 dark:border-white/10 dark:text-zinc-400"
                          >
                            {kw}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 pt-2.5 dark:border-white/10">
                      <ToggleSwitch
                        checked={entry.is_active}
                        disabled={busyId === entry.id}
                        onChange={() => handleToggleKbActive(entry)}
                        label={entry.is_active ? 'Active' : 'Paused'}
                      />
                      {entry.action_label && entry.action_url && (
                        <span className="truncate font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                          CTA: {entry.action_label} → {entry.action_url}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Right: Add / Edit Trained Q&A Form */}
          <form
            ref={qaFormRef}
            onSubmit={handleSaveKb}
            className="glass-panel lg:col-span-7 rounded-xl p-6 space-y-4 h-fit"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-3 dark:border-white/10">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {trainingUnanswered
                  ? 'Train Answer from Visitor Question'
                  : editingId
                    ? 'Edit Trained Q&A'
                    : 'Add Trained Q&A'}
              </h3>
              {(editingId || trainingUnanswered) && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="cms-btn-secondary inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs"
                >
                  <X className="h-3 w-3" />
                  <span>Cancel</span>
                </button>
              )}
            </div>

            {trainingUnanswered && (
              <div className="rounded-lg border border-blue-500/25 bg-blue-500/10 p-3 text-xs text-blue-900 dark:text-blue-200">
                Training answer for visitor question (asked{' '}
                <strong>{trainingUnanswered.ask_count}x</strong>). Saving automatically marks it
                as <strong>trained</strong> in the Unanswered Queue.
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs text-zinc-600 dark:text-zinc-400">
                  Category
                </label>
                <select
                  value={KB_CATEGORIES.includes(category) ? category : 'general'}
                  onChange={(e) => setCategory(e.target.value)}
                  className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs capitalize"
                >
                  {KB_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs text-zinc-600 dark:text-zinc-400">
                  Visitor Question
                </label>
                <input
                  type="text"
                  required
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="e.g., What distributed systems projects has Chanukya built?"
                  className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs text-zinc-600 dark:text-zinc-400">
                  Matching Keywords (comma-separated)
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setKeywordsInput(extractKeywordsFromQuestion(question).join(', '))
                  }
                  className="font-mono text-[11px] text-zinc-700 hover:underline dark:text-zinc-300"
                >
                  Auto-extract from Question
                </button>
              </div>
              <input
                type="text"
                value={keywordsInput}
                onChange={(e) => setKeywordsInput(e.target.value)}
                placeholder="distributed systems, architecture, projects, scalability"
                className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs"
              />
            </div>

            <div>
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">
                Trained Answer
              </label>
              <textarea
                ref={answerTextareaRef}
                rows={4}
                required
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                placeholder="Write a clear, concise answer returned immediately when matched..."
                className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm leading-relaxed"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs text-zinc-600 dark:text-zinc-400">
                  Action Button Label (optional)
                </label>
                <input
                  type="text"
                  value={actionLabel}
                  onChange={(e) => setActionLabel(e.target.value)}
                  placeholder="Explore Projects"
                  className="cms-input mt-1 w-full rounded-md px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs text-zinc-600 dark:text-zinc-400">
                  Action Route / URL (optional)
                </label>
                <input
                  type="text"
                  value={actionUrl}
                  onChange={(e) => setActionUrl(e.target.value)}
                  placeholder="/projects, /blog, /cv, /#contact, or https://..."
                  className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-zinc-200 pt-4 dark:border-white/10">
              <ToggleSwitch
                checked={isActive}
                onChange={() => setIsActive((v) => !v)}
                label={isActive ? 'Active in Widget' : 'Paused'}
              />

              <button
                type="submit"
                disabled={savingKb}
                className="cms-btn-primary inline-flex items-center gap-2 rounded-md px-5 py-2 text-xs font-semibold disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {savingKb
                    ? 'Saving...'
                    : trainingUnanswered
                      ? 'Save & Mark Trained'
                      : editingId
                        ? 'Update Q&A'
                        : 'Add Q&A Entry'}
                </span>
              </button>
            </div>
          </form>
        </div>
      ) : (
        /* Unanswered Questions Queue */
        <div className="space-y-4">
          <div className="glass-panel flex flex-col justify-between gap-3 rounded-xl p-4 sm:flex-row sm:items-center">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['pending', 'trained', 'ignored', 'all'] as UnansweredFilter[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setUnansweredFilter(f)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 font-mono text-[11px] capitalize ${
                    unansweredFilter === f ? 'cms-tab-active' : 'cms-tab'
                  }`}
                >
                  <span>{f}</span>
                  <span className="opacity-75">({unansweredCounts[f]})</span>
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                type="search"
                value={unansweredSearch}
                onChange={(e) => setUnansweredSearch(e.target.value)}
                placeholder="Search visitor questions..."
                className="cms-input w-full rounded-md py-1.5 pl-8 pr-3 text-xs"
              />
            </div>
          </div>

          {loading ? (
            <div className="glass-panel rounded-xl p-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
              Loading unanswered questions...
            </div>
          ) : filteredUnanswered.length === 0 ? (
            <div className="glass-panel rounded-xl p-10 text-center space-y-2">
              <CheckCircle2 className="mx-auto h-6 w-6 text-emerald-700 dark:text-emerald-400" />
              <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                {unansweredFilter === 'pending'
                  ? 'No pending unanswered questions right now.'
                  : 'No questions match this filter.'}
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Unmatched visitor questions logged by the floating portfolio widget will appear
                here sorted by frequency.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredUnanswered.map((item) => (
                <div
                  key={item.id}
                  className="glass-panel flex flex-col justify-between gap-4 rounded-xl p-4 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
                      <span
                        className={`rounded px-1.5 py-0.5 uppercase ${
                          item.status === 'pending'
                            ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                            : item.status === 'trained'
                              ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
                              : 'bg-zinc-200 text-zinc-600 dark:bg-white/10 dark:text-zinc-400'
                        }`}
                      >
                        {item.status}
                      </span>
                      <span className="text-zinc-700 dark:text-zinc-300 font-semibold">
                        Asked {item.ask_count}x
                      </span>
                      <span className="text-zinc-400">·</span>
                      <span className="text-zinc-500 dark:text-zinc-400">
                        Last asked: {new Date(item.last_asked_at).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                      {item.question_text ||
                        item.question ||
                        item.normalized_question ||
                        '(No question text)'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleStartTrainFromUnanswered(item)}
                      className="cms-btn-primary inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold"
                    >
                      <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Train Answer</span>
                    </button>

                    {item.status === 'pending' ? (
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => handleSetUnansweredStatus(item, 'ignored')}
                        className="cms-btn-secondary inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium disabled:opacity-50"
                      >
                        <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Dismiss</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => handleSetUnansweredStatus(item, 'pending')}
                        className="cms-btn-secondary inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Reopen</span>
                      </button>
                    )}

                    {confirmDeleteId === item.id ? (
                      <button
                        type="button"
                        onClick={() => handleDeleteUnanswered(item)}
                        className="rounded border border-red-500/30 bg-red-500/15 px-2.5 py-1.5 font-mono text-[11px] text-red-700 dark:text-red-300"
                      >
                        Confirm
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(item.id)}
                        aria-label={`Delete question ${getUnansweredQuestionText(item) || item.id}`}
                        className="cms-btn-secondary rounded p-1.5 hover:text-red-600 dark:hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
