import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Cpu,
  FlaskConical,
  Plug,
  RefreshCw,
  Send,
  Terminal,
  Unplug,
  Usb,
} from 'lucide-react';
import { ComponentBadge } from '../components/StatusBadge';
import { api } from '../services/api';
import type { DiagnosticsSnapshot, SerialPortInfo } from '../types';
import { formatDateTime } from '../utils/format';

interface DiagnosticsPageProps {
  timeFormat: '12h' | '24h';
  refreshTrigger: number;
  onRefreshParent: () => void;
  onNotify: (title: string, detail?: string, tone?: 'info' | 'safe' | 'warning' | 'danger') => void;
}

export const DiagnosticsPage: React.FC<DiagnosticsPageProps> = ({
  timeFormat,
  refreshTrigger,
  onRefreshParent,
  onNotify,
}) => {
  const [diag, setDiag] = useState<DiagnosticsSnapshot | null>(null);
  const [ports, setPorts] = useState<SerialPortInfo[]>([]);
  const [selectedPort, setSelectedPort] = useState('');
  const [baudRate, setBaudRate] = useState(9600);
  const [customFrame, setCustomFrame] = useState(
    '{"device":"MC8051","distance_cm":78,"state":"WARNING","alarm":0,"event_count":1,"sensor_valid":true}'
  );
  const [simFormat, setSimFormat] = useState<'json' | 'kv' | 'csv'>('json');
  const [busy, setBusy] = useState(false);

  const loadDiagnostics = useCallback(async () => {
    try {
      const [d, p] = await Promise.all([api.getDiagnostics(), api.getSerialPorts()]);
      setDiag(d);
      setPorts(p.ports);
      if (!selectedPort && p.status.port) {
        setSelectedPort(p.status.port);
      } else if (!selectedPort && p.ports.length > 0) {
        setSelectedPort(p.ports[0].device);
      }
    } catch (err) {
      onNotify('Diagnostics Error', (err as Error).message, 'danger');
    }
  }, [selectedPort, onNotify]);

  useEffect(() => {
    loadDiagnostics();
  }, [loadDiagnostics, refreshTrigger]);

  const handleConnectSerial = async () => {
    if (!selectedPort.trim()) {
      onNotify('Select a COM Port', 'Enter or choose a USB-to-serial port (e.g. COM3).', 'warning');
      return;
    }
    setBusy(true);
    try {
      const res = await api.connectSerial(selectedPort.trim(), baudRate);
      if (res.status === 'CONNECTED') {
        onNotify('Serial Bridge Connected', `Listening on ${res.port} @ ${res.baud_rate} baud.`, 'safe');
      } else {
        onNotify('Serial Connection Failed', res.last_error || 'Could not open port.', 'danger');
      }
      await loadDiagnostics();
      onRefreshParent();
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnectSerial = async () => {
    setBusy(true);
    try {
      await api.disconnectSerial();
      onNotify('Serial Bridge Disconnected', 'Closed UART port.', 'info');
      await loadDiagnostics();
      onRefreshParent();
    } finally {
      setBusy(false);
    }
  };

  const handlePreset = async (
    scenario: 'SAFE' | 'WARNING' | 'DANGER' | 'SENSOR_ERROR' | 'MALFORMED'
  ) => {
    setBusy(true);
    try {
      const res = await api.simulatePreset({ scenario, format: simFormat });
      if (res.accepted) {
        onNotify(
          `Simulated UART Accepted (${scenario})`,
          res.raw_frame,
          scenario === 'DANGER' ? 'danger' : scenario === 'WARNING' ? 'warning' : 'safe'
        );
      } else {
        onNotify('Parser Rejected Frame (Expected)', res.error || res.raw_frame, 'warning');
      }
      await loadDiagnostics();
      onRefreshParent();
    } finally {
      setBusy(false);
    }
  };

  const handleSendCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customFrame.trim()) return;
    setBusy(true);
    try {
      const res = await api.simulateFrame(customFrame.trim());
      if (res.accepted) {
        onNotify('Custom UART Frame Parsed', `State: ${res.packet?.state}`, 'safe');
      } else {
        onNotify('Frame Rejected by Validator', res.error || 'Malformed packet.', 'warning');
      }
      await loadDiagnostics();
      onRefreshParent();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-mono text-sm font-bold uppercase tracking-wider text-slate-100">
            Hardware Diagnostics &amp; Serial Bridge
          </h2>
          <p className="mt-0.5 text-[11px] text-slate-400">
            Live verification status for MC8051 (W78E052D) and independent ESP32-CAM subsystem.
          </p>
        </div>
        <button
          type="button"
          onClick={loadDiagnostics}
          className="inline-flex items-center gap-1.5 rounded border border-[#263956] bg-[#101929] px-3 py-1.5 text-xs text-slate-200 transition hover:border-cyan-500/40"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh Status
        </button>
      </div>

      {/* Component Status Cards */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {/* MC8051 Diagnostics */}
        <div className="soc-panel p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-[#1B283D] pb-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded border border-cyan-500/35 bg-cyan-500/10">
                <Cpu className="h-5 w-5 text-cyan-400" />
              </div>
              <div>
                <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-slate-100">
                  MC8051 Main Controller
                </h3>
                <p className="text-[11px] text-slate-400">
                  {diag?.mc8051.controller_id || 'Nuvoton W78E052D'}
                </p>
              </div>
            </div>
            <ComponentBadge status={diag?.mc8051.connection_status || 'UNKNOWN'} />
          </div>

          <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
            <DiagRow label="Development Board" value={diag?.mc8051.board || '8051 I2C PRO-2'} />
            <DiagRow label="Firmware Version" value={diag?.mc8051.firmware_version || 'Not reported'} mono />
            <DiagRow label="Serial Status" value={diag?.mc8051.serial_status || 'UNKNOWN'} mono />
            <DiagRow label="HC-SR04 Sensor" value={diag?.mc8051.sensor_status || 'UNKNOWN'} mono />
            <DiagRow label="16×2 LCD Status" value={diag?.mc8051.lcd_status || 'UNKNOWN'} mono />
            <DiagRow label="5V Active Buzzer" value={diag?.mc8051.buzzer_status || 'UNKNOWN'} mono />
            <DiagRow
              label="Last Received Data"
              value={formatDateTime(diag?.mc8051.last_received_data, timeFormat)}
              mono
            />
            <DiagRow label="Data Source" value={diag?.mc8051.data_source || 'None'} mono />
          </div>

          <div className="rounded border border-[#1B283D] bg-[#080E18] p-3 text-[11px] text-slate-300">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Diagnostic Explanation
            </span>
            <p className="mt-1 leading-relaxed">{diag?.mc8051.explanation}</p>
          </div>
        </div>

        {/* ESP32-CAM Diagnostics */}
        <div className="soc-panel p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-[#1B283D] pb-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded border border-cyan-500/35 bg-cyan-500/10">
                <Camera className="h-5 w-5 text-cyan-400" />
              </div>
              <div>
                <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-slate-100">
                  ESP32-CAM Subsystem
                </h3>
                <p className="text-[11px] text-slate-400">
                  {diag?.esp32_cam.module || 'AI-Thinker ESP32-CAM (RHYX V21-45)'}
                </p>
              </div>
            </div>
            <ComponentBadge status={diag?.esp32_cam.availability || 'UNKNOWN'} />
          </div>

          <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
            <DiagRow label="Role" value="Camera & Stream Only" />
            <DiagRow label="Wi-Fi Status" value={diag?.esp32_cam.wifi_status || 'UNKNOWN'} mono />
            <DiagRow label="Stream Status" value={diag?.esp32_cam.stream_status || 'UNKNOWN'} mono />
            <DiagRow label="Configured IP" value={diag?.esp32_cam.configured_ip || 'Not configured'} mono />
            <DiagRow
              label="Last Connected"
              value={formatDateTime(diag?.esp32_cam.last_successful_connection, timeFormat)}
              mono
            />
            <DiagRow
              label="Stream Endpoint"
              value={diag?.esp32_cam.stream_url || 'Not configured'}
              mono
            />
          </div>

          <div className="rounded border border-[#1B283D] bg-[#080E18] p-3 text-[11px] text-slate-300">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Diagnostic Explanation
            </span>
            <p className="mt-1 leading-relaxed">{diag?.esp32_cam.explanation}</p>
          </div>
        </div>
      </div>

      {/* Serial Bridge + Simulated UART Test Harness */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Serial Bridge Controls */}
        <div className="xl:col-span-5 soc-panel p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-[#1B283D] pb-2.5">
            <div className="flex items-center gap-2">
              <Usb className="h-4 w-4 text-cyan-400" />
              <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
                PySerial Bridge Control
              </h3>
            </div>
            <ComponentBadge status={diag?.serial_bridge.status || 'DISCONNECTED'} />
          </div>

          <div className="space-y-2.5">
            <div>
              <label className="mb-1 block text-[11px] text-slate-300">COM / Serial Port</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  list="serial-port-options"
                  value={selectedPort}
                  onChange={(e) => setSelectedPort(e.target.value)}
                  placeholder="e.g. COM3 or /dev/ttyUSB0"
                  className="flex-1 rounded border border-[#263956] bg-[#06090F] px-3 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
                />
                <datalist id="serial-port-options">
                  {ports.map((p) => (
                    <option key={p.device} value={p.device}>
                      {p.description}
                    </option>
                  ))}
                </datalist>
              </div>
              <p className="mt-1 text-[10px] text-slate-500">
                {ports.length > 0
                  ? `Detected ${ports.length} port(s): ${ports.map((p) => p.device).join(', ')}`
                  : 'No physical USB-to-serial ports detected on this host.'}
              </p>
            </div>

            <div>
              <label className="mb-1 block text-[11px] text-slate-300">Baud Rate</label>
              <select
                value={baudRate}
                onChange={(e) => setBaudRate(Number(e.target.value))}
                className="w-full rounded border border-[#263956] bg-[#06090F] px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
              >
                {[4800, 9600, 19200, 38400, 57600, 115200].map((b) => (
                  <option key={b} value={b}>
                    {b} baud {b === 9600 ? '(W78E052D standard @ 11.0592 MHz)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={handleConnectSerial}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded border border-emerald-500/45 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/25 disabled:opacity-50"
              >
                <Plug className="h-3.5 w-3.5" />
                Connect Serial
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleDisconnectSerial}
                className="inline-flex items-center justify-center gap-1.5 rounded border border-[#263956] bg-[#101929] px-3 py-2 text-xs text-slate-300 transition hover:text-white disabled:opacity-50"
              >
                <Unplug className="h-3.5 w-3.5" />
                Disconnect
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-[#1B283D] pt-2.5 font-mono text-[11px]">
              <div className="rounded bg-[#080E18] px-2.5 py-2">
                <span className="block text-[9px] uppercase text-slate-500">Accepted</span>
                <span className="text-emerald-400 font-semibold tabular-nums">
                  {diag?.serial_bridge.frames_received ?? 0}
                </span>
              </div>
              <div className="rounded bg-[#080E18] px-2.5 py-2">
                <span className="block text-[9px] uppercase text-slate-500">Rejected</span>
                <span className="text-orange-400 font-semibold tabular-nums">
                  {diag?.serial_bridge.frames_rejected ?? 0}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Simulated Serial-Data Source */}
        <div className="xl:col-span-7 soc-panel p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1B283D] pb-2.5">
            <div className="flex items-center gap-2">
              <FlaskConical className="h-4 w-4 text-cyan-400" />
              <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
                Simulated Serial Test Harness
              </h3>
            </div>
            <div className="flex items-center gap-1 rounded border border-[#1B283D] bg-[#06090F] p-0.5 font-mono text-[10px]">
              {(['json', 'kv', 'csv'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setSimFormat(fmt)}
                  className={`rounded px-2 py-0.5 uppercase transition ${
                    simFormat === fmt
                      ? 'bg-cyan-500/20 text-cyan-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
          </div>

          <p className="text-[11px] text-slate-400">
            Inject raw UART strings directly through the real backend parser and SQLite event pipeline. Every injected frame is explicitly tagged <code className="text-cyan-300">SIMULATED_SERIAL</code>.
          </p>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => handlePreset('SAFE')}
              className="rounded border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 font-mono text-[11px] font-semibold text-emerald-300 transition hover:bg-emerald-500/20"
            >
              Inject SAFE
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handlePreset('WARNING')}
              className="rounded border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 font-mono text-[11px] font-semibold text-amber-300 transition hover:bg-amber-500/20"
            >
              Inject WARNING
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handlePreset('DANGER')}
              className="rounded border border-red-500/45 bg-red-500/15 px-3 py-1.5 font-mono text-[11px] font-semibold text-red-300 transition hover:bg-red-500/25"
            >
              Inject DANGER
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handlePreset('SENSOR_ERROR')}
              className="rounded border border-orange-500/40 bg-orange-500/10 px-3 py-1.5 font-mono text-[11px] font-semibold text-orange-300 transition hover:bg-orange-500/20"
            >
              Inject ECHO ERR
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handlePreset('MALFORMED')}
              className="rounded border border-slate-500/40 bg-slate-500/10 px-3 py-1.5 font-mono text-[11px] font-semibold text-slate-300 transition hover:bg-slate-500/20"
            >
              Test Corrupt Frame
            </button>
          </div>

          <form onSubmit={handleSendCustom} className="flex gap-2">
            <input
              type="text"
              value={customFrame}
              onChange={(e) => setCustomFrame(e.target.value)}
              className="flex-1 rounded border border-[#263956] bg-[#06090F] px-3 py-1.5 font-mono text-[11px] text-cyan-200 focus:border-cyan-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded border border-cyan-500/50 bg-cyan-600/20 px-3 py-1.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-600/30"
            >
              <Send className="h-3.5 w-3.5" />
              Send
            </button>
          </form>

          {/* Serial Monitor Log */}
          <div>
            <div className="mb-1 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-slate-500">
              <Terminal className="h-3 w-3" />
              UART Parser Log
            </div>
            <div className="max-h-[150px] overflow-y-auto rounded border border-[#1B283D] bg-[#05080D] p-2.5 font-mono text-[10px] leading-relaxed">
              {(diag?.serial_bridge.recent_logs || []).length === 0 ? (
                <p className="text-slate-600">// No serial frames logged yet.</p>
              ) : (
                diag?.serial_bridge.recent_logs.map((entry, idx) => (
                  <div key={idx} className="flex gap-2 border-b border-[#111A29] py-0.5 last:border-0">
                    <span className="shrink-0 text-slate-600">{entry.timestamp}</span>
                    <span
                      className={`shrink-0 font-semibold ${
                        entry.level === 'REJECTED' || entry.level === 'ERROR'
                          ? 'text-orange-400'
                          : entry.level === 'RX'
                            ? 'text-cyan-400'
                            : 'text-slate-400'
                      }`}
                    >
                      [{entry.level}]
                    </span>
                    <span className="break-all text-slate-300">{entry.message}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Unverified Hardware Checklist */}
      <div className="soc-panel p-4">
        <div className="mb-3 flex items-center gap-2 border-b border-[#1B283D] pb-2.5">
          <AlertTriangle className="h-4 w-4 text-amber-400" />
          <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
            Hardware Verification Checklist (Do Not Assume Unverified Pins)
          </h3>
        </div>
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
          {(diag?.unverified_hardware_items || []).map((item) => (
            <div
              key={item.item}
              className="rounded border border-amber-500/20 bg-[#080E18] p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <h4 className="text-xs font-semibold text-slate-200">{item.item}</h4>
                <span className="shrink-0 rounded border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-amber-300">
                  VERIFY
                </span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">{item.detail}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

const DiagRow: React.FC<{ label: string; value: string; mono?: boolean }> = ({
  label,
  value,
  mono,
}) => (
  <div className="flex items-center justify-between gap-2 rounded border border-[#172235] bg-[#080E18] px-3 py-2">
    <span className="text-slate-400">{label}</span>
    <span
      className={`max-w-[55%] truncate text-right text-slate-100 ${
        mono ? 'font-mono text-[11px]' : ''
      }`}
      title={value}
    >
      {value}
    </span>
  </div>
);
