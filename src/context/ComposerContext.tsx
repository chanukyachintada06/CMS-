import React, { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

interface ComposerContextValue {
  isOpen: boolean;
  isMinimized: boolean;
  isMaximized: boolean;
  prefillSubject: string;
  openComposer: (subject?: string) => void;
  closeComposer: () => void;
  toggleMinimize: () => void;
  toggleMaximize: () => void;
  setPrefillSubject: (subject: string) => void;
  pushToast: (type: ToastItem['type'], message: string) => void;
}

const ComposerContext = createContext<ComposerContextValue | null>(null);

export function ComposerProvider({ children }: { children: React.ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [prefillSubject, setPrefillSubject] = useState('');
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const openComposer = useCallback((subject?: string) => {
    if (typeof subject === 'string' && subject.trim()) {
      setPrefillSubject(subject.trim());
    }
    setIsOpen(true);
    setIsMinimized(false);
  }, []);

  const closeComposer = useCallback(() => {
    setIsOpen(false);
    setIsMinimized(false);
    setIsMaximized(false);
  }, []);

  const toggleMinimize = useCallback(() => {
    setIsMinimized((prev) => !prev);
    setIsMaximized(false);
  }, []);

  const toggleMaximize = useCallback(() => {
    setIsMaximized((prev) => !prev);
    setIsMinimized(false);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (type: ToastItem['type'], message: string) => {
      const id =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : String(Date.now() + Math.random());
      setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
      window.setTimeout(() => {
        dismissToast(id);
      }, 4500);
    },
    [dismissToast]
  );

  return (
    <ComposerContext.Provider
      value={{
        isOpen,
        isMinimized,
        isMaximized,
        prefillSubject,
        openComposer,
        closeComposer,
        toggleMinimize,
        toggleMaximize,
        setPrefillSubject,
        pushToast,
      }}
    >
      {children}

      {/* Non-intrusive toast stack */}
      <div
        aria-live="polite"
        className="no-print fixed bottom-5 left-5 z-50 flex max-w-sm flex-col gap-2"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role="status"
            className="glass-panel flex items-start gap-3 rounded-lg px-4 py-3 text-sm text-zinc-900 shadow-lg dark:text-zinc-100"
          >
            {toast.type === 'success' && (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
            )}
            {toast.type === 'error' && (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
            )}
            {toast.type === 'info' && (
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500 dark:text-zinc-400" />
            )}
            <p className="flex-1 leading-snug">{toast.message}</p>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="rounded p-0.5 text-zinc-500 hover:text-zinc-900 focus-visible:outline-2 focus-visible:outline-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 dark:focus-visible:outline-zinc-200"
              aria-label="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </ComposerContext.Provider>
  );
}

export function useComposer() {
  const ctx = useContext(ComposerContext);
  if (!ctx) {
    throw new Error('useComposer must be used inside ComposerProvider');
  }
  return ctx;
}
