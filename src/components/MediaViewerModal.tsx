import { useEffect } from 'react';
import { Download, FileText, Image as ImageIcon, X } from 'lucide-react';
import { isPdfAssetUrl, toMaskedMediaUrl } from '@/utils/mediaUrl';

export interface MediaViewerItem {
  url: string;
  title: string;
  subtitle?: string | null;
}

interface MediaViewerModalProps {
  item: MediaViewerItem | null;
  onClose: () => void;
}

export function MediaViewerModal({ item, onClose }: MediaViewerModalProps) {
  useEffect(() => {
    if (!item) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [item, onClose]);

  if (!item) return null;

  const displayUrl = toMaskedMediaUrl(item.url);
  const isPdf = isPdfAssetUrl(displayUrl);
  const isImage = /\.(png|jpe?g|webp|gif|svg)(?:$|[?#])/i.test(displayUrl);
  const filename = displayUrl.split('/').pop()?.split('?')[0] || 'document';

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm dark:bg-black/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cms-media-viewer-title"
      onClick={onClose}
    >
      <div
        className="glass-panel flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 border-b border-zinc-200 bg-white px-5 py-3.5 dark:border-white/10 dark:bg-[#161920]">
          <div className="flex min-w-0 items-center gap-2.5">
            {isImage ? (
              <ImageIcon className="h-4 w-4 shrink-0 text-zinc-700 dark:text-zinc-300" aria-hidden="true" />
            ) : (
              <FileText className="h-4 w-4 shrink-0 text-zinc-700 dark:text-zinc-300" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <h2
                id="cms-media-viewer-title"
                className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100"
              >
                {item.title}
              </h2>
              {item.subtitle && (
                <p className="truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                  {item.subtitle}
                </p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <a
              href={displayUrl}
              download={filename}
              className="cms-btn-secondary inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Download</span>
            </a>

            <button
              type="button"
              onClick={onClose}
              className="cms-btn-secondary flex h-8 w-8 items-center justify-center rounded-md"
              aria-label="Close document viewer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-zinc-50 p-3 sm:p-4 dark:bg-[#0F1115]">
          {isImage ? (
            <div className="flex min-h-[40vh] items-center justify-center">
              <img
                src={displayUrl}
                alt={item.title}
                className="max-h-[74vh] w-auto max-w-full rounded-lg border border-zinc-200 object-contain dark:border-white/10"
              />
            </div>
          ) : isPdf || /\.(txt)(?:$|[?#])/i.test(displayUrl) ? (
            <iframe
              src={displayUrl}
              title={item.title}
              className="h-[74vh] w-full rounded-lg border border-zinc-200 bg-white dark:border-white/10 dark:bg-[#161920]"
            />
          ) : (
            <div className="flex min-h-[30vh] flex-col items-center justify-center gap-3 p-6 text-center">
              <p className="text-sm text-zinc-500 dark:text-zinc-400">
                Inline preview is unavailable for this file type. Use Download above to inspect it.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
