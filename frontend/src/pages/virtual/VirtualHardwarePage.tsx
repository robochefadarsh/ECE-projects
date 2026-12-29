import React, { useState } from 'react';
import { Cpu, Play, Radio, RotateCcw, Shuffle, Square } from 'lucide-react';
import { BuzzerWidget } from '../../components/BuzzerWidget';
import { LcdDisplay } from '../../components/LcdDisplay';
import { vapi } from '../../services/virtualApi';
import type { SensorPreset, VirtualSnapshot } from '../../types/virtual';

interface VirtualHardwarePageProps {
  snap: VirtualSnapshot;
  onState: (s: VirtualSnapshot) => void;
  onNotify: (title: string, detail?: string, tone?: 'info' | 'safe' | 'warning' | 'danger') => void;
}

export const VirtualHardwarePage: React.FC<VirtualHardwarePageProps> = ({
  snap,
  onState,
  onNotify,
}) => {
  const ctrl = snap.virtual_8051;
  const sensor = snap.sensor;
  const [sliderVal, setSliderVal] = useState(sensor.manual_distance_cm);

  const sendDistance = async (val: number) => {
    setSliderVal(val);
    const next = await vapi.setDistance(val);
    onState(next);
  };

  const applyPreset = async (preset: SensorPreset) => {
    const next = await vapi.applyPreset(preset);
    setSliderVal(next.sensor.manual_distance_cm);
    onState(next);
    onNotify(`Sensor Preset: ${preset}`, `Virtual 8051 state -> ${next.virtual_8051.state}`, preset === 'DANGER' ? 'danger' : preset === 'WARNING' || preset === 'DISCONNECTED' ? 'warning' : 'safe');
  };

  const toggleAuto = async () => {
    const next = await vapi.setAutoSensor(!sensor.auto_mode, sensor.interval_ms);
    onState(next);
  };

  const handleReset = async () => {
    const next = await vapi.resetSimulation();
    setSliderVal(next.sensor.manual_distance_cm);
    onState(next);
    onNotify('Simulation Reset', 'Virtual 8051, HC-SR04, LCD, and buzzer reset.', 'info');
  };

  const bits = ctrl.ports.bits;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-mono text-sm font-bold uppercase tracking-wider text-slate-100">
            Virtual Hardware Bench — Nuvoton W78E052D
          </h2>
          <p className="text-[11px] text-slate-400">
            Interactive software emulation of the 8051 microcontroller, HC-SR04 ultrasonic sensor, 16×2 LCD, and 5V active buzzer.
          </p>
        </div>
        <button
          onClick={handleReset}
          className="inline-flex items-center gap-1.5 rounded border border-[#263956] bg-[#101929] px-3 py-1.5 text-xs text-slate-200 hover:border-cyan-500/40"
        >
          <RotateCcw className="h-3.5 w-3.5" /> Reset Simulation
        </button>
      </div>

      {/* Virtual HC-SR04 Controls */}
      <div className="soc-panel p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1B283D] pb-3">
          <div className="flex items-center gap-2">
            <Radio className="h-4 w-4 text-cyan-400" />
            <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-slate-100">
              Virtual HC-SR04 Ultrasonic Sensor
            </h3>
          </div>
          <div className="flex items-center gap-3 font-mono text-xs">
            <span className={sensor.reading.sensor_valid ? 'text-emerald-400 font-bold' : 'text-orange-400 font-bold'}>
              {sensor.reading.distance_cm != null ? `${sensor.reading.distance_cm.toFixed(1)} cm` : sensor.reading.status}
            </span>
            <span className="text-slate-400">
              Echo: {sensor.reading.echo_time_us != null ? `${sensor.reading.echo_time_us.toLocaleString()} µs` : 'TIMEOUT'}
            </span>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-300">Manual Distance Slider (2–400 cm)</span>
            <span className="font-mono text-[11px] text-cyan-300">
              Distance (cm) = {sensor.reading.echo_time_us ?? '—'} µs / 58
            </span>
          </div>
          <input
            type="range"
            min={2}
            max={400}
            step={1}
            value={sliderVal}
            onChange={(e) => sendDistance(Number(e.target.value))}
            className="w-full accent-cyan-400 cursor-pointer"
          />
          <div className="flex justify-between font-mono text-[10px] text-slate-500">
            <span>2 cm (Danger ≤{ctrl.thresholds.danger_max_cm})</span>
            <span>{ctrl.thresholds.warning_max_cm} cm (Warning)</span>
            <span>200 cm (Safe)</span>
            <span>400 cm</span>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <PresetBtn label="SAFE DISTANCE (180cm)" color="emerald" onClick={() => applyPreset('SAFE')} />
          <PresetBtn label="WARNING DISTANCE (75cm)" color="amber" onClick={() => applyPreset('WARNING')} />
          <PresetBtn label="DANGER DISTANCE (30cm)" color="red" onClick={() => applyPreset('DANGER')} />
          <PresetBtn label="SENSOR DISCONNECTED" color="orange" onClick={() => applyPreset('DISCONNECTED')} />
          <button
            onClick={() => applyPreset('RANDOM')}
            className="inline-flex items-center gap-1.5 rounded border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 font-mono text-[11px] font-semibold text-cyan-300 hover:bg-cyan-500/20"
          >
            <Shuffle className="h-3.5 w-3.5" /> RANDOM
          </button>
          <button
            onClick={toggleAuto}
            className={`inline-flex items-center gap-1.5 rounded border px-3 py-1.5 font-mono text-[11px] font-semibold ${
              sensor.auto_mode
                ? 'border-amber-500/50 bg-amber-500/20 text-amber-200'
                : 'border-[#263956] bg-[#101929] text-slate-200'
            }`}
          >
            {sensor.auto_mode ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {sensor.auto_mode ? 'Stop Auto Sweep' : 'Start Auto Sweep'}
          </button>
        </div>
      </div>

      {/* Virtual 8051 Chip + LCD + Buzzer */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="xl:col-span-6 soc-panel p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[#1B283D] pb-2.5">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-cyan-400" />
              <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-slate-100">
                Virtual W78E052D Port States
              </h3>
            </div>
            <span className="font-mono text-[10px] text-emerald-400">
              {ctrl.cpu_status} • #{ctrl.cycle_count}
            </span>
          </div>

          <div className="grid grid-cols-4 gap-2 text-center font-mono">
            {(['P0', 'P1', 'P2', 'P3'] as const).map((p) => (
              <div key={p} className="rounded border border-[#263956] bg-[#080E18] p-2.5">
                <span className="block text-[10px] text-slate-500">{p}</span>
                <span className="text-sm font-bold text-cyan-300">{ctrl.ports[p]}</span>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Led label="SAFE LED" on={bits.safe_led} color="emerald" />
            <Led label="WARN LED" on={bits.warning_led} color="amber" />
            <Led label="DANGER LED" on={bits.danger_led} color="red" />
            <Led label="FAULT LED" on={bits.sensor_error_led} color="orange" />
            <Led label="TRIG PULSE" on={bits.ultrasonic_trig} color="cyan" />
            <Led label="ECHO VALID" on={bits.ultrasonic_echo} color="emerald" />
            <Led label="BUZZER OUT" on={bits.buzzer_out} color="red" />
            <Led label="UNK FLAG" on={bits.unknown_face_flag} color="amber" />
          </div>

          <p className="text-[10px] text-slate-500">{ctrl.pin_note}</p>
        </div>

        <div className="xl:col-span-6 space-y-4">
          <LcdDisplay lcd={snap.lcd} />
          <BuzzerWidget
            buzzer={snap.buzzer}
            onToggleMute={(m) => vapi.setMuted(m).then(onState)}
            onTestBuzzer={() => vapi.testBuzzer().then(onState)}
          />
        </div>
      </div>
    </div>
  );
};

const PresetBtn: React.FC<{ label: string; color: 'emerald' | 'amber' | 'red' | 'orange'; onClick: () => void }> = ({
  label,
  color,
  onClick,
}) => {
  const cls = {
    emerald: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20',
    amber: 'border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20',
    red: 'border-red-500/45 bg-red-500/15 text-red-300 hover:bg-red-500/25',
    orange: 'border-orange-500/40 bg-orange-500/10 text-orange-300 hover:bg-orange-500/20',
  }[color];
  return (
    <button onClick={onClick} className={`rounded border px-3 py-1.5 font-mono text-[11px] font-semibold transition ${cls}`}>
      {label}
    </button>
  );
};

const Led: React.FC<{ label: string; on: boolean; color: string }> = ({ label, on, color }) => {
  const dot = on
    ? {
        emerald: 'bg-emerald-400 shadow-[0_0_8px_#10B981]',
        amber: 'bg-amber-400 shadow-[0_0_8px_#F59E0B]',
        red: 'bg-red-500 shadow-[0_0_8px_#EF4444]',
        orange: 'bg-orange-400 shadow-[0_0_8px_#F97316]',
        cyan: 'bg-cyan-400 shadow-[0_0_8px_#06B6D4]',
      }[color] || 'bg-emerald-400'
    : 'bg-slate-700';
  return (
    <div className="flex items-center gap-2 rounded border border-[#1B283D] bg-[#080E18] px-2.5 py-2 font-mono text-[10px]">
      <span className={`h-2.5 w-2.5 rounded-full ${dot}`} />
      <span className={on ? 'text-slate-100' : 'text-slate-500'}>{label}</span>
    </div>
  );
};
