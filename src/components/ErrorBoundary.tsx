import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'Unexpected CMS rendering error.',
    };
  }

  componentDidCatch(error: unknown) {
    console.error('[CmsErrorBoundary]', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto max-w-xl px-4 py-20 text-center">
          <div className="glass-panel rounded-xl p-8 space-y-4">
            <h1 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
              Something went wrong in the CMS
            </h1>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              An unexpected error occurred while rendering this module. Reload to recover.
            </p>
            {import.meta.env.DEV && this.state.message && (
              <p className="cms-surface-subtle rounded px-3 py-2 font-mono text-[11px] text-zinc-700 dark:text-zinc-300">
                {this.state.message}
              </p>
            )}
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="cms-btn-primary rounded-md px-4 py-2 text-xs font-semibold"
            >
              Reload CMS
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
