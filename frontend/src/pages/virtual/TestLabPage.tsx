import React, { useState } from 'react';
import { CheckCircle2, FlaskConical, Play, RotateCcw, XCircle } from 'lucide-react';
import { BuzzerWidget } from '../../components/BuzzerWidget';
import { LcdDisplay } from '../../components/LcdDisplay';
import { vapi } from '../../services/virtualApi';
import type { TestLabResult, VirtualPageId, VirtualSnapshot } from '../../types/virtual';

interface TestLabPageProps {
  snap: VirtualSnapshot;
  onState: (s: VirtualSnapshot) => void;
  onNavigate: (p: VirtualPageId) => void;
  onNotify: (title: string, detail?: string, tone?: 'info' | 'safe' | 'warning' | 'danger') => void;
}

const SCENARIOS = [
  { id: 1, title: 'TEST 1 — SAFE ENVIRONMENT', desc: 'Distance: 200 cm + Authorised person profile. Expected: SAFE, buzzer OFF.' },
  { id: 2, title: 'TEST 2 — PROXIMITY WARNING', desc: 'Distance: 75 cm (warning zone). Expected: WARNING, LCD shows DIST: 075 CM.' },
  { id: 3, title: 'TEST 3 — PROXIMITY DANGER', desc: 'Distance: 30 cm (danger zone). Expected: DANGER, virtual buzzer activates.' },
  { id: 4, title: 'TEST 4 — AUTHORISED PERSON', desc: 'Verifies active registry readiness for real webcam recognition match.' },
  { id: 5, title: 'TEST 5 — UNKNOWN PERSON', desc: 'Clear distance + unknown identity signal. Expected: WARNING (VERIFY IDENTITY).' },
  { id: 6, title: 'TEST 6 — SENSOR FAILURE', desc: 'Disconnects virtual HC-SR04. Expected: SENSOR_ERROR (never 0 cm!).' },
  { id: 7, title: 'TEST 7 — MULTIPLE PEOPLE', desc: 'Combined authorised + unknown face signal. Expected: verification escalation.' },
  { id: 8, title: 'TEST 8 — COMPLETE SCENARIO', desc: 'Unknown face + 35 cm proximity danger. Expected: DANGER + virtual buzzer ON.' },
];

export const TestLabPage: React.FC<TestLabPageProps> = ({
  snap,
  onState,
  onNavigate,
  onNotify,
}) => {
  const [results, setResults] = useState<Record<number, TestLabResult>>({});
  const [busyId, setBusyId] = useState<number | null>(null);

  const run = async (id: number) => {
    setBusyId(id);
    try {
      const res = await vapi.runTest(id);
      setResults((prev) => ({ ...prev, [id]: res.result }));
      onState(res.state);
      onNotify(
        `${res.result.name}: ${res.result.passed ? 'PASS' : 'CHECK'}`,
        res.result.actual,
        res.result.passed ? 'safe' : 'warning'
      );
    } finally {
      setBusyId(null);
    }
  };

  const reset = async () => {
    const next = await vapi.resetSimulation();
    setResults({});
    onState(next);
    onNotify('Simulation Reset', 'All virtual hardware returned to SAFE standby.', 'info');
  };

  const isActual = snap.hardware_mode === 'ACTUAL';

  return (
    <div className="space-y-4">
      {isActual && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/45 bg-amber-500/10 p-3.5 text-xs text-amber-200">
          <span>
            <strong>Test Lab is paused in ACTUAL HARDWARE MODE</strong> so simulated scenarios cannot mix with physical MC8051 signals.
          </span>
          <button
            onClick={async () => {
              const next = await vapi.setHardwareMode('SIMULATED');
              onState(next);
              onNotify('Switched to SIMULATED Mode', 'Test Lab scenarios enabled.', 'info');
            }}
            className="rounded border border-cyan-500/50 bg-[#0B121E] px-3 py-1 font-mono text-[10px] font-semibold text-cyan-200 hover:bg-[#141E30]"
          >
            Switch to Simulated
          </button>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-mono text-sm font-bold uppercase tracking-wider text-slate-100">
            Test Lab — 8 Predefined End-to-End Scenarios
          </h2>
          <p className="text-[11px] text-slate-400">
            Run repeatable tests tagged <code>TEST_DATA</code> without physical hardware. Virtual 8051 computes every result live.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => onNavigate('surveillance')}
            className="rounded border border-[#263956] bg-[#101929] px-3 py-1.5 text-xs text-cyan-300"
          >
            Open Live Webcam →
          </button>
          <button
            onClick={reset}
            className="inline-flex items-center gap-1.5 rounded border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/20"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset Simulation
          </button>
        </div>
      </div>

      {/* Live Output Preview */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <LcdDisplay lcd={snap.lcd} />
        <BuzzerWidget
          buzzer={snap.buzzer}
          onToggleMute={(m) => vapi.setMuted(m).then(onState)}
          onTestBuzzer={() => vapi.testBuzzer().then(onState)}
        />
      </div>

      {/* Scenario Cards */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {SCENARIOS.map((sc) => {
          const r = results[sc.id];
          return (
            <div key={sc.id} className="soc-panel p-4 flex flex-col justify-between gap-3">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FlaskConical className="h-4 w-4 shrink-0 text-cyan-400" />
                    <h3 className="font-mono text-xs font-bold text-slate-100">{sc.title}</h3>
                  </div>
                  {r && (
                    <span
                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                        r.passed
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                          : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {r.passed ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
                      {r.passed ? 'PASS' : 'CHECK'}
                    </span>
                  )}
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">{sc.desc}</p>
                {r && (
                  <div className="mt-2 rounded border border-[#1B283D] bg-[#06090F] p-2 font-mono text-[10px] text-slate-300">
                    <div>Expected: <span className="text-slate-100">{r.expected}</span></div>
                    <div>Actual: <span className="text-cyan-300">{r.actual}</span></div>
                    {r.action_required && <div className="mt-1 text-amber-300">{r.action_required}</div>}
                  </div>
                )}
              </div>
              <button
                onClick={() => run(sc.id)}
                disabled={busyId === sc.id}
                className="inline-flex items-center justify-center gap-1.5 rounded border border-cyan-500/45 bg-cyan-500/15 px-3 py-1.5 font-mono text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                {busyId === sc.id ? 'Running...' : 'Run Scenario'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
