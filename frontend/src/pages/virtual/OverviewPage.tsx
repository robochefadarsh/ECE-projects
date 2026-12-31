import React from 'react';
import {
  AlertOctagon,
  Camera,
  Cpu,
  FlaskConical,
  Radio,
  ScanFace,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { BuzzerWidget } from '../../components/BuzzerWidget';
import { DistanceGauge } from '../../components/DistanceGauge';
import { LcdDisplay } from '../../components/LcdDisplay';
import { vapi } from '../../services/virtualApi';
import type { VirtualPageId, VirtualSnapshot } from '../../types/virtual';
import { formatDistance, formatTime } from '../../utils/format';

interface OverviewPageProps {
  snap: VirtualSnapshot;
  onState: (s: VirtualSnapshot) => void;
  onNavigate: (page: VirtualPageId) => void;
  onNotify: (title: string, detail?: string, tone?: 'info' | 'safe' | 'warning' | 'danger') => void;
}

const LEVEL_STYLES = {
  SAFE: { text: 'text-emerald-400', bg: 'bg-emerald-500/10', border: 'border-emerald-500/40', Icon: ShieldCheck },
  WARNING: { text: 'text-amber-400', bg: 'bg-amber-500/10', border: 'border-amber-500/45', Icon: ShieldAlert },
  DANGER: { text: 'text-red-400', bg: 'bg-red-500/15', border: 'border-red-500/55', Icon: AlertOctagon },
  SENSOR_ERROR: { text: 'text-orange-400', bg: 'bg-orange-500/10', border: 'border-orange-500/45', Icon: Radio },
  DISCONNECTED: { text: 'text-slate-400', bg: 'bg-slate-500/10', border: 'border-slate-500/35', Icon: Radio },
};

export const OverviewPage: React.FC<OverviewPageProps> = ({
  snap,
  onState,
  onNavigate,
  onNotify,
}) => {
  const ctrl = snap.virtual_8051;
  const st = LEVEL_STYLES[ctrl.state] || LEVEL_STYLES.SAFE;
  const StatusIcon = st.Icon;

  const latestDet = snap.recognition.latest_detections[0];

  const handleMute = async (muted: boolean) => {
    const next = await vapi.setMuted(muted);
    onState(next);
  };

  const handleTestBuzzer = async () => {
    const next = await vapi.testBuzzer();
    onState(next);
    onNotify('Buzzer Test Triggered', 'Virtual 8051 pulsed the active buzzer.', 'info');
  };

  return (
    <div className="space-y-4">
      {/* Row 1: Overall Security Status + Quick Virtual Controller Metrics */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className={`xl:col-span-8 rounded-lg border p-5 ${st.bg} ${st.border}`}>
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-4">
              <div className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border bg-[#06090F]/75 ${st.border}`}>
                <StatusIcon className={`h-7 w-7 ${st.text}`} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-400">
                    {snap.hardware_mode === 'ACTUAL' ? 'Physical MC8051 Authoritative Decision' : 'Virtual 8051 Authoritative Decision'}
                  </span>
                  <span
                    className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
                      snap.hardware_mode === 'ACTUAL'
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                        : 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200'
                    }`}
                  >
                    {snap.hardware_mode === 'ACTUAL' ? 'ACTUAL HARDWARE MODE' : 'SIMULATION MODE'}
                  </span>
                </div>
                <div className="mt-1 flex items-baseline gap-3">
                  <h2 className={`font-mono text-3xl font-bold tracking-wider sm:text-4xl ${st.text}`}>
                    {ctrl.state.replace('_', ' ')}
                  </h2>
                  {ctrl.distance_cm !== null && (
                    <span className="font-mono text-lg font-semibold text-slate-100 tabular-nums">
                      {formatDistance(ctrl.distance_cm)}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-300">{ctrl.reason_text}</p>
              </div>
            </div>
            <div className="flex flex-col items-start gap-1 sm:items-end font-mono text-[10px] text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <Cpu className="h-3.5 w-3.5 text-cyan-400" />
                {ctrl.mcu_model}
              </span>
              <span className="text-slate-400">
                Cycles: {ctrl.cycle_count} • {ctrl.clock_mhz} MHz
              </span>
              <span className="text-emerald-400">CPU: {ctrl.cpu_status}</span>
            </div>
          </div>
        </div>

        {/* Recognition Status Summary */}
        <div className="xl:col-span-4 soc-panel flex flex-col justify-between p-4">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Current AI Recognition
            </span>
            <ScanFace className="h-4 w-4 text-cyan-400" />
          </div>
          <div className="my-2">
            {latestDet ? (
              <div>
                <p
                  className={`font-mono text-lg font-bold ${
                    !latestDet.quality_ok
                      ? 'text-orange-400'
                      : latestDet.matched
                        ? 'text-emerald-400'
                        : 'text-amber-400'
                  }`}
                >
                  {!latestDet.quality_ok
                    ? 'LOW QUALITY'
                    : latestDet.matched
                      ? latestDet.display_name
                      : 'UNRECOGNISED'}
                </p>
                <p className="text-[11px] text-slate-400">
                  {latestDet.status_label}
                  {latestDet.similarity_score != null ? ` • sim ${latestDet.similarity_score.toFixed(2)}` : ''}
                </p>
              </div>
            ) : (
              <div>
                <p className="font-mono text-base font-semibold text-slate-300">
                  {snap.camera.status === 'CONNECTED' ? 'Scanning Webcam...' : 'Webcam Off'}
                </p>
                <p className="text-[11px] text-slate-500">
                  {snap.recognition.active_identities} active / {snap.recognition.pending_identities} pending naming
                </p>
              </div>
            )}
          </div>
          <div className="flex items-center justify-between border-t border-[#1B283D] pt-2 text-[11px]">
            <button onClick={() => onNavigate('surveillance')} className="text-cyan-400 hover:text-cyan-300">
              Open Webcam →
            </button>
            <button onClick={() => onNavigate('identities')} className="text-amber-300 hover:text-amber-200">
              Registry ({snap.recognition.pending_identities} pending)
            </button>
          </div>
        </div>
      </div>

      {/* Row 2: 16x2 LCD + Active Buzzer + Quick Stats */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="xl:col-span-6 space-y-4">
          <LcdDisplay lcd={snap.lcd} />
          <BuzzerWidget
            buzzer={snap.buzzer}
            onToggleMute={handleMute}
            onTestBuzzer={handleTestBuzzer}
          />
        </div>

        <div className="xl:col-span-6 soc-panel flex flex-col justify-between p-4">
          <div className="flex items-center justify-between border-b border-[#1B283D] pb-2">
            <div>
              <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
                Virtual HC-SR04 Ultrasonic Distance
              </h3>
              <p className="text-[11px] text-slate-400">
                Echo: {ctrl.echo_time_us != null ? `${ctrl.echo_time_us.toLocaleString()} µs` : 'TIMEOUT'} • Formula: Echo µs / 58
              </p>
            </div>
            <button
              onClick={() => onNavigate('hardware')}
              className="rounded border border-[#263956] bg-[#101929] px-2.5 py-1 font-mono text-[10px] text-cyan-300 hover:border-cyan-500/40"
            >
              {snap.hardware_mode === 'ACTUAL' ? 'Serial Bridge' : 'Adjust Slider'}
            </button>
          </div>
          <DistanceGauge
            distanceCm={ctrl.distance_cm}
            state={ctrl.state === 'SENSOR_ERROR' ? 'SENSOR_ERROR' : ctrl.state}
            warningThreshold={ctrl.thresholds.warning_max_cm}
            dangerThreshold={ctrl.thresholds.danger_max_cm}
          />
        </div>
      </div>

      {/* Row 3: Stats strip + Recent Events */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <MiniStat label="Webcam" value={snap.camera.status} icon={Camera} tone={snap.camera.status === 'CONNECTED' ? 'text-emerald-400' : 'text-slate-400'} />
        <MiniStat label="Authorised Visits" value={String(snap.summary.authorised_count)} icon={UserCheck} tone="text-emerald-400" />
        <MiniStat label="Unrecognised" value={String(snap.summary.unrecognised_count)} icon={ShieldAlert} tone="text-amber-400" />
        <MiniStat label="Pending Review" value={String(snap.summary.pending_review_count)} icon={AlertOctagon} tone="text-amber-300" />
        <MiniStat label="Total Log Rows" value={String(snap.summary.total_events)} icon={FlaskConical} tone="text-cyan-400" />
      </div>

      <div className="soc-panel p-4">
        <div className="mb-2.5 flex items-center justify-between border-b border-[#1B283D] pb-2">
          <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
            Recent Events &amp; Visitor Activity
          </h3>
          <button onClick={() => onNavigate('logs')} className="text-[11px] text-cyan-400 hover:text-cyan-300">
            View All Logs →
          </button>
        </div>
        {snap.recent_logs.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500">
            No events logged yet. Adjust the virtual sensor, start your webcam, or run a scenario in Test Lab.
          </p>
        ) : (
          <div className="space-y-1.5">
            {snap.recent_logs.map((ev) => (
              <div
                key={ev.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#172235] bg-[#080E18] px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10px] text-slate-500">#{ev.id}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                      ev.security_state === 'DANGER'
                        ? 'bg-red-500/20 text-red-300'
                        : ev.security_state === 'WARNING'
                          ? 'bg-amber-500/20 text-amber-300'
                          : ev.security_state === 'SENSOR_ERROR'
                            ? 'bg-orange-500/20 text-orange-300'
                            : 'bg-emerald-500/15 text-emerald-300'
                    }`}
                  >
                    {ev.security_state}
                  </span>
                  <span className="font-medium text-slate-200">
                    {ev.category === 'HARDWARE_EVENT'
                      ? ev.event_type
                      : ev.category === 'AUTHORISED'
                        ? `AUTHORISED: ${ev.person_identity}`
                        : 'UNRECOGNISED — VERIFY IDENTITY'}
                  </span>
                </div>
                <div className="flex items-center gap-3 font-mono text-[10px] text-slate-400">
                  <span>{ev.distance_cm != null ? `${ev.distance_cm.toFixed(0)} cm` : 'ERR'}</span>
                  <span>{formatTime(ev.first_seen)}</span>
                  <span className="rounded border border-[#263956] px-1.5 text-[9px] text-slate-400">
                    {ev.data_source}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

const MiniStat: React.FC<{
  label: string;
  value: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: string;
}> = ({ label, value, icon: Icon, tone }) => (
  <div className="soc-card p-3.5">
    <div className="flex items-center justify-between">
      <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">{label}</span>
      <Icon className={`h-3.5 w-3.5 ${tone}`} />
    </div>
    <p className={`mt-1.5 font-mono text-lg font-bold tabular-nums ${tone}`}>{value}</p>
  </div>
);
