import React, { useState, useMemo } from 'react';
import { Member, Meeting, LivestockIgpState, User, MembershipPayment } from '../types';
import { resolveOfficerName } from '../utils/officers';
import { escapeHtml, openPrintDocument } from '../utils/htmlEscape';
import { downloadHtmlAsPdf } from '../utils/pdfExport';
import { computeIgpDividendSummary } from '../utils/igpDividends';
import { AFA_LETTERHEAD_CSS, buildAfaLetterheadHtml } from '../utils/exportHeader';
import { ExportSectionSelector, type ExportSectionOption } from './ExportSectionSelector';
import OfficialPrintPreviewModal from './OfficialPrintPreviewModal';
import {
  Calculator, Printer, FileText, Users, Sparkles, X, AlertTriangle, Briefcase, RefreshCw
} from 'lucide-react';

type DividendPrintSectionId = 'summary' | 'handlers' | 'members' | 'signatories';
const DIVIDEND_PRINT_SECTIONS: readonly ExportSectionOption<DividendPrintSectionId>[] = [
  { id: 'summary', label: 'Pool Summary & 50/30/20 Formula' },
  { id: 'handlers', label: 'Part I: 30% Handlers Payout' },
  { id: 'members', label: 'Part II: 20% Member Dividends' },
  { id: 'signatories', label: 'Signatory Footer' },
];

interface AttendanceDividendCalculatorModalProps {
  isOpen: boolean;
  onClose: () => void;
  members: Member[];
  meetings: Meeting[];
  livestockIgpState: LivestockIgpState;
  currentUser?: User;
  users?: User[];
  /** Only members with settled dues for the year can receive a dividend. */
  membershipPayments?: MembershipPayment[];
  membershipYear?: number;
}

const formatPhp = (amount: number) =>
  `₱${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function AttendanceDividendCalculatorModal({
  isOpen,
  onClose,
  members,
  meetings,
  livestockIgpState,
  users = [],
  membershipPayments = [],
  membershipYear
}: AttendanceDividendCalculatorModalProps) {
  const [selectedProduce, setSelectedProduce] = useState<string>('all');
  const [allowAbsenceThreshold, setAllowAbsenceThreshold] = useState<number>(1); // Minimum required attended meetings
  const [printSections, setPrintSections] = useState<DividendPrintSectionId[]>([
    'summary', 'handlers', 'members', 'signatories',
  ]);
  const [showPayrollPreview, setShowPayrollPreview] = useState<boolean>(false);

  const dividendYear = membershipYear ?? new Date().getFullYear();

  const summary = useMemo(
    () =>
      computeIgpDividendSummary({
        livestockIgpState,
        selectedProduce,
        members,
        meetings,
        membershipPayments,
        dividendYear,
        minAttendanceRequired: allowAbsenceThreshold,
      }),
    [livestockIgpState, selectedProduce, members, meetings, membershipPayments, dividendYear, allowAbsenceThreshold]
  );

  const {
    projects,
    totalRevenue,
    totalExpenses,
    distributableNetIncome,
    associationRollingFund,
    handlersSharePool,
    memberDecemberPool,
    handlerPayouts,
    unassignedHandlerProjects,
    memberRoster,
    hasDeficitProjects,
  } = summary;

  if (!isOpen) return null;

  const scopeLabel = selectedProduce === 'all' ? 'All IGP Projects' : selectedProduce;

  const handlePrintPayroll = (downloadPdf = false) => {
    const handlersSectionHtml = handlerPayouts.length > 0
      ? `
          <h3 style="color:#1B4332; font-size:12px; text-transform:uppercase; margin:16px 0 6px;">
            Part I — 30% IGP Project Handlers Payout Schedule (Equal Split per Project)
          </h3>
          <table>
            <thead>
              <tr>
                <th>No.</th>
                <th>Handler Name</th>
                <th>IGP Project</th>
                <th>Duty / Role</th>
                <th class="text-right">Project Net Income</th>
                <th class="text-right">Project 30% Cut</th>
                <th class="text-right">Active Handlers</th>
                <th class="text-right">Handler Payout (PHP)</th>
                <th>Signature</th>
              </tr>
            </thead>
            <tbody>
              ${handlerPayouts.map((row, idx) => `
                <tr>
                  <td>${idx + 1}</td>
                  <td><strong>${escapeHtml(row.handler.memberName)}</strong></td>
                  <td>${escapeHtml(row.produce)}</td>
                  <td>${escapeHtml(row.handler.roleLabel || 'Handler')}</td>
                  <td class="text-right" style="font-family:monospace;">PHP ${row.projectNetIncome.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                  <td class="text-right" style="font-family:monospace;">PHP ${row.projectHandlersPool.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                  <td class="text-right">${row.activeHandlerCount}</td>
                  <td class="text-right" style="font-weight:900; font-family:monospace; color:#1B4332;">
                    PHP ${row.payoutAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                  <td style="width:140px;"></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        `
      : `
          <div class="formula-note" style="background:#FFFBEB; border-left-color:#D97706;">
            <strong>30% Handlers Cut Notice:</strong> No active project handlers are currently assigned for ${escapeHtml(scopeLabel)}. Assign handlers under the IGP <em>Handlers</em> tab to generate per-handler payout rows.
          </div>
        `;

    const includeSummary = printSections.includes('summary');
    const includeHandlers = printSections.includes('handlers');
    const includeMembers = printSections.includes('members');
    const includeSignatories = printSections.includes('signatories');

    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>AFA - Official Net Income & December Dividend Distribution Sheet</title>
          <style>
            @page { size: landscape; margin: 15mm; }
            body { font-family: 'Inter', system-ui, sans-serif; color: #111; line-height: 1.4; padding: 10px; margin: 0; font-size: 11px; }
            ${AFA_LETTERHEAD_CSS}
            .summary-box { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; background: #FAF8F5; border: 1px solid #D5CFC1; padding: 10px; border-radius: 6px; margin-bottom: 15px; }
            .summary-item h5 { margin: 0; font-size: 8px; text-transform: uppercase; color: #666; }
            .summary-item p { margin: 3px 0 0; font-size: 13px; font-weight: 900; color: #1B4332; font-family: monospace; }
            .formula-note { background: #E8F5E9; border-left: 3px solid #2D6A4F; padding: 8px 12px; margin-bottom: 15px; font-size: 10px; }
            table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
            th, td { border: 1px solid #CCC; padding: 6px 8px; text-align: left; }
            th { background: #1B4332; color: #fff; font-size: 9px; text-transform: uppercase; }
            .text-right { text-align: right; }
            .signatures { display: grid; grid-template-columns: repeat(3, 1fr); gap: 30px; margin-top: 30px; text-align: center; }
            .sign-line { border-top: 1px solid #333; margin-top: 35px; padding-top: 4px; font-weight: bold; font-size: 10px; }
            @media print {
              body { padding: 0; }
            }
          </style>
        </head>
        <body>
          ${buildAfaLetterheadHtml({
            title: `Official IGP Net Income & December Dividend Payroll (${scopeLabel})`,
            subtitle: `Fiscal Year ${dividendYear} • 50% Rolling Capital • 30% Handlers Cut • 20% Member Dividends`,
          })}

          ${includeSummary ? `
          <div class="summary-box">
            <div class="summary-item">
              <h5>Total Gross Sales</h5>
              <p>PHP ${totalRevenue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
            </div>
            <div class="summary-item">
              <h5>Total Project Expenses</h5>
              <p>PHP ${totalExpenses.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
            </div>
            <div class="summary-item">
              <h5>Distributable Net Income</h5>
              <p>PHP ${distributableNetIncome.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
            </div>
            <div class="summary-item">
              <h5>20% December Member Pool</h5>
              <p>PHP ${memberDecemberPool.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
            </div>
          </div>

          <div class="formula-note">
            <strong>Official AFA IGP Distribution Formula (100% of Net Income):</strong>
            <strong>50% Association Rolling Capital</strong> (PHP ${associationRollingFund.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} deposited back for rolling) |
            <strong>30% Project Handlers Cut</strong> (PHP ${handlersSharePool.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} split equally among each project's active handlers) |
            <strong>20% December Member Dividend Pool</strong> (PHP ${memberDecemberPool.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} distributed attendance-weighted every December).
          </div>
          ` : ''}

          ${includeHandlers ? handlersSectionHtml : ''}

          ${includeMembers ? `
          <h3 style="color:#1B4332; font-size:12px; text-transform:uppercase; margin:16px 0 6px;">
            Part II — 20% December Member Dividend Payroll (Attendance-Weighted)
          </h3>
          <table>
            <thead>
              <tr>
                <th>No.</th>
                <th>Member Name</th>
                <th>Sitio Location</th>
                <th>RSBSA Status</th>
                <th>Attendance</th>
                <th>Status</th>
                <th class="text-right">Dividend Share (PHP)</th>
                <th>Signature / Acknowledgement</th>
              </tr>
            </thead>
            <tbody>
              ${memberRoster.map((item, idx) => `
                <tr style="${!item.isEligible ? 'background:#FEE2E2;' : ''}">
                  <td>${idx + 1}</td>
                  <td><strong>${escapeHtml(item.member.name || '')}</strong></td>
                  <td>${escapeHtml(item.member.farmLocation || 'Unassigned')}</td>
                  <td>${escapeHtml(item.member.isRsbsaRegistered ? (item.member.rsbsaNumber || 'RSBSA Registered') : 'Non-RSBSA')}</td>
                  <td>${item.attendedCount} / ${item.totalMeetings} (${item.attendanceRate.toFixed(0)}%)</td>
                  <td><strong>${escapeHtml(item.reason)}</strong></td>
                  <td class="text-right" style="font-weight:900; font-family:monospace; color:${item.isEligible ? '#1B4332' : '#991B1B'}">
                    PHP ${item.finalDividend.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                  <td style="width:160px;"></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
          ` : ''}

          ${includeSignatories ? `
          <div class="signatures">
            <div>
              <div class="sign-line">${escapeHtml(resolveOfficerName(users, 'Treasurer').toUpperCase())}<br/><span style="font-size:9px; font-weight:normal;">Treasurer, AFA</span></div>
            </div>
            <div>
              <div class="sign-line">${escapeHtml(resolveOfficerName(users, 'Auditor').toUpperCase())}<br/><span style="font-size:9px; font-weight:normal;">Auditor, AFA</span></div>
            </div>
            <div>
              <div class="sign-line">${escapeHtml(resolveOfficerName(users, 'President').toUpperCase())}<br/><span style="font-size:9px; font-weight:normal;">President, AFA</span></div>
            </div>
          </div>
          ` : ''}
        </body>
      </html>
    `;
    const filename = `AFA-December-Dividend-Payroll-${dividendYear}`;
    if (downloadPdf) {
      downloadHtmlAsPdf(html, filename, {
        orientation: 'landscape',
        title: `AFA December Patronage Dividend Payroll (${dividendYear})`,
      });
      return;
    }
    openPrintDocument(html, { waitForImages: true, documentTitle: filename });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-sm animate-fade-in overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-5xl w-full max-h-[92vh] flex flex-col shadow-2xl border-2 border-[#1B4332] overflow-hidden text-slate-800">

        {/* MODAL HEADER */}
        <div className="p-4 sm:p-6 bg-[#1B4332] text-white flex justify-between items-center shrink-0 gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 bg-white/10 rounded-2xl shrink-0">
              <Calculator className="w-6 h-6 text-[#95D5B2]" />
            </div>
            <div className="min-w-0">
              <h3 id="dividend-modal-title" className="text-base sm:text-xl font-bold font-display tracking-wide flex flex-wrap items-center gap-2">
                <span>IGP Net Income & December Dividend Calculator</span>
                <span className="text-[10px] bg-emerald-400 text-slate-950 px-2 py-0.5 rounded-full font-black uppercase">
                  50 / 30 / 20 Split
                </span>
              </h3>
              <p className="text-[11px] text-[#D8F3DC] mt-0.5">
                50% Association Rolling Capital • 30% Project Handlers Cut • 20% December Member Dividends
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close dividend engine"
            className="p-2 rounded-full transition-colors cursor-pointer text-[#D8F3DC] hover:text-white bg-white/5 border border-[#52B788]/60 hover:bg-white/15 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* MODAL BODY */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-6 flex-1 text-xs">

          {/* SCOPE FILTER BAR */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-[#FAF8F5] border border-[#D5CFC1] rounded-2xl px-4 py-3">
            <div className="flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-[#1B4332]" />
              <span className="text-[11px] font-black uppercase tracking-wider text-[#1B4332]">IGP Project Scope:</span>
              <select
                value={selectedProduce}
                onChange={(e) => setSelectedProduce(e.target.value)}
                aria-label="Select IGP project scope"
                className="bg-white border border-[#B7CDBB] rounded-xl px-3 py-1.5 text-xs font-bold text-[#1B4332] focus:outline-none focus:border-emerald-600 cursor-pointer"
              >
                <option value="all">All IGP Projects ({projects.length})</option>
                {projects.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
            <div className="text-[11px] text-slate-600 font-semibold">
              Fiscal Year: <span className="font-mono font-black text-[#1B4332]">{dividendYear}</span>
              {hasDeficitProjects && selectedProduce === 'all' && (
                <span className="ml-2 text-amber-800">(Deficit projects contribute ₱0.00 to distributable net)</span>
              )}
            </div>
          </div>

          {/* PRINT / EXPORT SECTIONS PICKER */}
          <ExportSectionSelector
            title="Choose Payroll Sections to Print / Export"
            options={DIVIDEND_PRINT_SECTIONS}
            selected={printSections}
            onChange={setPrintSections}
            compact
          />

          {/* TOP SUMMARY CARDS */}
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl">
              <span className="text-[10px] font-bold text-slate-500 uppercase block">Gross Sales Revenue</span>
              <div className="text-base sm:text-lg font-black text-emerald-800 font-mono tabular-nums mt-0.5">
                {formatPhp(totalRevenue)}
              </div>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl">
              <span className="text-[10px] font-bold text-slate-500 uppercase block">Total Project Expenses</span>
              <div className="text-base sm:text-lg font-black text-rose-700 font-mono tabular-nums mt-0.5">
                {formatPhp(totalExpenses)}
              </div>
            </div>

            <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-2xl col-span-2 md:col-span-1">
              <span className="text-[10px] font-black text-emerald-900 uppercase block">Distributable Net Income</span>
              <div className="text-base sm:text-lg font-black text-emerald-800 font-mono tabular-nums mt-0.5">
                {formatPhp(distributableNetIncome)}
              </div>
            </div>
          </div>

          {/* 3-WAY OFFICIAL ALLOCATION CARDS (50% / 30% / 20% = 100%) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-4 rounded-2xl border border-amber-300 bg-amber-50/70 space-y-1">
              <div className="flex justify-between items-center">
                <span className="text-[10px] font-black text-amber-900 uppercase flex items-center gap-1">
                  <RefreshCw className="w-3.5 h-3.5" />
                  Association Rolling Capital
                </span>
                <span className="text-[11px] font-mono font-black text-amber-800 bg-amber-200/70 px-2 py-0.5 rounded-full">50%</span>
              </div>
              <div className="text-lg font-black text-amber-950 font-mono tabular-nums">
                {formatPhp(associationRollingFund)}
              </div>
              <p className="text-[11px] text-amber-900/80">
                Deposited back into the association for revolving IGP capital.
              </p>
            </div>

            <div className="p-4 rounded-2xl border border-emerald-300 bg-emerald-50/70 space-y-1">
              <div className="flex justify-between items-center">
                <span className="text-[10px] font-black text-emerald-900 uppercase flex items-center gap-1">
                  <Users className="w-3.5 h-3.5" />
                  Handlers Separate Cut
                </span>
                <span className="text-[11px] font-mono font-black text-emerald-800 bg-emerald-200/70 px-2 py-0.5 rounded-full">30%</span>
              </div>
              <div className="text-lg font-black text-emerald-950 font-mono tabular-nums">
                {formatPhp(handlersSharePool)}
              </div>
              <p className="text-[11px] text-emerald-900/80">
                Split equally among each project&apos;s assigned active handlers ({handlerPayouts.length} payout{handlerPayouts.length === 1 ? '' : 's'}).
              </p>
            </div>

            <div className="p-4 rounded-2xl border border-blue-300 bg-blue-50/70 space-y-1">
              <div className="flex justify-between items-center">
                <span className="text-[10px] font-black text-blue-900 uppercase flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5" />
                  December Member Pool
                </span>
                <span className="text-[11px] font-mono font-black text-blue-800 bg-blue-200/70 px-2 py-0.5 rounded-full">20%</span>
              </div>
              <div className="text-lg font-black text-blue-950 font-mono tabular-nums">
                {formatPhp(memberDecemberPool)}
              </div>
              <p className="text-[11px] text-blue-900/80">
                Distributed every December to active, attending association members.
              </p>
            </div>
          </div>

          {/* SECTION 1: 30% PROJECT HANDLERS PAYOUT ROSTER */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap justify-between items-center gap-2">
              <h4 className="font-black text-[#1B4332] text-xs uppercase flex items-center gap-1.5">
                <Users className="w-4 h-4 text-emerald-700" />
                <span>30% IGP Project Handlers Payout Roster ({handlerPayouts.length} Active Assignment{handlerPayouts.length === 1 ? '' : 's'})</span>
              </h4>
              <span className="text-[10px] font-bold text-emerald-900 bg-emerald-100 px-2.5 py-0.5 rounded-full">
                Equal Split per Project
              </span>
            </div>

            {unassignedHandlerProjects.length > 0 && (
              <div className="p-3 rounded-2xl border border-amber-300 bg-amber-50 flex items-start gap-2.5 text-[11px] text-amber-950">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <strong>Unassigned Handlers Cut:</strong> The following profitable project(s) have no active handler assigned yet — assign handlers under the IGP <strong>Handlers</strong> tab:
                  <ul className="list-disc pl-4 mt-1 space-y-0.5">
                    {unassignedHandlerProjects.map((p) => (
                      <li key={p.produce}>
                        <strong>{p.produce}</strong> — 30% cut pool of <span className="font-mono font-black">{formatPhp(p.handlersPool)}</span> awaiting handler assignment.
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {handlerPayouts.length === 0 ? (
              <div className="text-center py-6 bg-[#FAF8F5] border border-dashed border-[#D5CFC1] rounded-2xl px-4">
                <p className="text-xs font-bold text-[#1B4332]">No active handlers assigned for {scopeLabel}</p>
                <p className="text-[11px] text-slate-600 mt-1">
                  Open the <strong>Handlers</strong> tab under each IGP project to assign handlers who will receive that project&apos;s 30% cut.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto border border-emerald-200 rounded-2xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-emerald-50 font-black text-emerald-950 text-[10px] uppercase border-b border-emerald-200">
                    <tr>
                      <th className="p-3">Handler Name</th>
                      <th className="p-3">IGP Project</th>
                      <th className="p-3">Duty / Role</th>
                      <th className="p-3 text-right">Project Net</th>
                      <th className="p-3 text-right">Project 30% Cut</th>
                      <th className="p-3 text-center">Split</th>
                      <th className="p-3 text-right">Handler Payout (PHP)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-semibold">
                    {handlerPayouts.map((row) => (
                      <tr key={row.handler.id} className="hover:bg-emerald-50/40">
                        <td className="p-3 font-bold text-slate-900">{row.handler.memberName}</td>
                        <td className="p-3 text-slate-700">{row.produce}</td>
                        <td className="p-3 text-slate-600">{row.handler.roleLabel || 'Handler'}</td>
                        <td className="p-3 text-right font-mono text-slate-700">{formatPhp(row.projectNetIncome)}</td>
                        <td className="p-3 text-right font-mono text-emerald-800">{formatPhp(row.projectHandlersPool)}</td>
                        <td className="p-3 text-center font-mono text-slate-600">1 / {row.activeHandlerCount}</td>
                        <td className="p-3 text-right font-mono font-black text-sm text-emerald-800">
                          {formatPhp(row.payoutAmount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* ATTENDANCE RULE & CONTROLS BANNER */}
          <div className="p-4 bg-[#FAF8F5] border border-[#D5CFC1] rounded-2xl space-y-3">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
              <div className="space-y-0.5">
                <h4 className="font-black text-[#1B4332] text-xs sm:text-sm uppercase flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-blue-600" />
                  <span>20% December Member Pool — Attendance-Weighted Rule</span>
                </h4>
                <p className="text-[11px] text-slate-600">
                  Members who are <strong>absent from assemblies or did not settle dues</strong> forfeit their share of the 20% December pool. Forfeited shares are <strong>redistributed as an attendance bonus</strong> to active, attending members.
                </p>
              </div>

              {/* Attendance Threshold Control */}
              <div className="flex items-center gap-2 bg-white px-3 py-1.5 rounded-xl border border-slate-200 shrink-0">
                <span className="text-[10px] font-bold text-slate-600 uppercase">Min. Attendance Required:</span>
                <select
                  value={allowAbsenceThreshold}
                  onChange={(e) => setAllowAbsenceThreshold(Number(e.target.value))}
                  className="text-xs font-black text-[#1B4332] bg-transparent focus:outline-none cursor-pointer"
                >
                  <option value={1}>At least 1 Meeting</option>
                  <option value={2}>At least 2 Meetings</option>
                  <option value={3}>At least 3 Meetings</option>
                </select>
              </div>
            </div>
          </div>

          {/* SECTION 2: 20% MEMBER DIVIDEND ROSTER TABLE */}
          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <h4 className="font-black text-slate-800 text-xs uppercase">
                20% December Member Dividend Payroll Roster ({memberRoster.length} Members)
              </h4>
              <span className="text-[10px] text-blue-900 font-bold bg-blue-100 px-2 py-0.5 rounded-full">
                {memberRoster.filter(r => r.isEligible).length} Eligible • {memberRoster.filter(r => !r.isEligible).length} Ineligible
              </span>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-2xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 font-black text-slate-600 text-[10px] uppercase border-b border-slate-200">
                  <tr>
                    <th className="p-3">Member (Farmer Name)</th>
                    <th className="p-3">Sitio Address</th>
                    <th className="p-3">RSBSA Status</th>
                    <th className="p-3">Attendance Record</th>
                    <th className="p-3">Qualification</th>
                    <th className="p-3 text-right">Dividend Share (PHP)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-semibold">
                  {memberRoster.map((item) => (
                    <tr key={item.member.id} className={`hover:bg-slate-50 ${!item.isEligible ? 'bg-rose-50/50' : ''}`}>
                      <td className="p-3 font-bold text-slate-900">
                        <div className="flex items-center gap-1.5">
                          <span>{item.member.name}</span>
                          {item.attendanceBonus > 0 && (
                            <span className="text-[9px] font-black text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded-md" title="Received bonus from absent members">
                              +Bonus
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-3 text-slate-600">{item.member.farmLocation || 'Unassigned'}</td>
                      <td className="p-3">
                        <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${
                          item.member.isRsbsaRegistered ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'
                        }`}>
                          {item.member.isRsbsaRegistered ? 'RSBSA Verified' : 'Unregistered'}
                        </span>
                      </td>
                      <td className="p-3">
                        <div className="space-y-0.5">
                          <span className="font-mono text-slate-700">{item.attendedCount} / {item.totalMeetings} meetings</span>
                          <div className="w-20 bg-slate-200 h-1.5 rounded-full overflow-hidden">
                            <div
                              className={`h-full ${item.attendanceRate >= 75 ? 'bg-emerald-500' : item.attendanceRate >= 50 ? 'bg-amber-500' : 'bg-rose-500'}`}
                              style={{ width: `${item.attendanceRate}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="p-3">
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          item.isEligible ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                        }`}>
                          {item.reason}
                        </span>
                      </td>
                      <td className="p-3 text-right font-mono font-black text-sm">
                        <span className={item.isEligible ? 'text-blue-800' : 'text-slate-400'}>
                          {formatPhp(item.finalDividend)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

        </div>

        {/* MODAL FOOTER */}
        <div className="p-4 sm:p-5 bg-[#FAF8F5] border-t border-[#D5CFC1] flex justify-between items-center shrink-0 gap-2">
          <div className="text-xs text-slate-500 font-bold">
            50% Rolling • 30% Handlers • 20% December Members
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => handlePrintPayroll(true)}
              className="px-4 py-2 bg-[#1B4332] hover:bg-[#143326] text-white rounded-xl font-black text-xs flex items-center gap-1.5 shadow-md cursor-pointer transition-all"
            >
              <FileText className="w-4 h-4" />
              <span>Export PDF</span>
            </button>
            <button
              type="button"
              onClick={() => setShowPayrollPreview(true)}
              className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-black text-xs flex items-center gap-1.5 shadow-md cursor-pointer transition-all"
            >
              <Printer className="w-4 h-4" />
              <span>Preview &amp; Print Payroll</span>
            </button>
          </div>
        </div>

      </div>

      <OfficialPrintPreviewModal
        isOpen={showPayrollPreview}
        onClose={() => setShowPayrollPreview(false)}
        title={`Official IGP Net Income & December Dividend Payroll (${scopeLabel})`}
        subtitle={`Fiscal Year ${dividendYear} • 50% Rolling Capital • 30% Handlers Cut • 20% Member Dividends`}
        filename={`AFA-December-Dividend-Payroll-${dividendYear}`}
        defaultOrientation="landscape"
        controls={
          <ExportSectionSelector
            title="Choose Payroll Sections to Print / Export"
            options={DIVIDEND_PRINT_SECTIONS}
            selected={printSections}
            onChange={setPrintSections}
            compact
          />
        }
        signatories={
          printSections.includes('signatories')
            ? [
                { label: 'Prepared By:', name: resolveOfficerName(users, 'Treasurer'), role: 'Treasurer, AFA' },
                { label: 'Verified By:', name: resolveOfficerName(users, 'Auditor'), role: 'Auditor, AFA' },
                { label: 'Approved & Attested By:', name: resolveOfficerName(users, 'President'), role: 'President, AFA' },
              ]
            : []
        }
      >
        {printSections.includes('summary') && (
          <>
            <div className="afa-doc-kpi-grid">
              <div className="afa-doc-kpi-card">
                <div className="afa-doc-kpi-label">Total Gross Sales</div>
                <div className="afa-doc-kpi-value">PHP {totalRevenue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
              </div>
              <div className="afa-doc-kpi-card">
                <div className="afa-doc-kpi-label">Total Project Expenses</div>
                <div className="afa-doc-kpi-value">PHP {totalExpenses.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
              </div>
              <div className="afa-doc-kpi-card">
                <div className="afa-doc-kpi-label">Distributable Net Income</div>
                <div className="afa-doc-kpi-value">PHP {distributableNetIncome.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
              </div>
              <div className="afa-doc-kpi-card">
                <div className="afa-doc-kpi-label">20% December Member Pool</div>
                <div className="afa-doc-kpi-value">PHP {memberDecemberPool.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
              </div>
            </div>

            <div className="afa-doc-callout">
              <strong>Official AFA IGP Distribution Formula (100% of Net Income):</strong>{' '}
              <strong>50% Association Rolling Capital</strong> (PHP {associationRollingFund.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}) |{' '}
              <strong>30% Project Handlers Cut</strong> (PHP {handlersSharePool.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}) |{' '}
              <strong>20% December Member Dividend Pool</strong> (PHP {memberDecemberPool.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}).
            </div>
          </>
        )}

        {printSections.includes('handlers') && (
          <>
            <h3 className="afa-doc-section-title">Part I — 30% IGP Project Handlers Payout Schedule (Equal Split per Project)</h3>
            {handlerPayouts.length > 0 ? (
              <table className="afa-doc-table">
                <thead>
                  <tr>
                    <th>No.</th>
                    <th>Handler Name</th>
                    <th>IGP Project</th>
                    <th>Duty / Role</th>
                    <th className="num">Project Net</th>
                    <th className="num">30% Cut</th>
                    <th className="num">Handlers</th>
                    <th className="num">Payout (PHP)</th>
                    <th style={{ width: '130px' }}>Signature</th>
                  </tr>
                </thead>
                <tbody>
                  {handlerPayouts.map((row, idx) => (
                    <tr key={`${row.produce}-${row.handler.id}`}>
                      <td>{idx + 1}</td>
                      <td><strong>{row.handler.memberName}</strong></td>
                      <td>{row.produce}</td>
                      <td>{row.handler.roleLabel || 'Handler'}</td>
                      <td className="num">PHP {row.projectNetIncome.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                      <td className="num">PHP {row.projectHandlersPool.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                      <td className="num">{row.activeHandlerCount}</td>
                      <td className="num inc">PHP {row.payoutAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                      <td />
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="afa-doc-callout">No active project handlers are assigned for {scopeLabel}.</p>
            )}
          </>
        )}

        {printSections.includes('members') && (
          <>
            <h3 className="afa-doc-section-title">Part II — 20% December Member Dividend Payroll (Attendance-Weighted)</h3>
            <table className="afa-doc-table">
              <thead>
                <tr>
                  <th>No.</th>
                  <th>Member Name</th>
                  <th>Sitio Location</th>
                  <th>RSBSA Status</th>
                  <th>Attendance</th>
                  <th>Status</th>
                  <th className="num">Dividend Share (PHP)</th>
                  <th style={{ width: '140px' }}>Signature</th>
                </tr>
              </thead>
              <tbody>
                {memberRoster.map((item, idx) => (
                  <tr key={item.member.id} style={!item.isEligible ? { background: '#fef2f2' } : undefined}>
                    <td>{idx + 1}</td>
                    <td><strong>{item.member.name}</strong></td>
                    <td>{item.member.farmLocation || 'Unassigned'}</td>
                    <td>{item.member.isRsbsaRegistered ? (item.member.rsbsaNumber || 'RSBSA Registered') : 'Non-RSBSA'}</td>
                    <td>{item.attendedCount} / {item.totalMeetings} ({item.attendanceRate.toFixed(0)}%)</td>
                    <td><strong>{item.reason}</strong></td>
                    <td className={`num ${item.isEligible ? 'inc' : 'exp'}`}>
                      PHP {item.finalDividend.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td />
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </OfficialPrintPreviewModal>
    </div>
  );
}
