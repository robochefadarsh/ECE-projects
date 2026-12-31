import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { vapi } from '../../services/virtualApi';
import type { UnifiedLogEntry } from '../../types/virtual';
import { formatDateTime } from '../../utils/format';

interface VirtualLogsPageProps {
  onRefresh: () => void;
  onNotify: (title: string, detail?: string, tone?: 'info' | 'safe' | 'warning' | 'danger') => void;
}

export const VirtualLogsPage: React.FC<VirtualLogsPageProps> = ({ onRefresh, onNotify }) => {
  const [events, setEvents] = useState<UnifiedLogEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [date, setDate] = useState('');
  const [category, setCategory] = useState('ALL');
  const [stateFilter, setStateFilter] = useState('ALL');
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [snapshotEv, setSnapshotEv] = useState<UnifiedLogEntry | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const load = useCallback(async () => {
    const res = await vapi.listLogs({
      search: search.trim() || undefined,
      date: date || undefined,
      category,
      security_state: stateFilter,
      data_source: sourceFilter,
    });
    setEvents(res.events);
    setTotal(res.total);
  }, [search, date, category, stateFilter, sourceFilter]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="soc-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-mono text-sm font-bold uppercase tracking-wider text-slate-100">
              Visitor &amp; Security Event Logs ({total})
            </h2>
            <p className="text-[11px] text-slate-400">
              Unified SQLite log linking webcam recognition, unknown-person alerts, ultrasonic distance, and Virtual 8051 decisions.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={load} className="inline-flex items-center gap-1.5 rounded border border-[#263956] bg-[#101929] px-3 py-1.5 text-xs text-slate-200">
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
            <button
              onClick={() => window.open(vapi.exportLogsUrl({ category, security_state: stateFilter, data_source: sourceFilter, search }), '_blank')}
              className="inline-flex items-center gap-1.5 rounded border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-300"
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
            <button
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1.5 rounded border border-red-500/35 bg-red-500/10 px-3 py-1.5 text-xs text-red-300"
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 border-t border-[#1B283D] pt-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search identity or event..."
              className="w-full rounded border border-[#263956] bg-[#06090F] py-1.5 pl-8 pr-2 text-xs text-slate-100"
            />
          </div>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="rounded border border-[#263956] bg-[#06090F] px-2.5 py-1.5 font-mono text-xs text-slate-200"
          />
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="rounded border border-[#263956] bg-[#06090F] px-2.5 py-1.5 text-xs text-slate-200">
            <option value="ALL">All Categories</option>
            <option value="AUTHORISED">AUTHORISED</option>
            <option value="UNKNOWN">UNRECOGNISED</option>
            <option value="HARDWARE_EVENT">HARDWARE_EVENT</option>
          </select>
          <select value={stateFilter} onChange={(e) => setStateFilter(e.target.value)} className="rounded border border-[#263956] bg-[#06090F] px-2.5 py-1.5 text-xs text-slate-200">
            <option value="ALL">All States</option>
            <option value="SAFE">SAFE</option>
            <option value="WARNING">WARNING</option>
            <option value="DANGER">DANGER</option>
            <option value="SENSOR_ERROR">SENSOR_ERROR</option>
          </select>
          <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} className="rounded border border-[#263956] bg-[#06090F] px-2.5 py-1.5 text-xs text-slate-200">
            <option value="ALL">All Sources</option>
            <option value="ACTUAL_HARDWARE">ACTUAL_HARDWARE</option>
            <option value="SIMULATED_SERIAL">SIMULATED_SERIAL</option>
            <option value="REAL_CAMERA">REAL_CAMERA</option>
            <option value="SIMULATION_DATA">SIMULATION_DATA</option>
            <option value="TEST_DATA">TEST_DATA</option>
          </select>
        </div>
      </div>

      <div className="soc-panel overflow-x-auto">
        {events.length === 0 ? (
          <p className="py-16 text-center text-xs text-slate-500">No events match your filters.</p>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#1B283D] bg-[#0D1524] font-mono text-[10px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-3">ID</th>
                <th className="px-3 py-3">First Seen</th>
                <th className="px-3 py-3">Duration</th>
                <th className="px-3 py-3">Person / Event</th>
                <th className="px-3 py-3">Sim</th>
                <th className="px-3 py-3">Distance</th>
                <th className="px-3 py-3">8051 State</th>
                <th className="px-3 py-3">Source</th>
                <th className="px-3 py-3">Review</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#152033]">
              {events.map((ev) => (
                <tr key={ev.id} className="hover:bg-[#101929]/70">
                  <td className="px-4 py-2.5 font-mono text-slate-400">#{ev.id}</td>
                  <td className="px-3 py-2.5 font-mono text-[11px] whitespace-nowrap">{formatDateTime(ev.first_seen)}</td>
                  <td className="px-3 py-2.5 font-mono text-[11px]">{ev.duration_seconds.toFixed(1)}s ({ev.frame_count}f)</td>
                  <td className="px-3 py-2.5 font-medium">
                    {ev.category === 'AUTHORISED' ? (
                      <span className="text-emerald-300">{ev.person_identity}</span>
                    ) : ev.category === 'UNKNOWN' ? (
                      <span className="text-amber-300">UNRECOGNISED</span>
                    ) : (
                      <span className="text-slate-300">{ev.event_type}</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px]">{ev.similarity_score != null ? ev.similarity_score.toFixed(3) : '—'}</td>
                  <td className="px-3 py-2.5 font-mono text-[11px]">{ev.distance_cm != null ? `${ev.distance_cm.toFixed(0)} cm` : 'ERR'}</td>
                  <td className="px-3 py-2.5 font-mono text-[10px] font-bold">
                    <span className={ev.security_state === 'DANGER' ? 'text-red-400' : ev.security_state === 'WARNING' ? 'text-amber-400' : ev.security_state === 'SENSOR_ERROR' ? 'text-orange-400' : 'text-emerald-400'}>
                      {ev.security_state}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[9px] text-slate-400">{ev.data_source}</td>
                  <td className="px-3 py-2.5 font-mono text-[10px]">
                    <span className={ev.review_status === 'PENDING_REVIEW' ? 'text-amber-400' : ev.review_status === 'REVIEWED' ? 'text-emerald-400' : 'text-slate-500'}>
                      {ev.review_status}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    <div className="inline-flex gap-1">
                      {ev.snapshot_url && (
                        <button onClick={() => setSnapshotEv(ev)} className="rounded border border-[#263956] p-1 text-cyan-300" title="View Snapshot">
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {ev.review_status === 'PENDING_REVIEW' && (
                        <button
                          onClick={async () => {
                            await vapi.reviewLog(ev.id, 'REVIEWED');
                            load();
                            onRefresh();
                          }}
                          className="rounded border border-emerald-500/40 p-1 text-emerald-300"
                          title="Mark Reviewed"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        onClick={async () => {
                          await vapi.deleteLog(ev.id);
                          load();
                          onRefresh();
                        }}
                        className="rounded border border-red-500/35 p-1 text-red-300"
                        title="Delete"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {snapshotEv && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xl overflow-hidden rounded-lg border border-[#263956] bg-[#0B121E]">
            <div className="flex items-center justify-between border-b border-[#1B283D] px-4 py-3">
              <span className="font-mono text-xs font-bold">#{snapshotEv.id} • {snapshotEv.person_identity}</span>
              <button onClick={() => setSnapshotEv(null)}><X className="h-4 w-4 text-slate-400" /></button>
            </div>
            <img src={snapshotEv.snapshot_url || ''} alt="Snapshot" className="mx-auto max-h-[65vh] bg-black object-contain" />
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmClear}
        title="Clear All Logs & Snapshots?"
        description="Deletes all visitor/hardware log rows and stored snapshot images from SQLite and disk."
        confirmLabel="Clear All"
        tone="danger"
        onConfirm={async () => {
          setConfirmClear(false);
          await vapi.clearLogs();
          load();
          onRefresh();
          onNotify('Logs Cleared', 'All event records and snapshots removed.', 'info');
        }}
        onCancel={() => setConfirmClear(false)}
      />
    </div>
  );
};
