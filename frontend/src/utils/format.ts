import type { ComponentStatus, SecurityState } from '../types';

export function formatDistance(cm: number | null | undefined, showUnit = true): string {
  if (cm === null || cm === undefined || Number.isNaN(cm)) {
    return '—';
  }
  const rounded = cm >= 100 ? cm.toFixed(0) : cm.toFixed(1);
  return showUnit ? `${rounded} cm` : rounded;
}

export function formatTime(iso: string | null | undefined, mode: '12h' | '24h' = '24h'): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: mode === '12h',
  });
}

export function formatDateTime(iso: string | null | undefined, mode: '12h' | '24h' = '24h'): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  const date = dt.toLocaleDateString([], {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });
  const time = formatTime(iso, mode);
  return `${date}, ${time}`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || seconds < 0) return '—';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hrs > 0) return `${hrs}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
  return `${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

export const STATE_META: Record<
  SecurityState,
  {
    label: string;
    shortDesc: string;
    textClass: string;
    bgClass: string;
    borderClass: string;
    dotClass: string;
    hex: string;
  }
> = {
  SAFE: {
    label: 'SAFE',
    shortDesc: 'Monitoring active — perimeter clear',
    textClass: 'text-emerald-400',
    bgClass: 'bg-emerald-500/10',
    borderClass: 'border-emerald-500/35',
    dotClass: 'bg-emerald-400',
    hex: '#10B981',
  },
  WARNING: {
    label: 'WARNING',
    shortDesc: 'Object detected within caution zone',
    textClass: 'text-amber-400',
    bgClass: 'bg-amber-500/10',
    borderClass: 'border-amber-500/40',
    dotClass: 'bg-amber-400',
    hex: '#F59E0B',
  },
  DANGER: {
    label: 'DANGER',
    shortDesc: 'Critical proximity — alarm active',
    textClass: 'text-red-400',
    bgClass: 'bg-red-500/15',
    borderClass: 'border-red-500/50',
    dotClass: 'bg-red-400',
    hex: '#EF4444',
  },
  SENSOR_ERROR: {
    label: 'SENSOR ERROR',
    shortDesc: 'Echo timeout or invalid ultrasonic reading',
    textClass: 'text-orange-400',
    bgClass: 'bg-orange-500/10',
    borderClass: 'border-orange-500/40',
    dotClass: 'bg-orange-400',
    hex: '#F97316',
  },
  DISCONNECTED: {
    label: 'DISCONNECTED',
    shortDesc: 'No active telemetry from MC8051',
    textClass: 'text-slate-400',
    bgClass: 'bg-slate-500/10',
    borderClass: 'border-slate-500/35',
    dotClass: 'bg-slate-400',
    hex: '#64748B',
  },
};

export const COMPONENT_META: Record<
  ComponentStatus,
  { label: string; textClass: string; bgClass: string; borderClass: string; dotClass: string }
> = {
  CONNECTED: {
    label: 'CONNECTED',
    textClass: 'text-emerald-400',
    bgClass: 'bg-emerald-500/10',
    borderClass: 'border-emerald-500/30',
    dotClass: 'bg-emerald-400',
  },
  DISCONNECTED: {
    label: 'DISCONNECTED',
    textClass: 'text-slate-400',
    bgClass: 'bg-slate-500/10',
    borderClass: 'border-slate-500/30',
    dotClass: 'bg-slate-400',
  },
  INITIALIZING: {
    label: 'INITIALIZING',
    textClass: 'text-cyan-400',
    bgClass: 'bg-cyan-500/10',
    borderClass: 'border-cyan-500/30',
    dotClass: 'bg-cyan-400 animate-pulse',
  },
  ERROR: {
    label: 'ERROR',
    textClass: 'text-red-400',
    bgClass: 'bg-red-500/10',
    borderClass: 'border-red-500/30',
    dotClass: 'bg-red-400',
  },
  UNKNOWN: {
    label: 'UNKNOWN',
    textClass: 'text-amber-300/80',
    bgClass: 'bg-amber-500/10',
    borderClass: 'border-amber-500/25',
    dotClass: 'bg-amber-400/70',
  },
};
