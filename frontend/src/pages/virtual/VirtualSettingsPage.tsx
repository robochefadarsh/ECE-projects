import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { vapi } from '../../services/virtualApi';
import type { VirtualSettings, VirtualSnapshot } from '../../types/virtual';

interface VirtualSettingsPageProps {
  settings: VirtualSettings;
  onSaved: (snap: VirtualSnapshot) => void;
  onNotify: (title: string, detail?: string, tone?: 'info' | 'safe' | 'warning' | 'danger') => void;
}

export const VirtualSettingsPage: React.FC<VirtualSettingsPageProps> = ({
  settings,
  onSaved,
  onNotify,
}) => {
  const [draft, setDraft] = useState<VirtualSettings>(settings);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (draft.danger_max_cm >= draft.warning_max_cm) {
      onNotify('Invalid Thresholds', 'Danger threshold must be strictly lower than Warning threshold.', 'danger');
      return;
    }
    setSaving(true);
    try {
      await vapi.saveSettings(draft);
      const snap = await vapi.getState();
      onSaved(snap);
      onNotify('Settings Applied', 'Virtual 8051 thresholds and AI recognition settings updated.', 'safe');
    } catch (err) {
      onNotify('Save Failed', (err as Error).message, 'danger');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-mono text-sm font-bold uppercase tracking-wider text-slate-100">
            System Settings &amp; Security Policy
          </h2>
          <p className="text-[11px] text-slate-400">
            Configure Virtual 8051 distance thresholds, local face recognition matching, buzzer policy, and privacy retention.
          </p>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded border border-cyan-500/50 bg-cyan-600/20 px-4 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-600/30"
        >
          <Save className="h-3.5 w-3.5" /> Save Settings
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <div className="soc-panel p-5 space-y-3">
          <h3 className="border-b border-[#1B283D] pb-2 font-mono text-xs font-bold uppercase tracking-wider text-slate-200">
            Virtual 8051 Distance Thresholds &amp; Policy
          </h3>
          <div className="grid grid-cols-2 gap-3">
            <Num label="Danger Max (cm, 0–X)" value={draft.danger_max_cm} onChange={(v) => setDraft({ ...draft, danger_max_cm: v })} />
            <Num label="Warning Max (cm, X+1–Y)" value={draft.warning_max_cm} onChange={(v) => setDraft({ ...draft, warning_max_cm: v })} />
          </div>
          <Toggle
            label="Escalate UNKNOWN person to DANGER + Buzzer"
            checked={draft.alarm_on_unknown_face}
            onChange={(v) => setDraft({ ...draft, alarm_on_unknown_face: v })}
          />
          <Toggle
            label="Pulse virtual buzzer during WARNING state"
            checked={draft.buzzer_on_warning}
            onChange={(v) => setDraft({ ...draft, buzzer_on_warning: v })}
          />
          <Toggle
            label="Mute laptop speaker buzzer audio"
            checked={draft.muted}
            onChange={(v) => setDraft({ ...draft, muted: v })}
          />
        </div>

        <div className="soc-panel p-5 space-y-3">
          <h3 className="border-b border-[#1B283D] pb-2 font-mono text-xs font-bold uppercase tracking-wider text-slate-200">
            Local AI Face Recognition &amp; Privacy
          </h3>
          <div className="grid grid-cols-2 gap-3">
            <Num label="Similarity Threshold" step={0.01} value={draft.similarity_threshold} onChange={(v) => setDraft({ ...draft, similarity_threshold: v })} />
            <Num label="Ambiguity Margin" step={0.01} value={draft.ambiguity_margin} onChange={(v) => setDraft({ ...draft, ambiguity_margin: v })} />
            <Num label="Min Face Size (px)" value={draft.min_face_size_px} onChange={(v) => setDraft({ ...draft, min_face_size_px: Math.round(v) })} />
            <Num label="Visit Cooldown (s)" value={draft.visit_cooldown_seconds} onChange={(v) => setDraft({ ...draft, visit_cooldown_seconds: Math.round(v) })} />
            <Num label="Auto Sensor Interval (ms)" value={draft.auto_interval_ms} onChange={(v) => setDraft({ ...draft, auto_interval_ms: Math.round(v) })} />
            <Num label="Data Retention (days)" value={draft.retention_days} onChange={(v) => setDraft({ ...draft, retention_days: Math.round(v) })} />
          </div>
          <Toggle
            label="Save local snapshots for unrecognised alerts"
            checked={draft.save_unknown_snapshots}
            onChange={(v) => setDraft({ ...draft, save_unknown_snapshots: v })}
          />
          <Toggle
            label="Mirror laptop webcam preview"
            checked={draft.mirror_webcam}
            onChange={(v) => setDraft({ ...draft, mirror_webcam: v })}
          />
        </div>
      </div>
    </form>
  );
};

const Num: React.FC<{ label: string; value: number; step?: number; onChange: (v: number) => void }> = ({
  label,
  value,
  step = 1,
  onChange,
}) => (
  <div>
    <label className="mb-1 block text-[11px] text-slate-300">{label}</label>
    <input
      type="number"
      step={step}
      value={Number.isNaN(value) ? '' : value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="w-full rounded border border-[#263956] bg-[#06090F] px-3 py-1.5 font-mono text-xs text-slate-100"
    />
  </div>
);

const Toggle: React.FC<{ label: string; checked: boolean; onChange: (v: boolean) => void }> = ({
  label,
  checked,
  onChange,
}) => (
  <label className="flex cursor-pointer items-center justify-between rounded border border-[#1B283D] bg-[#080E18] px-3 py-2 text-xs text-slate-200">
    <span>{label}</span>
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-cyan-500" />
  </label>
);
