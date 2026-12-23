import React from 'react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  /** What stopped working, as it reads before "stopped working". */
  label: string;
  className?: string;
  /** Offer a page reload, for when there is nothing else left on screen. */
  offerReload?: boolean;
}

/** Keeps a crash in one part of the table from blanking the rest of it. */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error(`${this.props.label} stopped working.`, error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const { label, className = '', offerReload } = this.props;
    return (
      <div role="alert" className={`flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center ${className}`}>
        <p className="text-sm text-slate-200">{label} stopped working.</p>
        <p className="text-xs text-slate-400">Everything already saved is safe.</p>
        <button
          onClick={() => (offerReload ? window.location.reload() : this.setState({ failed: false }))}
          className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
        >
          {offerReload ? 'Reload the page' : 'Try again'}
        </button>
      </div>
    );
  }
}
