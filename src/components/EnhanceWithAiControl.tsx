import { useState } from 'react';
import { AlertCircle, Check, Loader2, Sparkles, X } from 'lucide-react';
import { AiEnhanceError, enhanceCmsContent, type AiEnhanceTone } from '@/lib/ai';
import { useComposer } from '@/context/ComposerContext';

interface EnhanceWithAiControlProps {
  value: string;
  fieldContext: string;
  onApply: (enhancedText: string) => void;
  defaultTone?: AiEnhanceTone;
  disabled?: boolean;
}

const TONE_OPTIONS: { value: AiEnhanceTone; label: string }[] = [
  { value: 'editorial', label: 'Editorial' },
  { value: 'concise', label: 'Concise' },
  { value: 'technical', label: 'Technical' },
  { value: 'executive', label: 'Executive' },
];

export function EnhanceWithAiControl({
  value,
  fieldContext,
  onApply,
  defaultTone = 'editorial',
  disabled = false,
}: EnhanceWithAiControlProps) {
  const { pushToast } = useComposer();
  const [tone, setTone] = useState<AiEnhanceTone>(defaultTone);
  const [loading, setLoading] = useState(false);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [memoriesUsed, setMemoriesUsed] = useState(0);
  const [needsKeySetup, setNeedsKeySetup] = useState(false);
  const [needsEdgeDeploy, setNeedsEdgeDeploy] = useState(false);

  const handleEnhance = async () => {
    if (!value.trim()) {
      pushToast('info', 'Enter a quick draft or notes first so Gemini has context to enhance.');
      return;
    }

    setLoading(true);
    setNeedsKeySetup(false);
    setNeedsEdgeDeploy(false);
    try {
      const res = await enhanceCmsContent({
        text: value,
        fieldContext,
        tone,
      });
      setPreviewText(res.enhancedText);
      setMemoriesUsed(res.memoriesApplied);
    } catch (err) {
      if (err instanceof AiEnhanceError && err.code === 'GEMINI_KEY_MISSING') {
        setNeedsKeySetup(true);
        pushToast(
          'error',
          'No Gemini API key saved yet. Open Profile & Security → Gemini API Key to add one.'
        );
      } else if (err instanceof AiEnhanceError && err.code === 'EDGE_FUNCTION_UNREACHABLE') {
        setNeedsEdgeDeploy(true);
        pushToast(
          'error',
          'Edge Function "enhance-content" is not deployed or unreachable on Supabase.'
        );
      } else {
        pushToast('error', err instanceof Error ? err.message : 'AI enhancement failed.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mt-1.5 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <select
            value={tone}
            onChange={(e) => setTone(e.target.value as AiEnhanceTone)}
            disabled={loading || disabled}
            aria-label={`AI tone for ${fieldContext}`}
            className="cms-input rounded-md px-2 py-1 font-mono text-[11px]"
          >
            {TONE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                Tone: {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={loading || disabled || !value.trim()}
            onClick={handleEnhance}
            className="cms-btn-secondary inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium disabled:opacity-50"
            title={
              value.trim()
                ? `Enhance ${fieldContext} using Gemini and saved AI Memory`
                : 'Add draft text first to enable AI enhancement'
            }
          >
            {loading ? (
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="h-3 w-3 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            )}
            <span>{loading ? 'Enhancing...' : 'Enhance with AI'}</span>
          </button>
        </div>

        {previewText && (
          <span className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
            Review draft{memoriesUsed > 0 ? ` · ${memoriesUsed} memor${memoriesUsed === 1 ? 'y' : 'ies'} applied` : ''}
          </span>
        )}
      </div>

      {needsEdgeDeploy && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-900 dark:text-red-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="flex-1 space-y-1">
            <p className="font-semibold">Edge Function &quot;enhance-content&quot; Not Deployed</p>
            <p className="text-[11px] opacity-90">
              Deploy <code className="font-mono">supabase/functions/enhance-content/index.ts</code> to
              your Supabase project (with JWT gateway check off since it validates{' '}
              <code className="font-mono">auth.getUser()</code> internally):
            </p>
            <code className="block rounded bg-black/5 px-2 py-1 font-mono text-[10px] dark:bg-white/10">
              supabase functions deploy enhance-content --no-verify-jwt
            </code>
          </div>
          <button
            type="button"
            onClick={() => setNeedsEdgeDeploy(false)}
            aria-label="Dismiss notice"
            className="opacity-70 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {needsKeySetup && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="flex-1">
            <p className="font-semibold">Gemini API Key Required</p>
            <p className="mt-0.5 text-[11px] opacity-90">
              Configure your Gemini API key inside{' '}
              <span className="font-mono font-medium">Profile &amp; Security → Gemini API Key (Vault)</span>{' '}
              to enable Enhance with AI.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setNeedsKeySetup(false)}
            aria-label="Dismiss notice"
            className="opacity-70 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {previewText !== null && (
        <div className="cms-surface-subtle space-y-2.5 rounded-lg p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-zinc-900 dark:text-zinc-100">
              <Sparkles className="h-3 w-3 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
              <span>AI Enhanced Preview ({tone})</span>
            </span>
          </div>

          <div className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-md border border-zinc-200 bg-white p-2.5 text-xs leading-relaxed text-zinc-800 dark:border-white/10 dark:bg-[#0D0F14] dark:text-zinc-200">
            {previewText}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setPreviewText(null)}
              className="cms-btn-secondary inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium"
            >
              <X className="h-3 w-3" aria-hidden="true" />
              <span>Discard</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onApply(previewText);
                setPreviewText(null);
                pushToast('success', 'Applied enhanced text to field.');
              }}
              className="cms-btn-primary inline-flex items-center gap-1 rounded-md px-3 py-1 text-[11px] font-semibold"
            >
              <Check className="h-3 w-3" aria-hidden="true" />
              <span>Use Enhanced Text</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
