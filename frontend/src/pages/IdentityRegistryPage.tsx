import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FlaskConical,
  ImagePlus,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { api, resolveMediaUrl } from '../services/api';
import type { IdentityRecord, RecognitionStatus } from '../types';

interface IdentityRegistryPageProps {
  refreshTrigger: number;
  onRefreshParent: () => void;
  onNotify: (title: string, detail?: string, tone?: 'info' | 'safe' | 'warning' | 'danger') => void;
}

export const IdentityRegistryPage: React.FC<IdentityRegistryPageProps> = ({
  refreshTrigger,
  onRefreshParent,
  onNotify,
}) => {
  const [identities, setIdentities] = useState<IdentityRecord[]>([]);
  const [modelInfo, setModelInfo] = useState<RecognitionStatus['model'] | null>(null);
  const [galleryCount, setGalleryCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<IdentityRecord | null>(null);

  // Add new person form
  const [newName, setNewName] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newConsent, setNewConsent] = useState(false);
  const [creating, setCreating] = useState(false);

  // Test image matcher
  const [testResult, setTestResult] = useState<null | {
    ok: boolean;
    faces_detected: number;
    detections: Array<{
      quality_ok: boolean;
      reject_reason?: string | null;
      matched?: boolean;
      ambiguous?: boolean;
      display_name?: string;
      status_label?: string;
      similarity_score?: number | null;
      det_confidence?: number;
      blur_score?: number;
    }>;
  }>(null);
  const [testBusy, setTestBusy] = useState(false);
  const [logTestEvent, setLogTestEvent] = useState(false);
  const testInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getIdentities();
      setIdentities(res.identities);
      setGalleryCount(res.active_gallery_embeddings);
      setModelInfo(res.model);
    } catch (err) {
      onNotify('Failed to Load Registry', (err as Error).message, 'danger');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    load();
  }, [load, refreshTrigger]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      onNotify('Name Required', 'Enter the authorised person’s real name.', 'warning');
      return;
    }
    setCreating(true);
    try {
      await api.createIdentity({
        display_name: newName.trim(),
        short_code: newCode.trim() || undefined,
        consent_confirmed: newConsent,
      });
      setNewName('');
      setNewCode('');
      setNewConsent(false);
      await load();
      onRefreshParent();
      onNotify(
        'Identity Created',
        'Now upload one or more clear reference photographs for embedding extraction.',
        'safe'
      );
    } catch (err) {
      onNotify('Create Failed', (err as Error).message, 'danger');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteConfirm = async () => {
    const target = deleteTarget;
    setDeleteTarget(null);
    if (!target) return;
    try {
      const res = await api.deleteIdentity(target.id);
      await load();
      onRefreshParent();
      onNotify(
        'Identity & Biometric Data Deleted',
        `Removed "${target.display_name}" and ${res.deleted_photos} local reference photo(s).`,
        'info'
      );
    } catch (err) {
      onNotify('Delete Failed', (err as Error).message, 'danger');
    }
  };

  const handleTestPhoto = async (file: File) => {
    setTestBusy(true);
    setTestResult(null);
    try {
      const res = await api.analyzeTestImage(file, logTestEvent);
      setTestResult(res);
      if (logTestEvent) onRefreshParent();
      onNotify(
        'Verification Test Complete',
        `Detected ${res.faces_detected} face(s) locally using YuNet + SFace.`,
        'info'
      );
    } catch (err) {
      onNotify('Verification Failed', (err as Error).message, 'danger');
    } finally {
      setTestBusy(false);
      if (testInputRef.current) testInputRef.current.value = '';
    }
  };

  const pendingCount = identities.filter((i) => i.status === 'PENDING_NAME').length;
  const activeCount = identities.filter((i) => i.status === 'ACTIVE' && i.consent_confirmed).length;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-mono text-sm font-bold uppercase tracking-wider text-slate-100">
              Identity Registry
            </h2>
            <span className="rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
              {activeCount} ACTIVE • {galleryCount} EMBEDDING{galleryCount === 1 ? '' : 'S'}
            </span>
            {pendingCount > 0 && (
              <span className="rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
                {pendingCount} AWAITING NAME
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[11px] text-slate-400">
            Manage consented reference photographs and local 128-D SFace embeddings. No cloud APIs; no invented names; no sensitive trait inference.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-1.5 rounded border border-[#263956] bg-[#101929] px-3 py-1.5 text-xs text-slate-200 transition hover:border-cyan-500/40"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      {/* Privacy & Model Banner */}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
        <div className="xl:col-span-8 flex items-start gap-2.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 p-3.5 text-[11px] text-cyan-100">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
          <div>
            <strong>100% Local Biometric Processing:</strong> Face detection (
            <code className="text-cyan-200">{modelInfo?.detector_model || 'YuNet'}</code>) and
            embedding extraction (
            <code className="text-cyan-200">{modelInfo?.recognizer_model || 'SFace'}</code>) run
            offline on CPU inside the Python backend. Only enrol people who have given explicit
            consent. Deleting an identity permanently removes both its SQLite embeddings and image
            files.
          </div>
        </div>
        <div className="xl:col-span-4 soc-card flex items-center justify-between px-4 py-3 text-xs">
          <div>
            <span className="block font-mono text-[10px] uppercase tracking-wider text-slate-500">
              Engine Readiness
            </span>
            <span
              className={`font-mono font-bold ${
                modelInfo?.ready ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {modelInfo?.ready ? 'READY (LOCAL CPU)' : 'MODEL ERROR'}
            </span>
          </div>
          <ShieldCheck
            className={`h-6 w-6 ${modelInfo?.ready ? 'text-emerald-400' : 'text-red-400'}`}
          />
        </div>
      </div>

      {pendingCount > 0 && (
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <strong>{pendingCount} Owner-Supplied Reference Photo(s) Staged:</strong> CHIMERA X
            intentionally did not invent names or activate these slots. Enter each person&apos;s
            real name, confirm consent, and click <strong>Save &amp; Activate</strong> below.
          </div>
        </div>
      )}

      {/* Add Person + Verify Test Image Row */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <form onSubmit={handleCreate} className="xl:col-span-7 soc-panel p-4 space-y-3">
          <div className="flex items-center gap-2 border-b border-[#1B283D] pb-2">
            <UserPlus className="h-4 w-4 text-cyan-400" />
            <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
              Register New Authorised Person
            </h3>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] text-slate-300">Full Name</label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Enter person's real name"
                className="w-full rounded border border-[#263956] bg-[#06090F] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-slate-300">Short ID (optional)</label>
              <input
                type="text"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                placeholder="e.g. TEAM-01"
                className="w-full rounded border border-[#263956] bg-[#06090F] px-3 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-cyan-500 focus:outline-none"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] text-slate-300">
              <input
                type="checkbox"
                checked={newConsent}
                onChange={(e) => setNewConsent(e.target.checked)}
                className="accent-emerald-500"
              />
              Consent confirmed (activate immediately once photos are uploaded)
            </label>
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-1.5 rounded border border-cyan-500/50 bg-cyan-600/20 px-3.5 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-600/30 disabled:opacity-50"
            >
              {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              Add Identity
            </button>
          </div>
        </form>

        {/* Manual Image Verification Tool */}
        <div className="xl:col-span-5 soc-panel p-4 space-y-2.5">
          <div className="flex items-center justify-between border-b border-[#1B283D] pb-2">
            <div className="flex items-center gap-2">
              <FlaskConical className="h-4 w-4 text-cyan-400" />
              <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-200">
                Verify Test Photo (Local Engine)
              </h3>
            </div>
          </div>
          <p className="text-[11px] text-slate-400">
            Test recognition against active identities without needing a live camera stream.
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
              <input
                type="checkbox"
                checked={logTestEvent}
                onChange={(e) => setLogTestEvent(e.target.checked)}
                className="accent-cyan-500"
              />
              Log as MANUAL_TEST
            </label>
            <input
              ref={testInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleTestPhoto(f);
              }}
            />
            <button
              type="button"
              disabled={testBusy || !modelInfo?.ready}
              onClick={() => testInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded border border-[#263956] bg-[#101929] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-500/40 disabled:opacity-40"
            >
              {testBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}
              Choose Photo &amp; Match
            </button>
          </div>
          {testResult && (
            <div className="max-h-[110px] overflow-y-auto rounded border border-[#1B283D] bg-[#06090F] p-2.5 text-[11px]">
              {testResult.faces_detected === 0 ? (
                <p className="text-slate-400">No face detected in test image.</p>
              ) : (
                testResult.detections.map((d, i) => (
                  <div key={i} className="flex items-center justify-between gap-2 py-0.5">
                    <span
                      className={
                        !d.quality_ok
                          ? 'text-orange-400'
                          : d.matched
                            ? 'font-semibold text-emerald-400'
                            : 'font-semibold text-amber-400'
                      }
                    >
                      {!d.quality_ok
                        ? `Rejected (${d.reject_reason})`
                        : d.matched
                          ? `AUTHORISED: ${d.display_name}`
                          : 'UNRECOGNISED — VERIFICATION REQUIRED'}
                    </span>
                    {d.similarity_score != null && (
                      <span className="font-mono text-[10px] text-slate-400">
                        sim={d.similarity_score.toFixed(3)}
                      </span>
                    )}
                  </div>
                ))
              )}
              <p className="mt-1 text-[9px] text-slate-500">
                Similarity = cosine score (not a calibrated probability).
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Enrolled Identity Cards */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-52 animate-pulse rounded-lg bg-[#0F1726]" />
          ))}
        </div>
      ) : identities.length === 0 ? (
        <div className="soc-panel p-12 text-center text-xs text-slate-400">
          No identities registered yet. Add an authorised person above and upload reference photos.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {identities.map((ident) => (
            <IdentityCard
              key={ident.id}
              identity={ident}
              onReload={async () => {
                await load();
                onRefreshParent();
              }}
              onDeleteRequest={() => setDeleteTarget(ident)}
              onNotify={onNotify}
            />
          ))}
        </div>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete Identity & Biometric Data?"
        description={`This will permanently delete "${deleteTarget?.display_name ?? ''}", all of its 128-D face embeddings, and ${deleteTarget?.photo_count ?? 0} stored reference photograph(s) from disk. Historical visitor events keep only their text record.`}
        confirmLabel="Permanently Delete"
        tone="danger"
        onConfirm={handleDeleteConfirm}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};

interface IdentityCardProps {
  identity: IdentityRecord;
  onReload: () => Promise<void>;
  onDeleteRequest: () => void;
  onNotify: (title: string, detail?: string, tone?: 'info' | 'safe' | 'warning' | 'danger') => void;
}

const IdentityCard: React.FC<IdentityCardProps> = ({
  identity,
  onReload,
  onDeleteRequest,
  onNotify,
}) => {
  const [name, setName] = useState(identity.display_name);
  const [code, setCode] = useState(identity.short_code || '');
  const [consent, setConsent] = useState(identity.consent_confirmed);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setName(identity.display_name);
    setCode(identity.short_code || '');
    setConsent(identity.consent_confirmed);
  }, [identity]);

  const handleSaveAndActivate = async () => {
    if (!name.trim() || name.trim().toLowerCase().startsWith('pending person')) {
      onNotify(
        'Enter Real Name First',
        'Please replace the placeholder name with the person’s actual confirmed name.',
        'warning'
      );
      return;
    }
    if (!consent) {
      onNotify(
        'Consent Required',
        'Check the consent confirmation box before activating this identity for recognition.',
        'warning'
      );
      return;
    }
    setBusy(true);
    try {
      await api.updateIdentity(identity.id, {
        display_name: name.trim(),
        short_code: code.trim() || undefined,
        consent_confirmed: true,
        status: 'ACTIVE',
      });
      await onReload();
      onNotify('Identity Activated', `${name.trim()} is now active for local matching.`, 'safe');
    } catch (err) {
      onNotify('Update Failed', (err as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleStatus = async () => {
    setBusy(true);
    try {
      const nextStatus = identity.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
      await api.updateIdentity(identity.id, { status: nextStatus });
      await onReload();
      onNotify(
        nextStatus === 'ACTIVE' ? 'Identity Enabled' : 'Identity Disabled',
        `${identity.display_name} set to ${nextStatus}.`,
        'info'
      );
    } catch (err) {
      onNotify('Status Update Failed', (err as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadPhoto = async (file: File) => {
    setBusy(true);
    try {
      const res = await api.uploadIdentityPhoto(identity.id, file);
      await onReload();
      onNotify(
        'Reference Photo Enrolled',
        `Extracted 128-D embedding (det=${res.det_confidence.toFixed(2)}, blur=${res.blur_score.toFixed(0)}).`,
        'safe'
      );
    } catch (err) {
      onNotify('Photo Rejected', (err as Error).message, 'warning');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleDeletePhoto = async (embeddingId: number) => {
    setBusy(true);
    try {
      await api.deleteIdentityPhoto(identity.id, embeddingId);
      await onReload();
      onNotify('Photo Removed', 'Reference image and embedding deleted.', 'info');
    } catch (err) {
      onNotify('Delete Failed', (err as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const badgeClass =
    identity.status === 'ACTIVE'
      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
      : identity.status === 'PENDING_NAME'
        ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
        : 'border-slate-500/35 bg-slate-500/10 text-slate-400';

  return (
    <div
      className={`soc-panel p-4 space-y-3 ${
        identity.status === 'PENDING_NAME' ? 'border-amber-500/40' : ''
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1B283D] pb-2.5">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[10px] text-slate-500">ID #{identity.id}</span>
          <span className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${badgeClass}`}>
            {identity.status === 'PENDING_NAME' ? 'PENDING NAME & CONSENT' : identity.status}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {identity.status !== 'PENDING_NAME' && (
            <button
              type="button"
              disabled={busy}
              onClick={handleToggleStatus}
              className="inline-flex items-center gap-1 rounded border border-[#263956] bg-[#101929] px-2 py-1 text-[10px] text-slate-300 hover:border-cyan-500/40"
            >
              {identity.status === 'ACTIVE' ? (
                <>
                  <UserX className="h-3 w-3 text-amber-400" /> Disable
                </>
              ) : (
                <>
                  <UserCheck className="h-3 w-3 text-emerald-400" /> Enable
                </>
              )}
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={onDeleteRequest}
            className="inline-flex items-center justify-center rounded border border-red-500/35 bg-red-500/10 p-1 text-red-300 hover:bg-red-500/20"
            title="Delete identity and all biometric records"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Photos Row */}
      <div className="flex flex-wrap items-start gap-2.5">
        {identity.photos.map((p) => (
          <div
            key={p.id}
            className="group relative w-24 overflow-hidden rounded border border-[#263956] bg-[#06090F]"
          >
            <img
              src={resolveMediaUrl(p.image_url)}
              alt={`Reference for ${identity.display_name}`}
              className="h-24 w-24 object-cover"
            />
            <div className="bg-[#080E18] px-1.5 py-1 font-mono text-[9px] text-slate-400 leading-tight">
              <div>det {p.det_confidence.toFixed(2)}</div>
              <div>blur {Math.round(p.blur_score)}</div>
            </div>
            <button
              type="button"
              onClick={() => handleDeletePhoto(p.id)}
              className="absolute right-1 top-1 hidden rounded bg-black/75 p-1 text-red-300 group-hover:block"
              title="Remove photo"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        ))}

        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleUploadPhoto(f);
          }}
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => fileRef.current?.click()}
          className="flex h-24 w-24 flex-col items-center justify-center gap-1 rounded border border-dashed border-[#263956] bg-[#080E18] text-[10px] text-slate-400 transition hover:border-cyan-500/50 hover:text-cyan-300"
        >
          <ImagePlus className="h-5 w-5" />
          Add Photo
        </button>
      </div>

      {/* Metadata Editor */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Confirm real name"
          className="sm:col-span-2 rounded border border-[#263956] bg-[#06090F] px-2.5 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
        />
        <input
          type="text"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Short ID"
          className="rounded border border-[#263956] bg-[#06090F] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            className="accent-emerald-500"
          />
          Consent confirmed
        </label>
        <button
          type="button"
          disabled={busy}
          onClick={handleSaveAndActivate}
          className="inline-flex items-center gap-1.5 rounded border border-emerald-500/45 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
          Save &amp; Activate
        </button>
      </div>
    </div>
  );
};
