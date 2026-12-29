import React, { useEffect, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ExternalLink,
  HelpCircle,
  Loader2,
  Play,
  PlugZap,
  Save,
  ScanFace,
  Square,
  Trash2,
} from 'lucide-react';
import { CameraFeedCard } from '../components/CameraFeedCard';
import { ComponentBadge } from '../components/StatusBadge';
import { api } from '../services/api';
import type { CameraStatus, RecognitionStatus } from '../types';
import { formatDateTime } from '../utils/format';

interface SurveillancePageProps {
  camera: CameraStatus;
  recognition?: RecognitionStatus;
  timeFormat: '12h' | '24h';
  onCameraUpdate: (camera: CameraStatus) => void;
  onRefreshParent: () => void;
  onNotify: (title: string, detail?: string, tone?: 'info' | 'safe' | 'warning' | 'danger') => void;
}

export const SurveillancePage: React.FC<SurveillancePageProps> = ({
  camera,
  recognition,
  timeFormat,
  onCameraUpdate,
  onRefreshParent,
  onNotify,
}) => {
  const [baseUrl, setBaseUrl] = useState(camera.base_url);
  const [streamUrl, setStreamUrl] = useState(camera.stream_url);
  const [captureUrl, setCaptureUrl] = useState(camera.capture_url);
  const [saving, setSaving] = useState(false);
  const [probing, setProbing] = useState(false);
  const [recBusy, setRecBusy] = useState(false);
  const [frameTick, setFrameTick] = useState(0);

  useEffect(() => {
    if (!recognition?.running) return;
    const id = setInterval(() => setFrameTick((t) => t + 1), 650);
    return () => clearInterval(id);
  }, [recognition?.running]);

  const handleToggleRecognition = async () => {
    setRecBusy(true);
    try {
      if (recognition?.running) {
        await api.stopRecognition();
        onNotify('Face Recognition Stopped', 'Local inference paused.', 'info');
      } else {
        const res = await api.startRecognition();
        if (res.last_error) {
          onNotify('Recognition Notice', res.last_error, 'warning');
        } else {
          onNotify('Face Recognition Started', 'Processing camera frames locally on CPU.', 'safe');
        }
      }
      onRefreshParent();
    } catch (err) {
      onNotify('Recognition Error', (err as Error).message, 'danger');
    } finally {
      setRecBusy(false);
    }
  };

  useEffect(() => {
    setBaseUrl(camera.base_url);
    setStreamUrl(camera.stream_url);
    setCaptureUrl(camera.capture_url);
  }, [camera.base_url, camera.stream_url, camera.capture_url]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await api.updateCameraConfig({
        base_url: baseUrl.trim(),
        stream_url: streamUrl.trim() || undefined,
        capture_url: captureUrl.trim() || undefined,
      });
      onCameraUpdate(updated);
      onNotify(
        'Camera Configuration Saved',
        updated.stream_url ? `Stream set to ${updated.stream_url}` : 'Camera URL cleared.',
        'info'
      );
    } catch (err) {
      onNotify('Failed to Save Camera Config', (err as Error).message, 'danger');
    } finally {
      setSaving(false);
    }
  };

  const handleProbe = async () => {
    setProbing(true);
    try {
      const updated = await api.probeCamera();
      onCameraUpdate(updated);
      if (updated.status === 'CONNECTED') {
        onNotify('ESP32-CAM Reachable', 'CameraWebServer responded successfully.', 'safe');
      } else {
        onNotify(
          'ESP32-CAM Unreachable',
          updated.last_error || 'Verify IP and 5V power supply.',
          'warning'
        );
      }
    } catch (err) {
      onNotify('Camera Probe Failed', (err as Error).message, 'danger');
    } finally {
      setProbing(false);
    }
  };

  const handleClear = async () => {
    setSaving(true);
    try {
      const updated = await api.updateCameraConfig({
        base_url: '',
        stream_url: '',
        capture_url: '',
        status_url: '',
      });
      onCameraUpdate(updated);
      setBaseUrl('');
      setStreamUrl('');
      setCaptureUrl('');
      onNotify('Camera URL Cleared', 'Surveillance feed returned to unconfigured state.', 'info');
    } catch (err) {
      onNotify('Error', (err as Error).message, 'danger');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="xl:col-span-8">
          <CameraFeedCard camera={camera} onCameraUpdate={onCameraUpdate} tall />
        </div>

        <div className="xl:col-span-4 space-y-4">
          {/* Stream Configuration */}
          <form onSubmit={handleSaveConfig} className="soc-panel p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-[#1B283D] pb-2.5">
              <div className="flex items-center gap-2">
                <Camera className="h-4 w-4 text-cyan-400" />
                <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
                  Stream Configuration
                </h3>
              </div>
              <ComponentBadge status={camera.status} />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-300">
                ESP32-CAM Base Address (IP or URL)
              </label>
              <input
                type="text"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="e.g. http://<esp32-ip>"
                className="w-full rounded border border-[#263956] bg-[#06090F] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
              />
              <p className="mt-1 text-[10px] text-slate-500">
                Leave blank to keep unconfigured. Standard CameraWebServer auto-derives port <code className="text-slate-400">:81/stream</code> and <code className="text-slate-400">/capture</code>.
              </p>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-300">
                Custom Stream URL (optional override)
              </label>
              <input
                type="text"
                value={streamUrl}
                onChange={(e) => setStreamUrl(e.target.value)}
                placeholder="Auto-derived from base address"
                className="w-full rounded border border-[#263956] bg-[#06090F] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-300">
                Snapshot Capture URL (optional)
              </label>
              <input
                type="text"
                value={captureUrl}
                onChange={(e) => setCaptureUrl(e.target.value)}
                placeholder="Auto-derived /capture"
                className="w-full rounded border border-[#263956] bg-[#06090F] px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded border border-cyan-500/50 bg-cyan-600/20 px-3 py-2 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-600/30 disabled:opacity-50"
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                Save &amp; Apply
              </button>
              <button
                type="button"
                onClick={handleProbe}
                disabled={probing}
                className="inline-flex items-center justify-center gap-1.5 rounded border border-[#263956] bg-[#101929] px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-cyan-500/40 disabled:opacity-50"
              >
                {probing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <PlugZap className="h-3.5 w-3.5 text-amber-400" />
                )}
                Test
              </button>
              <button
                type="button"
                onClick={handleClear}
                disabled={saving || !camera.configured}
                className="inline-flex items-center justify-center rounded border border-[#263956] bg-[#101929] px-2.5 py-2 text-slate-400 transition hover:border-red-500/40 hover:text-red-300 disabled:opacity-40"
                title="Clear camera URL"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </form>

          {/* Live Face Recognition Control Panel */}
          <div className="soc-panel p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between border-b border-[#1B283D] pb-2">
              <div className="flex items-center gap-2">
                <ScanFace className="h-4 w-4 text-cyan-400" />
                <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
                  Local Face Recognition
                </h3>
              </div>
              <ComponentBadge status={recognition?.engine_status || 'DISCONNECTED'} />
            </div>
            <InfoRow
              label="Active Gallery"
              value={`${recognition?.active_gallery_embeddings ?? 0} embedding(s)`}
              mono
            />
            <InfoRow
              label="Transport"
              value={recognition?.stream_transport || 'NONE'}
              mono
            />
            <InfoRow
              label="Frames / Faces"
              value={`${recognition?.frames_processed ?? 0} / ${recognition?.faces_detected_total ?? 0}`}
              mono
            />
            <InfoRow
              label="Low-Quality Rejected"
              value={String(recognition?.quality_rejected_total ?? 0)}
              mono
            />
            <button
              type="button"
              disabled={recBusy}
              onClick={handleToggleRecognition}
              className={`inline-flex w-full items-center justify-center gap-1.5 rounded border px-3 py-2 text-xs font-semibold transition disabled:opacity-50 ${
                recognition?.running
                  ? 'border-red-500/45 bg-red-500/15 text-red-200 hover:bg-red-500/25'
                  : 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
              }`}
            >
              {recBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : recognition?.running ? (
                <Square className="h-3.5 w-3.5" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              {recognition?.running ? 'Stop Face Recognition' : 'Start Face Recognition'}
            </button>
            {recognition?.latest_faces && recognition.latest_faces.length > 0 && (
              <div className="space-y-1 rounded border border-[#1B283D] bg-[#06090F] p-2">
                {recognition.latest_faces.map((f, i) => (
                  <div key={i} className="flex items-center justify-between gap-2 text-[10px] font-mono">
                    <span className={f.matched ? 'text-emerald-400' : f.quality_ok ? 'text-amber-400' : 'text-orange-400'}>
                      {f.matched ? f.display_name : f.quality_ok ? 'UNRECOGNISED' : `REJECTED (${f.reject_reason})`}
                    </span>
                    {f.similarity_score != null && (
                      <span className="text-slate-400">sim={f.similarity_score.toFixed(2)}</span>
                    )}
                  </div>
                ))}
              </div>
            )}
            {recognition?.has_annotated_frame && recognition.running && (
              <img
                src={api.latestAnnotatedFrameUrl(frameTick)}
                alt="Annotated recognition frame"
                className="w-full rounded border border-[#1B283D] bg-black object-contain max-h-40"
              />
            )}
            {recognition?.last_error && (
              <div className="rounded border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-200">
                {recognition.last_error}
              </div>
            )}
          </div>

          {/* Camera Information */}
          <div className="soc-panel p-4 space-y-2.5 text-xs">
            <h3 className="border-b border-[#1B283D] pb-2 font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
              Camera Subsystem Info
            </h3>
            <InfoRow label="Hardware" value="AI-Thinker ESP32-CAM" />
            <InfoRow label="Image Sensor" value={camera.camera_module || 'RHYX V21-45'} />
            <InfoRow label="Role" value="Independent Video Only (No AI)" />
            <InfoRow label="Configured IP" value={camera.configured_ip || 'Not set'} mono />
            <InfoRow
              label="Last Connected"
              value={formatDateTime(camera.last_successful_connection, timeFormat)}
              mono
            />
            {camera.capture_url && (
              <div className="pt-1">
                <a
                  href={camera.capture_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-[11px] font-medium text-cyan-400 hover:text-cyan-300"
                >
                  Open Snapshot Endpoint (/capture)
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            )}
            {camera.last_error && (
              <div className="mt-2 rounded border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
                {camera.last_error}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Troubleshooting Panel */}
      <div className="soc-panel p-4">
        <div className="mb-3 flex items-center gap-2 border-b border-[#1B283D] pb-2.5">
          <HelpCircle className="h-4 w-4 text-cyan-400" />
          <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
            ESP32-CAM Connection Troubleshooting
          </h3>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <TipCard
            title="1. RHYX V21-45 Format Note"
            body="RHYX V21-45 lacks hardware JPEG compression (outputs RGB565/YUV422). Configure ESP32-CAM with PIXFORMAT_RGB565/YUV422, low resolution (QVGA), and software JPEG encoding."
          />
          <TipCard
            title="2. Verify Power Supply"
            body="Wi-Fi streaming draws 180–310 mA spikes. Use a regulated 5V / 1A–2A supply rather than FTDI power to avoid brownout resets."
          />
          <TipCard
            title="3. Confirm Ports 80 & 81"
            body="If /stream MJPEG stalls under software encoding, switch Recognition Stream Mode to 'capture' in Settings to poll /capture reliably."
          />
          <TipCard
            title="4. CORS / Mixed Content"
            body="Direct <img> MJPEG streams load without CORS, while /status probes may require Access-Control-Allow-Origin: * in app_httpd.cpp. Avoid HTTPS mixed-content blocking."
          />
        </div>
      </div>
    </div>
  );
};

const InfoRow: React.FC<{ label: string; value: string; mono?: boolean }> = ({
  label,
  value,
  mono,
}) => (
  <div className="flex items-center justify-between gap-2">
    <span className="text-slate-400">{label}</span>
    <span className={`truncate text-right text-slate-200 ${mono ? 'font-mono text-[11px]' : ''}`}>
      {value}
    </span>
  </div>
);

const TipCard: React.FC<{ title: string; body: string }> = ({ title, body }) => (
  <div className="rounded border border-[#1B283D] bg-[#080E18] p-3">
    <div className="mb-1 flex items-center gap-1.5">
      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
      <h4 className="text-xs font-semibold text-slate-200">{title}</h4>
    </div>
    <p className="text-[11px] leading-relaxed text-slate-400">{body}</p>
  </div>
);
