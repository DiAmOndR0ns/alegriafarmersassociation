import React, { useState } from 'react';
import { Member, User } from '../types';
import { openPrintDocument } from '../utils/htmlEscape';
import { DEFAULT_MEMBERSHIP_DUES } from '../utils/membership';
import {
  buildMemberIdPrintHtml,
  OfficialMemberIdCardPair,
} from './OfficialMemberIdCard';
import { Printer, X, Award } from 'lucide-react';

interface MemberIdBadgeModalProps {
  isOpen: boolean;
  onClose: () => void;
  member: Member | null;
  allMembers?: Member[];
  users?: User[];
  membershipYear?: number;
  duesAmount?: number;
}

export default function MemberIdBadgeModal({
  isOpen,
  onClose,
  member,
  allMembers = [],
  users = [],
  membershipYear = new Date().getFullYear(),
  duesAmount = DEFAULT_MEMBERSHIP_DUES,
}: MemberIdBadgeModalProps) {
  const [printMode, setPrintMode] = useState<'single' | 'all'>('single');
  const [previewZoom, setPreviewZoom] = useState(1);

  if (!isOpen || !member) return null;

  const handlePrint = () => {
    const membersToPrint =
      printMode === 'all' && allMembers.length > 0 ? allMembers : [member];

    openPrintDocument(
      buildMemberIdPrintHtml({
        members: membersToPrint,
        users,
        membershipYear,
        duesAmount,
      }),
      { waitForImages: true }
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-sm animate-fade-in overflow-y-auto">
      <div className="bg-white rounded-3xl max-h-[calc(100dvh-1.5rem)] max-w-3xl w-full flex flex-col shadow-2xl border-2 border-[#1B4332] overflow-hidden text-slate-800">
        {/* MODAL HEADER */}
        <div className="p-4 sm:p-5 bg-[#1B4332] text-white flex justify-between items-center shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-white/10 rounded-xl">
              <Award className="w-5 h-5 text-[#95D5B2]" />
            </div>
            <div>
              <h3 className="text-base font-black font-display tracking-wide text-white">
                Official Farmer Registration Badge (Front &amp; Back)
              </h3>
              <p className="text-[11px] text-[#D8F3DC]">
                AFA Member ID, RSBSA Basic Sector Credentials &amp; Officer Signatories
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 hover:bg-white/10 rounded-full transition-colors cursor-pointer text-slate-300 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* MODAL BODY: UNIFIED FRONT & BACK ID CARD PREVIEW */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 bg-[#FAF8F5] text-[#1B4332]">
          {/* PREVIEW ZOOM CONTROLS */}
          <div className="flex items-center justify-between gap-2 text-xs no-print">
            <span className="text-[11px] font-bold text-[#4A5A52]">
              Matches the exact Front &amp; Back ID card shown in the Member Portal
            </span>
            <div className="flex items-center gap-2">
              <span className="font-bold text-[#18372D]">Preview zoom</span>
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() =>
                  setPreviewZoom((value) =>
                    Math.max(0.75, Number((value - 0.1).toFixed(2)))
                  )
                }
                className="rounded-lg border border-[#D5CFC1] bg-white px-2 py-1 font-bold text-[#18372D] cursor-pointer"
              >
                −
              </button>
              <span className="min-w-12 text-center font-mono text-[#18372D]">
                {Math.round(previewZoom * 100)}%
              </span>
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() =>
                  setPreviewZoom((value) =>
                    Math.min(1.4, Number((value + 0.1).toFixed(2)))
                  )
                }
                className="rounded-lg border border-[#D5CFC1] bg-white px-2 py-1 font-bold text-[#18372D] cursor-pointer"
              >
                +
              </button>
              <button
                type="button"
                onClick={() => setPreviewZoom(1)}
                className="rounded-lg border border-[#D5CFC1] bg-white px-2 py-1 font-bold text-[#18372D] cursor-pointer"
              >
                Reset
              </button>
            </div>
          </div>

          <div className="overflow-auto max-h-[58vh] pb-2">
            <div
              style={{
                transform: `scale(${previewZoom})`,
                transformOrigin: 'top center',
              }}
            >
              <OfficialMemberIdCardPair
                member={member}
                users={users}
                membershipYear={membershipYear}
                duesAmount={duesAmount}
                variant="preview"
              />
            </div>
          </div>

          {/* PRINT CONTROLS */}
          <div className="p-3 bg-white rounded-xl border border-slate-200 space-y-2 text-xs">
            <label className="font-bold text-[#1B4332] uppercase text-[10px] block">
              Print Selection:
            </label>
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2 cursor-pointer font-bold text-[#1B4332]">
                <input
                  type="radio"
                  name="printMode"
                  checked={printMode === 'single'}
                  onChange={() => setPrintMode('single')}
                  className="accent-[#1B4332]"
                />
                <span>Print Single Badge ({member.name.split(' ')[0]})</span>
              </label>

              {allMembers.length > 1 && (
                <label className="flex items-center gap-2 cursor-pointer font-bold text-[#1B4332]">
                  <input
                    type="radio"
                    name="printMode"
                    checked={printMode === 'all'}
                    onChange={() => setPrintMode('all')}
                    className="accent-[#1B4332]"
                  />
                  <span>Print All ({allMembers.length} Members Batch)</span>
                </label>
              )}
            </div>
          </div>
        </div>

        {/* MODAL FOOTER */}
        <div className="shrink-0 p-4 bg-white border-t border-[#B7CDBB] flex justify-between items-center">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-bold text-[#1B4332] hover:bg-[#EAF4EC] rounded-xl transition-colors cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="px-5 py-2 bg-[#1B4332] hover:bg-[#143326] text-white rounded-xl font-black text-xs flex items-center gap-2 shadow-md cursor-pointer transition-all"
          >
            <Printer className="w-4 h-4" />
            <span>Print Member ID Badge</span>
          </button>
        </div>
      </div>
    </div>
  );
}
