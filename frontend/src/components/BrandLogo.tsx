import React from 'react';

interface BrandLogoProps {
  compact?: boolean;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ compact = false }) => {
  return (
    <div className="flex items-center gap-3 select-none">
      <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-cyan-500/35 bg-cyan-500/10">
        <svg viewBox="0 0 36 36" className="h-6 w-6" fill="none" aria-hidden="true">
          <path
            d="M18 3L30 8.2V17.4C30 24.6 24.9 30.8 18 33C11.1 30.8 6 24.6 6 17.4V8.2L18 3Z"
            stroke="#22D3EE"
            strokeWidth="1.8"
          />
          <path
            d="M12.5 14L23.5 24M23.5 14L12.5 24"
            stroke="#E2E8F0"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
          <circle cx="18" cy="10.2" r="1.5" fill="#10B981" />
        </svg>
      </div>
      {!compact && (
        <div className="min-w-0 leading-tight">
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-sm font-bold tracking-[0.18em] text-slate-100">
              CHIMERA X
            </span>
          </div>
          <p className="truncate text-[9px] font-medium uppercase tracking-[0.16em] text-slate-400">
            Security &amp; Surveillance
          </p>
        </div>
      )}
    </div>
  );
};
