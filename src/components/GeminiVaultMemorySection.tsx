import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Brain,
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  RefreshCw,
  Shield,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  fetchGeminiKeyStatus,
  isMissingAiSchemaError,
  saveGeminiApiKey,
} from '@/lib/ai';
import { getErrorMessage, recordAdminAuditLog, supabase } from '@/lib/supabase';
import { useComposer } from '@/context/ComposerContext';
import { ToggleSwitch } from '@/components/ToggleSwitch';
import type { AiMemoryCategory, CmsAiMemory, GeminiKeyStatus } from '@/types/portfolio';

const MEMORY_CATEGORIES: { value: AiMemoryCategory; label: string }[] = [
  { value: 'identity', label: 'Identity' },
  { value: 'style', label: 'Style' },
  { value: 'experience', label: 'Experience' },
  { value: 'project', label: 'Project' },
  { value: 'fact', label: 'Fact' },
];

function formatDateTime(value?: string | null): string {
  if (!value) return 'Never';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString();
}

export function GeminiVaultMemorySection() {
  const { pushToast } = useComposer();

  // Vault Gemini API Key state
  const [keyStatus, setKeyStatus] = useState<GeminiKeyStatus>({
    configured: false,
    updated_at: null,
  });
  const [loadingKeyStatus, setLoadingKeyStatus] = useState(true);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [savingApiKey, setSavingApiKey] = useState(false);

  // Memory Bank state
  const [memories, setMemories] = useState<CmsAiMemory[]>([]);
  const [loadingMemories, setLoadingMemories] = useState(true);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  // Add / Edit Memory form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [memCategory, setMemCategory] = useState<string>('fact');
  const [memTitle, setMemTitle] = useState('');
  const [memText, setMemText] = useState('');
  const [memActive, setMemActive] = useState(true);
  const [savingMemory, setSavingMemory] = useState(false);
  const [busyToggleId, setBusyToggleId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadVaultAndMemory = useCallback(async () => {
    setLoadingKeyStatus(true);
    setLoadingMemories(true);

    try {
      const [statusResult, memResult] = await Promise.allSettled([
        fetchGeminiKeyStatus(),
        supabase
          .from('cms_ai_memory')
          .select('*')
          .order('is_active', { ascending: false })
          .order('updated_at', { ascending: false }),
      ]);

      let missingSchema = false;

      if (statusResult.status === 'fulfilled') {
        setKeyStatus(statusResult.value);
      } else if (isMissingAiSchemaError(statusResult.reason)) {
        missingSchema = true;
      } else {
        pushToast(
          'error',
          getErrorMessage(statusResult.reason, 'Failed to check Vault Gemini API key status.')
        );
      }

      if (memResult.status === 'fulfilled') {
        const { data, error } = memResult.value;
        if (error) {
          if (isMissingAiSchemaError(error)) {
            missingSchema = true;
            setMemories([]);
          } else {
            pushToast('error', getErrorMessage(error, 'Failed to load AI memories.'));
          }
        } else {
          setMemories((data as CmsAiMemory[]) || []);
        }
      }

      setSchemaMissing(missingSchema);
    } finally {
      setLoadingKeyStatus(false);
      setLoadingMemories(false);
    }
  }, [pushToast]);

  useEffect(() => {
    loadVaultAndMemory();
  }, [loadVaultAndMemory]);

  const handleSaveGeminiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = apiKeyInput.trim();
    if (cleaned.length < 10) {
      pushToast('error', 'Please enter a valid Gemini API key.');
      return;
    }

    setSavingApiKey(true);
    try {
      const updated = await saveGeminiApiKey(cleaned);
      let latestStatus = updated;
      try {
        latestStatus = await fetchGeminiKeyStatus();
      } catch {
        // Keep optimistic/RPC return status if immediate re-check fails
      }
      setKeyStatus(latestStatus);
      setApiKeyInput('');
      setShowApiKey(false);
      setSchemaMissing(false);
      pushToast('success', 'Gemini API key saved securely to Supabase Vault.');
    } catch (err) {
      if (isMissingAiSchemaError(err)) {
        setSchemaMissing(true);
      }
      pushToast('error', getErrorMessage(err, 'Failed to save Gemini API key to Vault.'));
    } finally {
      setSavingApiKey(false);
    }
  };

  const resetMemoryForm = () => {
    setEditingId(null);
    setMemCategory('fact');
    setMemTitle('');
    setMemText('');
    setMemActive(true);
  };

  const handleSaveMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = memText.trim();
    if (!text) {
      pushToast('error', 'Memory detail text cannot be empty.');
      return;
    }

    const derivedTitle =
      memTitle.trim() ||
      (text.length > 52 ? `${text.slice(0, 49).trim()}...` : text);

    setSavingMemory(true);
    try {
      const payload = {
        category: memCategory.trim() || 'fact',
        title: derivedTitle,
        memory_text: text,
        is_active: memActive,
        updated_at: new Date().toISOString(),
      };

      const { error } = editingId
        ? await supabase.from('cms_ai_memory').update(payload).eq('id', editingId)
        : await supabase.from('cms_ai_memory').insert(payload);

      if (error) throw error;

      void recordAdminAuditLog({
        action: editingId ? 'ai_memory_updated' : 'ai_memory_created',
        targetTable: 'cms_ai_memory',
        details: `${editingId ? 'Updated' : 'Added'} AI memory "${derivedTitle}" (${payload.category})`,
      });
      pushToast(
        'success',
        editingId ? 'AI memory updated.' : 'Saved fact to Gemini Memory Bank.'
      );
      resetMemoryForm();
      await loadVaultAndMemory();
    } catch (err) {
      pushToast('error', getErrorMessage(err, 'Failed to save AI memory.'));
    } finally {
      setSavingMemory(false);
    }
  };

  const handleToggleMemoryActive = async (item: CmsAiMemory) => {
    if (busyToggleId === item.id) return;
    const prevVal = item.is_active;
    const nextVal = !prevVal;

    setBusyToggleId(item.id);
    setMemories((prev) =>
      prev.map((m) => (m.id === item.id ? { ...m, is_active: nextVal } : m))
    );
    if (editingId === item.id) {
      setMemActive(nextVal);
    }

    try {
      const { error } = await supabase
        .from('cms_ai_memory')
        .update({ is_active: nextVal })
        .eq('id', item.id);
      if (error) throw error;

      void recordAdminAuditLog({
        action: 'ai_memory_toggled',
        targetTable: 'cms_ai_memory',
        details: `Set AI memory "${item.title}" active = ${nextVal}`,
      });
      pushToast('success', `"${item.title}" ${nextVal ? 'activated' : 'paused'}.`);
    } catch (err) {
      setMemories((prev) =>
        prev.map((m) => (m.id === item.id ? { ...m, is_active: prevVal } : m))
      );
      if (editingId === item.id) {
        setMemActive(prevVal);
      }
      pushToast('error', getErrorMessage(err, 'Failed to toggle AI memory.'));
    } finally {
      setBusyToggleId(null);
    }
  };

  const handleDeleteMemory = async (item: CmsAiMemory) => {
    const { error } = await supabase.from('cms_ai_memory').delete().eq('id', item.id);
    if (error) {
      pushToast('error', getErrorMessage(error, 'Failed to delete AI memory.'));
      return;
    }

    if (editingId === item.id) {
      resetMemoryForm();
    }
    setConfirmDeleteId(null);
    void recordAdminAuditLog({
      action: 'ai_memory_deleted',
      targetTable: 'cms_ai_memory',
      details: `Deleted AI memory "${item.title}"`,
    });
    pushToast('info', 'AI memory deleted.');
    await loadVaultAndMemory();
  };

  const filteredMemories = useMemo(() => {
    if (categoryFilter === 'all') return memories;
    return memories.filter((m) => m.category === categoryFilter);
  }, [memories, categoryFilter]);

  const activeCount = useMemo(
    () => memories.filter((m) => m.is_active).length,
    [memories]
  );

  return (
    <div className="space-y-6">
      {schemaMissing && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-900 dark:text-amber-200">
          <p className="font-semibold">
            AI Vault RPCs or `cms_ai_memory` table are not initialized yet.
          </p>
          <p className="mt-1 opacity-90">
            Run{' '}
            <code className="font-mono">
              supabase/migrations/202612050003_ai_vault_and_memory.sql
            </code>{' '}
            in your Supabase SQL Editor to enable Supabase Vault storage for your Gemini key and the
            AI Memory Bank.
          </p>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Gemini API Key (Supabase Vault) */}
        <section className="glass-panel rounded-xl p-6 lg:col-span-5 space-y-4 h-fit">
          <div className="flex items-start justify-between gap-3 border-b border-zinc-200 pb-3.5 dark:border-white/10">
            <div className="flex items-center gap-2.5">
              <KeyRound className="h-4 w-4 text-zinc-700 dark:text-zinc-300" aria-hidden="true" />
              <div>
                <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                  Gemini API Key (Vault)
                </h2>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Encrypted at rest in <code className="font-mono">vault.secrets</code>
                </p>
              </div>
            </div>

            {loadingKeyStatus ? (
              <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                Checking...
              </span>
            ) : keyStatus.configured ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-600/25 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[11px] text-emerald-800 dark:border-emerald-400/25 dark:text-emerald-300">
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                <span>Configured</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 font-mono text-[11px] text-amber-800 dark:text-amber-300">
                <span>Not Configured</span>
              </span>
            )}
          </div>

          <div className="cms-surface-subtle space-y-1.5 rounded-lg p-3.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                Vault Secret Name
              </span>
              <span className="font-mono text-[11px] text-zinc-900 dark:text-zinc-100">
                gemini_api_key
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                Last Updated
              </span>
              <span className="font-mono text-[11px] text-zinc-900 dark:text-zinc-100">
                {keyStatus.configured ? formatDateTime(keyStatus.updated_at) : 'Not saved yet'}
              </span>
            </div>
          </div>

          <form onSubmit={handleSaveGeminiKey} className="space-y-3">
            <div>
              <label
                htmlFor="vault-gemini-key"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                {keyStatus.configured ? 'Rotate / Update Gemini API Key' : 'Save Gemini API Key'}
              </label>
              <div className="relative mt-1.5">
                <input
                  id="vault-gemini-key"
                  type={showApiKey ? 'text' : 'password'}
                  autoComplete="off"
                  spellCheck={false}
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  placeholder="AIzaSy..."
                  className="cms-input w-full rounded-md px-3 py-2 pr-9 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey((v) => !v)}
                  aria-label={showApiKey ? 'Hide Gemini API key' : 'Show Gemini API key'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                >
                  {showApiKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={savingApiKey || !apiKeyInput.trim()}
              className="cms-btn-primary inline-flex w-full items-center justify-center gap-2 rounded-md px-4 py-2 text-xs font-semibold disabled:opacity-50"
            >
              <Shield className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {savingApiKey
                  ? 'Saving to Vault...'
                  : keyStatus.configured
                    ? 'Update Gemini Key in Vault'
                    : 'Save Gemini Key to Vault'}
              </span>
            </button>
          </form>

          <p className="text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
            Stored strictly in Supabase Vault via <code className="font-mono">SECURITY DEFINER</code>{' '}
            RPCs. The raw key is never placed in <code className="font-mono">.env</code> or sent
            back to the browser—only the authenticated <code className="font-mono">enhance-content</code>{' '}
            Edge Function reads it using service-role privileges.
          </p>
        </section>

        {/* Gemini Memory Bank */}
        <section className="glass-panel rounded-xl p-6 lg:col-span-7 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-3.5 dark:border-white/10">
            <div className="flex items-center gap-2.5">
              <Brain className="h-4 w-4 text-zinc-700 dark:text-zinc-300" aria-hidden="true" />
              <div>
                <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                  Gemini Memory Bank
                </h2>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Active memories ({activeCount}/{memories.length}) shape every Enhance with AI output.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={loadVaultAndMemory}
              disabled={loadingMemories}
              className="cms-btn-secondary inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-[11px] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3 w-3 ${loadingMemories ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>
          </div>

          {/* Save Fact / Add or Edit Memory Form */}
          <form
            onSubmit={handleSaveMemory}
            className="cms-surface-subtle space-y-3 rounded-lg p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                <Sparkles className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                <span>{editingId ? 'Edit Saved Memory' : 'Save Fact to Memory'}</span>
              </span>
              <ToggleSwitch
                checked={memActive}
                onChange={() => setMemActive((v) => !v)}
                label={memActive ? 'Active' : 'Paused'}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-[11px] text-zinc-600 dark:text-zinc-400">
                  Category
                </label>
                <select
                  value={memCategory}
                  onChange={(e) => setMemCategory(e.target.value)}
                  className="cms-input mt-1 w-full rounded-md px-2.5 py-1.5 font-mono text-xs"
                >
                  {MEMORY_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] text-zinc-600 dark:text-zinc-400">
                  Short Label / Title (optional for quick facts)
                </label>
                <input
                  type="text"
                  value={memTitle}
                  onChange={(e) => setMemTitle(e.target.value)}
                  placeholder="e.g., Distributed Systems Specialization"
                  className="cms-input mt-1 w-full rounded-md px-3 py-1.5 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-zinc-600 dark:text-zinc-400">
                Fact, Background, or Style Instruction
              </label>
              <textarea
                rows={2}
                required
                value={memText}
                onChange={(e) => setMemText(e.target.value)}
                placeholder="e.g., Designed multi-region event pipelines processing 120k events/sec at <15ms p99 latency; keep tone direct and architectural."
                className="cms-input mt-1 w-full rounded-md px-3 py-2 text-xs leading-relaxed"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              {editingId && (
                <button
                  type="button"
                  onClick={resetMemoryForm}
                  className="cms-btn-secondary rounded-md px-3 py-1.5 text-xs font-medium"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                disabled={savingMemory || !memText.trim()}
                className="cms-btn-primary inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {savingMemory
                    ? 'Saving...'
                    : editingId
                      ? 'Update Memory'
                      : 'Save Fact to Memory'}
                </span>
              </button>
            </div>
          </form>

          {/* Category Filter */}
          <div className="flex flex-wrap items-center gap-1.5">
            {['all', ...MEMORY_CATEGORIES.map((c) => c.value)].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`rounded-md px-2.5 py-1 font-mono text-[11px] capitalize ${
                  categoryFilter === cat ? 'cms-tab-active' : 'cms-tab'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* Memory Rows */}
          {loadingMemories ? (
            <div className="py-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
              Loading AI memories...
            </div>
          ) : filteredMemories.length === 0 ? (
            <div className="rounded-lg border border-dashed border-zinc-200 py-8 text-center text-xs text-zinc-500 dark:border-white/10 dark:text-zinc-400">
              No memories in this category yet. Save a fact above to teach Gemini your style and
              background.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
              {filteredMemories.map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg border border-zinc-200 bg-white/70 p-3.5 space-y-2 dark:border-white/10 dark:bg-white/[0.02]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded border border-zinc-200 bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] uppercase text-zinc-700 dark:border-white/10 dark:bg-white/[0.06] dark:text-zinc-300">
                          {item.category}
                        </span>
                        <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          {item.title}
                        </h3>
                      </div>
                      <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                        {item.memory_text}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <ToggleSwitch
                        checked={item.is_active}
                        disabled={busyToggleId === item.id}
                        onChange={() => handleToggleMemoryActive(item)}
                        label={item.is_active ? 'Active' : 'Off'}
                      />

                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(item.id);
                          setMemCategory(item.category);
                          setMemTitle(item.title);
                          setMemText(item.memory_text);
                          setMemActive(item.is_active);
                        }}
                        aria-label={`Edit memory ${item.title}`}
                        className="cms-btn-secondary rounded p-1.5"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>

                      {confirmDeleteId === item.id ? (
                        <button
                          type="button"
                          onClick={() => handleDeleteMemory(item)}
                          className="rounded border border-red-500/30 bg-red-500/15 px-2 py-1 font-mono text-[11px] text-red-700 dark:text-red-300"
                        >
                          Confirm
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(item.id)}
                          aria-label={`Delete memory ${item.title}`}
                          className="cms-btn-secondary rounded p-1.5 hover:text-red-600 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
