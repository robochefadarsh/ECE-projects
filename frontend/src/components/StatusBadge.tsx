import React from 'react';
import type { ComponentStatus, EventSource, SecurityState } from '../types';
import { COMPONENT_META, STATE_META } from '../utils/format';

export const SecurityBadge: React.FC<{ state: SecurityState; size?: 'sm' | 'md' }> = ({
  state,
  size = 'sm',
}) => {
  const m = STATE_META[state];
  const pad = size === 'md' ? 'px-3 py-1 text-xs' : 'px-2 py-0.5 text-[10px]';
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border font-mono font-semibold uppercase tracking-wider ${pad} ${m.bgClass} ${m.borderClass} ${m.textClass}`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${m.dotClass} ${
          state === 'DANGER' ? 'animate-ping' : ''
        }`}
      />
      {m.label}
    </span>
  );
};

export const ComponentBadge: React.FC<{ status: ComponentStatus; prefix?: string }> = ({
  status,
  prefix,
}) => {
  const m = COMPONENT_META[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${m.bgClass} ${m.borderClass} ${m.textClass}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${m.dotClass}`} />
      {prefix ? `${prefix}: ` : ''}
      {m.label}
    </span>
  );
};

export const SourceBadge: React.FC<{ source: EventSource }> = ({ source }) => {
  if (source === 'DEMO') {
    return (
      <span className="inline-flex items-center rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-amber-300">
        DEMO DATA
      </span>
    );
  }
  if (source === 'SIMULATED_SERIAL') {
    return (
      <span className="inline-flex items-center rounded border border-cyan-500/40 bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-cyan-300">
        SIM UART
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-emerald-300">
      HARDWARE
    </span>
  );
};
