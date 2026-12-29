import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  BarChart3,
  Gauge,
  Radio,
  RefreshCw,
} from 'lucide-react';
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
import { api } from '../services/api';
import type { AnalyticsResponse, OperatingMode, ThresholdSettings } from '../types';
import { formatDistance } from '../utils/format';

interface AnalyticsPageProps {
  mode: OperatingMode;
  thresholds: ThresholdSettings;
  refreshTrigger: number;
}

const PIE_COLORS: Record<string, string> = {
  SAFE: '#10B981',
  WARNING: '#F59E0B',
  DANGER: '#EF4444',
  SENSOR_ERROR: '#F97316',
};

export const AnalyticsPage: React.FC<AnalyticsPageProps> = ({
  mode,
  thresholds,
  refreshTrigger,
}) => {
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getAnalytics(150);
      setData(res);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, mode, refreshTrigger]);

  const nonZeroPie = (data?.threat_distribution || []).filter((d) => d.value > 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-mono text-sm font-bold uppercase tracking-wider text-slate-100">
              Security &amp; Proximity Analytics
            </h2>
            {mode === 'DEMO' && (
              <span className="rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-amber-300">
                DEMO DATA
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[11px] text-slate-400">
            {mode === 'DEMO'
              ? 'Charts display generated example telemetry strictly separated from real hardware records.'
              : 'Computed strictly from recorded real hardware or simulated UART telemetry.'}
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-1.5 rounded border border-[#263956] bg-[#101929] px-3 py-1.5 text-xs text-slate-200 transition hover:border-cyan-500/40"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh Charts
        </button>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          label="Minimum Distance"
          value={formatDistance(data?.summary.min_distance_cm)}
          sub="Closest valid echo"
          icon={Gauge}
          accent="text-red-400"
        />
        <KpiCard
          label="Average Valid Distance"
          value={formatDistance(data?.summary.avg_distance_cm)}
          sub={`${data?.summary.total_samples ?? 0} sample(s)`}
          icon={Activity}
          accent="text-cyan-400"
        />
        <KpiCard
          label="Total Danger Events"
          value={String(data?.summary.danger_events ?? 0)}
          sub="Critical threshold breaches"
          icon={AlertOctagon}
          accent="text-red-400"
        />
        <KpiCard
          label="Sensor Error Frequency"
          value={String(data?.summary.sensor_errors ?? 0)}
          sub="Timeouts / invalid echoes"
          icon={Radio}
          accent="text-orange-400"
        />
      </div>

      {!loading && (!data || !data.has_data) ? (
        <div className="soc-panel flex flex-col items-center justify-center px-6 py-20 text-center">
          <BarChart3 className="h-10 w-10 text-slate-600" />
          <h3 className="mt-3 text-sm font-semibold text-slate-200">
            No Analytics Data Available Yet
          </h3>
          <p className="mt-1 max-w-md text-xs text-slate-400">
            CHIMERA X never fills analytics with invented real-world measurements. Connect the MC8051 serial bridge, inject simulated UART frames in Hardware Diagnostics, or explicitly switch to DEMO MODE to inspect sample charts.
          </p>
        </div>
      ) : (
        <>
          {/* Distance History Chart */}
          <div className="soc-panel p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
                  Distance History (HC-SR04)
                </h3>
                <p className="text-[11px] text-slate-400">
                  Valid ultrasonic readings in cm with local warning/danger reference lines
                </p>
              </div>
              {mode === 'DEMO' && (
                <span className="font-mono text-[10px] uppercase tracking-wider text-amber-300/90">
                  Source: DEMO DATA
                </span>
              )}
            </div>
            <div className="h-[270px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={data?.distance_history || []}
                  margin={{ top: 10, right: 16, left: -12, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="analyticsDistGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#22D3EE" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#22D3EE" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#162235" strokeDasharray="3 3" />
                  <XAxis
                    dataKey="time"
                    tick={{ fill: '#64748B', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                    stroke="#1B283D"
                    minTickGap={26}
                  />
                  <YAxis
                    tick={{ fill: '#64748B', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                    stroke="#1B283D"
                    unit="cm"
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0B121E',
                      borderColor: '#263956',
                      borderRadius: 6,
                      fontSize: 11,
                      fontFamily: 'JetBrains Mono',
                    }}
                    formatter={(val: unknown) =>
                      val === null || val === undefined ? ['INVALID', 'Distance'] : [`${val} cm`, 'Distance']
                    }
                  />
                  <ReferenceLine
                    y={thresholds.warning_cm}
                    stroke="#F59E0B"
                    strokeDasharray="5 4"
                    label={{ value: `WARN ${thresholds.warning_cm}cm`, fill: '#F59E0B', fontSize: 10, position: 'insideTopRight' }}
                  />
                  <ReferenceLine
                    y={thresholds.danger_cm}
                    stroke="#EF4444"
                    strokeDasharray="5 4"
                    label={{ value: `DANGER ${thresholds.danger_cm}cm`, fill: '#EF4444', fontSize: 10, position: 'insideBottomRight' }}
                  />
                  <Area
                    type="monotone"
                    dataKey="distance_cm"
                    stroke="#22D3EE"
                    strokeWidth={2}
                    fill="url(#analyticsDistGrad)"
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            {/* Detection Frequency */}
            <div className="xl:col-span-4 soc-panel p-4">
              <h3 className="mb-1 font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
                Detection Frequency
              </h3>
              <p className="mb-3 text-[11px] text-slate-400">Events logged per state</p>
              <div className="h-[240px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data?.detection_frequency || []}
                    margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
                  >
                    <CartesianGrid stroke="#162235" strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="level"
                      tick={{ fill: '#94A3B8', fontSize: 9, fontFamily: 'JetBrains Mono' }}
                      stroke="#1B283D"
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: '#64748B', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                      stroke="#1B283D"
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0B121E',
                        borderColor: '#263956',
                        borderRadius: 6,
                        fontSize: 11,
                        fontFamily: 'JetBrains Mono',
                      }}
                    />
                    <Bar dataKey="count" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                      {(data?.detection_frequency || []).map((entry) => (
                        <Cell key={entry.level} fill={PIE_COLORS[entry.level] || '#64748B'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Threat Distribution Donut */}
            <div className="xl:col-span-4 soc-panel p-4">
              <h3 className="mb-1 font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
                Threat-Level Distribution
              </h3>
              <p className="mb-3 text-[11px] text-slate-400">Proportion of recorded events</p>
              {nonZeroPie.length === 0 ? (
                <div className="flex h-[240px] items-center justify-center text-xs text-slate-500">
                  No event records yet
                </div>
              ) : (
                <div className="h-[240px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={nonZeroPie}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="46%"
                        innerRadius={52}
                        outerRadius={78}
                        paddingAngle={3}
                        isAnimationActive={false}
                      >
                        {nonZeroPie.map((entry) => (
                          <Cell key={entry.name} fill={PIE_COLORS[entry.name] || '#64748B'} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0B121E',
                          borderColor: '#263956',
                          borderRadius: 6,
                          fontSize: 11,
                          fontFamily: 'JetBrains Mono',
                        }}
                      />
                      <Legend
                        wrapperStyle={{ fontSize: 10, fontFamily: 'JetBrains Mono' }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Events per Hour */}
            <div className="xl:col-span-4 soc-panel p-4">
              <h3 className="mb-1 font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
                Events per Hour
              </h3>
              <p className="mb-3 text-[11px] text-slate-400">Stacked hourly activity</p>
              {(data?.events_per_hour || []).length === 0 ? (
                <div className="flex h-[240px] items-center justify-center text-xs text-slate-500">
                  No hourly records yet
                </div>
              ) : (
                <div className="h-[240px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={data?.events_per_hour || []}
                      margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
                    >
                      <CartesianGrid stroke="#162235" strokeDasharray="3 3" vertical={false} />
                      <XAxis
                        dataKey="hour"
                        tick={{ fill: '#94A3B8', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                        stroke="#1B283D"
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fill: '#64748B', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                        stroke="#1B283D"
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0B121E',
                          borderColor: '#263956',
                          borderRadius: 6,
                          fontSize: 11,
                          fontFamily: 'JetBrains Mono',
                        }}
                      />
                      <Bar dataKey="safe" stackId="a" fill="#10B981" name="SAFE" isAnimationActive={false} />
                      <Bar dataKey="warning" stackId="a" fill="#F59E0B" name="WARNING" isAnimationActive={false} />
                      <Bar dataKey="danger" stackId="a" fill="#EF4444" name="DANGER" isAnimationActive={false} />
                      <Bar dataKey="error" stackId="a" fill="#F97316" name="ERROR" isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};

const KpiCard: React.FC<{
  label: string;
  value: string;
  sub: string;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
}> = ({ label, value, sub, icon: Icon, accent }) => (
  <div className="soc-card p-4">
    <div className="flex items-center justify-between">
      <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-slate-400">
        {label}
      </span>
      <Icon className={`h-4 w-4 ${accent}`} />
    </div>
    <p className={`mt-2 font-mono text-2xl font-bold tabular-nums ${accent}`}>{value}</p>
    <p className="mt-0.5 text-[11px] text-slate-500">{sub}</p>
  </div>
);
