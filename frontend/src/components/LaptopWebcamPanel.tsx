import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Loader2,
  Play,
  Square,
  Video,
} from 'lucide-react';
import { vapi } from '../services/virtualApi';
import type { DetectionBox, LaptopCameraState } from '../types/virtual';

interface LaptopWebcamPanelProps {
  cameraState: LaptopCameraState;
  detections: DetectionBox[];
  mirror?: boolean;
  compact?: boolean;
  onAnalysis?: (detections: DetectionBox[]) => void;
  onNotify?: (title: string, detail?: string, tone?: 'info' | 'safe' | 'warning' | 'danger') => void;
}

export const LaptopWebcamPanel: React.FC<LaptopWebcamPanelProps> = ({
  cameraState,
  detections,
  mirror = true,
  compact = false,
  onAnalysis,
  onNotify,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const captureRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const analyzingRef = useRef(false);

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [isActive, setIsActive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localDetections, setLocalDetections] = useState<DetectionBox[]>(detections);
  const [frameSize, setFrameSize] = useState<{ width: number; height: number }>({ width: 640, height: 480 });

  useEffect(() => {
    setLocalDetections(detections);
  }, [detections]);

  const refreshDevices = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      const list = await navigator.mediaDevices.enumerateDevices();
      const cams = list.filter((d) => d.kind === 'videoinput');
      setDevices(cams);
      if (!selectedDeviceId && cams.length > 0) {
        setSelectedDeviceId(cams[0].deviceId);
      }
    } catch {
      // ignore enumeration errors
    }
  }, [selectedDeviceId]);

  useEffect(() => {
    refreshDevices();
  }, [refreshDevices]);

  const stopWebcam = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsActive(false);
    setLocalDetections([]);
    vapi.reportCameraStatus({ status: 'DISCONNECTED' }).catch(() => undefined);
  }, []);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const startWebcam = async (deviceOverride?: string) => {
    setStarting(true);
    setLocalError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      const msg = 'Browser does not support camera access (use Chrome/Edge on http://localhost).';
      setLocalError(msg);
      setStarting(false);
      await vapi.reportCameraStatus({ status: 'ERROR', error: msg });
      return;
    }

    try {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      const devId = deviceOverride ?? selectedDeviceId;
      const stream = await navigator.mediaDevices.getUserMedia({
        video: devId ? { deviceId: { exact: devId }, width: { ideal: 640 }, height: { ideal: 480 } } : { width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      const track = stream.getVideoTracks()[0];
      setIsActive(true);
      await refreshDevices();
      await vapi.reportCameraStatus({
        status: 'CONNECTED',
        device_id: track.getSettings().deviceId || devId,
        device_label: track.label || 'Laptop Built-in Webcam',
      });
      onNotify?.('Webcam Active', `Live recognition started on ${track.label || 'laptop camera'}.`, 'safe');
    } catch (err) {
      const error = err as DOMException;
      const denied = error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError';
      const msg = denied
        ? 'Camera permission denied. Allow webcam access in your browser address bar and try again.'
        : `Unable to start webcam: ${error.message || 'Device unavailable or in use.'}`;
      setLocalError(msg);
      setIsActive(false);
      await vapi.reportCameraStatus({
        status: denied ? 'PERMISSION_DENIED' : 'ERROR',
        error: msg,
      });
      onNotify?.('Webcam Unavailable', msg, 'warning');
    } finally {
      setStarting(false);
    }
  };

  // Periodic frame capture -> REAL Python YuNet + SFace backend analysis
  useEffect(() => {
    if (!isActive) return;
    const id = setInterval(() => {
      if (analyzingRef.current) return;
      const video = videoRef.current;
      const cap = captureRef.current;
      if (!video || !cap || video.readyState < 2 || video.videoWidth === 0) return;

      const w = video.videoWidth;
      const h = video.videoHeight;
      cap.width = w;
      cap.height = h;
      const ctx = cap.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, w, h);

      analyzingRef.current = true;
      cap.toBlob(
        async (blob) => {
          try {
            if (!blob) return;
            const res = await vapi.analyzeFrame(blob, 'REAL_CAMERA', true);
            setFrameSize(res.frame_size || { width: w, height: h });
            setLocalDetections(res.detections || []);
            onAnalysis?.(res.detections || []);
          } catch {
            // keep stream running smoothly even on transient frame error
          } finally {
            analyzingRef.current = false;
          }
        },
        'image/jpeg',
        0.8
      );
    }, 650);
    return () => clearInterval(id);
  }, [isActive, onAnalysis]);

  // Draw live bounding boxes on overlay canvas
  useEffect(() => {
    const canvas = overlayRef.current;
    if (!canvas) return;
    const w = frameSize.width || 640;
    const h = frameSize.height || 480;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);

    if (!isActive) return;
    for (const det of localDetections) {
      let [x, y, bw, bh] = det.bbox;
      if (mirror) {
        x = w - x - bw;
      }
      const color = !det.quality_ok
        ? '#F97316'
        : det.matched
          ? '#10B981'
          : '#F59E0B';
      const label = !det.quality_ok
        ? `LOW QUALITY (${det.reject_reason})`
        : det.matched
          ? `AUTHORISED: ${det.display_name}${det.similarity_score != null ? ` (${det.similarity_score.toFixed(2)})` : ''}`
          : `UNRECOGNISED${det.similarity_score != null ? ` (sim ${det.similarity_score.toFixed(2)})` : ''}`;

      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.strokeRect(x, y, bw, bh);

      ctx.font = 'bold 13px "JetBrains Mono", monospace';
      const tw = ctx.measureText(label).width + 12;
      const ly = Math.max(0, y - 24);
      ctx.fillStyle = color;
      ctx.fillRect(x, ly, tw, 22);
      ctx.fillStyle = '#06090F';
      ctx.fillText(label, x + 6, ly + 15);
    }
  }, [localDetections, frameSize, isActive, mirror]);

  const heightClass = compact ? 'h-[250px] sm:h-[290px]' : 'h-[360px] sm:h-[460px]';

  return (
    <div className="soc-panel flex flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1B283D] bg-[#0D1524] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Video className="h-4 w-4 text-cyan-400" />
          <span className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
            Laptop Webcam • Local AI Recognition
          </span>
          <span
            className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase ${
              isActive
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-slate-500/35 bg-slate-500/10 text-slate-400'
            }`}
          >
            {isActive ? 'LIVE' : cameraState.status}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {devices.length > 0 && (
            <select
              value={selectedDeviceId}
              onChange={(e) => {
                setSelectedDeviceId(e.target.value);
                if (isActive) startWebcam(e.target.value);
              }}
              className="max-w-[170px] rounded border border-[#263956] bg-[#06090F] px-2 py-1 font-mono text-[10px] text-slate-200 focus:border-cyan-500 focus:outline-none"
            >
              {devices.map((d, idx) => (
                <option key={d.deviceId || idx} value={d.deviceId}>
                  {d.label || `Webcam ${idx + 1}`}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            disabled={starting}
            onClick={() => (isActive ? stopWebcam() : startWebcam())}
            className={`inline-flex items-center gap-1.5 rounded border px-3 py-1 font-mono text-[11px] font-semibold transition ${
              isActive
                ? 'border-red-500/45 bg-red-500/15 text-red-200 hover:bg-red-500/25'
                : 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
            }`}
          >
            {starting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : isActive ? (
              <Square className="h-3.5 w-3.5" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
            {isActive ? 'Stop Webcam' : 'Start Webcam'}
          </button>
        </div>
      </div>

      <div className={`relative w-full overflow-hidden bg-[#05080D] ${heightClass} flex items-center justify-center`}>
        <video
          ref={videoRef}
          playsInline
          muted
          className={`h-full w-full object-contain ${mirror ? '-scale-x-100' : ''} ${
            isActive ? 'opacity-100' : 'opacity-0'
          }`}
        />
        <canvas
          ref={overlayRef}
          className="pointer-events-none absolute inset-0 h-full w-full object-contain"
        />
        <canvas ref={captureRef} className="hidden" />

        {!isActive && (
          <div className="soc-grid-bg absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full border border-[#24344D] bg-[#0B121E]">
              <CameraOff className="h-6 w-6 text-slate-500" />
            </div>
            <div className="max-w-md">
              <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-slate-200">
                Laptop Webcam Off
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                Click <strong>Start Webcam</strong> to grant permission and run real-time local YuNet + SFace face recognition. No video leaves your laptop.
              </p>
              {localError && (
                <p className="mt-2 rounded border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200">
                  {localError}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => startWebcam()}
              className="inline-flex items-center gap-1.5 rounded border border-emerald-500/45 bg-emerald-500/15 px-3.5 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
            >
              <Camera className="h-3.5 w-3.5" />
              Enable Built-in Webcam
            </button>
          </div>
        )}

        <div className="pointer-events-none absolute bottom-2 left-3 font-mono text-[9px] uppercase tracking-wider text-slate-400/90">
          REAL CAMERA • NOT ULTRASONIC DISTANCE
        </div>
      </div>
    </div>
  );
};
