import React from 'react';

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  hint?: string;
  className?: string;
}

/**
 * A quiet placeholder for lists that have nothing in them yet.
 */
export const EmptyState: React.FC<EmptyStateProps> = ({ icon, title, hint, className = '' }) => (
  <div className={`flex flex-col items-center gap-1.5 px-4 py-6 text-center ${className}`}>
    <span
      aria-hidden="true"
      className="flex h-10 w-10 items-center justify-center rounded-2xl border border-white/10 bg-slate-900/60 text-slate-500"
    >
      {icon}
    </span>
    <p className="text-xs font-semibold text-slate-400">{title}</p>
    {hint && <p className="max-w-[16rem] text-[11px] leading-relaxed text-slate-500">{hint}</p>}
  </div>
);
