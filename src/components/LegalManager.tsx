import { useCallback, useEffect, useState } from 'react';
import {
  Database,
  ExternalLink,
  Plus,
  RefreshCw,
  Save,
  Scale,
  Trash2,
} from 'lucide-react';
import {
  DEFAULT_LEGAL_DOCUMENTS,
  PORTFOLIO_URL,
  getErrorMessage,
  isSafeExternalUrl,
  recordAdminAuditLog,
  supabase,
  type LegalDocument,
} from '@/lib/supabase';
import { useComposer } from '@/context/ComposerContext';
import { ToggleSwitch } from '@/components/ToggleSwitch';
import { EnhanceWithAiControl } from '@/components/EnhanceWithAiControl';

const CORE_SLUGS = new Set([
  'privacy-policy',
  'terms-and-conditions',
  'information-sharing',
  'email-notifications-policy',
]);

function normalizeSlug(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function getPortfolioRouteForSlug(slug: string): string {
  if (CORE_SLUGS.has(slug)) return `/${slug}`;
  return `/policies/${slug}`;
}

export function LegalManager() {
  const { pushToast } = useComposer();
  const [docs, setDocs] = useState<LegalDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [missingTable, setMissingTable] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [saving, setSaving] = useState(false);

  const [selectedSlug, setSelectedSlug] = useState<string>('privacy-policy');
  const [creatingNew, setCreatingNew] = useState(false);
  const [newSlugInput, setNewSlugInput] = useState('');

  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [content, setContent] = useState('');
  const [isPublished, setIsPublished] = useState(true);
  const [confirmDeleteSlug, setConfirmDeleteSlug] = useState<string | null>(null);

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('legal_documents')
      .select('*')
      .order('slug', { ascending: true });

    if (error) {
      const code = (error as { code?: string }).code;
      if (
        code === '42P01' ||
        code === 'PGRST205' ||
        /legal_documents/i.test(error.message)
      ) {
        setMissingTable(true);
        setDocs(DEFAULT_LEGAL_DOCUMENTS);
      } else {
        pushToast('error', getErrorMessage(error, 'Failed to load legal documents.'));
      }
    } else {
      setMissingTable(false);
      const rows = (data as LegalDocument[]) || [];
      setDocs(rows);
      if (rows.length > 0 && !rows.some((r) => r.slug === selectedSlug) && !creatingNew) {
        setSelectedSlug(rows[0].slug);
      }
    }
    setLoading(false);
  }, [pushToast, selectedSlug, creatingNew]);

  useEffect(() => {
    loadDocuments();
  }, [loadDocuments]);

  useEffect(() => {
    if (creatingNew) return;
    const found =
      docs.find((d) => d.slug === selectedSlug) ||
      DEFAULT_LEGAL_DOCUMENTS.find((d) => d.slug === selectedSlug);
    if (found) {
      setTitle(found.title || '');
      setSubtitle(found.subtitle || '');
      setContent(found.content || '');
      setIsPublished(found.is_published);
    }
  }, [selectedSlug, docs, creatingNew]);

  const handleSeedDefaults = async () => {
    setSeeding(true);
    try {
      const payload = DEFAULT_LEGAL_DOCUMENTS.map((d) => ({
        slug: d.slug,
        title: d.title,
        subtitle: d.subtitle || null,
        content: d.content,
        is_published: d.is_published,
        updated_at: new Date().toISOString(),
      }));

      const { error } = await supabase
        .from('legal_documents')
        .upsert(payload, { onConflict: 'slug', ignoreDuplicates: true });

      if (error) throw error;
      void recordAdminAuditLog({
        action: 'legal_documents_initialized',
        targetTable: 'legal_documents',
        details: 'Initialized default legal & policy documents',
      });
      pushToast('success', 'Default policy documents initialized.');
      await loadDocuments();
    } catch (err) {
      pushToast('error', getErrorMessage(err, 'Failed to initialize policy documents.'));
    } finally {
      setSeeding(false);
    }
  };

  const handleStartNew = () => {
    setCreatingNew(true);
    setNewSlugInput('');
    setTitle('');
    setSubtitle('');
    setContent('## Overview\n');
    setIsPublished(true);
    setConfirmDeleteSlug(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetSlug = creatingNew ? normalizeSlug(newSlugInput) : selectedSlug;
    if (!targetSlug) {
      pushToast('error', 'Please enter a valid URL slug (letters, numbers, hyphens).');
      return;
    }

    setSaving(true);
    try {
      const { error } = await supabase.from('legal_documents').upsert(
        {
          slug: targetSlug,
          title: title.trim(),
          subtitle: subtitle.trim() || null,
          content: content.trim(),
          is_published: isPublished,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'slug' }
      );

      if (error) throw error;

      void recordAdminAuditLog({
        action: 'legal_document_saved',
        targetTable: 'legal_documents',
        details: `Saved policy "${targetSlug}" (${isPublished ? 'published' : 'draft'})`,
      });
      pushToast('success', `Saved "${title.trim()}" (${targetSlug}).`);
      setCreatingNew(false);
      setSelectedSlug(targetSlug);
      await loadDocuments();
    } catch (err) {
      pushToast('error', getErrorMessage(err, 'Failed to save legal document.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (slug: string) => {
    const { error } = await supabase.from('legal_documents').delete().eq('slug', slug);
    if (error) {
      pushToast('error', getErrorMessage(error, 'Failed to delete policy document.'));
      return;
    }
    void recordAdminAuditLog({
      action: 'legal_document_deleted',
      targetTable: 'legal_documents',
      details: `Deleted policy "${slug}"`,
    });
    setConfirmDeleteSlug(null);
    pushToast('success', `Removed policy "${slug}".`);
    if (selectedSlug === slug) {
      setSelectedSlug('privacy-policy');
    }
    await loadDocuments();
  };

  const sidebarItems: LegalDocument[] =
    docs.length > 0 ? docs : DEFAULT_LEGAL_DOCUMENTS;
  const activeRoute = creatingNew
    ? getPortfolioRouteForSlug(normalizeSlug(newSlugInput) || 'custom-policy')
    : getPortfolioRouteForSlug(selectedSlug);

  return (
    <div className="space-y-6">
      <div className="glass-panel flex flex-col justify-between gap-4 rounded-xl p-5 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <Scale className="h-4 w-4 text-zinc-700 dark:text-zinc-300" aria-hidden="true" />
            <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              Legal &amp; Policy Documents
            </h2>
          </div>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Manage Data Privacy Policy, Terms &amp; Conditions, Information Sharing Policy, and
            custom compliance pages published on your portfolio.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!missingTable && docs.length < DEFAULT_LEGAL_DOCUMENTS.length && (
            <button
              type="button"
              disabled={seeding}
              onClick={handleSeedDefaults}
              className="cms-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-2 text-xs font-medium disabled:opacity-50"
            >
              <Database className="h-3.5 w-3.5" />
              <span>{seeding ? 'Initializing...' : 'Initialize Default Policies'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleStartNew}
            className="cms-btn-primary inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-semibold"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Policy</span>
          </button>
          <button
            type="button"
            onClick={() => loadDocuments()}
            className="cms-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-2 text-xs font-medium"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {missingTable && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-200">
          <p className="font-semibold">
            `legal_documents` table has not been created yet in Supabase.
          </p>
          <p className="mt-1 opacity-90">
            Run <code className="font-mono">supabase/migrations/202612050001_legal_documents.sql</code>{' '}
            in your Supabase SQL Editor to enable saving and publishing legal policies.
          </p>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Document Selector */}
        <div className="lg:col-span-4 space-y-2">
          {loading ? (
            <div className="glass-panel h-40 rounded-xl animate-pulse" />
          ) : (
            sidebarItems.map((doc) => {
              const active = !creatingNew && selectedSlug === doc.slug;
              return (
                <button
                  key={doc.slug}
                  type="button"
                  onClick={() => {
                    setCreatingNew(false);
                    setSelectedSlug(doc.slug);
                    setConfirmDeleteSlug(null);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3.5 py-3 text-left text-xs transition-engineered ${
                    active
                      ? 'border-zinc-900 bg-zinc-100 text-zinc-900 dark:border-white/30 dark:bg-white/[0.08] dark:text-zinc-100'
                      : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:text-zinc-900 dark:border-white/10 dark:bg-[#161920] dark:text-zinc-400 dark:hover:text-zinc-100'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{doc.title}</p>
                    <p className="mt-0.5 truncate font-mono text-[11px] opacity-75">
                      {getPortfolioRouteForSlug(doc.slug)}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 font-mono text-[10px] ${
                      doc.is_published
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {doc.is_published ? 'Published' : 'Draft'}
                  </span>
                </button>
              );
            })
          )}
        </div>

        {/* Policy Editor Form */}
        <form
          onSubmit={handleSave}
          className="glass-panel lg:col-span-8 rounded-xl p-6 space-y-4 h-fit"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-3 dark:border-white/10">
            <div>
              <h3 className="font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {creatingNew ? 'Create Policy Document' : `Editing: ${selectedSlug}`}
              </h3>
              <div className="mt-0.5 flex items-center gap-2 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                <span>Public URL: {activeRoute}</span>
                {!creatingNew && isSafeExternalUrl(PORTFOLIO_URL) && (
                  <a
                    href={`${PORTFOLIO_URL.replace(/\/$/, '')}${activeRoute}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 hover:underline text-zinc-700 dark:text-zinc-300"
                  >
                    <span>Open</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            </div>

            <ToggleSwitch
              checked={isPublished}
              onChange={() => setIsPublished((v) => !v)}
              label="Published"
            />
          </div>

          {creatingNew && (
            <div>
              <label className="block text-xs text-zinc-600 dark:text-zinc-400">
                URL Slug (e.g. cookie-policy → /policies/cookie-policy)
              </label>
              <input
                type="text"
                required
                value={newSlugInput}
                onChange={(e) => setNewSlugInput(e.target.value)}
                placeholder="cookie-policy"
                className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-xs"
              />
            </div>
          )}

          <div>
            <label className="block text-xs text-zinc-600 dark:text-zinc-400">
              Document Title
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Data Privacy Policy"
              className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs text-zinc-600 dark:text-zinc-400">
              Subtitle / Summary
            </label>
            <input
              type="text"
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              placeholder="Short description shown under the document heading..."
              className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
            />
            <EnhanceWithAiControl
              value={subtitle}
              fieldContext={`Legal / policy document subtitle${title ? ` for "${title}"` : ''}`}
              defaultTone="concise"
              onApply={setSubtitle}
            />
          </div>

          <div>
            <label className="block text-xs text-zinc-600 dark:text-zinc-400">
              Policy Content (Supports `## Section Headings`, bullet lines `- item`, and paragraphs)
            </label>
            <textarea
              rows={13}
              required
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="## Overview&#10;Write clear policy sections here..."
              className="cms-input mt-1 w-full rounded-md p-3 font-mono text-xs leading-relaxed"
            />
            <EnhanceWithAiControl
              value={content}
              fieldContext={`Policy document markdown content (preserve ## section headings and - bullet formatting)${title ? ` for "${title}"` : ''}`}
              defaultTone="editorial"
              onApply={setContent}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 pt-4 dark:border-white/10">
            <div>
              {!creatingNew && !CORE_SLUGS.has(selectedSlug) && (
                confirmDeleteSlug === selectedSlug ? (
                  <button
                    type="button"
                    onClick={() => handleDelete(selectedSlug)}
                    className="rounded border border-red-500/30 bg-red-500/15 px-3 py-1.5 font-mono text-xs text-red-700 dark:text-red-300"
                  >
                    Confirm Delete
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteSlug(selectedSlug)}
                    className="cms-btn-secondary inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs hover:text-red-600 dark:hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete Custom Policy</span>
                  </button>
                )
              )}
            </div>

            <div className="flex items-center gap-2">
              {creatingNew && (
                <button
                  type="button"
                  onClick={() => setCreatingNew(false)}
                  className="cms-btn-secondary rounded-md px-3.5 py-2 text-xs font-medium"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                disabled={saving || missingTable}
                className="cms-btn-primary inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs font-semibold disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{saving ? 'Saving...' : 'Save Policy Document'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
