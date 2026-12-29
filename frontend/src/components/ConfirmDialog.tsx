import React from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'warning' | 'danger';
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'warning',
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;

  const btnClass =
    tone === 'danger'
      ? 'bg-red-600 hover:bg-red-500 text-white border-red-500/60'
      : 'bg-amber-600 hover:bg-amber-500 text-slate-950 font-semibold border-amber-400/60';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-lg border border-[#263956] bg-[#0B121E] shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-[#1B283D] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <AlertTriangle
              className={`h-5 w-5 shrink-0 ${
                tone === 'danger' ? 'text-red-400' : 'text-amber-400'
              }`}
            />
            <h3 className="text-sm font-semibold text-slate-100">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="rounded p-1 text-slate-400 transition hover:bg-[#141E30] hover:text-slate-200"
            aria-label="Close dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs leading-relaxed text-slate-300">{description}</p>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-[#1B283D] px-5 py-3">
          <button
            type="button"
            onClick={onCancel}
            className="rounded border border-[#263956] bg-[#101929] px-3.5 py-1.5 text-xs font-medium text-slate-300 transition hover:text-white"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`rounded border px-3.5 py-1.5 text-xs transition ${btnClass}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
