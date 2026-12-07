import React, { useEffect, useState } from 'react';
import { Archive, EyeOff, ShieldCheck, X } from 'lucide-react';

export interface ArchiveRecordModalProps {
  isOpen: boolean;
  entityLabel: string;
  recordTitle: string;
  recordSubtitle?: string;
  impactNote?: string;
  mode?: 'archive' | 'hide';
  onConfirm: (reason: string) => void;
  onClose: () => void;
}

export default function ArchiveRecordModal({
  isOpen,
  entityLabel,
  recordTitle,
  recordSubtitle,
  impactNote,
  mode = 'archive',
  onConfirm,
  onClose,
}: ArchiveRecordModalProps) {
  const [reason, setReason] = useState('');
  const isHideMode = mode === 'hide';

  useEffect(() => {
    if (isOpen) setReason('');
  }, [isOpen, recordTitle]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onConfirm(reason.trim());
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="archive-modal-title"
    >
      <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl border border-amber-200 overflow-hidden text-slate-800">
        <div className="p-5 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-amber-100 border border-amber-300 flex items-center justify-center shrink-0">
              {isHideMode ? (
                <EyeOff className="w-5 h-5 text-amber-800" />
              ) : (
                <Archive className="w-5 h-5 text-amber-800" />
              )}
            </div>
            <div className="min-w-0">
              <h3 id="archive-modal-title" className="text-base font-black text-amber-950 truncate">
                {isHideMode ? `Hide ${entityLabel}` : `Archive ${entityLabel}`}
              </h3>
              <p className="text-[11px] font-semibold text-amber-800">
                {isHideMode
                  ? 'Hidden from public & member boards — recoverable anytime from Hidden Notices'
                  : 'Safe removal — recoverable anytime from Archived Records'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isHideMode ? 'Close hide dialog' : 'Close archive dialog'}
            className="p-1.5 rounded-full text-amber-800/70 hover:text-amber-950 hover:bg-amber-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
            <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">
              Selected {entityLabel}
            </p>
            <p className="text-sm font-black text-slate-900 break-words">{recordTitle}</p>
            {recordSubtitle && (
              <p className="text-xs text-slate-600 break-words">{recordSubtitle}</p>
            )}
          </div>

          <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <p className="text-xs text-emerald-900 leading-relaxed">
              {impactNote ||
                'This record will be hidden from active lists and public pages, while all historical references and audit logs remain intact. You can restore it anytime.'}
            </p>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="archive-reason-input"
              className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-600"
            >
              {isHideMode ? 'Reason for hiding (optional)' : 'Reason for archiving (optional)'}
            </label>
            <textarea
              id="archive-reason-input"
              rows={2}
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                isHideMode
                  ? 'e.g., Notice expired, superseded by an updated advisory...'
                  : 'e.g., Duplicate entry, member resigned, event superseded...'
              }
              className="w-full px-3.5 py-2.5 text-xs bg-[#FAF8F5] border border-slate-300 rounded-xl text-slate-800 focus:outline-none focus:border-amber-600 resize-none"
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
              className="px-4 py-2 rounded-xl text-xs font-black text-white bg-amber-600 hover:bg-amber-700 shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              {isHideMode ? <EyeOff className="w-3.5 h-3.5" /> : <Archive className="w-3.5 h-3.5" />}
              <span>{isHideMode ? `Hide ${entityLabel}` : 'Move to Archive'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
