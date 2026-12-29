import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  CheckCircle2,
  Download,
  Eye,
  Filter,
  Inbox,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { api, resolveMediaUrl } from '../services/api';
import type { VisitorEvent, VisitorSummary } from '../types';
import { formatDateTime } from '../utils/format';

interface PeopleActivityPageProps {
  timeFormat: '12h' | '24h';
  refreshTrigger: number;
  compactTables?: boolean;
  onRefreshParent: () => void;
  onNotify: (title: string, detail?: string, tone?: 'info' | 'safe' | 'warning' | 'danger') => void;
}

export const PeopleActivityPage: React.FC<PeopleActivityPageProps> = ({
  timeFormat,
  refreshTrigger,
  compactTables = false,
  onRefreshParent,
  onNotify,
}) => {
  const [events, setEvents] = useState<VisitorEvent[]>([]);
  const [summary, setSummary] = useState<VisitorSummary | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const [category, setCategory] = useState('ALL');
  const [reviewFilter, setReviewFilter] = useState('ALL');
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [dateFilter, setDateFilter] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'desc' | 'asc'>('desc');
  const [snapshotModal, setSnapshotModal] = useState<VisitorEvent | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getVisitors({
        category,
        review_status: reviewFilter,
        event_source: sourceFilter,
        date: dateFilter || undefined,
        search: search.trim() || undefined,
        sort,
        limit: 250,
      });
      setEvents(res.events);
      setTotal(res.total);
      setSummary(res.summary);
    } catch (err) {
      onNotify('Failed to Load Activity Log', (err as Error).message, 'danger');
    } finally {
      setLoading(false);
    }
  }, [category, reviewFilter, sourceFilter, dateFilter, search, sort, onNotify]);

  useEffect(() => {
    load();
  }, [load, refreshTrigger]);

  const handleReview = async (visit: VisitorEvent) => {
    try {
      await api.reviewVisitor(visit.id, 'REVIEWED');
      await load();
      onRefreshParent();
      onNotify('Alert Marked Reviewed', `Visit #${visit.id} updated.`, 'safe');
    } catch (err) {
      onNotify('Review Update Failed', (err as Error).message, 'danger');
    }
  };

  const handleDeleteOne = async (visit: VisitorEvent) => {
    try {
      await api.deleteVisitor(visit.id);
      await load();
      onRefreshParent();
      onNotify('Record Deleted', `Removed visit #${visit.id} and snapshot if stored.`, 'info');
    } catch (err) {
      onNotify('Delete Failed', (err as Error).message, 'danger');
    }
  };

  const handleClearAll = async () => {
    setConfirmClearOpen(false);
    try {
      const res = await api.clearVisitors(sourceFilter !== 'ALL' ? sourceFilter : undefined);
      await load();
      onRefreshParent();
      onNotify(
        'Activity Log Cleared',
        `Removed records and ${res.deleted_snapshots} snapshot file(s).`,
        'info'
      );
    } catch (err) {
      onNotify('Clear Failed', (err as Error).message, 'danger');
    }
  };

  const handleExport = () => {
    const url = api.exportVisitorsUrl({
      category,
      review_status: reviewFilter,
      event_source: sourceFilter,
      date: dateFilter || undefined,
      search: search.trim() || undefined,
      sort,
    });
    window.open(url, '_blank', 'noopener,noreferrer');
    onNotify('Exporting People Activity CSV', 'Download started.', 'info');
  };

  const rowPad = compactTables ? 'py-2' : 'py-3';

  return (
    <div className="space-y-4">
      {/* KPI strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="soc-card p-3.5">
          <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
            Total Visits
          </span>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-100 tabular-nums">
            {summary?.total_visits ?? 0}
          </p>
        </div>
        <div className="soc-card p-3.5">
          <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
            Authorised Appearances
          </span>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-400 tabular-nums">
            {summary?.authorised_visits ?? 0}
          </p>
        </div>
        <div className="soc-card p-3.5">
          <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
            Unrecognised Visits
          </span>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-400 tabular-nums">
            {summary?.unrecognised_visits ?? 0}
          </p>
        </div>
        <div className="soc-card p-3.5 border-amber-500/30">
          <span className="font-mono text-[10px] uppercase tracking-wider text-amber-300/80">
            Pending Verification
          </span>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-400 tabular-nums">
            {summary?.pending_review_alerts ?? 0}
          </p>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="soc-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-mono text-sm font-bold uppercase tracking-wider text-slate-100">
                People Activity Log
              </h2>
              <span className="rounded border border-[#263956] bg-[#101929] px-2 py-0.5 font-mono text-[10px] text-cyan-300 tabular-nums">
                {total} visit{total === 1 ? '' : 's'}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Cooldown-deduplicated visits from the local face recognition engine. Does not trigger the MC8051 physical buzzer.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={load}
              className="inline-flex items-center gap-1.5 rounded border border-[#263956] bg-[#101929] px-3 py-1.5 text-xs text-slate-200 hover:border-cyan-500/40"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
            <button
              type="button"
              onClick={handleExport}
              disabled={total === 0}
              className="inline-flex items-center gap-1.5 rounded border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
            <button
              type="button"
              onClick={() => setConfirmClearOpen(true)}
              disabled={total === 0}
              className="inline-flex items-center gap-1.5 rounded border border-red-500/35 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20 disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2.5 border-t border-[#1B283D] pt-3 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            <Filter className="mr-1 h-3.5 w-3.5 text-slate-500" />
            {(['ALL', 'AUTHORISED', 'UNRECOGNISED'] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(c)}
                className={`rounded border px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider transition ${
                  category === c
                    ? 'border-cyan-500/60 bg-cyan-500/20 text-cyan-200'
                    : 'border-[#1B283D] bg-[#080E18] text-slate-400 hover:text-slate-200'
                }`}
              >
                {c}
              </button>
            ))}
            <select
              value={reviewFilter}
              onChange={(e) => setReviewFilter(e.target.value)}
              className="rounded border border-[#263956] bg-[#06090F] px-2 py-1 font-mono text-[10px] text-slate-200 focus:border-cyan-500 focus:outline-none"
            >
              <option value="ALL">All Reviews</option>
              <option value="PENDING_REVIEW">Pending Review</option>
              <option value="REVIEWED">Reviewed</option>
              <option value="AUTO_LOGGED">Auto Logged</option>
            </select>
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="rounded border border-[#263956] bg-[#06090F] px-2 py-1 font-mono text-[10px] text-slate-200 focus:border-cyan-500 focus:outline-none"
            >
              <option value="ALL">All Sources</option>
              <option value="REAL_CAMERA">REAL_CAMERA</option>
              <option value="MANUAL_TEST">MANUAL_TEST</option>
              <option value="DEMO">DEMO</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="rounded border border-[#263956] bg-[#06090F] px-2 py-1 font-mono text-[11px] text-slate-200 focus:border-cyan-500 focus:outline-none"
            />
            <div className="relative flex-1 sm:w-48 sm:flex-none">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search person..."
                className="w-full rounded border border-[#263956] bg-[#06090F] py-1.5 pl-8 pr-2.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => setSort((s) => (s === 'desc' ? 'asc' : 'desc'))}
              className="inline-flex items-center gap-1 rounded border border-[#263956] bg-[#080E18] px-2.5 py-1.5 font-mono text-[10px] uppercase text-slate-300"
            >
              <ArrowDownUp className="h-3.5 w-3.5" /> {sort === 'desc' ? 'Newest' : 'Oldest'}
            </button>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="soc-panel overflow-hidden">
        {loading ? (
          <div className="space-y-2 p-5">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="h-11 animate-pulse rounded bg-[#101929]" />
            ))}
          </div>
        ) : events.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <Inbox className="h-9 w-9 text-slate-600" />
            <h3 className="mt-3 text-sm font-semibold text-slate-200">No Visitor Activity Logged</h3>
            <p className="mt-1 max-w-md text-xs text-slate-400">
              Start local face recognition on the Live Surveillance page (or run a manual test photo in Identity Registry) to log real appearances.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#1B283D] bg-[#0D1524] font-mono text-[10px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-3">ID</th>
                  <th className="px-3 py-3">First Seen</th>
                  <th className="px-3 py-3">Duration</th>
                  <th className="px-3 py-3">Identity / Alert</th>
                  <th className="px-3 py-3">Similarity*</th>
                  <th className="px-3 py-3">Quality</th>
                  <th className="px-3 py-3">Source</th>
                  <th className="px-3 py-3">Review</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#152033]">
                {events.map((ev) => (
                  <tr key={ev.id} className="transition hover:bg-[#101929]/70">
                    <td className={`px-4 ${rowPad} font-mono text-slate-400 tabular-nums`}>
                      #{ev.id}
                    </td>
                    <td className={`px-3 ${rowPad} font-mono text-[11px] text-slate-200 whitespace-nowrap`}>
                      {formatDateTime(ev.first_seen, timeFormat)}
                    </td>
                    <td className={`px-3 ${rowPad} font-mono text-[11px] text-slate-300 whitespace-nowrap`}>
                      {ev.duration_seconds.toFixed(1)}s{' '}
                      <span className="text-slate-500">({ev.frame_count}f)</span>
                    </td>
                    <td className={`px-3 ${rowPad}`}>
                      {ev.category === 'AUTHORISED' ? (
                        <span className="inline-flex items-center gap-1.5 rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                          <UserCheck className="h-3 w-3" /> {ev.person_name}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded border border-amber-500/45 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
                          <AlertTriangle className="h-3 w-3" /> UNRECOGNISED — VERIFY
                        </span>
                      )}
                    </td>
                    <td className={`px-3 ${rowPad} font-mono text-[11px] text-slate-200 tabular-nums`}>
                      {ev.similarity_score != null ? ev.similarity_score.toFixed(3) : '—'}
                    </td>
                    <td className={`px-3 ${rowPad} font-mono text-[11px] text-slate-400 tabular-nums`}>
                      {ev.det_confidence != null ? `det ${ev.det_confidence.toFixed(2)}` : '—'}
                    </td>
                    <td className={`px-3 ${rowPad}`}>
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
                          ev.event_source === 'REAL_CAMERA'
                            ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                            : ev.event_source === 'MANUAL_TEST'
                              ? 'border-cyan-500/35 bg-cyan-500/10 text-cyan-300'
                              : 'border-amber-500/35 bg-amber-500/10 text-amber-300'
                        }`}
                      >
                        {ev.event_source}
                      </span>
                    </td>
                    <td className={`px-3 ${rowPad} font-mono text-[10px]`}>
                      <span
                        className={
                          ev.review_status === 'PENDING_REVIEW'
                            ? 'text-amber-400 font-semibold'
                            : ev.review_status === 'REVIEWED'
                              ? 'text-emerald-400'
                              : 'text-slate-400'
                        }
                      >
                        {ev.review_status}
                      </span>
                    </td>
                    <td className={`px-4 ${rowPad} text-right whitespace-nowrap`}>
                      <div className="inline-flex items-center gap-1.5">
                        {ev.snapshot_url && (
                          <button
                            type="button"
                            onClick={() => setSnapshotModal(ev)}
                            className="rounded border border-[#263956] bg-[#101929] p-1 text-cyan-300 hover:border-cyan-500/50"
                            title="View snapshot"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {ev.review_status === 'PENDING_REVIEW' && (
                          <button
                            type="button"
                            onClick={() => handleReview(ev)}
                            className="rounded border border-emerald-500/40 bg-emerald-500/10 p-1 text-emerald-300 hover:bg-emerald-500/20"
                            title="Mark as reviewed"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteOne(ev)}
                          className="rounded border border-red-500/30 bg-red-500/10 p-1 text-red-300 hover:bg-red-500/20"
                          title="Delete event"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="border-t border-[#1B283D] bg-[#080E18] px-4 py-2 text-[10px] text-slate-500">
              *Similarity is the raw SFace cosine score (threshold configurable in Settings), not a calibrated probability.
            </p>
          </div>
        )}
      </div>

      {/* Snapshot Modal */}
      {snapshotModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xl overflow-hidden rounded-lg border border-[#263956] bg-[#0B121E] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#1B283D] px-4 py-3">
              <div>
                <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-slate-100">
                  Visit #{snapshotModal.id} — {snapshotModal.status_label}
                </h3>
                <p className="text-[10px] text-slate-400">
                  {formatDateTime(snapshotModal.first_seen, timeFormat)} • {snapshotModal.camera_id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSnapshotModal(null)}
                className="rounded p-1 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="bg-black p-2">
              {snapshotModal.snapshot_url && (
                <img
                  src={resolveMediaUrl(snapshotModal.snapshot_url)}
                  alt={`Snapshot for visit #${snapshotModal.id}`}
                  className="mx-auto max-h-[65vh] rounded object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmClearOpen}
        title="Clear People Activity Log?"
        description="This permanently deletes the displayed visitor events and associated snapshot images from disk."
        confirmLabel="Clear Records"
        tone="danger"
        onConfirm={handleClearAll}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </div>
  );
};
