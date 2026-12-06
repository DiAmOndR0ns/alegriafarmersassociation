import React, { useEffect, useState } from 'react';
import { AlertTriangle, Trash2, X } from 'lucide-react';

export interface PermanentDeleteModalProps {
  isOpen: boolean;
  entityLabel: string;
  recordTitle: string;
  recordSubtitle?: string;
  archivedDate?: string;
  archivedBy?: string;
  archiveReason?: string;
  cascadeWarning?: string;
  confirmationKeyword?: string;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}

export default function PermanentDeleteModal({
  isOpen,
  entityLabel,
  recordTitle,
  recordSubtitle,
  archivedDate,
  archivedBy,
  archiveReason,
  cascadeWarning,
  confirmationKeyword = 'DELETE',
  onConfirm,
  onClose,
}: PermanentDeleteModalProps) {
  const [reason, setReason] = useState('');
  const [typedKeyword, setTypedKeyword] = useState('');

  useEffect(() => {
    if (isOpen) {
      setReason('');
      setTypedKeyword('');
    }
  }, [isOpen, recordTitle]);

  if (!isOpen) return null;

  const isReasonValid = reason.trim().length >= 3;
  const isKeywordValid = typedKeyword.trim() === confirmationKeyword;
  const canSubmit = isReasonValid && isKeywordValid;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    onConfirm(reason.trim());
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="permanent-delete-modal-title"
    >
      <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl border-2 border-rose-600 overflow-hidden text-slate-800">
        <div className="p-5 bg-rose-700 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5 text-amber-200" />
            </div>
            <div className="min-w-0">
              <h3 id="permanent-delete-modal-title" className="text-base font-black truncate text-white">
                Permanently Delete {entityLabel}
              </h3>
              <p className="text-[11px] font-semibold text-rose-100">
                President Action • Irreversible Database Removal
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close permanent delete dialog"
            className="p-1.5 rounded-full text-rose-100 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 space-y-1">
            <p className="text-[10px] font-black uppercase tracking-wider text-rose-700">
              Archived {entityLabel}
            </p>
            <p className="text-sm font-black text-rose-950 break-words">{recordTitle}</p>
            {recordSubtitle && (
              <p className="text-xs text-rose-800 break-words">{recordSubtitle}</p>
            )}
            {(archivedDate || archivedBy) && (
              <p className="text-[11px] text-rose-700/90 pt-1">
                Archived {archivedDate ? `on ${archivedDate}` : ''}
                {archivedBy ? ` by ${archivedBy}` : ''}
                {archiveReason ? ` — "${archiveReason}"` : ''}
              </p>
            )}
          </div>

          <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300 text-xs text-amber-950 leading-relaxed">
            <strong className="font-black block mb-0.5">Warning: This cannot be undone.</strong>
            {cascadeWarning ||
              'This will permanently erase this record from PostgreSQL and cannot be recovered. An immutable audit log entry will be recorded.'}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="perm-delete-reason"
              className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-700"
            >
              Audit Reason (required)
            </label>
            <input
              id="perm-delete-reason"
              type="text"
              required
              minLength={3}
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why permanent removal is required..."
              className="w-full px-3.5 py-2.5 text-xs bg-[#FAF8F5] border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:border-rose-600"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="perm-delete-confirm-keyword"
              className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-700"
            >
              Type <span className="font-mono font-black text-rose-700">{confirmationKeyword}</span> to confirm
            </label>
            <input
              id="perm-delete-confirm-keyword"
              type="text"
              autoComplete="off"
              value={typedKeyword}
              onChange={(e) => setTypedKeyword(e.target.value)}
              placeholder={confirmationKeyword}
              className="w-full px-3.5 py-2.5 text-xs font-mono font-bold bg-[#FAF8F5] border border-slate-300 rounded-xl text-rose-900 focus:outline-none focus:border-rose-600"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="px-4 py-2 rounded-xl text-xs font-black text-white bg-rose-700 hover:bg-rose-800 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete Permanently</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
