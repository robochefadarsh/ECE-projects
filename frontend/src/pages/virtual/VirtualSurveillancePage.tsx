import React from 'react';
import { AlertTriangle, CheckCircle2, ScanFace, ShieldAlert } from 'lucide-react';
import { LaptopWebcamPanel } from '../../components/LaptopWebcamPanel';
import { LcdDisplay } from '../../components/LcdDisplay';
import type { VirtualPageId, VirtualSnapshot } from '../../types/virtual';

interface VirtualSurveillancePageProps {
  snap: VirtualSnapshot;
  onNavigate: (page: VirtualPageId) => void;
  onNotify: (title: string, detail?: string, tone?: 'info' | 'safe' | 'warning' | 'danger') => void;
}

export const VirtualSurveillancePage: React.FC<VirtualSurveillancePageProps> = ({
  snap,
  onNavigate,
  onNotify,
}) => {
  const dets = snap.recognition.latest_detections;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="xl:col-span-8">
          <LaptopWebcamPanel
            cameraState={snap.camera}
            detections={dets}
            mirror={snap.settings.mirror_webcam}
            onNotify={onNotify}
          />
        </div>

        <div className="xl:col-span-4 space-y-4">
          <LcdDisplay lcd={snap.lcd} />

          <div className="soc-panel p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-[#1B283D] pb-2">
              <div className="flex items-center gap-2">
                <ScanFace className="h-4 w-4 text-cyan-400" />
                <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
                  Live Face Detections ({dets.length})
                </h3>
              </div>
              <span className="font-mono text-[10px] text-slate-500">
                thr {snap.recognition.similarity_threshold.toFixed(2)}
              </span>
            </div>

            {dets.length === 0 ? (
              <p className="py-5 text-center text-xs text-slate-500">
                {snap.camera.status === 'CONNECTED'
                  ? 'No usable faces in current frame.'
                  : 'Start the laptop webcam to run live YuNet + SFace matching.'}
              </p>
            ) : (
              <div className="space-y-2">
                {dets.map((d, i) => (
                  <div
                    key={i}
                    className={`rounded border p-2.5 text-xs ${
                      !d.quality_ok
                        ? 'border-orange-500/40 bg-orange-500/10'
                        : d.matched
                          ? 'border-emerald-500/40 bg-emerald-500/10'
                          : 'border-amber-500/45 bg-amber-500/10'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-mono font-bold">
                        {d.matched ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <ShieldAlert className={`h-3.5 w-3.5 ${d.quality_ok ? 'text-amber-400' : 'text-orange-400'}`} />
                        )}
                        {!d.quality_ok
                          ? 'LOW QUALITY'
                          : d.matched
                            ? `AUTHORISED: ${d.display_name}`
                            : 'UNRECOGNISED'}
                      </span>
                      {d.similarity_score != null && (
                        <span className="font-mono text-[10px] text-slate-300">
                          sim {d.similarity_score.toFixed(3)}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 font-mono text-[10px] text-slate-400">
                      {d.status_label} • det={d.det_confidence.toFixed(2)} • blur={Math.round(d.blur_score)}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {snap.recognition.pending_identities > 0 && (
              <button
                onClick={() => onNavigate('identities')}
                className="flex w-full items-center justify-between rounded border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200 hover:bg-amber-500/20"
              >
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                  {snap.recognition.pending_identities} photo(s) need names &amp; consent
                </span>
                <span className="font-mono font-semibold">Open →</span>
              </button>
            )}

            <div className="border-t border-[#1B283D] pt-2 text-[10px] text-slate-500 space-y-1">
              <div>• Similarity is a raw SFace cosine score (not probability).</div>
              <div>• Unrecognised faces require verification — never auto-labelled as threats.</div>
              <div>• Unknown identity does not sound the buzzer unless enabled in Settings.</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
