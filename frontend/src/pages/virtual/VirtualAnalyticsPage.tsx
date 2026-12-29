import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { vapi } from '../../services/virtualApi';
import type { VirtualAnalytics, VirtualSnapshot } from '../../types/virtual';

export const VirtualAnalyticsPage: React.FC<{ snap: VirtualSnapshot }> = ({ snap }) => {
  const [data, setData] = useState<VirtualAnalytics | null>(null);

  const load = () => vapi.getAnalytics().then(setData).catch(() => undefined);
  useEffect(() => {
    load();
  }, [snap.summary.total_events]);

  const pieColors: Record<string, string> = {
    AUTHORISED: '#10B981',
    UNRECOGNISED: '#F59E0B',
    SAFE: '#10B981',
    WARNING: '#F59E0B',
    DANGER: '#EF4444',
    SENSOR_ERROR: '#F97316',
  };

  const nonZeroPeople = (data?.recognised_vs_unknown || []).filter((x) => x.value > 0);
  const nonZeroStates = (data?.security_state_distribution || []).filter((x) => x.value > 0);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-mono text-sm font-bold uppercase tracking-wider text-slate-100">
            Analytics &amp; Telemetry History
          </h2>
          <p className="text-[11px] text-slate-400">
            Live SQLite metrics across webcam recognition, virtual ultrasonic readings, and Test Lab runs.
          </p>
        </div>
        <button onClick={load} className="inline-flex items-center gap-1.5 rounded border border-[#263956] bg-[#101929] px-3 py-1.5 text-xs text-slate-200">
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Total Visitors" value={String(data?.total_visitors ?? 0)} tone="text-cyan-400" />
        <Kpi label="Authorised" value={String(data?.authorised_count ?? 0)} tone="text-emerald-400" />
        <Kpi label="Unrecognised" value={String(data?.unrecognised_count ?? 0)} tone="text-amber-400" />
        <Kpi label="Min Distance" value={data?.min_distance_cm != null ? `${data.min_distance_cm} cm` : '—'} tone="text-red-400" />
      </div>

      <div className="soc-panel p-4">
        <h3 className="mb-2 font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
          Virtual HC-SR04 Distance History
        </h3>
        <div className="h-[240px]">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data?.distance_history || []} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
              <CartesianGrid stroke="#162235" strokeDasharray="3 3" />
              <XAxis dataKey="time" tick={{ fill: '#64748B', fontSize: 10 }} stroke="#1B283D" />
              <YAxis tick={{ fill: '#64748B', fontSize: 10 }} stroke="#1B283D" unit="cm" />
              <Tooltip contentStyle={{ backgroundColor: '#0B121E', borderColor: '#263956', fontSize: 11 }} />
              <ReferenceLine y={snap.settings.warning_max_cm} stroke="#F59E0B" strokeDasharray="4 4" />
              <ReferenceLine y={snap.settings.danger_max_cm} stroke="#EF4444" strokeDasharray="4 4" />
              <Area type="monotone" dataKey="distance_cm" stroke="#22D3EE" fill="#22D3EE" fillOpacity={0.18} connectNulls={false} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="soc-panel p-4">
          <h3 className="mb-2 font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
            Recognised vs Unrecognised
          </h3>
          <div className="h-[220px]">
            {nonZeroPeople.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-slate-500">No visitor detections yet</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={nonZeroPeople} dataKey="value" nameKey="name" innerRadius={48} outerRadius={72} isAnimationActive={false}>
                    {nonZeroPeople.map((e) => <Cell key={e.name} fill={pieColors[e.name]} />)}
                  </Pie>
                  <Tooltip contentStyle={{ backgroundColor: '#0B121E', borderColor: '#263956', fontSize: 11 }} />
                  <Legend wrapperStyle={{ fontSize: 10 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="soc-panel p-4">
          <h3 className="mb-2 font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
            Security-State Distribution
          </h3>
          <div className="h-[220px]">
            {nonZeroStates.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-slate-500">No events logged yet</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={nonZeroStates} dataKey="value" nameKey="name" innerRadius={48} outerRadius={72} isAnimationActive={false}>
                    {nonZeroStates.map((e) => <Cell key={e.name} fill={pieColors[e.name] || '#64748B'} />)}
                  </Pie>
                  <Tooltip contentStyle={{ backgroundColor: '#0B121E', borderColor: '#263956', fontSize: 11 }} />
                  <Legend wrapperStyle={{ fontSize: 10 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="soc-panel p-4">
          <h3 className="mb-2 font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
            Hourly Event Frequency
          </h3>
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.event_frequency || []} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid stroke="#162235" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="hour" tick={{ fill: '#94A3B8', fontSize: 10 }} stroke="#1B283D" />
                <YAxis allowDecimals={false} tick={{ fill: '#64748B', fontSize: 10 }} stroke="#1B283D" />
                <Tooltip contentStyle={{ backgroundColor: '#0B121E', borderColor: '#263956', fontSize: 11 }} />
                <Bar dataKey="authorised" stackId="a" fill="#10B981" isAnimationActive={false} />
                <Bar dataKey="unknown" stackId="a" fill="#F59E0B" isAnimationActive={false} />
                <Bar dataKey="sensor" stackId="a" fill="#06B6D4" isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
};

const Kpi: React.FC<{ label: string; value: string; tone: string }> = ({ label, value, tone }) => (
  <div className="soc-card p-4">
    <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">{label}</span>
    <p className={`mt-1.5 font-mono text-2xl font-bold tabular-nums ${tone}`}>{value}</p>
  </div>
);
