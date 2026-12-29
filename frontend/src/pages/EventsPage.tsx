import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownUp,
  Download,
  Filter,
  Inbox,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ComponentBadge, SecurityBadge, SourceBadge } from '../components/StatusBadge';
import { api } from '../services/api';
import type { OperatingMode, SecurityEvent } from '../types';
import { formatDistance } from '../utils/format';

interface EventsPageProps {
  mode: OperatingMode;
  refreshTrigger: number;
  compactTables?: boolean;
  onNotify: (title: string, detail?: string, tone?: 'info' | 'safe' | 'warning' | 'danger') => void;
}

const FILTERS = [
  { id: 'ALL', label: 'All Events' },
  { id: 'SAFE', label: 'SAFE' },
  { id: 'WARNING', label: 'WARNING' },
  { id: 'DANGER', label: 'DANGER' },
  { id: 'SENSOR_ERROR', label: 'Sensor Errors' },
];

export const EventsPage: React.FC<EventsPageProps> = ({
  mode,
  refreshTrigger,
  compactTables = false,
  onNotify,
}) => {
  const [events, setEvents] = useState<SecurityEvent[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'desc' | 'asc'>('desc');
  const [includeSimulated, setIncludeSimulated] = useState(true);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getEvents({
        threat_level: filter,
        search: search.trim() || undefined,
        sort,
        limit: 250,
        include_simulated: includeSimulated,
      });
      setEvents(data.events);
      setTotal(data.total);
    } catch (err) {
      onNotify('Failed to Load Events', (err as Error).message, 'danger');
    } finally {
      setLoading(false);
    }
  }, [filter, search, sort, includeSimulated, onNotify]);

  useEffect(() => {
    loadEvents();
  }, [loadEvents, mode, refreshTrigger]);

  const handleClearFilters = () => {
    setFilter('ALL');
    setSearch('');
    setSort('desc');
    setIncludeSimulated(true);
  };

  const handleExportCsv = () => {
    const url = api.exportEventsUrl({
      threat_level: filter,
      search: search.trim() || undefined,
      sort,
    });
    window.open(url, '_blank', 'noopener,noreferrer');
    onNotify('Exporting Event Log', `Downloading CSV for ${mode} mode.`, 'info');
  };

  const handleConfirmClear = async () => {
    setConfirmClearOpen(false);
    try {
      const res = await api.clearEvents();
      onNotify('Event Log Cleared', `Removed ${res.deleted_count} ${mode} mode event(s).`, 'info');
      loadEvents();
    } catch (err) {
      onNotify('Clear Failed', (err as Error).message, 'danger');
    }
  };

  const rowPad = compactTables ? 'py-2' : 'py-3';

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="soc-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-mono text-sm font-bold uppercase tracking-wider text-slate-100">
                Intrusion Event History
              </h2>
              <span className="rounded border border-[#263956] bg-[#101929] px-2 py-0.5 font-mono text-[10px] text-cyan-300 tabular-nums">
                {total} event{total === 1 ? '' : 's'}
              </span>
              {mode === 'DEMO' && (
                <span className="rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
                  DEMO DATA ONLY
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {mode === 'DEMO'
                ? 'Showing isolated example events generated in DEMO MODE. Never mixed with real hardware logs.'
                : 'Showing real hardware events (and optional simulated UART test frames). Demo data is strictly excluded.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={loadEvents}
              className="inline-flex items-center gap-1.5 rounded border border-[#263956] bg-[#101929] px-3 py-1.5 text-xs text-slate-200 transition hover:border-cyan-500/40"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={total === 0}
              className="inline-flex items-center gap-1.5 rounded border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-300 transition hover:bg-cyan-500/20 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => setConfirmClearOpen(true)}
              disabled={total === 0}
              className="inline-flex items-center gap-1.5 rounded border border-red-500/35 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 transition hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear Log
            </button>
          </div>
        </div>

        {/* Filter & Search Row */}
        <div className="flex flex-col gap-3 border-t border-[#1B283D] pt-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            <Filter className="mr-1 h-3.5 w-3.5 text-slate-500" />
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`rounded border px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider transition ${
                  filter === f.id
                    ? 'border-cyan-500/60 bg-cyan-500/20 text-cyan-200'
                    : 'border-[#1B283D] bg-[#080E18] text-slate-400 hover:border-[#2C4162] hover:text-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {mode === 'REAL' && (
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-[#1B283D] bg-[#080E18] px-2.5 py-1 text-[11px] text-slate-300">
                <input
                  type="checkbox"
                  checked={includeSimulated}
                  onChange={(e) => setIncludeSimulated(e.target.checked)}
                  className="accent-cyan-500"
                />
                Include Sim UART
              </label>
            )}
            <div className="relative flex-1 sm:w-56 sm:flex-none">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ID, date, note..."
                className="w-full rounded border border-[#263956] bg-[#06090F] py-1.5 pl-8 pr-2.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => setSort((s) => (s === 'desc' ? 'asc' : 'desc'))}
              className="inline-flex items-center gap-1 rounded border border-[#263956] bg-[#080E18] px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-wider text-slate-300 transition hover:text-white"
            >
              <ArrowDownUp className="h-3.5 w-3.5" />
              {sort === 'desc' ? 'Newest' : 'Oldest'}
            </button>
            {(filter !== 'ALL' || search !== '' || sort !== 'desc') && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="inline-flex items-center gap-1 rounded border border-[#1B283D] px-2 py-1.5 text-[11px] text-slate-400 hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
                Clear
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="soc-panel overflow-hidden">
        {loading ? (
          <div className="space-y-2 p-5">
            {[...Array(5)].map((_, i) => (
              <div key={i} className="h-10 animate-pulse rounded bg-[#101929]" />
            ))}
          </div>
        ) : events.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <Inbox className="h-9 w-9 text-slate-600" />
            <h3 className="mt-3 text-sm font-semibold text-slate-200">
              No {mode === 'DEMO' ? 'Demo ' : ''}Security Events Recorded
            </h3>
            <p className="mt-1 max-w-md text-xs text-slate-400">
              {filter !== 'ALL' || search
                ? 'No events match your current filters. Clear filters to view all records.'
                : mode === 'REAL'
                  ? 'Real hardware mode never fabricates intrusion events. Connect the W78E052D serial bridge, test with simulated UART frames in Hardware Diagnostics, or explicitly enable DEMO MODE.'
                  : 'Demo events will appear as the generator runs.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#1B283D] bg-[#0D1524] font-mono text-[10px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-3">ID</th>
                  <th className="px-3 py-3">Date</th>
                  <th className="px-3 py-3">Time</th>
                  <th className="px-3 py-3">Distance</th>
                  <th className="px-3 py-3">Threat Level</th>
                  <th className="px-3 py-3">Alarm</th>
                  <th className="px-3 py-3">Sensor</th>
                  <th className="px-3 py-3">Source</th>
                  <th className="px-3 py-3">Camera</th>
                  <th className="px-4 py-3">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#152033]">
                {events.map((ev) => (
                  <tr
                    key={ev.id}
                    className="transition hover:bg-[#101929]/70"
                  >
                    <td className={`px-4 ${rowPad} font-mono text-slate-400 tabular-nums`}>
                      #{ev.id}
                    </td>
                    <td className={`px-3 ${rowPad} font-mono text-slate-300 tabular-nums`}>
                      {ev.date}
                    </td>
                    <td className={`px-3 ${rowPad} font-mono text-slate-200 tabular-nums`}>
                      {ev.time}
                    </td>
                    <td className={`px-3 ${rowPad} font-mono font-semibold text-slate-100 tabular-nums`}>
                      {ev.sensor_valid ? formatDistance(ev.distance_cm) : 'INVALID'}
                    </td>
                    <td className={`px-3 ${rowPad}`}>
                      <SecurityBadge state={ev.threat_level} />
                    </td>
                    <td className={`px-3 ${rowPad} font-mono text-[10px]`}>
                      <span
                        className={
                          ev.alarm_active
                            ? 'font-bold text-red-400'
                            : 'text-slate-500'
                        }
                      >
                        {ev.alarm_active ? 'ACTIVE' : 'OFF'}
                      </span>
                    </td>
                    <td className={`px-3 ${rowPad} font-mono text-[10px]`}>
                      <span
                        className={
                          ev.sensor_valid ? 'text-emerald-400' : 'text-orange-400'
                        }
                      >
                        {ev.sensor_valid ? 'VALID' : 'ERROR'}
                      </span>
                    </td>
                    <td className={`px-3 ${rowPad}`}>
                      <SourceBadge source={ev.source} />
                    </td>
                    <td className={`px-3 ${rowPad}`}>
                      <ComponentBadge status={ev.camera_state} />
                    </td>
                    <td className={`px-4 ${rowPad} max-w-[220px] truncate text-[11px] text-slate-400`}>
                      {ev.note || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmClearOpen}
        title={`Clear ${mode} Mode Event Log?`}
        description={`This permanently removes stored ${mode} mode events and telemetry history from the local SQLite database. Data belonging to the other operating mode is not affected.`}
        confirmLabel="Clear Events"
        tone="danger"
        onConfirm={handleConfirmClear}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </div>
  );
};
