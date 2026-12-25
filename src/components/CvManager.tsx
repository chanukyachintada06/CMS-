import { useCallback, useEffect, useState } from 'react';
import mammothBrowser from 'mammoth/mammoth.browser';
import {
  CheckCircle2,
  ExternalLink,
  FileText,
  FileUp,
  Globe,
  RefreshCw,
  Save,
  ShieldAlert,
} from 'lucide-react';
import {
  getErrorMessage,
  isSafeHttpsUrl,
  recordAdminAuditLog,
  supabase,
  uploadPublicPortfolioAsset,
  type CvProfile,
  type RedactionLogEntry,
} from '@/lib/supabase';
import { sanitizeRichHtml, scrubSensitiveCvInfo } from '@/utils/cvScrubber';
import { toMaskedMediaUrl } from '@/utils/mediaUrl';
import { useComposer } from '@/context/ComposerContext';
import { usePortfolio } from '@/context/PortfolioContext';

async function convertDocxArrayBufferToHtml(arrayBuffer: ArrayBuffer): Promise<string> {
  const mod = mammothBrowser as unknown as {
    convertToHtml?: (input: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string }>;
    default?: {
      convertToHtml?: (input: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string }>;
    };
  };
  const winMammoth =
    typeof window !== 'undefined'
      ? (window as unknown as {
          mammoth?: {
            convertToHtml?: (input: {
              arrayBuffer: ArrayBuffer;
            }) => Promise<{ value: string }>;
          };
        }).mammoth
      : undefined;

  const convert = mod?.convertToHtml || mod?.default?.convertToHtml || winMammoth?.convertToHtml;
  if (typeof convert !== 'function') {
    throw new Error('DOCX parser (mammoth browser bundle) failed to initialize.');
  }

  const result = await convert({ arrayBuffer });
  return result.value || '';
}

export function CvManager() {
  const { pushToast } = useComposer();
  const { refreshPortfolio } = usePortfolio();
  const [profiles, setProfiles] = useState<CvProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);

  const [activeId, setActiveId] = useState<string | null>(null);
  const [profileTitle, setProfileTitle] = useState('Staff Engineer CV');
  const [versionLabel, setVersionLabel] = useState('v1.0');
  const [blocklistText, setBlocklistText] = useState('');
  const [rawExtractedHtml, setRawExtractedHtml] = useState('');
  const [scrubbedHtml, setScrubbedHtml] = useState('');
  const [redactionLog, setRedactionLog] = useState<RedactionLogEntry[]>([]);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);

  const loadProfiles = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('cv_profiles')
      .select('id, profile_title, version_label, scrubbed_html, pdf_url, is_published, updated_at')
      .order('updated_at', { ascending: false });

    if (error) {
      console.error('[CvManager] Failed to load cv_profiles:', error);
      pushToast('error', error.message);
    } else if (data) {
      const typed = data as CvProfile[];
      setProfiles(typed);
      if (typed.length > 0 && !activeId) {
        const latest = typed[0];
        setActiveId(latest.id);
        setProfileTitle(latest.profile_title || 'Staff Engineer CV');
        setVersionLabel(latest.version_label || 'v1.0');
        setScrubbedHtml(latest.scrubbed_html || '');
        setRawExtractedHtml(latest.scrubbed_html || '');
        setRedactionLog(
          Array.isArray(latest.redaction_log) ? latest.redaction_log : []
        );
        setBlocklistText(
          Array.isArray(latest.custom_blocklist)
            ? latest.custom_blocklist.join('\n')
            : ''
        );
        setPdfUrl(latest.pdf_url || null);
      }
    }
    setLoading(false);
  }, [activeId, pushToast]);

  useEffect(() => {
    loadProfiles();
  }, [loadProfiles]);

  const parseBlocklist = (text: string): string[] =>
    text
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);

  const handleDocxUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.name.toLowerCase().endsWith('.docx')) {
      pushToast('error', 'Please upload a .docx Word document.');
      return;
    }

    setProcessing(true);
    try {
      // 1. Parse client-side via mammoth browser build (never upload raw PII .docx publicly)
      const arrayBuffer = await file.arrayBuffer();
      const mammothHtml = await convertDocxArrayBufferToHtml(arrayBuffer);

      // 2. Scrub PII + sanitize HTML
      const blocklist = parseBlocklist(blocklistText);
      const { scrubbedHtml: cleanHtml, redactionLog: logs } = scrubSensitiveCvInfo(
        mammothHtml,
        blocklist
      );

      const resolvedTitle = profileTitle.trim() || file.name.replace(/\.docx$/i, '');
      setRawExtractedHtml(mammothHtml);
      setScrubbedHtml(cleanHtml);
      setRedactionLog(logs);
      setProfileTitle(resolvedTitle);

      // 3. Save immediately as a draft row (update active row or insert when 0 rows exist)
      const now = new Date().toISOString();
      const resolvedVersion = versionLabel.trim() || `v${now.slice(0, 10)}`;
      const payload = {
        profile_title: resolvedTitle,
        version_label: resolvedVersion,
        scrubbed_html: cleanHtml,
        pdf_url: pdfUrl,
        is_published: false,
        updated_at: now,
      };

      const { data: savedRow, error: saveError } = activeId
        ? await supabase
            .from('cv_profiles')
            .update(payload)
            .eq('id', activeId)
            .select('id, profile_title, version_label, scrubbed_html, pdf_url, is_published, updated_at')
            .single()
        : await supabase
            .from('cv_profiles')
            .insert(payload)
            .select('id, profile_title, version_label, scrubbed_html, pdf_url, is_published, updated_at')
            .single();

      if (saveError) {
        throw saveError;
      }

      if (savedRow) {
        setActiveId(savedRow.id);
      }

      void recordAdminAuditLog({
        action: 'cv_docx_processed',
        targetTable: 'cv_profiles',
        details: `Processed .docx "${resolvedTitle}" (${resolvedVersion})`,
      });
      pushToast(
        'success',
        'CV parsed, PII-scrubbed locally, and saved as draft.'
      );
      await loadProfiles();
    } catch (err) {
      console.error('[CvManager] .docx processing failed:', err);
      pushToast(
        'error',
        getErrorMessage(err, 'Failed to process .docx file.')
      );
    } finally {
      setProcessing(false);
    }
  };

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      pushToast('error', 'Please upload a PDF file.');
      return;
    }

    setProcessing(true);
    try {
      const publicUrl = await uploadPublicPortfolioAsset(file, 'cv');
      setPdfUrl(publicUrl);

      const now = new Date().toISOString();
      if (activeId) {
        const { error } = await supabase
          .from('cv_profiles')
          .update({
            pdf_url: publicUrl,
            updated_at: now,
          })
          .eq('id', activeId);

        if (error) throw error;
      } else {
        const { data: inserted, error } = await supabase
          .from('cv_profiles')
          .insert({
            profile_title: profileTitle.trim() || 'Curriculum Vitae',
            version_label: versionLabel.trim() || `v${now.slice(0, 10)}`,
            scrubbed_html: scrubbedHtml.trim() ? sanitizeRichHtml(scrubbedHtml) : '',
            pdf_url: publicUrl,
            is_published: false,
            updated_at: now,
          })
          .select('id')
          .single();

        if (error) throw error;
        if (inserted) setActiveId(inserted.id);
      }

      void recordAdminAuditLog({
        action: 'cv_pdf_uploaded',
        targetTable: 'cv_profiles',
        details: `Uploaded CV PDF to portfolio-assets`,
      });
      pushToast('success', 'CV PDF uploaded (admin-only under portfolio-assets/cv/).');
      await loadProfiles();
      await refreshPortfolio();
    } catch (err) {
      console.error('[CvManager] CV PDF upload failed:', err);
      pushToast(
        'error',
        getErrorMessage(err, 'Failed to upload CV PDF.')
      );
    } finally {
      setProcessing(false);
    }
  };

  const handleRescrub = () => {
    const source = rawExtractedHtml || scrubbedHtml;
    if (!source) return;
    const blocklist = parseBlocklist(blocklistText);
    const { scrubbedHtml: cleanHtml, redactionLog: logs } = scrubSensitiveCvInfo(
      source,
      blocklist
    );
    setScrubbedHtml(cleanHtml);
    setRedactionLog(logs);
    pushToast('info', 'Re-ran privacy scrubber with updated blocklist.');
  };

  const handleSave = async (targetPublished: boolean) => {
    if (!scrubbedHtml.trim()) {
      pushToast('error', 'Scrubbed CV HTML cannot be empty.');
      return;
    }

    setProcessing(true);
    try {
      const sanitized = sanitizeRichHtml(scrubbedHtml);
      const now = new Date().toISOString();

      if (targetPublished) {
        const { error: unpublishError } = await supabase
          .from('cv_profiles')
          .update({ is_published: false, updated_at: now })
          .eq('is_published', true);

        if (unpublishError) throw unpublishError;
      }

      const payload = {
        profile_title: profileTitle.trim() || 'Curriculum Vitae',
        version_label: versionLabel.trim() || `v${now.slice(0, 10)}`,
        pdf_url: pdfUrl,
        scrubbed_html: sanitized,
        is_published: targetPublished,
        updated_at: now,
      };

      if (activeId) {
        const { error } = await supabase
          .from('cv_profiles')
          .update(payload)
          .eq('id', activeId);

        if (error) throw error;
      } else {
        const { data, error } = await supabase
          .from('cv_profiles')
          .insert(payload)
          .select('id')
          .single();

        if (error) throw error;
        if (data) setActiveId(data.id);
      }

      void recordAdminAuditLog({
        action: targetPublished ? 'cv_published' : 'cv_draft_saved',
        targetTable: 'cv_profiles',
        details: `${targetPublished ? 'Published' : 'Saved draft'} CV "${payload.profile_title}" (${payload.version_label})`,
      });
      setScrubbedHtml(sanitized);
      pushToast(
        'success',
        targetPublished ? 'CV published live to /cv.' : 'CV draft saved.'
      );
      await loadProfiles();
      await refreshPortfolio();
    } catch (err) {
      console.error('[CvManager] Save failed:', err);
      pushToast('error', getErrorMessage(err, 'Save failed.'));
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Upload & Controls Bar */}
      <div className="glass-panel rounded-xl p-5 space-y-4">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              CV Privacy Scrubber &amp; Publisher
            </h3>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Parses <code className="font-mono">.docx</code> client-side, strips emails,
              10–13 digit phones, 6-digit PINs, and custom address strings, and publishes
              sanitized HTML to <code className="font-mono">/cv</code> (where visitors can
              use <strong>Print / Save as PDF</strong>).
            </p>
            <p className="mt-1.5 rounded-md border border-amber-500/25 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-200">
              <strong>Privacy Note:</strong> Uploaded CV PDFs are stored under{' '}
              <code className="font-mono">portfolio-assets/cv/</code> and locked to{' '}
              <strong>admin-only</strong> access via RLS (not shown publicly on{' '}
              <code className="font-mono">/cv</code>). Only replace with a manually
              privacy-scrubbed PDF if you ever intentionally re-enable public PDF links.
            </p>
            {isSafeHttpsUrl(pdfUrl) && (
              <a
                href={toMaskedMediaUrl(pdfUrl)}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1.5 inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-zinc-700 hover:underline dark:text-zinc-300"
              >
                <FileText className="h-3 w-3" />
                <span>Admin-only CV PDF linked in portfolio-assets/cv/</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <label className="cms-btn-secondary inline-flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-md px-4 py-2 text-xs font-medium">
              <FileUp className="h-3.5 w-3.5" />
              <span>{processing ? 'Processing...' : 'Upload .docx'}</span>
              <input
                type="file"
                accept=".docx"
                disabled={processing}
                onChange={handleDocxUpload}
                className="hidden"
              />
            </label>

            <label className="cms-btn-secondary inline-flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-md px-4 py-2 text-xs font-medium">
              <FileText className="h-3.5 w-3.5" />
              <span>{processing ? 'Uploading...' : 'Upload CV PDF'}</span>
              <input
                type="file"
                accept=".pdf,application/pdf"
                disabled={processing}
                onChange={handlePdfUpload}
                className="hidden"
              />
            </label>

            <button
              type="button"
              disabled={processing || !scrubbedHtml}
              onClick={() => handleSave(false)}
              className="cms-btn-secondary inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-medium disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>Save Draft</span>
            </button>

            <button
              type="button"
              disabled={processing || !scrubbedHtml}
              onClick={() => handleSave(true)}
              className="cms-btn-primary inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-4 py-2 text-xs font-semibold disabled:opacity-50"
            >
              <Globe className="h-3.5 w-3.5" />
              <span>Publish to Web</span>
            </button>
          </div>
        </div>

        <div className="grid gap-4 border-t border-zinc-200 pt-4 dark:border-white/10 sm:grid-cols-3">
          <div>
            <label className="block text-xs text-zinc-600 dark:text-zinc-400">Profile Title</label>
            <input
              type="text"
              value={profileTitle}
              onChange={(e) => setProfileTitle(e.target.value)}
              className="cms-input mt-1 w-full rounded-md px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs text-zinc-600 dark:text-zinc-400">Version Label</label>
            <input
              type="text"
              required
              value={versionLabel}
              onChange={(e) => setVersionLabel(e.target.value)}
              placeholder="v1.0"
              className="cms-input mt-1 w-full rounded-md px-3 py-2 font-mono text-sm"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className="text-xs text-zinc-600 dark:text-zinc-400">
                Custom Blocklist (street address, house no, locality — comma/line separated)
              </label>
              <button
                type="button"
                onClick={handleRescrub}
                className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-zinc-700 hover:underline dark:text-zinc-300"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Re-scrub</span>
              </button>
            </div>
            <textarea
              rows={2}
              value={blocklistText}
              onChange={(e) => setBlocklistText(e.target.value)}
              placeholder="Plot 42, Jubilee Hills, Hyderabad"
              className="cms-input mt-1 w-full rounded-md px-3 py-1.5 font-mono text-xs"
            />
          </div>
        </div>
      </div>

      {/* Side-by-Side Editor + Live Preview */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-6 space-y-4">
          {/* Redaction Log */}
          <div className="glass-panel rounded-xl p-5">
            <h4 className="flex items-center gap-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              <ShieldAlert className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />
              <span>Redaction Audit Log</span>
            </h4>
            {redactionLog.length === 0 ? (
              <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
                No sensitive PII patterns detected in current HTML.
              </p>
            ) : (
              <ul className="mt-3 space-y-1.5 font-mono text-xs">
                {redactionLog.map((entry, idx) => (
                  <li
                    key={idx}
                    className="cms-surface-subtle flex items-center justify-between rounded px-3 py-1.5"
                  >
                    <span className="text-zinc-700 dark:text-zinc-300">{entry.detail}</span>
                    <span className="text-emerald-700 dark:text-emerald-400">{entry.replacement}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Manual HTML Editor */}
          <div className="glass-panel rounded-xl p-5">
            <label className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              Scrubbed HTML (Editable before publishing)
            </label>
            <textarea
              rows={16}
              value={scrubbedHtml}
              onChange={(e) => setScrubbedHtml(e.target.value)}
              className="cms-input mt-2 w-full rounded-md p-3 font-mono text-xs leading-relaxed"
            />
          </div>
        </div>

        {/* Live Webpage Preview */}
        <div className="lg:col-span-6">
          <div className="glass-panel rounded-xl p-6">
            <div className="mb-4 flex items-center justify-between border-b border-zinc-200 pb-3 dark:border-white/10">
              <span className="font-mono text-xs text-zinc-500 dark:text-zinc-400">
                Live /cv Webpage Preview
              </span>
              <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                Sanitized via DOMPurify
              </span>
            </div>
            {scrubbedHtml ? (
              <div
                className="prose-engineered max-h-[540px] overflow-y-auto pr-2"
                dangerouslySetInnerHTML={{
                  __html: sanitizeRichHtml(scrubbedHtml),
                }}
              />
            ) : (
              <p className="py-12 text-center text-xs text-zinc-500 dark:text-zinc-400">
                Upload a .docx CV or paste sanitized HTML to preview.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Saved Versions */}
      {!loading && profiles.length > 0 && (
        <div className="glass-panel rounded-xl p-5">
          <h4 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">Saved CV Versions</h4>
          <div className="mt-3 space-y-2">
            {profiles.map((p) => (
              <div
                key={p.id}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-xs ${
                  activeId === p.id
                    ? 'border-zinc-900 bg-zinc-100 dark:border-white/30 dark:bg-white/[0.08]'
                    : 'border-zinc-200 bg-zinc-50 dark:border-white/10 dark:bg-white/[0.02]'
                }`}
              >
                <div className="flex items-center gap-3">
                  {p.is_published && (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                  )}
                  <span className="font-medium text-zinc-900 dark:text-zinc-100">
                    {p.profile_title || 'Untitled CV'}
                  </span>
                  <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                    {p.version_label ? `${p.version_label} · ` : ''}
                    {p.is_published ? 'published' : 'draft'} ·{' '}
                    {new Date(p.updated_at || Date.now()).toLocaleDateString()}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveId(p.id);
                    setProfileTitle(p.profile_title || 'Staff Engineer CV');
                    setVersionLabel(p.version_label || 'v1.0');
                    setScrubbedHtml(p.scrubbed_html);
                    setRawExtractedHtml(p.scrubbed_html);
                    setRedactionLog(
                      Array.isArray(p.redaction_log) ? p.redaction_log : []
                    );
                    setBlocklistText(
                      Array.isArray(p.custom_blocklist)
                        ? p.custom_blocklist.join('\n')
                        : ''
                    );
                    setPdfUrl(p.pdf_url || null);
                  }}
                  className="font-mono text-[11px] font-medium text-zinc-700 hover:underline dark:text-zinc-300"
                >
                  Load in Editor
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
