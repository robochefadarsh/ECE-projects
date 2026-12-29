import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ImagePlus,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
} from 'lucide-react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { vapi } from '../../services/virtualApi';
import type { VirtualIdentity, VirtualSnapshot } from '../../types/virtual';

interface VirtualRegistryPageProps {
  onRefresh: () => void;
  onNotify: (title: string, detail?: string, tone?: 'info' | 'safe' | 'warning' | 'danger') => void;
}

export const VirtualRegistryPage: React.FC<VirtualRegistryPageProps> = ({
  onRefresh,
  onNotify,
}) => {
  const [identities, setIdentities] = useState<VirtualIdentity[]>([]);
  const [galleryCount, setGalleryCount] = useState(0);
  const [model, setModel] = useState<VirtualSnapshot['recognition']['model'] | null>(null);
  const [loading, setLoading] = useState(true);
  const [delTarget, setDelTarget] = useState<VirtualIdentity | null>(null);

  const [newName, setNewName] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newConsent, setNewConsent] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await vapi.listIdentities();
      setIdentities(res.identities);
      setGalleryCount(res.active_gallery_embeddings);
      setModel(res.model);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    await vapi.createIdentity({
      display_name: newName.trim(),
      short_code: newCode.trim() || undefined,
      consent_confirmed: newConsent,
    });
    setNewName('');
    setNewCode('');
    setNewConsent(false);
    await load();
    onRefresh();
    onNotify('Identity Added', 'Upload clear reference photos to generate 128-D embeddings.', 'safe');
  };

  const pending = identities.filter((i) => i.status === 'PENDING_NAME').length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-mono text-sm font-bold uppercase tracking-wider text-slate-100">
            Identity Registry ({identities.length} records • {galleryCount} active embeddings)
          </h2>
          <p className="text-[11px] text-slate-400">
            Four authorised reference photos staged without invented names. Confirm each person&apos;s real name and consent to enable live webcam recognition.
          </p>
        </div>
        <button onClick={load} className="inline-flex items-center gap-1.5 rounded border border-[#263956] bg-[#101929] px-3 py-1.5 text-xs text-slate-200">
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      <div className="flex items-start gap-2.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 p-3 text-[11px] text-cyan-100">
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
        <div>
          <strong>Local Only:</strong> Processed offline with{' '}
          <code>{model?.detector_model || 'YuNet'}</code> +{' '}
          <code>{model?.recognizer_model || 'SFace'}</code>. No photographs leave your laptop and no age, gender, ethnicity, or emotion is inferred.
        </div>
      </div>

      {pending > 0 && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
          <strong>{pending} identity slot(s) await your confirmation.</strong> Enter each person&apos;s real name, check consent, and click <strong>Save &amp; Activate</strong>.
        </div>
      )}

      <form onSubmit={handleCreate} className="soc-panel p-4 flex flex-col gap-3 md:flex-row md:items-end">
        <div className="flex-1">
          <label className="mb-1 flex items-center gap-1.5 text-[11px] text-slate-300">
            <UserPlus className="h-3.5 w-3.5 text-cyan-400" /> New Authorised Person Name
          </label>
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Enter real name"
            className="w-full rounded border border-[#263956] bg-[#06090F] px-3 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
          />
        </div>
        <div className="w-full md:w-36">
          <label className="mb-1 block text-[11px] text-slate-300">Short ID</label>
          <input
            value={newCode}
            onChange={(e) => setNewCode(e.target.value)}
            placeholder="AUTH-05"
            className="w-full rounded border border-[#263956] bg-[#06090F] px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
          />
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 pb-1.5 text-[11px] text-slate-300">
          <input type="checkbox" checked={newConsent} onChange={(e) => setNewConsent(e.target.checked)} className="accent-emerald-500" />
          Consent
        </label>
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1.5 rounded border border-cyan-500/50 bg-cyan-600/20 px-4 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-600/30"
        >
          <Plus className="h-3.5 w-3.5" /> Add
        </button>
      </form>

      {loading ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="h-48 animate-pulse rounded-lg bg-[#0F1726]" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {identities.map((id) => (
            <SlotCard
              key={id.id}
              identity={id}
              onReload={async () => {
                await load();
                onRefresh();
              }}
              onDelete={() => setDelTarget(id)}
              onNotify={onNotify}
            />
          ))}
        </div>
      )}

      <ConfirmDialog
        open={delTarget !== null}
        title="Delete Identity & Biometric Embeddings?"
        description={`Permanently delete "${delTarget?.display_name ?? ''}" and ${delTarget?.photo_count ?? 0} stored reference photo(s) from disk.`}
        confirmLabel="Delete Permanently"
        tone="danger"
        onConfirm={async () => {
          const t = delTarget;
          setDelTarget(null);
          if (!t) return;
          await vapi.deleteIdentity(t.id);
          await load();
          onRefresh();
          onNotify('Identity Deleted', `Removed ${t.display_name} and biometric files.`, 'info');
        }}
        onCancel={() => setDelTarget(null)}
      />
    </div>
  );
};

const SlotCard: React.FC<{
  identity: VirtualIdentity;
  onReload: () => Promise<void>;
  onDelete: () => void;
  onNotify: (title: string, detail?: string, tone?: 'info' | 'safe' | 'warning' | 'danger') => void;
}> = ({ identity, onReload, onDelete, onNotify }) => {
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

  const activate = async () => {
    if (!name.trim() || name.toLowerCase().includes('(unnamed)')) {
      onNotify('Enter Real Name', 'Replace the placeholder name before activating.', 'warning');
      return;
    }
    if (!consent) {
      onNotify('Consent Required', 'Confirm consent before enabling recognition for this person.', 'warning');
      return;
    }
    setBusy(true);
    try {
      await vapi.updateIdentity(identity.id, {
        display_name: name.trim(),
        short_code: code.trim() || undefined,
        consent_confirmed: true,
        status: 'ACTIVE',
      });
      await onReload();
      onNotify('Identity Activated', `${name.trim()} is now live in the recognition gallery.`, 'safe');
    } catch (err) {
      onNotify('Activation Failed', (err as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const toggle = async () => {
    setBusy(true);
    try {
      const next = identity.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
      await vapi.updateIdentity(identity.id, { status: next });
      await onReload();
    } catch (err) {
      onNotify('Update Failed', (err as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const upload = async (file: File) => {
    setBusy(true);
    try {
      await vapi.uploadIdentityPhoto(identity.id, file);
      await onReload();
      onNotify('Reference Photo Added', 'Extracted 128-D SFace embedding locally.', 'safe');
    } catch (err) {
      onNotify('Photo Rejected', (err as Error).message, 'warning');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className={`soc-panel p-4 space-y-3 ${identity.status === 'PENDING_NAME' ? 'border-amber-500/40' : ''}`}>
      <div className="flex items-center justify-between gap-2 border-b border-[#1B283D] pb-2">
        <span
          className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${
            identity.status === 'ACTIVE'
              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
              : identity.status === 'PENDING_NAME'
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                : 'border-slate-500/35 bg-slate-500/10 text-slate-400'
          }`}
        >
          #{identity.id} • {identity.status === 'PENDING_NAME' ? 'AWAITING NAME' : identity.status}
        </span>
        <div className="flex items-center gap-1.5">
          {identity.status !== 'PENDING_NAME' && (
            <button onClick={toggle} disabled={busy} className="inline-flex items-center gap-1 rounded border border-[#263956] bg-[#101929] px-2 py-1 text-[10px] text-slate-200">
              {identity.status === 'ACTIVE' ? <><UserX className="h-3 w-3 text-amber-400" /> Disable</> : <><UserCheck className="h-3 w-3 text-emerald-400" /> Enable</>}
            </button>
          )}
          <button onClick={onDelete} disabled={busy} className="rounded border border-red-500/35 bg-red-500/10 p-1 text-red-300 hover:bg-red-500/20">
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {identity.photos.map((p) => (
          <div key={p.id} className="group relative w-24 overflow-hidden rounded border border-[#263956] bg-[#06090F]">
            <img src={p.image_url} alt={identity.display_name} className="h-24 w-24 object-cover" />
            <div className="bg-[#080E18] px-1.5 py-0.5 font-mono text-[9px] text-slate-400">
              det {p.det_confidence.toFixed(2)} • b {Math.round(p.blur_score)}
            </div>
            <button
              onClick={() => vapi.deleteIdentityPhoto(identity.id, p.id).then(onReload)}
              className="absolute right-1 top-1 hidden rounded bg-black/75 p-1 text-red-300 group-hover:block"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        ))}
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
        <button
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          className="flex h-24 w-24 flex-col items-center justify-center gap-1 rounded border border-dashed border-[#263956] bg-[#080E18] text-[10px] text-slate-400 hover:border-cyan-500/50 hover:text-cyan-300"
        >
          <ImagePlus className="h-5 w-5" /> Add Photo
        </button>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Real name"
          className="sm:col-span-2 rounded border border-[#263956] bg-[#06090F] px-2.5 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
        />
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Short ID"
          className="rounded border border-[#263956] bg-[#06090F] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="accent-emerald-500" />
          Consent confirmed
        </label>
        <button
          onClick={activate}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded border border-emerald-500/45 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
          Save &amp; Activate
        </button>
      </div>
    </div>
  );
};
