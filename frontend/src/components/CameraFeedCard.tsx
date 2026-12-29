import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Loader2,
  Maximize2,
  Minimize2,
  RefreshCw,
  Settings2,
} from 'lucide-react';
import type { CameraStatus } from '../types';
import { ComponentBadge } from './StatusBadge';
import { api } from '../services/api';

interface CameraFeedCardProps {
  camera: CameraStatus;
  onConfigureClick?: () => void;
  onCameraUpdate?: (status: CameraStatus) => void;
  tall?: boolean;
}

export const CameraFeedCard: React.FC<CameraFeedCardProps> = ({
  camera,
  onConfigureClick,
  onCameraUpdate,
  tall = false,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [streamKey, setStreamKey] = useState(0);
  const [viewState, setViewState] = useState<'idle' | 'loading' | 'live' | 'error'>(
    camera.stream_url ? 'loading' : 'idle'
  );
  const [isFullscreen, setIsFullscreen] = useState(false);

  const effectiveUrl = camera.stream_url
    ? `${camera.stream_url}${camera.stream_url.includes('?') ? '&' : '?'}t=${streamKey}`
    : '';

  useEffect(() => {
    if (!camera.stream_url) {
      setViewState('idle');
    } else {
      setViewState('loading');
      setStreamKey((k) => k + 1);
    }
  }, [camera.stream_url]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleRefresh = () => {
    if (!camera.stream_url) return;
    setViewState('loading');
    setStreamKey((k) => k + 1);
  };

  const handleFullscreen = async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await el.requestFullscreen();
      }
    } catch {
      // ignore fullscreen errors
    }
  };

  const handleLoaded = () => {
    setViewState('live');
    api
      .reportCameraClientState('CONNECTED')
      .then((s) => onCameraUpdate?.(s))
      .catch(() => undefined);
  };

  const handleError = () => {
    setViewState('error');
    api
      .reportCameraClientState(
        'ERROR',
        'Browser could not load ESP32-CAM MJPEG stream. Confirm IP, port 81, Wi-Fi, or mixed-content rules.'
      )
      .then((s) => onCameraUpdate?.(s))
      .catch(() => undefined);
  };

  const isMixedContent =
    typeof window !== 'undefined' &&
    window.location.protocol === 'https:' &&
    camera.stream_url.startsWith('http://');

  const heightClass = isFullscreen
    ? 'h-screen'
    : tall
      ? 'h-[420px] sm:h-[520px]'
      : 'h-[280px] sm:h-[320px]';

  return (
    <div ref={containerRef} className="soc-panel flex flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1B283D] bg-[#0D1524] px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <Camera className="h-4 w-4 text-cyan-400" />
          <span className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
            ESP32-CAM Live Feed
          </span>
          <ComponentBadge
            status={
              viewState === 'live'
                ? 'CONNECTED'
                : viewState === 'loading'
                  ? 'INITIALIZING'
                  : viewState === 'error'
                    ? 'ERROR'
                    : camera.configured
                      ? 'DISCONNECTED'
                      : 'UNKNOWN'
            }
          />
        </div>

        <div className="flex items-center gap-1.5">
          {camera.configured_ip && (
            <span className="hidden rounded border border-[#1B283D] bg-[#06090F] px-2 py-0.5 font-mono text-[10px] text-slate-400 sm:inline">
              {camera.configured_ip}:81
            </span>
          )}
          <button
            type="button"
            onClick={handleRefresh}
            disabled={!camera.stream_url}
            className="inline-flex items-center gap-1 rounded border border-[#1B283D] bg-[#101929] px-2 py-1 text-[11px] text-slate-300 transition hover:border-cyan-500/40 hover:text-cyan-300 disabled:cursor-not-allowed disabled:opacity-40"
            title="Refresh camera stream"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          {onConfigureClick && (
            <button
              type="button"
              onClick={onConfigureClick}
              className="inline-flex items-center gap-1 rounded border border-[#1B283D] bg-[#101929] px-2 py-1 text-[11px] text-slate-300 transition hover:border-cyan-500/40 hover:text-cyan-300"
              title="Configure stream URL"
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Configure</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleFullscreen}
            className="inline-flex items-center justify-center rounded border border-[#1B283D] bg-[#101929] p-1 text-slate-300 transition hover:border-cyan-500/40 hover:text-cyan-300"
            title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen view'}
          >
            {isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      <div className={`relative w-full bg-[#05080D] ${heightClass} flex items-center justify-center overflow-hidden`}>
        {camera.stream_url && (
          <img
            key={streamKey}
            src={effectiveUrl}
            alt="ESP32-CAM live MJPEG stream"
            onLoad={handleLoaded}
            onError={handleError}
            className={`h-full w-full ${
              camera.fit_mode === 'cover' ? 'object-cover' : 'object-contain'
            } ${viewState === 'live' ? 'opacity-100' : 'opacity-0'}`}
          />
        )}

        {/* Loading overlay */}
        {viewState === 'loading' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#05080D]/90 px-6 text-center">
            <Loader2 className="h-7 w-7 animate-spin text-cyan-400" />
            <div>
              <p className="font-mono text-xs font-semibold uppercase tracking-widest text-cyan-300">
                Connecting to ESP32-CAM Stream
              </p>
              <p className="mt-1 break-all font-mono text-[11px] text-slate-400">
                {camera.stream_url}
              </p>
            </div>
          </div>
        )}

        {/* Offline / Unconfigured placeholder (NEVER a fake video feed) */}
        {(viewState === 'idle' || viewState === 'error') && (
          <div className="soc-grid-bg absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full border border-[#24344D] bg-[#0B121E]">
              <CameraOff className="h-6 w-6 text-slate-500" />
            </div>
            <div className="max-w-md">
              <p className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-slate-200">
                {viewState === 'idle' ? 'Camera Not Configured' : 'Camera Stream Offline'}
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                {viewState === 'idle'
                  ? 'No ESP32-CAM stream URL is set. Enter the IP printed by the camera firmware in Arduino Serial Monitor to view live RHYX V21-45 footage.'
                  : 'Unable to reach the configured ESP32-CAM stream endpoint. The MC8051 security controller continues operating independently.'}
              </p>
              {isMixedContent && (
                <p className="mt-2 rounded border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-300">
                  Mixed-content warning: HTTPS page cannot load an insecure http:// LAN camera stream directly.
                </p>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
              {viewState === 'error' && (
                <button
                  type="button"
                  onClick={handleRefresh}
                  className="inline-flex items-center gap-1.5 rounded border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-300 transition hover:bg-cyan-500/20"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry Stream
                </button>
              )}
              {onConfigureClick && (
                <button
                  type="button"
                  onClick={onConfigureClick}
                  className="inline-flex items-center gap-1.5 rounded border border-[#263956] bg-[#101929] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-400"
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  Set Camera URL
                </button>
              )}
            </div>
          </div>
        )}

        {/* Corner HUD reticle labels */}
        <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-slate-400/90">
          <span
            className={`h-2 w-2 rounded-full ${
              viewState === 'live' ? 'bg-red-500 animate-pulse' : 'bg-slate-600'
            }`}
          />
          <span>{viewState === 'live' ? 'LIVE MJPEG' : 'NO SIGNAL'}</span>
        </div>
        <div className="pointer-events-none absolute bottom-2.5 right-3 font-mono text-[10px] uppercase tracking-wider text-slate-500">
          {camera.camera_module || 'RHYX V21-45'} • INDEPENDENT SUBSYSTEM
        </div>
      </div>
    </div>
  );
};
