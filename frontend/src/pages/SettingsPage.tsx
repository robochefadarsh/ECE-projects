import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Loader2,
  Monitor,
  PlugZap,
  Save,
  Shield,
  Sliders,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { api, getStoredBackendUrl, setStoredBackendUrl } from '../services/api';
import type { OperatingMode, SystemSettings } from '../types';

interface SettingsPageProps {
  mode: OperatingMode;
  settings: SystemSettings;
  onSettingsSaved: (next: SystemSettings) => void;
  onModeChange: (nextMode: OperatingMode) => Promise<void>;
  onNotify: (title: string, detail?: string, tone?: 'info' | 'safe' | 'warning' | 'danger') => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  mode,
  settings,
  onSettingsSaved,
  onModeChange,
  onNotify,
}) => {
  const [draft, setDraft] = useState<SystemSettings>(settings);
  const [backendUrl, setBackendUrl] = useState(getStoredBackendUrl());
  const [thresholdError, setThresholdError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [probing, setProbing] = useState(false);
  const [confirmModeTarget, setConfirmModeTarget] = useState<OperatingMode | null>(null);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const validateThresholds = (warn: number, danger: number, hyst: number): string | null => {
    if (Number.isNaN(warn) || Number.isNaN(danger) || Number.isNaN(hyst)) {
      return 'All threshold fields must be valid numbers.';
    }
    if (danger < 2 || danger >= 400) return 'Danger threshold must be between 2 and 399 cm.';
    if (warn <= 5 || warn > 400) return 'Warning threshold must be between 6 and 400 cm.';
    if (danger >= warn) return 'Danger threshold must be strictly lower than Warning threshold.';
    if (hyst < 0 || hyst > 20) return 'Hysteresis must be between 0 and 20 cm.';
    return null;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateThresholds(
      draft.thresholds.warning_cm,
      draft.thresholds.danger_cm,
      draft.thresholds.hysteresis_cm
    );
    setThresholdError(err);
    if (err) {
      onNotify('Invalid Threshold Ordering', err, 'danger');
      return;
    }

    setSaving(true);
    try {
      setStoredBackendUrl(backendUrl);
      const saved = await api.saveSettings({
        ...draft,
        thresholds: { ...draft.thresholds, applied_to_hardware: false },
      });
      onSettingsSaved(saved);
      onNotify(
        'Settings Saved Locally',
        'Thresholds updated in the dashboard UI. MC8051 hardware thresholds remain unchanged until a UART command protocol is implemented.',
        'safe'
      );
    } catch (error) {
      onNotify('Failed to Save Settings', (error as Error).message, 'danger');
    } finally {
      setSaving(false);
    }
  };

  const handleTestCamera = async () => {
    setProbing(true);
    try {
      await api.updateCameraConfig(draft.camera);
      const res = await api.probeCamera();
      if (res.status === 'CONNECTED') {
        onNotify('Camera Reachable', `Connected to ${res.configured_ip}`, 'safe');
      } else {
        onNotify('Camera Unreachable', res.last_error || 'Verify IP and power supply.', 'warning');
      }
    } catch (err) {
      onNotify('Camera Test Failed', (err as Error).message, 'danger');
    } finally {
      setProbing(false);
    }
  };

  const handleModeConfirm = async () => {
    const target = confirmModeTarget;
    setConfirmModeTarget(null);
    if (!target) return;
    await onModeChange(target);
  };

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-mono text-sm font-bold uppercase tracking-wider text-slate-100">
            System Settings &amp; Configuration
          </h2>
          <p className="mt-0.5 text-[11px] text-slate-400">
            Configure security display thresholds, ESP32-CAM endpoints, dashboard preferences, and connection parameters.
          </p>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded border border-cyan-500/50 bg-cyan-600/20 px-4 py-2 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-600/30 disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          Save Settings
        </button>
      </div>

      {/* Operating Mode Switcher */}
      <div className="soc-panel p-5">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-cyan-400" />
              <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
                Operating Mode
              </h3>
            </div>
            <p className="mt-1 max-w-2xl text-xs text-slate-400">
              CHIMERA X never mixes demo data with real hardware events and never automatically switches to DEMO MODE when hardware disconnects. Switch explicitly below for demonstrations.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => mode !== 'REAL' && setConfirmModeTarget('REAL')}
              className={`rounded border px-3.5 py-2 font-mono text-xs font-semibold transition ${
                mode === 'REAL'
                  ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-300'
                  : 'border-[#263956] bg-[#080E18] text-slate-400 hover:text-slate-200'
              }`}
            >
              REAL HARDWARE
            </button>
            <button
              type="button"
              onClick={() => mode !== 'DEMO' && setConfirmModeTarget('DEMO')}
              className={`rounded border px-3.5 py-2 font-mono text-xs font-semibold transition ${
                mode === 'DEMO'
                  ? 'border-amber-500/60 bg-amber-500/20 text-amber-300'
                  : 'border-[#263956] bg-[#080E18] text-slate-400 hover:text-slate-200'
              }`}
            >
              DEMO MODE
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {/* A. Security Thresholds */}
        <div className="soc-panel p-5 space-y-3">
          <div className="flex items-center gap-2 border-b border-[#1B283D] pb-2.5">
            <Sliders className="h-4 w-4 text-cyan-400" />
            <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
              Security Thresholds
            </h3>
          </div>

          <div className="flex items-start gap-2.5 rounded border border-amber-500/35 bg-amber-500/10 p-3 text-[11px] text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <strong className="font-semibold">Local Dashboard Setting Only:</strong> Changes here update visual gauge zones and chart reference lines. They are <strong>NOT</strong> pushed to the W78E052D microcontroller until a verified bidirectional UART command protocol is implemented in the MC8051 firmware.
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <FieldInput
              label="Warning Threshold (cm)"
              type="number"
              value={draft.thresholds.warning_cm}
              onChange={(v) => {
                const next = Number(v);
                setDraft((d) => ({
                  ...d,
                  thresholds: { ...d.thresholds, warning_cm: next },
                }));
                setThresholdError(
                  validateThresholds(next, draft.thresholds.danger_cm, draft.thresholds.hysteresis_cm)
                );
              }}
            />
            <FieldInput
              label="Danger Threshold (cm)"
              type="number"
              value={draft.thresholds.danger_cm}
              onChange={(v) => {
                const next = Number(v);
                setDraft((d) => ({
                  ...d,
                  thresholds: { ...d.thresholds, danger_cm: next },
                }));
                setThresholdError(
                  validateThresholds(draft.thresholds.warning_cm, next, draft.thresholds.hysteresis_cm)
                );
              }}
            />
            <FieldInput
              label="Hysteresis Band (cm)"
              type="number"
              value={draft.thresholds.hysteresis_cm}
              onChange={(v) => {
                const next = Number(v);
                setDraft((d) => ({
                  ...d,
                  thresholds: { ...d.thresholds, hysteresis_cm: next },
                }));
                setThresholdError(
                  validateThresholds(draft.thresholds.warning_cm, draft.thresholds.danger_cm, next)
                );
              }}
            />
          </div>

          {thresholdError && (
            <p className="text-[11px] font-medium text-red-400">{thresholdError}</p>
          )}
        </div>

        {/* B. Camera Settings */}
        <div className="soc-panel p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-[#1B283D] pb-2.5">
            <div className="flex items-center gap-2">
              <Camera className="h-4 w-4 text-cyan-400" />
              <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
                Camera Settings (ESP32-CAM)
              </h3>
            </div>
            <button
              type="button"
              disabled={probing}
              onClick={handleTestCamera}
              className="inline-flex items-center gap-1 rounded border border-[#263956] bg-[#101929] px-2.5 py-1 text-[11px] text-slate-200 hover:border-cyan-500/40"
            >
              <PlugZap className="h-3 w-3 text-amber-400" />
              Test Connection
            </button>
          </div>

          <FieldText
            label="Camera Base URL / IP"
            value={draft.camera.base_url}
            placeholder="http://<esp32-cam-ip>"
            onChange={(v) =>
              setDraft((d) => ({ ...d, camera: { ...d.camera, base_url: v } }))
            }
          />
          <FieldText
            label="Camera Stream URL Override"
            value={draft.camera.stream_url}
            placeholder="Auto-derived :81/stream"
            onChange={(v) =>
              setDraft((d) => ({ ...d, camera: { ...d.camera, stream_url: v } }))
            }
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FieldInput
              label="Refresh Interval (ms)"
              type="number"
              value={draft.camera.refresh_interval_ms}
              onChange={(v) =>
                setDraft((d) => ({
                  ...d,
                  camera: { ...d.camera, refresh_interval_ms: Number(v) },
                }))
              }
            />
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-300">
                Stream Fit Mode
              </label>
              <select
                value={draft.camera.fit_mode}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    camera: {
                      ...d.camera,
                      fit_mode: e.target.value as 'contain' | 'cover',
                    },
                  }))
                }
                className="w-full rounded border border-[#263956] bg-[#06090F] px-3 py-2 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
              >
                <option value="contain">Contain (Full frame)</option>
                <option value="cover">Cover (Fill container)</option>
              </select>
            </div>
          </div>
        </div>

        {/* C. Dashboard Settings */}
        <div className="soc-panel p-5 space-y-3">
          <div className="flex items-center gap-2 border-b border-[#1B283D] pb-2.5">
            <Monitor className="h-4 w-4 text-cyan-400" />
            <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
              Dashboard Preferences
            </h3>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-300">
                Time Format
              </label>
              <select
                value={draft.dashboard.time_format}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    dashboard: {
                      ...d.dashboard,
                      time_format: e.target.value as '12h' | '24h',
                    },
                  }))
                }
                className="w-full rounded border border-[#263956] bg-[#06090F] px-3 py-2 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
              >
                <option value="24h">24-hour (Military SOC)</option>
                <option value="12h">12-hour (AM/PM)</option>
              </select>
            </div>
            <FieldInput
              label="Event Retention Limit"
              type="number"
              value={draft.dashboard.event_retention_limit}
              onChange={(v) =>
                setDraft((d) => ({
                  ...d,
                  dashboard: { ...d.dashboard, event_retention_limit: Number(v) },
                }))
              }
            />
          </div>

          <div className="space-y-2 pt-1 text-xs">
            <label className="flex cursor-pointer items-center justify-between rounded border border-[#1B283D] bg-[#080E18] px-3 py-2.5">
              <span className="text-slate-200">State-transition toast notifications</span>
              <input
                type="checkbox"
                checked={draft.dashboard.notifications_enabled}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    dashboard: { ...d.dashboard, notifications_enabled: e.target.checked },
                  }))
                }
                className="accent-cyan-500"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between rounded border border-[#1B283D] bg-[#080E18] px-3 py-2.5">
              <span className="text-slate-200">Compact event history table rows</span>
              <input
                type="checkbox"
                checked={draft.dashboard.compact_tables}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    dashboard: { ...d.dashboard, compact_tables: e.target.checked },
                  }))
                }
                className="accent-cyan-500"
              />
            </label>
          </div>
        </div>

        {/* D. Connection Settings */}
        <div className="soc-panel p-5 space-y-3">
          <div className="flex items-center gap-2 border-b border-[#1B283D] pb-2.5">
            <PlugZap className="h-4 w-4 text-cyan-400" />
            <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
              Connection &amp; Bridge Settings
            </h3>
          </div>

          <FieldText
            label="Backend API Base URL (blank = Vite proxy)"
            value={backendUrl}
            placeholder="e.g. http://127.0.0.1:8000"
            onChange={setBackendUrl}
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FieldInput
              label="Stale Data Timeout (s)"
              type="number"
              value={draft.connection.stale_timeout_s}
              onChange={(v) =>
                setDraft((d) => ({
                  ...d,
                  connection: { ...d.connection, stale_timeout_s: Number(v) },
                }))
              }
            />
            <FieldInput
              label="Reconnect Retry Interval (s)"
              type="number"
              value={draft.connection.reconnect_interval_s}
              onChange={(v) =>
                setDraft((d) => ({
                  ...d,
                  connection: { ...d.connection, reconnect_interval_s: Number(v) },
                }))
              }
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FieldText
              label="Default Serial Port"
              value={draft.connection.serial_port}
              placeholder="COM3 / /dev/ttyUSB0"
              onChange={(v) =>
                setDraft((d) => ({
                  ...d,
                  connection: { ...d.connection, serial_port: v },
                }))
              }
            />
            <FieldInput
              label="Default Baud Rate"
              type="number"
              value={draft.connection.baud_rate}
              onChange={(v) =>
                setDraft((d) => ({
                  ...d,
                  connection: { ...d.connection, baud_rate: Number(v) },
                }))
              }
            />
          </div>
        </div>

        {/* E. Face Recognition & Privacy Settings */}
        <div className="soc-panel xl:col-span-2 p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-[#1B283D] pb-2.5">
            <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
              Face Recognition Thresholds &amp; Privacy Retention (Local CPU)
            </h3>
            <span className="font-mono text-[10px] text-cyan-300">YuNet + SFace (128-D Cosine)</span>
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <FieldInput
              label="Similarity Threshold (0.2–0.9)"
              type="number"
              value={draft.face_recognition.similarity_threshold}
              onChange={(v) =>
                setDraft((d) => ({
                  ...d,
                  face_recognition: { ...d.face_recognition, similarity_threshold: Number(v) },
                }))
              }
            />
            <FieldInput
              label="Ambiguity Margin"
              type="number"
              value={draft.face_recognition.ambiguity_margin}
              onChange={(v) =>
                setDraft((d) => ({
                  ...d,
                  face_recognition: { ...d.face_recognition, ambiguity_margin: Number(v) },
                }))
              }
            />
            <FieldInput
              label="Visit Cooldown (s)"
              type="number"
              value={draft.face_recognition.visit_cooldown_seconds}
              onChange={(v) =>
                setDraft((d) => ({
                  ...d,
                  face_recognition: { ...d.face_recognition, visit_cooldown_seconds: Number(v) },
                }))
              }
            />
            <FieldInput
              label="Min Face Size (px)"
              type="number"
              value={draft.face_recognition.min_face_size_px}
              onChange={(v) =>
                setDraft((d) => ({
                  ...d,
                  face_recognition: { ...d.face_recognition, min_face_size_px: Number(v) },
                }))
              }
            />
            <FieldInput
              label="Min Blur Variance"
              type="number"
              value={draft.face_recognition.min_blur_variance}
              onChange={(v) =>
                setDraft((d) => ({
                  ...d,
                  face_recognition: { ...d.face_recognition, min_blur_variance: Number(v) },
                }))
              }
            />
            <FieldInput
              label="Event Retention (days)"
              type="number"
              value={draft.face_recognition.event_retention_days}
              onChange={(v) =>
                setDraft((d) => ({
                  ...d,
                  face_recognition: { ...d.face_recognition, event_retention_days: Number(v) },
                }))
              }
            />
            <FieldInput
              label="Snapshot Retention (days)"
              type="number"
              value={draft.face_recognition.snapshot_retention_days}
              onChange={(v) =>
                setDraft((d) => ({
                  ...d,
                  face_recognition: { ...d.face_recognition, snapshot_retention_days: Number(v) },
                }))
              }
            />
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-300">
                RHYX V21-45 Stream Mode
              </label>
              <select
                value={draft.face_recognition.stream_mode}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    face_recognition: {
                      ...d.face_recognition,
                      stream_mode: e.target.value as 'auto' | 'mjpeg' | 'capture',
                    },
                  }))
                }
                className="w-full rounded border border-[#263956] bg-[#06090F] px-3 py-2 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
              >
                <option value="auto">Auto (MJPEG → /capture)</option>
                <option value="capture">Poll /capture (Best for RHYX V21-45)</option>
                <option value="mjpeg">MJPEG :81/stream only</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
            <label className="flex cursor-pointer items-center justify-between rounded border border-[#1B283D] bg-[#080E18] px-3 py-2">
              <span className="text-slate-200">Save snapshots for UNRECOGNISED alerts</span>
              <input
                type="checkbox"
                checked={draft.face_recognition.save_unrecognised_snapshots}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    face_recognition: {
                      ...d.face_recognition,
                      save_unrecognised_snapshots: e.target.checked,
                    },
                  }))
                }
                className="accent-amber-500"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between rounded border border-[#1B283D] bg-[#080E18] px-3 py-2">
              <span className="text-slate-200">Save snapshots for AUTHORISED visits</span>
              <input
                type="checkbox"
                checked={draft.face_recognition.save_authorised_snapshots}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    face_recognition: {
                      ...d.face_recognition,
                      save_authorised_snapshots: e.target.checked,
                    },
                  }))
                }
                className="accent-emerald-500"
              />
            </label>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmModeTarget !== null}
        title={
          confirmModeTarget === 'DEMO'
            ? 'Switch to DEMO MODE?'
            : 'Return to REAL HARDWARE MODE?'
        }
        description={
          confirmModeTarget === 'DEMO'
            ? 'DEMO MODE generates simulated example readings and stores them separately from real hardware logs. A permanent DEMO MODE banner will remain visible.'
            : 'REAL HARDWARE MODE stops the demo generator and strictly displays only actual MC8051 / UART telemetry. Disconnected hardware will be shown as DISCONNECTED.'
        }
        confirmLabel={confirmModeTarget === 'DEMO' ? 'Enable DEMO MODE' : 'Switch to REAL'}
        tone="warning"
        onConfirm={handleModeConfirm}
        onCancel={() => setConfirmModeTarget(null)}
      />
    </form>
  );
};

const FieldText: React.FC<{
  label: string;
  value: string;
  placeholder?: string;
  onChange: (val: string) => void;
}> = ({ label, value, placeholder, onChange }) => (
  <div>
    <label className="mb-1 block text-[11px] font-medium text-slate-300">{label}</label>
    <input
      type="text"
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className="w-full rounded border border-[#263956] bg-[#06090F] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
    />
  </div>
);

const FieldInput: React.FC<{
  label: string;
  type: 'number';
  value: number;
  onChange: (val: string) => void;
}> = ({ label, type, value, onChange }) => (
  <div>
    <label className="mb-1 block text-[11px] font-medium text-slate-300">{label}</label>
    <input
      type={type}
      value={Number.isNaN(value) ? '' : value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full rounded border border-[#263956] bg-[#06090F] px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
    />
  </div>
);
