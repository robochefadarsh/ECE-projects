import React, { useEffect, useState } from 'react';
import {
  Camera,
  Cpu,
  Play,
  Plug,
  PlugZap,
  Radio,
  RotateCcw,
  Send,
  Shuffle,
  Square,
  Terminal,
  Unplug,
  Usb,
} from 'lucide-react';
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
  const isActual = snap.hardware_mode === 'ACTUAL';
  const ctrl = snap.virtual_8051;
  const sensor = snap.sensor;
  const phys = snap.physical_hardware;

  const [sliderVal, setSliderVal] = useState(sensor.manual_distance_cm);
  const [comPort, setComPort] = useState(phys.serial.port || snap.settings.serial_port || '');
  const [baud, setBaud] = useState(phys.serial.baud_rate || snap.settings.serial_baud_rate || 9600);
  const [testFrame, setTestFrame] = useState(
    '{"device":"MC8051","distance_cm":78,"state":"WARNING","alarm":0,"event_count":1,"sensor_valid":true}'
  );
  const [espUrl, setEspUrl] = useState(phys.esp32.base_url || snap.settings.esp32_base_url || '');
  const [espModel, setEspModel] = useState(phys.esp32.camera_module || 'RHYX V21-45');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setSliderVal(sensor.manual_distance_cm);
  }, [sensor.manual_distance_cm]);

  useEffect(() => {
    if (!comPort && phys.ports.length > 0) setComPort(phys.ports[0].device);
  }, [phys.ports, comPort]);

  const switchMode = async (mode: 'SIMULATED' | 'ACTUAL') => {
    setBusy(true);
    try {
      const next = await vapi.setHardwareMode(mode);
      onState(next);
      onNotify(
        mode === 'ACTUAL' ? 'ACTUAL HARDWARE MODE' : 'SIMULATED HARDWARE MODE',
        mode === 'ACTUAL'
          ? 'Virtual controls paused; listening for physical MC8051 UART.'
          : 'Virtual 8051 bench active.',
        mode === 'ACTUAL' ? 'warning' : 'info'
      );
    } finally {
      setBusy(false);
    }
  };

  // -------------------- ACTUAL HARDWARE BRIDGE VIEW --------------------
  if (isActual) {
    const ser = phys.serial;
    const esp = phys.esp32;

    const handleConnect = async () => {
      if (!comPort.trim()) {
        onNotify('Select COM Port', 'Enter your USB-to-Serial port (e.g. COM3).', 'warning');
        return;
      }
      setBusy(true);
      try {
        const res = await vapi.connectSerial(comPort.trim(), baud);
        onState(res.state);
        if (res.serial.status === 'CONNECTED') {
          onNotify('Serial Connected', `Listening on ${res.serial.port} @ ${baud} baud.`, 'safe');
        } else {
          onNotify('Serial Failed', res.serial.last_error || 'Could not open COM port.', 'danger');
        }
      } finally {
        setBusy(false);
      }
    };

    const handleDisconnect = async () => {
      setBusy(true);
      try {
        const res = await vapi.disconnectSerial();
        onState(res.state);
        onNotify('Serial Disconnected', 'COM port closed.', 'info');
      } finally {
        setBusy(false);
      }
    };

    const handleInject = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!testFrame.trim()) return;
      setBusy(true);
      try {
        const res = await vapi.injectSerialFrame(testFrame.trim());
        onState(res.state);
        if (res.accepted) {
          onNotify('UART Frame Accepted', 'Parsed as SIMULATED_SERIAL bench test.', 'safe');
        } else {
          onNotify('UART Frame Rejected', res.error || 'Malformed packet.', 'warning');
        }
      } finally {
        setBusy(false);
      }
    };

    const handleSaveEsp = async (e: React.FormEvent) => {
      e.preventDefault();
      setBusy(true);
      try {
        const next = await vapi.configEsp32(espUrl.trim(), espModel.trim());
        onState(next);
        onNotify('ESP32-CAM Config Saved', espUrl.trim() || 'Cleared camera URL.', 'info');
      } finally {
        setBusy(false);
      }
    };

    const handleProbeEsp = async () => {
      setBusy(true);
      try {
        const res = await vapi.probeEsp32();
        onState(res.state);
        onNotify(
          res.esp32.status === 'CONNECTED' ? 'ESP32-CAM Reachable' : 'ESP32-CAM Unreachable',
          res.esp32.last_error || res.esp32.stream_url,
          res.esp32.status === 'CONNECTED' ? 'safe' : 'warning'
        );
      } finally {
        setBusy(false);
      }
    };

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-mono text-sm font-bold uppercase tracking-wider text-slate-100">
              Actual Hardware Bridge — Physical W78E052D (MC8051)
            </h2>
            <p className="text-[11px] text-slate-400">
              Reads authoritative security state directly from your trainer kit over USB-to-Serial. Never fabricates readings when disconnected.
            </p>
          </div>
          <button
            onClick={() => switchMode('SIMULATED')}
            disabled={busy}
            className="rounded border border-cyan-500/45 bg-cyan-500/15 px-3 py-1.5 font-mono text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/25"
          >
            Switch to Simulated Mode
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          {/* Serial Bridge Card */}
          <div className="xl:col-span-6 soc-panel p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-[#1B283D] pb-2.5">
              <div className="flex items-center gap-2">
                <Usb className="h-4 w-4 text-emerald-400" />
                <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-slate-100">
                  USB-to-Serial Connection (PySerial)
                </h3>
              </div>
              <span
                className={`rounded border px-2 py-0.5 font-mono text-[10px] font-bold ${
                  ser.status === 'CONNECTED'
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : ser.status === 'ERROR'
                      ? 'border-red-500/40 bg-red-500/15 text-red-300'
                      : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                }`}
              >
                {ser.status}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] text-slate-300">COM / Serial Port</label>
                <input
                  list="hw-com-ports"
                  value={comPort}
                  onChange={(e) => setComPort(e.target.value)}
                  placeholder="e.g. COM3 or /dev/ttyUSB0"
                  className="w-full rounded border border-[#263956] bg-[#06090F] px-3 py-1.5 font-mono text-xs text-slate-100"
                />
                <datalist id="hw-com-ports">
                  {phys.ports.map((p) => (
                    <option key={p.device} value={p.device}>{p.description}</option>
                  ))}
                </datalist>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-slate-300">Baud Rate</label>
                <select
                  value={baud}
                  onChange={(e) => setBaud(Number(e.target.value))}
                  className="w-full rounded border border-[#263956] bg-[#06090F] px-2.5 py-1.5 font-mono text-xs text-slate-100"
                >
                  {[4800, 9600, 19200, 38400, 57600, 115200].map((b) => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </select>
              </div>
            </div>

            <p className="text-[10px] text-slate-500">
              {phys.ports.length > 0
                ? `Detected ports: ${phys.ports.map((p) => p.device).join(', ')}`
                : 'No USB-to-Serial ports detected right now. Plug in the W78E052D board.'}
            </p>

            <div className="flex gap-2">
              <button
                onClick={handleConnect}
                disabled={busy}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded border border-emerald-500/45 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
              >
                <Plug className="h-3.5 w-3.5" /> Connect Serial
              </button>
              <button
                onClick={handleDisconnect}
                disabled={busy}
                className="inline-flex items-center justify-center gap-1.5 rounded border border-[#263956] bg-[#101929] px-3 py-2 text-xs text-slate-300"
              >
                <Unplug className="h-3.5 w-3.5" /> Disconnect
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
              <div className="rounded bg-[#080E18] p-2">
                <span className="block text-[9px] text-slate-500 uppercase">Frames Accepted</span>
                <span className="font-bold text-emerald-400">{ser.frames_received}</span>
              </div>
              <div className="rounded bg-[#080E18] p-2">
                <span className="block text-[9px] text-slate-500 uppercase">Frames Rejected</span>
                <span className="font-bold text-orange-400">{ser.frames_rejected}</span>
              </div>
            </div>

            {ser.last_error && (
              <div className="rounded border border-amber-500/35 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
                {ser.last_error}
              </div>
            )}
          </div>

          {/* LCD & Buzzer Mirror of Physical Board */}
          <div className="xl:col-span-6 space-y-4">
            <LcdDisplay lcd={snap.lcd} />
            <BuzzerWidget
              buzzer={snap.buzzer}
              onToggleMute={() => onNotify('Physical Buzzer', 'Mute must be done on the physical trainer board.', 'info')}
              onTestBuzzer={() => onNotify('Disabled in Actual Mode', 'Physical buzzer is driven solely by W78E052D.', 'warning')}
            />
          </div>
        </div>

        {/* Bench UART Frame Injector + ESP32-CAM Config */}
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <div className="xl:col-span-7 soc-panel p-4 space-y-3">
            <div className="flex items-center gap-2 border-b border-[#1B283D] pb-2">
              <Terminal className="h-4 w-4 text-cyan-400" />
              <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-slate-100">
                UART Parser Bench Tester &amp; Raw Frame Log
              </h3>
            </div>
            <p className="text-[11px] text-slate-400">
              Supports JSON, KV (<code>DIST:85,STATE:WARNING,ALARM:0,EVT:4,VALID:1</code>), or CSV (<code>CX,30,D,1,5,1</code>). Injected frames are tagged <code>SIMULATED_SERIAL</code>.
            </p>
            <form onSubmit={handleInject} className="flex gap-2">
              <input
                value={testFrame}
                onChange={(e) => setTestFrame(e.target.value)}
                className="flex-1 rounded border border-[#263956] bg-[#06090F] px-3 py-1.5 font-mono text-[11px] text-cyan-200"
              />
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded border border-cyan-500/45 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200"
              >
                <Send className="h-3.5 w-3.5" /> Test Parse
              </button>
            </form>
            <div className="max-h-36 overflow-y-auto rounded border border-[#1B283D] bg-[#05080D] p-2.5 font-mono text-[10px]">
              {ser.recent_logs.length === 0 ? (
                <p className="text-slate-600">// Waiting for UART frames...</p>
              ) : (
                ser.recent_logs.map((l, i) => (
                  <div key={i} className="flex gap-2 py-0.5">
                    <span className="text-slate-600">{l.timestamp}</span>
                    <span className={l.level === 'REJECTED' || l.level === 'ERROR' ? 'text-orange-400' : 'text-cyan-400'}>
                      [{l.level}]
                    </span>
                    <span className="break-all text-slate-300">{l.message}</span>
                  </div>
                ))
              )}
            </div>
          </div>

          <form onSubmit={handleSaveEsp} className="xl:col-span-5 soc-panel p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-[#1B283D] pb-2">
              <div className="flex items-center gap-2">
                <Camera className="h-4 w-4 text-cyan-400" />
                <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-slate-100">
                  Optional ESP32-CAM Config
                </h3>
              </div>
              <span className="font-mono text-[10px] text-slate-400">{esp.status}</span>
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-slate-300">ESP32-CAM IP / Base URL</label>
              <input
                value={espUrl}
                onChange={(e) => setEspUrl(e.target.value)}
                placeholder="http://<esp32-ip>"
                className="w-full rounded border border-[#263956] bg-[#06090F] px-3 py-1.5 font-mono text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-slate-300">Sensor Module Label</label>
              <input
                value={espModel}
                onChange={(e) => setEspModel(e.target.value)}
                className="w-full rounded border border-[#263956] bg-[#06090F] px-3 py-1.5 font-mono text-xs text-slate-100"
              />
            </div>
            <div className="flex gap-2">
              <button type="submit" className="flex-1 rounded border border-cyan-500/45 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200">
                Save URL
              </button>
              <button type="button" onClick={handleProbeEsp} className="inline-flex items-center gap-1 rounded border border-[#263956] bg-[#101929] px-3 py-1.5 text-xs text-slate-200">
                <PlugZap className="h-3.5 w-3.5 text-amber-400" /> Probe
              </button>
            </div>
            {esp.last_error && <p className="text-[10px] text-amber-300">{esp.last_error}</p>}
          </form>
        </div>
      </div>
    );
  }

  // -------------------- SIMULATED HARDWARE BENCH VIEW --------------------
  const sendDistance = async (val: number) => {
    setSliderVal(val);
    const next = await vapi.setDistance(val);
    onState(next);
  };

  const applyPreset = async (preset: SensorPreset) => {
    const next = await vapi.applyPreset(preset);
    setSliderVal(next.sensor.manual_distance_cm);
    onState(next);
    onNotify(
      `Sensor Preset: ${preset}`,
      `Virtual 8051 state -> ${next.virtual_8051.state}`,
      preset === 'DANGER' ? 'danger' : preset === 'WARNING' || preset === 'DISCONNECTED' ? 'warning' : 'safe'
    );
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
        <div className="flex gap-2">
          <button
            onClick={() => switchMode('ACTUAL')}
            disabled={busy}
            className="rounded border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 font-mono text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20"
          >
            Switch to Actual HW
          </button>
          <button
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 rounded border border-[#263956] bg-[#101929] px-3 py-1.5 text-xs text-slate-200 hover:border-cyan-500/40"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset Simulation
          </button>
        </div>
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
