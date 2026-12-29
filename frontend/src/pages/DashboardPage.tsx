import React from 'react';
import {
  Activity,
  AlertOctagon,
  Bell,
  BellOff,
  Camera,
  Clock,
  Cpu,
  Radio,
  ScanFace,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Timer,
  UserCheck,
  WifiOff,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CameraFeedCard } from '../components/CameraFeedCard';
import { DistanceGauge } from '../components/DistanceGauge';
import { ComponentBadge, SecurityBadge, SourceBadge } from '../components/StatusBadge';
import type { CameraStatus, PageId, StatusSnapshot } from '../types';
import { formatDistance, formatDuration, formatTime, STATE_META } from '../utils/format';

interface DashboardPageProps {
  status: StatusSnapshot;
  timeFormat: '12h' | '24h';
  onNavigate: (page: PageId) => void;
  onCameraUpdate: (camera: CameraStatus) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  status,
  timeFormat,
  onNavigate,
  onCameraUpdate,
}) => {
  const effectiveState = status.effective_state;
  const meta = STATE_META[effectiveState];
  const tel = status.telemetry;
  const isDemo = status.mode === 'DEMO';
  const currentDist = tel && tel.sensor_valid && !status.is_stale ? tel.distance_cm : null;
  const alarmActive = Boolean(tel && tel.alarm && !status.is_stale);

  const StatusIcon =
    effectiveState === 'SAFE'
      ? ShieldCheck
      : effectiveState === 'WARNING'
        ? ShieldAlert
        : effectiveState === 'DANGER'
          ? AlertOctagon
          : effectiveState === 'SENSOR_ERROR'
            ? Radio
            : ShieldOff;

  const sparkData = status.recent_history.map((p) => ({
    time: p.time,
    distance: p.sensor_valid ? p.distance_cm : null,
  }));

  return (
    <div className="space-y-4">
      {/* Row 1: Authoritative Security Status Banner + Alarm Status */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Main Security Status Panel */}
        <div
          className={`xl:col-span-8 rounded-lg border p-5 transition-colors ${meta.borderClass} ${meta.bgClass}`}
        >
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-4">
              <div
                className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border bg-[#06090F]/70 ${meta.borderClass}`}
              >
                <StatusIcon className={`h-7 w-7 ${meta.textClass}`} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-400">
                    MC8051 Authoritative Security State
                  </span>
                  {tel && <SourceBadge source={tel.source} />}
                  {status.is_stale && (
                    <span className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
                      STALE DATA
                    </span>
                  )}
                </div>
                <div className="mt-1 flex items-baseline gap-3">
                  <h2 className={`font-mono text-3xl font-bold tracking-wider sm:text-4xl ${meta.textClass}`}>
                    {meta.label}
                  </h2>
                  {currentDist !== null && (
                    <span className="font-mono text-lg font-semibold text-slate-200 tabular-nums">
                      {formatDistance(currentDist)}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-300">{meta.shortDesc}</p>
              </div>
            </div>

            <div className="flex flex-col items-start gap-1.5 sm:items-end">
              <div className="flex items-center gap-2 font-mono text-[11px] text-slate-300">
                <Cpu className="h-3.5 w-3.5 text-cyan-400" />
                <span>W78E052D Controller</span>
              </div>
              <ComponentBadge status={status.mc8051_status} />
              <span className="font-mono text-[10px] text-slate-400">
                Last packet: {tel ? formatTime(tel.timestamp, timeFormat) : 'Awaiting UART'}
              </span>
            </div>
          </div>
        </div>

        {/* Alarm Status Panel */}
        <div
          className={`xl:col-span-4 soc-panel flex flex-col justify-between p-5 ${
            alarmActive ? 'border-red-500/60 bg-red-500/10' : ''
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-400">
              Alarm &amp; Threat Status
            </span>
            {alarmActive ? (
              <Bell className="h-4 w-4 text-red-400 animate-pulse" />
            ) : (
              <BellOff className="h-4 w-4 text-slate-500" />
            )}
          </div>

          <div className="my-2 flex items-center justify-between">
            <div>
              <p
                className={`font-mono text-2xl font-bold tracking-wider ${
                  alarmActive ? 'text-red-400' : 'text-slate-200'
                }`}
              >
                {tel && !status.is_stale ? (alarmActive ? 'ACTIVE' : 'STANDBY') : 'UNKNOWN'}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                {alarmActive
                  ? '5V active buzzer triggered by MC8051'
                  : 'No active buzzer alarm reported'}
              </p>
            </div>
            <SecurityBadge state={effectiveState} size="md" />
          </div>

          <div className="grid grid-cols-2 gap-2 border-t border-[#1B283D] pt-2.5 text-[11px]">
            <div>
              <span className="block text-[10px] uppercase tracking-wider text-slate-500">
                Last Alarm
              </span>
              <span className="font-mono text-slate-200 tabular-nums">
                {formatTime(status.stats.last_alarm_time, timeFormat)}
              </span>
            </div>
            <div className="text-right">
              <span className="block text-[10px] uppercase tracking-wider text-slate-500">
                {isDemo ? 'Demo Events' : 'Stored Events'}
              </span>
              <span className="font-mono font-semibold text-slate-100 tabular-nums">
                {status.stats.total_stored_events}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Row 2: Quick Statistics Strip (honest values, never fabricated) */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <StatCard
          label="Total Events"
          value={String(status.stats.total_stored_events)}
          sub={
            status.stats.hw_event_count !== null
              ? `HW Counter: ${status.stats.hw_event_count}`
              : 'From local DB'
          }
          icon={Activity}
          accent="text-cyan-400"
        />
        <StatCard
          label="Current Distance"
          value={formatDistance(currentDist)}
          sub={tel && !tel.sensor_valid ? 'Invalid echo' : 'HC-SR04 (2–400 cm)'}
          icon={Radio}
          accent={meta.textClass}
        />
        <StatCard
          label="Security State"
          value={meta.label}
          sub={isDemo ? 'DEMO DATA' : 'MC8051 Source'}
          icon={ShieldCheck}
          accent={meta.textClass}
        />
        <StatCard
          label="Camera Status"
          value={status.camera.status}
          sub={status.camera.configured_ip || 'Not configured'}
          icon={status.camera.status === 'CONNECTED' ? Camera : WifiOff}
          accent={status.camera.status === 'CONNECTED' ? 'text-emerald-400' : 'text-slate-400'}
        />
        <StatCard
          label="HW Uptime"
          value={tel?.uptime_seconds != null ? formatDuration(tel.uptime_seconds) : '—'}
          sub="If reported by 8051"
          icon={Timer}
          accent="text-slate-300"
        />
        <StatCard
          label="Last Update"
          value={tel ? formatTime(tel.timestamp, timeFormat) : '—'}
          sub={status.is_stale && tel ? 'Stale reading' : 'Sensor timestamp'}
          icon={Clock}
          accent={status.is_stale && tel ? 'text-amber-400' : 'text-slate-300'}
        />
      </div>

      {/* Row 3: Camera Feed + Distance Monitoring Gauge */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="xl:col-span-7">
          <CameraFeedCard
            camera={status.camera}
            onConfigureClick={() => onNavigate('surveillance')}
            onCameraUpdate={onCameraUpdate}
          />
        </div>

        <div className="xl:col-span-5 soc-panel flex flex-col justify-between p-4">
          <div className="flex items-center justify-between border-b border-[#1B283D] pb-2.5">
            <div>
              <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
                Ultrasonic Proximity Meter
              </h3>
              <p className="text-[11px] text-slate-400">
                HC-SR04 echo distance reported by MC8051
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="rounded border border-[#1B283D] bg-[#101929] px-2 py-1 font-mono text-[10px] text-slate-300 transition hover:border-cyan-500/40 hover:text-cyan-300"
            >
              Thresholds
            </button>
          </div>

          <div className="py-1">
            <DistanceGauge
              distanceCm={currentDist}
              state={effectiveState}
              warningThreshold={status.thresholds.warning_cm}
              dangerThreshold={status.thresholds.danger_cm}
            />
          </div>

          <div className="grid grid-cols-3 gap-2 border-t border-[#1B283D] pt-3 text-center">
            <div className="rounded border border-[#1B283D] bg-[#080E18] px-2 py-2">
              <span className="block font-mono text-[10px] uppercase tracking-wider text-slate-500">
                Last Valid
              </span>
              <span className="font-mono text-sm font-semibold text-slate-100 tabular-nums">
                {formatDistance(status.stats.last_valid_distance_cm)}
              </span>
            </div>
            <div className="rounded border border-[#1B283D] bg-[#080E18] px-2 py-2">
              <span className="block font-mono text-[10px] uppercase tracking-wider text-slate-500">
                Minimum
              </span>
              <span className="font-mono text-sm font-semibold text-red-300 tabular-nums">
                {formatDistance(status.stats.min_distance_cm)}
              </span>
            </div>
            <div className="rounded border border-[#1B283D] bg-[#080E18] px-2 py-2">
              <span className="block font-mono text-[10px] uppercase tracking-wider text-slate-500">
                Maximum
              </span>
              <span className="font-mono text-sm font-semibold text-emerald-300 tabular-nums">
                {formatDistance(status.stats.max_distance_cm)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Row 4: Distance History Sparkline + Raw Telemetry Inspector */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="xl:col-span-8 soc-panel p-4">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
                Recent Measurement History
              </h3>
              <p className="text-[11px] text-slate-400">
                {isDemo
                  ? 'DEMO DATA — simulated ultrasonic readings'
                  : 'Real/simulated UART distance samples over time'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="text-[11px] font-medium text-cyan-400 transition hover:text-cyan-300"
            >
              Open Analytics →
            </button>
          </div>

          {sparkData.length === 0 ? (
            <div className="flex h-[180px] flex-col items-center justify-center rounded border border-dashed border-[#1B283D] bg-[#070B13] text-center">
              <Radio className="h-6 w-6 text-slate-600" />
              <p className="mt-2 text-xs font-medium text-slate-300">
                No distance telemetry received yet
              </p>
              <p className="mt-1 max-w-sm text-[11px] text-slate-500">
                Connect the W78E052D USB-serial bridge in Hardware Diagnostics, inject a test UART frame, or explicitly switch to DEMO MODE.
              </p>
            </div>
          ) : (
            <div className="h-[190px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={sparkData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <defs>
                    <linearGradient id="distFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#06B6D4" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#06B6D4" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <XAxis
                    dataKey="time"
                    tick={{ fill: '#64748B', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                    stroke="#1B283D"
                    minTickGap={24}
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
                    y={status.thresholds.warning_cm}
                    stroke="#F59E0B"
                    strokeDasharray="4 4"
                    strokeOpacity={0.7}
                  />
                  <ReferenceLine
                    y={status.thresholds.danger_cm}
                    stroke="#EF4444"
                    strokeDasharray="4 4"
                    strokeOpacity={0.8}
                  />
                  <Area
                    type="monotone"
                    dataKey="distance"
                    stroke="#22D3EE"
                    strokeWidth={2}
                    fill="url(#distFill)"
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Raw Frame / Subsystem Card */}
        <div className="xl:col-span-4 soc-panel flex flex-col justify-between p-4">
          <div>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
                Telemetry Frame &amp; Subsystems
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('diagnostics')}
                className="text-[11px] font-medium text-cyan-400 hover:text-cyan-300"
              >
                Diagnostics →
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between rounded border border-[#1B283D] bg-[#080E18] px-3 py-2">
                <span className="text-slate-400">MC8051 Serial</span>
                <ComponentBadge status={status.serial.status} />
              </div>
              <div className="flex items-center justify-between rounded border border-[#1B283D] bg-[#080E18] px-3 py-2">
                <span className="text-slate-400">16×2 LCD Status</span>
                <span className="font-mono text-[11px] text-slate-200">
                  {tel?.lcd_status || 'UNKNOWN'}
                </span>
              </div>
              <div className="flex items-center justify-between rounded border border-[#1B283D] bg-[#080E18] px-3 py-2">
                <span className="text-slate-400">ESP32-CAM Wi-Fi</span>
                <ComponentBadge status={status.camera.wifi_status} />
              </div>
            </div>
          </div>

          <div className="mt-3">
            <span className="block font-mono text-[10px] uppercase tracking-wider text-slate-500">
              Latest UART Frame
            </span>
            <pre className="mt-1 overflow-x-auto rounded border border-[#1B283D] bg-[#05080D] p-2.5 font-mono text-[10px] leading-relaxed text-cyan-300">
              {tel?.raw_frame || '// Waiting for MC8051 UART telemetry...'}
            </pre>
          </div>
        </div>
      </div>

      {/* Row 5: People Recognition Summary & Recent Visitor Activity */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="xl:col-span-5 soc-panel p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-[#1B283D] pb-2">
            <div className="flex items-center gap-2">
              <ScanFace className="h-4 w-4 text-cyan-400" />
              <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
                Identity Recognition Summary
              </h3>
            </div>
            <ComponentBadge status={status.recognition?.engine_status || 'UNKNOWN'} />
          </div>
          <div className="grid grid-cols-2 gap-2.5 text-center">
            <div className="rounded border border-[#1B283D] bg-[#080E18] p-2.5">
              <span className="block font-mono text-[10px] uppercase text-slate-500">Authorised Visits</span>
              <span className="font-mono text-xl font-bold text-emerald-400 tabular-nums">
                {status.visitor_summary?.authorised_visits ?? 0}
              </span>
            </div>
            <div className="rounded border border-amber-500/30 bg-[#080E18] p-2.5">
              <span className="block font-mono text-[10px] uppercase text-amber-300/80">Unrecognised Alerts</span>
              <span className="font-mono text-xl font-bold text-amber-400 tabular-nums">
                {status.visitor_summary?.pending_review_alerts ?? 0}
              </span>
            </div>
            <div className="rounded border border-[#1B283D] bg-[#080E18] p-2.5">
              <span className="block font-mono text-[10px] uppercase text-slate-500">Active Identities</span>
              <span className="font-mono text-base font-semibold text-slate-100 tabular-nums">
                {status.visitor_summary?.active_identities ?? 0}
              </span>
            </div>
            <div className="rounded border border-[#1B283D] bg-[#080E18] p-2.5">
              <span className="block font-mono text-[10px] uppercase text-slate-500">Pending Naming</span>
              <span className="font-mono text-base font-semibold text-amber-300 tabular-nums">
                {status.visitor_summary?.pending_identities ?? 0}
              </span>
            </div>
          </div>
          <div className="flex items-center justify-between pt-1 text-[11px]">
            <button
              type="button"
              onClick={() => onNavigate('identities')}
              className="font-medium text-cyan-400 hover:text-cyan-300"
            >
              Manage Identity Registry →
            </button>
            <button
              type="button"
              onClick={() => onNavigate('visitors')}
              className="font-medium text-amber-300 hover:text-amber-200"
            >
              People Log →
            </button>
          </div>
        </div>

        <div className="xl:col-span-7 soc-panel p-4">
          <div className="mb-2.5 flex items-center justify-between border-b border-[#1B283D] pb-2">
            <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
              Recent Visitor Activity
            </h3>
            <span className="font-mono text-[10px] text-slate-500">
              {status.recognition?.running ? 'LOCAL AI ACTIVE' : 'LOCAL AI IDLE'}
            </span>
          </div>
          {(status.visitor_summary?.recent_visits || []).length === 0 ? (
            <div className="flex h-32 items-center justify-center rounded border border-dashed border-[#1B283D] bg-[#070B13] text-xs text-slate-500">
              No visitor appearances logged yet.
            </div>
          ) : (
            <div className="space-y-2">
              {status.visitor_summary?.recent_visits.map((v) => (
                <div
                  key={v.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#1B283D] bg-[#080E18] px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2">
                    {v.category === 'AUTHORISED' ? (
                      <UserCheck className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
                    )}
                    <span
                      className={`font-semibold ${
                        v.category === 'AUTHORISED' ? 'text-emerald-300' : 'text-amber-300'
                      }`}
                    >
                      {v.category === 'AUTHORISED'
                        ? v.person_name
                        : 'UNRECOGNISED — VERIFICATION REQUIRED'}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 font-mono text-[10px] text-slate-400">
                    <span>{formatTime(v.first_seen, timeFormat)}</span>
                    <span>{v.duration_seconds.toFixed(1)}s</span>
                    <span className="text-slate-500">{v.event_source}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

interface StatCardProps {
  label: string;
  value: string;
  sub: string;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
}

const StatCard: React.FC<StatCardProps> = ({ label, value, sub, icon: Icon, accent }) => (
  <div className="soc-card p-3.5">
    <div className="flex items-center justify-between">
      <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-slate-500">
        {label}
      </span>
      <Icon className={`h-3.5 w-3.5 ${accent}`} />
    </div>
    <p className={`mt-2 truncate font-mono text-base font-bold tabular-nums ${accent}`}>
      {value}
    </p>
    <p className="mt-0.5 truncate text-[10px] text-slate-500">{sub}</p>
  </div>
);
