import React, { useEffect, useMemo, useState } from 'react';
import {
  Member, Meeting, Resolution, FinancialTransaction, SystemLog, Announcement,
  AssociationActivity, AssociationAchievement, InventoryItem, LivestockIgpState,
  OfficerRole, OrganizationFund, User, Product, DelegationRequest,
  MembershipPayment
} from '../types';
import { INITIAL_FUNDS } from '../initialData';
import { resolveOfficerName, resolveOfficerRoster } from '../utils/officers';
import { getSurname } from '../utils/names';
import { getTreasurerReportRange, getTreasurerReportRows } from '../utils/treasurerReport';
import { getInitialFund } from '../utils/fundBalance';
import PresidentReport, {
  buildReportData,
  buildPresidentReportPrintHtml,
  PRESIDENT_REPORT_SECTIONS,
  ALL_PRESIDENT_REPORT_SECTIONS,
  type PresidentReportSectionId,
} from './PresidentReport';
import AuditorOfficialReport, {
  buildAuditorReportData,
  buildAuditorReportPrintHtml,
  AUDITOR_REPORT_SECTIONS,
  ALL_AUDITOR_REPORT_SECTIONS,
  type AuditorReportSectionId,
} from './AuditorReport';
import AFAMemberLists from './AFAMemberLists';
import OfficialPrintPreviewModal from './OfficialPrintPreviewModal';
import { ExportSectionSelector, type ExportSectionOption } from './ExportSectionSelector';
import { AFA_LETTERHEAD_CSS, buildAfaLetterheadHtml } from '../utils/exportHeader';

type TreasurerActivitySectionId = 'totals' | 'ledger' | 'remarks';
const TREASURER_ACTIVITY_SECTIONS: readonly ExportSectionOption<TreasurerActivitySectionId>[] = [
  { id: 'totals', label: 'Category Totals Summary' },
  { id: 'ledger', label: 'Detailed Records Table' },
  { id: 'remarks', label: 'Officer Remarks' },
];

type SecretarySummarySectionId = 'membership' | 'sitios' | 'resolutions' | 'meetings' | 'remarks';
const SECRETARY_SUMMARY_SECTIONS: readonly ExportSectionOption<SecretarySummarySectionId>[] = [
  { id: 'membership', label: '1. Membership & RSBSA Stats' },
  { id: 'sitios', label: '2. Sitio Breakdown' },
  { id: 'resolutions', label: '3. Legislative Resolutions' },
  { id: 'meetings', label: '4. General Assembly Meetings' },
  { id: 'remarks', label: 'Officer Remarks' },
];

type PioSectionId = 'announcements_summary' | 'broadcasts' | 'activities_summary' | 'activities_log' | 'outcomes' | 'remarks';
const PIO_REPORT_SECTIONS: readonly ExportSectionOption<PioSectionId>[] = [
  { id: 'announcements_summary', label: '1. Advisories Summary' },
  { id: 'broadcasts', label: '2. Bulletin Broadcasts' },
  { id: 'activities_summary', label: '3–4. Activities Summary & Breakdown' },
  { id: 'activities_log', label: '5. Complete Activities Log' },
  { id: 'outcomes', label: '6. Documented Outcomes' },
  { id: 'remarks', label: 'Officer Remarks' },
];

type VpSectionId = 'overview' | 'remarks';
const VP_REPORT_SECTIONS: readonly ExportSectionOption<VpSectionId>[] = [
  { id: 'overview', label: '1. Executive & Committee Summary' },
  { id: 'remarks', label: 'Officer Remarks' },
];
import { getDerivedMemberStatus } from '../utils/membership';
import { downloadBlobFile, openPrintDocument } from '../utils/htmlEscape';
import { downloadHtmlAsPdf } from '../utils/pdfExport';
import {
  Printer, Download, X, FileText, ShieldCheck, Coins,
  Wallet, Database, Layers, CheckCircle2, AlertCircle, Eye, Users
} from 'lucide-react';

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}[character] as string));

const csvCell = (value: string | number) => {
  const str = String(value ?? '');
  // Neutralize spreadsheet formula injection (DDE / Excel / Calc formulas starting with =, +, -, @, tab, or CR).
  const safe = /^[\t\r]*[=+\-@]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
};

interface OfficerReportModalProps {
  currentRole: OfficerRole;
  users: User[];
  members: Member[];
  meetings: Meeting[];
  resolutions: Resolution[];
  transactions: FinancialTransaction[];
  announcements: Announcement[];
  activities?: AssociationActivity[];
  achievements?: AssociationAchievement[];
  inventory?: InventoryItem[];
  products?: Product[];
  logs: SystemLog[];
  funds?: OrganizationFund[];
  livestockIgp?: LivestockIgpState;
  delegationRequests?: DelegationRequest[];
  membershipPayments?: MembershipPayment[];
  membershipYear?: number;
  onClose: () => void;
  onDownloadBackup?: () => void;
}

export default function OfficerReportModal({
  currentRole,
  users: rawUsers,
  members: rawMembers,
  meetings: rawMeetings,
  resolutions: rawResolutions,
  transactions: rawTransactions,
  announcements: rawAnnouncements,
  activities: rawActivities = [],
  achievements: rawAchievements = [],
  inventory: rawInventory = [],
  products: rawProducts = [],
  funds: rawFunds = INITIAL_FUNDS,
  livestockIgp: rawLivestockIgp,
  delegationRequests = [],
  membershipPayments = [],
  membershipYear,
  onClose,
  onDownloadBackup
}: OfficerReportModalProps) {
  const users = useMemo(() => rawUsers.filter(u => !u.isArchived), [rawUsers]);
  const members = useMemo(() => rawMembers.filter(m => !m.isArchived), [rawMembers]);
  const meetings = useMemo(() => rawMeetings.filter(m => !m.isArchived), [rawMeetings]);
  const resolutions = useMemo(() => rawResolutions.filter(r => !r.isArchived), [rawResolutions]);
  const transactions = useMemo(() => rawTransactions.filter(t => !t.isArchived), [rawTransactions]);
  const announcements = useMemo(() => rawAnnouncements.filter(a => !a.isArchived), [rawAnnouncements]);
  const activities = useMemo(() => rawActivities.filter(a => !a.isArchived), [rawActivities]);
  const achievements = useMemo(() => rawAchievements.filter(a => !a.isArchived), [rawAchievements]);
  const inventory = useMemo(() => rawInventory.filter(i => !i.isArchived), [rawInventory]);
  const products = useMemo(() => rawProducts.filter(p => !p.isArchived), [rawProducts]);
  const funds = useMemo(() => rawFunds.filter(f => !f.isArchived), [rawFunds]);
  const livestockIgp = useMemo<LivestockIgpState | undefined>(() => {
    if (!rawLivestockIgp) return undefined;
    return {
      ...rawLivestockIgp,
      expenses: (rawLivestockIgp.expenses || []).filter(e => !e.isArchived),
      sales: (rawLivestockIgp.sales || []).filter(s => !s.isArchived),
      projectHandlers: (rawLivestockIgp.projectHandlers || []).filter(h => !h.isArchived),
    };
  }, [rawLivestockIgp]);
  const isPresident = currentRole === 'President';
  // Non-presidents are strictly locked to their own officer role report
  const [reportDate, setReportDate] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  });
  const [reportPeriod, setReportPeriod] = useState<'day' | 'week' | 'month'>('day');
  const [reportKind, setReportKind] = useState<'all' | 'income' | 'expenses' | 'livestock-sales'>('all');
  const [reportCategory, setReportCategory] = useState('all');
  const [customRemarks, setCustomRemarks] = useState<string>('');
  const [presidentReportYear, setPresidentReportYear] = useState<number>(() => new Date().getFullYear());
  const [customHighlightsText, setCustomHighlightsText] = useState<string>('');
  const [customPlansText, setCustomPlansText] = useState<string>('');
  const [presidentClosingLine, setPresidentClosingLine] = useState<string>(
    () => `LONG LIVE OUR FARMERS, Welcome ${new Date().getFullYear() + 1}!`
  );
  const [showLetterheadPreview, setShowLetterheadPreview] = useState<boolean>(false);
  const [showMemberLists, setShowMemberLists] = useState<boolean>(false);
  const [showOfficialPreview, setShowOfficialPreview] = useState<boolean>(false);

  // Per-role section selectors (officers choose exactly what to print / export)
  const [presidentSections, setPresidentSections] = useState<PresidentReportSectionId[]>(() => [
    ...ALL_PRESIDENT_REPORT_SECTIONS,
  ]);
  const [auditorSections, setAuditorSections] = useState<AuditorReportSectionId[]>(() => [
    ...ALL_AUDITOR_REPORT_SECTIONS,
  ]);
  const [treasurerActivitySections, setTreasurerActivitySections] = useState<TreasurerActivitySectionId[]>(
    ['totals', 'ledger', 'remarks']
  );
  const [secretarySections, setSecretarySections] = useState<SecretarySummarySectionId[]>(
    ['membership', 'sitios', 'resolutions', 'meetings', 'remarks']
  );
  const [pioSections, setPioSections] = useState<PioSectionId[]>(
    ['announcements_summary', 'broadcasts', 'activities_summary', 'activities_log', 'outcomes', 'remarks']
  );
  const [vpSections, setVpSections] = useState<VpSectionId[]>(['overview', 'remarks']);

  // Every officer can export only the report for their assigned role.
  const activeReportRole = currentRole;
  const isTreasurerReport = ['Treasurer', 'Assistant_Treasurer'].includes(activeReportRole);
  const isSecretaryReport = activeReportRole === 'Secretary' || activeReportRole === 'Assistant_Secretary';
  const resolvedMembershipYear = membershipYear ?? new Date().getFullYear();

  // Unified DOLE-letterhead President Executive Report data (single source of truth)
  const presidentReportData = useMemo(() => {
    const parsedHighlights = customHighlightsText
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean);
    const parsedPlans = customPlansText
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean);
    return buildReportData({
      year: presidentReportYear,
      generatedDate: reportDate,
      users,
      members,
      meetings,
      resolutions,
      transactions,
      announcements,
      activities,
      achievements,
      inventory,
      products,
      livestockIgp,
      delegationRequests,
      membershipPayments,
      highlights: parsedHighlights,
      plans: parsedPlans,
      closingLine: presidentClosingLine.trim() || undefined,
      customRemarks: customRemarks.trim() || undefined,
    });
  }, [
    presidentReportYear, reportDate, users, members, meetings, resolutions, transactions,
    announcements, activities, achievements, inventory, products, livestockIgp,
    delegationRequests, membershipPayments, customHighlightsText,
    customPlansText, presidentClosingLine, customRemarks
  ]);

  const auditorReportData = useMemo(() => {
    const parsedYear = Number(String(reportDate || '').slice(0, 4)) || new Date().getFullYear();
    return buildAuditorReportData({
      year: parsedYear,
      generatedDate: reportDate,
      users,
      transactions,
      funds,
      inventory,
      livestockIgp,
      activities,
      meetings,
      customRemarks: customRemarks.trim() || undefined,
    });
  }, [reportDate, users, transactions, funds, inventory, livestockIgp, activities, meetings, customRemarks]);
  const reportAnchorDate = reportDate || new Date().toISOString().split('T')[0];
  const treasurerReportRange = (() => {
    try {
      return getTreasurerReportRange(reportAnchorDate, reportPeriod);
    } catch {
      return getTreasurerReportRange(new Date().toISOString().split('T')[0], reportPeriod);
    }
  })();
  const treasurerCategoryRows = getTreasurerReportRows(transactions, livestockIgp, treasurerReportRange, reportKind);
  const treasurerCategories = Array.from(new Set(treasurerCategoryRows.map(row => row.category))).sort((a, b) => a.localeCompare(b));
  const treasurerReportRows = treasurerCategoryRows.filter(row => reportCategory === 'all' || row.category === reportCategory);
  const treasurerReportTotal = treasurerReportRows.reduce((sum, row) => sum + row.amount, 0);

  useEffect(() => {
    if (reportCategory !== 'all' && !treasurerCategories.includes(reportCategory)) setReportCategory('all');
  }, [reportCategory, treasurerCategories.join('|')]);

  // Calculations for Financials
  let totalIncome = 0;
  let totalExpense = 0;
  const incomeCategoryTotals: Record<string, number> = {};
  const expenseCategoryTotals: Record<string, number> = {};
  const fundExpenseBreakdown: Record<string, number> = {};
  const fundIncomeBreakdown: Record<string, number> = {};

  transactions.forEach(t => {
    const budgetSource = t.fundSource || 'Unspecified';
    if (t.type === 'income') {
      totalIncome += t.amount;
      incomeCategoryTotals[t.category] = (incomeCategoryTotals[t.category] || 0) + t.amount;
      fundIncomeBreakdown[budgetSource] = (fundIncomeBreakdown[budgetSource] || 0) + t.amount;
    } else {
      totalExpense += t.amount;
      expenseCategoryTotals[t.category] = (expenseCategoryTotals[t.category] || 0) + t.amount;
      fundExpenseBreakdown[budgetSource] = (fundExpenseBreakdown[budgetSource] || 0) + t.amount;
    }
  });

  const netBalance = totalIncome - totalExpense;
  const auditedCount = transactions.filter(t => t.auditedStatus === 'Audited').length;
  const flaggedCount = transactions.filter(t => t.auditedStatus === 'Flagged').length;
  const unauditedCount = transactions.filter(t => !t.auditedStatus || t.auditedStatus === 'Unaudited').length;
  const auditComplianceRate = transactions.length > 0 ? ((auditedCount / transactions.length) * 100).toFixed(1) : '100.0';

  const livestockExpensesTotal = (livestockIgp?.expenses || []).reduce((sum, e) => sum + e.amount, 0);
  const livestockSalesTotal = (livestockIgp?.sales || []).reduce((sum, s) => sum + s.revenue, 0);
  const livestockNet = livestockSalesTotal - livestockExpensesTotal;

  // Calculations for Members (derived from annual dues ledger for accuracy)
  const activeMembers = members.filter(
    m => getDerivedMemberStatus(m, membershipPayments, resolvedMembershipYear) === 'Active'
  );
  const inactiveMembers = members.filter(
    m => getDerivedMemberStatus(m, membershipPayments, resolvedMembershipYear) !== 'Active'
  );

  // Calculations for PIO Activities
  const activitiesByStatus: Record<string, number> = {};
  activities.forEach(a => {
    const s = a.status || 'Scheduled';
    activitiesByStatus[s] = (activitiesByStatus[s] || 0) + 1;
  });
  const activitiesByCategory: Record<string, number> = {};
  activities.forEach(a => {
    const c = a.category || 'Other';
    activitiesByCategory[c] = (activitiesByCategory[c] || 0) + 1;
  });
  const completedActivities = activities.filter(a => a.status === 'Completed');
  const upcomingActivities = activities.filter(a => a.status === 'Scheduled' || a.status === 'In Progress');
  const totalActivityAttendees = completedActivities.reduce((sum, a) => sum + (a.attendeesCount || 0), 0);

  // Calculations for Auditor Inventory Registry (Auditor holds inventory custody — no Property Custodian)
  const inventoryGood = inventory.filter(i => i.condition === 'Good').length;
  const inventoryNeedsRepair = inventory.filter(i => i.condition === 'Needs Repair').length;
  const inventoryDamagedLost = inventory.filter(i => i.condition === 'Damaged' || i.condition === 'Lost').length;
  const inventoryByCategory: Record<string, number> = {};
  inventory.forEach(i => {
    const c = i.category || 'Other';
    inventoryByCategory[c] = (inventoryByCategory[c] || 0) + i.quantity;
  });
  const sitioCounts: Record<string, number> = {};
  members.forEach(m => {
    const s = m.farmLocation || 'Unassigned';
    sitioCounts[s] = (sitioCounts[s] || 0) + 1;
  });

  // Consolidated report of the members: take the SURNAME from each farmer's stored
  // full name and order the roster alphabetically by surname.
  const membersBySurname = [...members].sort((a, b) =>
    getSurname(a.name).localeCompare(getSurname(b.name)) || a.name.localeCompare(b.name)
  );

  // Officer names — resolved LIVE from the officer accounts in the system.
  // No hardcoded names: documents always reflect the actual delegated officers.
  const getOfficerNameByRole = (r: OfficerRole) => resolveOfficerName(users, r);

  // Printable / direct PDF report handler
  const handlePrint = (downloadPdf = false) => {
    const titleMap: Record<OfficerRole, string> = {
      Treasurer: "TREASURER'S OFFICIAL FINANCIAL & CASH FLOW REPORT",
      Assistant_Treasurer: "ASSISTANT TREASURER'S FINANCIAL & CASH FLOW REPORT",
      Auditor: "AUDITOR'S FINANCIAL OVERSIGHT & COMPLIANCE REPORT",
      Secretary: "SECRETARY'S MEMBERSHIP & LEGISLATIVE MINUTES REPORT",
      Assistant_Secretary: "ASSISTANT SECRETARY'S MEMBERSHIP & LEGISLATIVE MINUTES REPORT",
      Board_Member: "BOARD MEMBER'S POLICY & RESOLUTION REPORT",
      President: "PRESIDENT'S CONSOLIDATED EXECUTIVE SUMMARY OF ALL OFFICER REPORTS",
      Vice_President: "VICE PRESIDENT'S EXECUTIVE ADMINISTRATION REPORT",
      PIO: "PUBLIC INFORMATION OFFICER (PIO) COMMUNICATIONS & ACTIVITIES REPORT"
    };

    const docTitle = titleMap[activeReportRole] || 'AFA OFFICIAL OFFICER REPORT';
    const pdfFilename =
      activeReportRole === 'President'
        ? `AFA-President-Executive-Report-${presidentReportData.year}`
        : activeReportRole === 'Auditor'
          ? `AFA-Auditor-Report-${auditorReportData.year}`
          : isTreasurerReport
            ? `AFA-Treasurer-Report-${reportPeriod}-${reportAnchorDate}`
            : `AFA-${activeReportRole}-Report-${reportDate}`;

    const emitReport = (
      html: string,
      opts: { waitForImages?: boolean; orientation?: 'portrait' | 'landscape' } = {}
    ) => {
      if (downloadPdf) {
        downloadHtmlAsPdf(html, pdfFilename, {
          orientation: opts.orientation,
          title: docTitle,
        });
        return;
      }
      openPrintDocument(html, {
        waitForImages: opts.waitForImages,
        documentTitle: pdfFilename,
      });
    };

    if (activeReportRole === 'President') {
      emitReport(buildPresidentReportPrintHtml(presidentReportData, presidentSections), {
        waitForImages: true,
        orientation: 'portrait',
      });
      return;
    }

    if (activeReportRole === 'Auditor') {
      emitReport(buildAuditorReportPrintHtml(auditorReportData, auditorSections), {
        waitForImages: true,
        orientation: 'portrait',
      });
      return;
    }

    if (isTreasurerReport) {
      const reportRowsHtml = treasurerReportRows.map(row => `
        <tr>
          <td>${escapeHtml(row.date)}</td>
          <td>${escapeHtml(row.type)}</td>
          <td>${escapeHtml(row.category)}</td>
          <td>${escapeHtml(row.fundSource)}</td>
          <td>${escapeHtml(row.description)}</td>
          <td>${escapeHtml(row.recordedBy)}</td>
          <td class="amount">PHP ${row.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
        </tr>
      `).join('');
      const categoryTotals = new Map<string, number>();
      treasurerReportRows.forEach(row => categoryTotals.set(row.category, (categoryTotals.get(row.category) || 0) + row.amount));
      const categorySummaryHtml = Array.from(categoryTotals, ([category, amount]) => `
        <tr><td>${escapeHtml(category)}</td><td class="amount">PHP ${amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td></tr>
      `).join('');
      const reportTypeLabel = reportKind === 'all' ? 'All transactions' :
        reportKind === 'income' ? 'Income only' :
        reportKind === 'expenses' ? 'Expenses only' : 'Livestock sale proceeds';
      const showTotals = treasurerActivitySections.includes('totals');
      const showLedger = treasurerActivitySections.includes('ledger');
      const showRemarks = treasurerActivitySections.includes('remarks');

      emitReport(`<!doctype html>
        <html>
          <head>
            <title>${escapeHtml(docTitle)} - ${escapeHtml(treasurerReportRange.label)}</title>
            <style>
              @page { size: landscape; margin: 14mm; }
              body { font-family: Arial, Helvetica, sans-serif; color: #17251d; font-size: 12px; }
              ${AFA_LETTERHEAD_CSS}
              h2 { font-size: 15px; margin: 14px 0 8px; color: #1b4332; }
              .meta { margin: 12px 0; padding: 10px; background: #f0f5f1; border-radius: 6px; }
              table { width: 100%; border-collapse: collapse; margin: 8px 0 18px; }
              th, td { border: 1px solid #87978b; padding: 7px; text-align: left; vertical-align: top; }
              th { background: #e6eee8; }
              .amount { text-align: right; white-space: nowrap; }
              .empty { padding: 16px; text-align: center; border: 1px solid #87978b; }
              @media print { tr { break-inside: avoid; } }
            </style>
          </head>
          <body>
            ${buildAfaLetterheadHtml({ title: docTitle, subtitle: `Period: ${treasurerReportRange.label}` })}
            <div class="meta">
              <strong>Period:</strong> ${escapeHtml(treasurerReportRange.label)} &nbsp; | &nbsp;
              <strong>Report type:</strong> ${escapeHtml(reportTypeLabel)} &nbsp; | &nbsp;
              <strong>Category:</strong> ${escapeHtml(reportCategory === 'all' ? 'All categories' : reportCategory)}<br />
              <strong>Prepared by:</strong> ${escapeHtml(getOfficerNameByRole(activeReportRole))} &nbsp; | &nbsp;
              <strong>Records:</strong> ${treasurerReportRows.length} &nbsp; | &nbsp;
              <strong>Total amount:</strong> PHP ${treasurerReportTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </div>
            ${showTotals ? `
            <h2>Totals by category</h2>
            ${categorySummaryHtml
              ? `<table><thead><tr><th>Category</th><th class="amount">Total (PHP)</th></tr></thead><tbody>${categorySummaryHtml}</tbody></table>`
              : '<p class="empty">No records match the selected period and filters.</p>'}
            ` : ''}
            ${showLedger ? `
            <h2>Detailed records</h2>
            ${reportRowsHtml
              ? `<table><thead><tr><th>Date</th><th>Type</th><th>Category</th><th>Registered fund source</th><th>Description</th><th>Recorded by</th><th class="amount">Amount</th></tr></thead><tbody>${reportRowsHtml}</tbody></table>`
              : '<p class="empty">No records to print.</p>'}
            ` : ''}
            ${showRemarks && customRemarks ? `<p><strong>Remarks:</strong> ${escapeHtml(customRemarks).replace(/\n/g, '<br />')}</p>` : ''}
            <p>Generated ${escapeHtml(new Date().toLocaleString())} · Figures are from the registered treasury ledger and livestock records.</p>
          </body>
        </html>`, { orientation: 'landscape', waitForImages: true });
      return;
    }

    let contentHtml = '';

    if (activeReportRole === 'Treasurer' || activeReportRole === 'Assistant_Treasurer') {
      contentHtml = `
        <div class="section-title">1. FINANCIAL OVERVIEW & GENERAL CASH BALANCE</div>
        <table>
          <tr><th>Financial Ledger Category</th><th>Amount (PHP)</th><th>Budget Status / Remarks</th></tr>
          <tr><td><strong>Total Association Income / Receipts</strong></td><td class="income">+ PHP ${totalIncome.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td><td>Dues, Donations, Livelihood & Sales</td></tr>
          <tr><td><strong>Total Association Expenditures</strong></td><td class="expense">- PHP ${totalExpense.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td><td>Disbursed Operating & Capital Costs</td></tr>
          <tr style="background:#f1f5f9;"><td><strong>NET GENERAL CASH BALANCE</strong></td><td><strong>PHP ${netBalance.toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong></td><td><strong>Revolving Liquid Balance</strong></td></tr>
        </table>

        <div class="section-title">2. REGISTERED ORGANIZATION FUND ACCOUNTS & SOURCE OF BUDGET ALLOCATIONS</div>
        <p style="font-size: 10px; color: #475569; margin-bottom: 8px;">
          The table below indicates the official treasury accounts and funding programs from which all project budgets and operational expenditures are drawn:
        </p>
        <table>
          <thead>
            <tr>
              <th>Fund Code</th>
              <th>Fund Account / Program Name</th>
              <th>Origin / Sponsoring Agency</th>
              <th>Allocated Capital (PHP)</th>
              <th>Live Audited Balance (PHP)</th>
              <th>Custodian</th>
            </tr>
          </thead>
          <tbody>
            ${funds.map(f => `
              <tr>
                <td><strong>${f.code}</strong></td>
                <td><strong>${f.name}</strong><br/><span style="font-size: 8.5px; color:#64748b;">${f.description}</span></td>
                <td>${f.code.includes('DOLE') ? 'DOLE Region VII' : f.code.includes('SLP') ? 'DSWD-SLP / LGU' : f.code.includes('ATI') ? 'ATI-RTC VII' : f.code.includes('FCCT') ? 'FCCT Cooperative Bank' : f.code.includes('DISP') ? '5% Statutory Reserve Pool' : 'AFA Member Equity'}</td>
                <td>PHP ${getInitialFund(f).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                <td style="color: #065f46; font-weight: bold;">PHP ${f.currentBalance.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                <td>${f.custodian}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>

        <div class="section-title">3. WHERE BUDGET WAS TAKEN FROM (EXPENDITURES DISBURSED BY FUND SOURCE)</div>
        <table>
          <thead>
            <tr>
              <th>Budget / Fund Source Taken From</th>
              <th>Funding / Allocation Purpose</th>
              <th>Total Disbursed (PHP)</th>
              <th>Accounting Proportion</th>
            </tr>
          </thead>
          <tbody>
            ${Object.entries(fundExpenseBreakdown).map(([source, amt]) => `
              <tr>
                <td><strong>${source}</strong></td>
                <td>${source.includes('DOLE') ? 'Livestock stock, feeds & infrastructure' : source.includes('SLP') || source.includes('GF') ? 'General association operations & meeting logistics' : source.includes('ATI') ? 'Training & farmer capacity development' : source.includes('DISP') ? 'Mortality insurance & medical replacements' : 'Operational disbursements'}</td>
                <td class="expense">PHP ${amt.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                <td>${totalExpense > 0 ? ((amt / totalExpense) * 100).toFixed(1) : '0.0'}%</td>
              </tr>
            `).join('') || '<tr><td colspan="4">No fund disbursements recorded.</td></tr>'}
          </tbody>
        </table>

        <div class="section-title">4. ITEMIZATION OF REVENUE & EXPENDITURES BY CATEGORY</div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
          <div>
            <h4 style="font-size: 10px; margin: 0 0 4px 0; color: #065f46; text-transform: uppercase;">Income by Category</h4>
            <table>
              <tr><th>Income Category</th><th>Total Received</th></tr>
              ${Object.entries(incomeCategoryTotals).map(([cat, amt]) => `
                <tr><td>${cat}</td><td>PHP ${amt.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td></tr>
              `).join('') || '<tr><td colspan="2">No income entries.</td></tr>'}
            </table>
          </div>
          <div>
            <h4 style="font-size: 10px; margin: 0 0 4px 0; color: #991b1b; text-transform: uppercase;">Expenditures by Category</h4>
            <table>
              <tr><th>Expense Category</th><th>Total Disbursed</th></tr>
              ${Object.entries(expenseCategoryTotals).map(([cat, amt]) => `
                <tr><td>${cat}</td><td>PHP ${amt.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td></tr>
              `).join('') || '<tr><td colspan="2">No expense entries.</td></tr>'}
            </table>
          </div>
        </div>

        <div class="section-title">5. DETAILED TRANSACTION LEDGER (WITH BUDGET SOURCE TRACEABILITY)</div>
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Type</th>
              <th>Category</th>
              <th>Budget / Fund Source Taken From</th>
              <th>Description / Purpose</th>
              <th>Recorded By</th>
              <th>Amount</th>
              <th>Audit Status</th>
            </tr>
          </thead>
          <tbody>
            ${transactions.map(t => `
              <tr>
                <td>${t.date}</td>
                <td><span class="${t.type}">${t.type.toUpperCase()}</span></td>
                <td>${t.category}</td>
                <td><strong style="color: #0f766e;">${t.fundSource || 'Unspecified'}</strong></td>
                <td>${t.description}</td>
                <td>${t.recordedBy}</td>
                <td class="${t.type === 'income' ? 'income' : 'expense'}">PHP ${t.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                <td>${t.auditedStatus || 'Unaudited'}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
    } else if (activeReportRole === 'Secretary' || activeReportRole === 'Assistant_Secretary') {
      const hasSec = (id: SecretarySummarySectionId) => secretarySections.includes(id);
      contentHtml = `
        ${hasSec('membership') ? `
        <div class="section-title">1. MEMBERSHIP ROSTER & RSBSA REGISTRATION STATISTICS</div>
        <table>
          <tr><th>Secretariat Metric</th><th>Count</th><th>Remarks</th></tr>
          <tr><td>Total Active Registered Members</td><td style="color: green; font-weight: bold;">${activeMembers.length} Members</td><td>Eligible for 20% December Member Dividends (50/30/20 IGP Split) & Seeds</td></tr>
          <tr><td>Inactive / On-Leave Members</td><td>${inactiveMembers.length} Members</td><td>For active roster reactivation</td></tr>
          <tr style="background:#f1f5f9;"><td><strong>Total Registered Association Roster</strong></td><td><strong>${members.length} Members</strong></td><td><strong>SEC & RSBSA Official Roster</strong></td></tr>
        </table>
        ` : ''}

        ${hasSec('sitios') ? `
        <div class="section-title">2. SITIO LOCATION BREAKDOWN</div>
        <table>
          <tr><th>Sitio Community Location</th><th>Registered Farmer Count</th><th>Coverage Rate</th></tr>
          ${Object.entries(sitioCounts).map(([sitio, count]) => `
            <tr><td>${escapeHtml(sitio)}</td><td>${count} Members</td><td>${members.length > 0 ? ((count / members.length) * 100).toFixed(1) : '0.0'}%</td></tr>
          `).join('')}
        </table>
        ` : ''}

        ${hasSec('resolutions') ? `
        <div class="section-title">3. LEGISLATIVE RESOLUTIONS & BUDGET APPROVALS SUMMARY</div>
        <table>
          <thead>
            <tr><th>Res #</th><th>Title</th><th>Status</th><th>Moved By</th><th>Seconded By</th><th>Votes (Favor - Against - Abstain)</th></tr>
          </thead>
          <tbody>
            ${resolutions.map(r => `
              <tr>
                <td><strong>${escapeHtml(r.resolutionNumber)}</strong></td>
                <td>${escapeHtml(r.title)}</td>
                <td><span class="${r.status === 'Approved' ? 'income' : 'expense'}">${escapeHtml(r.status)}</span></td>
                <td>${escapeHtml(r.movedBy)}</td>
                <td>${escapeHtml(r.secondedBy)}</td>
                <td>${r.voteInFavor} - ${r.voteAgainst} - ${r.voteAbstain}</td>
              </tr>
            `).join('') || '<tr><td colspan="6">No resolutions recorded.</td></tr>'}
          </tbody>
        </table>
        ` : ''}

        ${hasSec('meetings') ? `
        <div class="section-title">4. GENERAL ASSEMBLY MEETINGS LOG</div>
        <table>
          <thead>
            <tr><th>Date</th><th>Title / Assembly</th><th>Location</th><th>Attendees Count</th></tr>
          </thead>
          <tbody>
            ${meetings.map(m => `
              <tr>
                <td>${escapeHtml(m.date)}</td>
                <td>${escapeHtml(m.title)}</td>
                <td>${escapeHtml(m.location)}</td>
                <td>${m.attendanceCount} Members Present</td>
              </tr>
            `).join('') || '<tr><td colspan="4">No meetings logged.</td></tr>'}
          </tbody>
        </table>
        ` : ''}
      `;
    } else if (activeReportRole === 'PIO') {
      const hasPio = (id: PioSectionId) => pioSections.includes(id);
      contentHtml = `
        ${hasPio('announcements_summary') ? `
        <div class="section-title">1. PUBLIC ANNOUNCEMENTS & ADVISORIES SUMMARY</div>
        <table>
          <tr><th>Metric</th><th>Count</th></tr>
          <tr><td>Total Bulletins Published</td><td>${announcements.length} Announcement(s)</td></tr>
          <tr><td>High Priority Advisories</td><td>${announcements.filter(a => a.priority === 'High').length} Bulletins</td></tr>
        </table>
        ` : ''}

        ${hasPio('broadcasts') ? `
        <div class="section-title">2. RECENT BULLETIN BROADCASTS</div>
        <table>
          <thead>
            <tr><th>Date Posted</th><th>Category</th><th>Title</th><th>Priority</th><th>Posted By</th></tr>
          </thead>
          <tbody>
            ${announcements.map(a => `
              <tr>
                <td>${escapeHtml(a.datePosted)}</td>
                <td>${escapeHtml(a.category)}</td>
                <td><strong>${escapeHtml(a.title)}</strong></td>
                <td>${escapeHtml(a.priority)}</td>
                <td>${escapeHtml(a.postedBy)}</td>
              </tr>
            `).join('') || '<tr><td colspan="5">No announcements recorded.</td></tr>'}
          </tbody>
        </table>
        ` : ''}

        ${hasPio('activities_summary') ? `
        <div class="section-title">3. ASSOCIATION ACTIVITIES & EVENTS SUMMARY</div>
        <table>
          <tr><th>Activity Metric</th><th>Count</th></tr>
          <tr><td>Total Activities Documented</td><td>${activities.length} Activity/ies</td></tr>
          <tr><td>Completed Activities</td><td>${completedActivities.length} Event(s)</td></tr>
          <tr><td>Upcoming / In-Progress Activities</td><td>${upcomingActivities.length} Event(s)</td></tr>
          <tr><td>Total Attendees (Completed Activities)</td><td>${totalActivityAttendees} Participants</td></tr>
        </table>

        <div class="section-title">4. ACTIVITIES BY STATUS & CATEGORY</div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
          <div>
            <h4 style="font-size: 10px; margin: 0 0 4px 0; color: #065f46; text-transform: uppercase;">By Status</h4>
            <table>
              <tr><th>Status</th><th>Count</th></tr>
              ${Object.entries(activitiesByStatus).map(([st, cnt]) => `
                <tr><td>${escapeHtml(st)}</td><td>${cnt} Event(s)</td></tr>
              `).join('') || '<tr><td colspan="2">No activities recorded.</td></tr>'}
            </table>
          </div>
          <div>
            <h4 style="font-size: 10px; margin: 0 0 4px 0; color: #065f46; text-transform: uppercase;">By Category</h4>
            <table>
              <tr><th>Category</th><th>Count</th></tr>
              ${Object.entries(activitiesByCategory).map(([cat, cnt]) => `
                <tr><td>${escapeHtml(cat)}</td><td>${cnt} Event(s)</td></tr>
              `).join('') || '<tr><td colspan="2">No activities recorded.</td></tr>'}
            </table>
          </div>
        </div>
        ` : ''}

        ${hasPio('activities_log') ? `
        <div class="section-title">5. COMPLETE ASSOCIATION ACTIVITIES LOG</div>
        <table>
          <thead>
            <tr><th>Date</th><th>Time</th><th>Title</th><th>Category</th><th>Location</th><th>Status</th><th>Organizer</th><th>Attendees</th></tr>
          </thead>
          <tbody>
            ${activities.map(a => `
              <tr>
                <td>${escapeHtml(a.scheduledDate)}</td>
                <td>${escapeHtml(a.scheduledTime)}</td>
                <td><strong>${escapeHtml(a.title)}</strong></td>
                <td>${escapeHtml(a.category)}</td>
                <td>${escapeHtml(a.location)}</td>
                <td>${escapeHtml(a.status)}</td>
                <td>${escapeHtml(a.organizer)}</td>
                <td>${a.attendeesCount ?? 0}</td>
              </tr>
            `).join('') || '<tr><td colspan="8">No activities recorded.</td></tr>'}
          </tbody>
        </table>
        ` : ''}

        ${hasPio('outcomes') ? `
        <div class="section-title">6. DOCUMENTED ACTIVITY OUTCOMES & NOTES</div>
        <table>
          <thead>
            <tr><th>Activity</th><th>Documented Outcome / Notes</th></tr>
          </thead>
          <tbody>
            ${activities.filter(a => a.documentedNotes).map(a => `
              <tr>
                <td><strong>${escapeHtml(a.title)}</strong></td>
                <td>${escapeHtml(a.documentedNotes || '')}</td>
              </tr>
            `).join('') || '<tr><td colspan="2">No documented activity outcomes recorded.</td></tr>'}
          </tbody>
        </table>
        ` : ''}
      `;
    } else if (activeReportRole === 'Vice_President') {
      const hasVp = (id: VpSectionId) => vpSections.includes(id);
      contentHtml = hasVp('overview') ? `
        <div class="section-title">1. VICE PRESIDENT ADMINISTRATION & COMMITTEE REPORT</div>
        <table>
          <tr><th>Executive Metric</th><th>Current Status</th></tr>
          <tr><td>Total Registered Farmer Members</td><td><strong>${members.length} Members (${activeMembers.length} Active)</strong></td></tr>
          <tr><td>General Fund Financial Health</td><td><strong>PHP ${netBalance.toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong></td></tr>
          <tr><td>Committees Supervised</td><td>6 Active Operational Units</td></tr>
          <tr><td>Passed Resolutions Oversight</td><td>${resolutions.filter(r => r.status === 'Approved').length} Approved Resolutions</td></tr>
        </table>
      ` : '';
    }

    const includeRemarks =
      isSecretaryReport
        ? secretarySections.includes('remarks')
        : activeReportRole === 'PIO'
          ? pioSections.includes('remarks')
          : activeReportRole === 'Vice_President'
            ? vpSections.includes('remarks')
            : true;

    const remarksBlock = includeRemarks && customRemarks ? `
      <div class="section-title">OFFICER REMARKS & SPECIAL NOTES</div>
      <div style="background:#f8fafc; border: 1px solid #cbd5e1; padding: 12px; border-radius: 8px; font-size: 11px; font-style: italic; margin-bottom: 20px;">
        "${escapeHtml(customRemarks).replace(/\n/g, '<br/>')}"
      </div>
    ` : '';

    emitReport(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>${escapeHtml(docTitle)}</title>
          <style>
            @page { size: A4; margin: 15mm; }
            body { font-family: 'Helvetica Neue', Arial, sans-serif; font-size: 11px; color: #1e293b; line-height: 1.5; padding: 10px; }
            ${AFA_LETTERHEAD_CSS}
            .meta-bar { display: flex; justify-content: space-between; font-size: 10px; color: #475569; margin-bottom: 15px; background: #f8fafc; padding: 8px 12px; border-radius: 6px; border: 1px solid #e2e8f0; }
            .section-title { font-size: 11px; font-weight: 800; text-transform: uppercase; color: #0f766e; margin-top: 18px; margin-bottom: 8px; border-bottom: 1px solid #cbd5e1; padding-bottom: 3px; }
            table { width: 100%; border-collapse: collapse; margin-bottom: 15px; font-size: 10px; }
            th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
            th { background-color: #f1f5f9; color: #334155; font-weight: bold; text-transform: uppercase; font-size: 9px; }
            .income { color: #166534; font-weight: bold; }
            .expense { color: #991b1b; font-weight: bold; }
            .signature-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; margin-top: 40px; page-break-inside: avoid; }
            .sig-box { text-align: center; font-size: 10px; }
            .sig-line { border-bottom: 1px solid #334155; margin-bottom: 4px; height: 35px; }
            .sig-name { font-weight: bold; color: #0f172a; text-transform: uppercase; }
            .sig-title { color: #64748b; font-size: 9px; }
            .seal-stamp { text-align: center; margin-top: 25px; font-size: 9px; color: #94a3b8; font-style: italic; }
          </style>
        </head>
        <body>
          ${buildAfaLetterheadHtml({ title: docTitle, subtitle: 'Official LGU & DOLE Registry Report' })}

          <div class="meta-bar">
            <span><strong>Date Generated:</strong> ${escapeHtml(reportDate)}</span>
            <span><strong>Prepared By:</strong> ${escapeHtml(getOfficerNameByRole(activeReportRole))} (${escapeHtml(activeReportRole)})</span>
            <span><strong>Status:</strong> Official Certified Record</span>
          </div>

          ${contentHtml}

          ${remarksBlock}

          <div class="signature-grid">
            <div class="sig-box">
              <div class="sig-line"></div>
              <div class="sig-name">${escapeHtml(getOfficerNameByRole(activeReportRole))}</div>
              <div class="sig-title">Preparing Officer (${escapeHtml(activeReportRole)})</div>
            </div>

            <div class="sig-box">
              <div class="sig-line"></div>
              <div class="sig-name">${escapeHtml(getOfficerNameByRole('Auditor'))}</div>
              <div class="sig-title">Auditor Verification</div>
            </div>

            <div class="sig-box">
              <div class="sig-line"></div>
              <div class="sig-name">${escapeHtml(getOfficerNameByRole('President'))}</div>
              <div class="sig-title">President (Approved & Attested)</div>
            </div>
          </div>

          <div class="seal-stamp">
            *** Certified Official Report of the Alegria Farmers Association (AFA) - Barangay Alegria, Tuburan, Cebu ***
          </div>
        </body>
      </html>
    `, { orientation: 'portrait', waitForImages: true });
  };

  // CSV Export handler
  const handleExportCSV = () => {
    const csvRows: string[] = [];

    if (isTreasurerReport) {
      const reportTypeLabel = reportKind === 'all' ? 'All transactions' :
        reportKind === 'income' ? 'Income only' :
        reportKind === 'expenses' ? 'Expenses only' : 'Livestock sale proceeds';
      csvRows.push('AFA OFFICIAL TREASURER ACTIVITY REPORT');
      csvRows.push(`Period,${csvCell(treasurerReportRange.label)}`);
      csvRows.push(`Report Type,${csvCell(reportTypeLabel)}`);
      csvRows.push(`Category,${csvCell(reportCategory === 'all' ? 'All categories' : reportCategory)}`);
      csvRows.push(`Prepared By,${csvCell(getOfficerNameByRole(activeReportRole))}`);
      csvRows.push(`Record Count,${treasurerReportRows.length}`);
      csvRows.push(`Total Amount (PHP),${treasurerReportTotal.toFixed(2)}`);
      csvRows.push('');
      csvRows.push('TOTALS BY CATEGORY');
      csvRows.push('Category,Amount (PHP)');
      const categoryTotals = new Map<string, number>();
      treasurerReportRows.forEach(row => categoryTotals.set(row.category, (categoryTotals.get(row.category) || 0) + row.amount));
      categoryTotals.forEach((amount, category) => csvRows.push(`${csvCell(category)},${amount.toFixed(2)}`));
      csvRows.push('');
      csvRows.push('Date,Type,Category,Registered Fund Source,Description,Recorded By,Amount (PHP)');
      treasurerReportRows.forEach(row => {
        csvRows.push([
          csvCell(row.date),
          csvCell(row.type),
          csvCell(row.category),
          csvCell(row.fundSource),
          csvCell(row.description),
          csvCell(row.recordedBy),
          row.amount.toFixed(2)
        ].join(','));
      });

      downloadBlobFile(
        ['\uFEFF', csvRows.join('\n')],
        `AFA_Treasurer_Report_${reportPeriod}_${reportAnchorDate}.csv`,
        'text/csv;charset=utf-8;'
      );
      return;
    }

    if (activeReportRole === 'Treasurer' || activeReportRole === 'Assistant_Treasurer') {
      csvRows.push('AFA OFFICIAL TREASURER FINANCIAL REPORT');
      csvRows.push(`Date Generated,${reportDate}`);
      csvRows.push(`Prepared By,${getOfficerNameByRole('Treasurer')}`);
      csvRows.push('');
      csvRows.push('1. FINANCIAL SUMMARY');
      csvRows.push(`Total Income (PHP),${totalIncome.toFixed(2)}`);
      csvRows.push(`Total Expenditures (PHP),${totalExpense.toFixed(2)}`);
      csvRows.push(`Net Balance (PHP),${netBalance.toFixed(2)}`);
      csvRows.push('');
      csvRows.push('2. REGISTERED ORGANIZATION FUND ACCOUNTS & SOURCE OF BUDGET ALLOCATIONS (WHERE BUDGET WAS TAKEN FROM)');
      csvRows.push('Fund Code,Fund Account Name,Funding Origin / Source,Allocated Capital (PHP),Live Audited Balance (PHP),Custodian');
      funds.forEach(f => {
        const origin = f.code.includes('DOLE') ? 'DOLE Integrated Livelihood Program (DILP)' : f.code.includes('SLP') ? 'DSWD-SLP & LGU Tuburan Seed Fund' : f.code.includes('ATI') ? 'ATI Region VII Training Fund' : f.code.includes('FCCT') ? 'FCCT Cooperative Bank Savings' : f.code.includes('DISP') ? '5% Gross Statutory Reserve' : 'Member Equity Pool';
        csvRows.push([
          `"${f.code}"`,
          `"${f.name.replace(/"/g, '""')}"`,
          `"${origin}"`,
          getInitialFund(f).toFixed(2),
          f.currentBalance.toFixed(2),
          `"${f.custodian.replace(/"/g, '""')}"`
        ].join(','));
      });
      csvRows.push('');
      csvRows.push('3. DISBURSEMENTS BY BUDGET / FUND SOURCE (WHERE BUDGET WAS TAKEN FROM)');
      csvRows.push('Budget / Fund Source,Total Disbursed (PHP)');
      Object.entries(fundExpenseBreakdown).forEach(([source, amt]) => {
        csvRows.push([
          `"${source.replace(/"/g, '""')}"`,
          amt.toFixed(2)
        ].join(','));
      });
      csvRows.push('');
      csvRows.push('4. TRANSACTION LEDGER WITH BUDGET SOURCE TRACEABILITY');
      csvRows.push('ID,Date,Type,Category,Association Activity,Budget / Fund Source Taken From,Description,Recorded By,Amount (PHP),Audit Status');
      transactions.forEach(t => {
        const activityName = activities.find(activity => activity.id === t.activityId)?.title || '';
        csvRows.push([
          t.id,
          t.date,
          t.type,
          `"${t.category.replace(/"/g, '""')}"`,
          `"${activityName.replace(/"/g, '""')}"`,
          `"${(t.fundSource || 'Unspecified').replace(/"/g, '""')}"`,
          `"${t.description.replace(/"/g, '""')}"`,
          `"${t.recordedBy.replace(/"/g, '""')}"`,
          t.amount.toFixed(2),
          t.auditedStatus || 'Unaudited'
        ].join(','));
      });
    } else if (activeReportRole === 'Auditor') {
      const a = auditorReportData;
      csvRows.push('AFA OFFICIAL AUDITOR OVERSIGHT & CUSTODIAL INSPECTION REPORT (DOLE REG. NO. 2315)');
      csvRows.push(`Date Generated,${csvCell(a.generatedDate)}`);
      csvRows.push(`Fiscal Year,${a.year}`);
      csvRows.push(`Auditor,${csvCell(a.auditor)}`);
      csvRows.push(`Audit Opinion,${csvCell(a.opinion.label)}`);
      csvRows.push(`Audit Summary,${csvCell(a.opinion.summary)}`);
      csvRows.push('');
      csvRows.push('1. AUDIT VERIFICATION COVERAGE SUMMARY');
      csvRows.push(`Total Transactions Examined,${a.coverage.totalTransactions}`);
      csvRows.push(`Audited OK,${a.coverage.auditedCount}`);
      csvRows.push(`Flagged Discrepancies,${a.coverage.flaggedCount}`);
      csvRows.push(`Pending Unaudited Backlog,${a.coverage.unauditedCount}`);
      csvRows.push(`Audit Coverage Rate (%),${a.coverage.coverageRate}`);
      csvRows.push(`Audited Value (PHP),${a.coverage.auditedVolume.toFixed(2)}`);
      csvRows.push(`Flagged Value (PHP),${a.coverage.flaggedVolume.toFixed(2)}`);
      csvRows.push(`Unaudited Value (PHP),${a.coverage.unauditedVolume.toFixed(2)}`);
      csvRows.push('');
      csvRows.push('2. FUND SOURCE COMPLIANCE AUDIT');
      csvRows.push('Fund Code,Fund Account Name,Audited,Unaudited,Flagged,Compliance Finding,Authorized Scope');
      a.fundCompliance.forEach(f => {
        csvRows.push([
          csvCell(f.code),
          csvCell(f.name),
          f.auditedCount,
          f.unauditedCount,
          f.flaggedCount,
          csvCell(f.status),
          csvCell(f.description)
        ].join(','));
      });
      csvRows.push('');
      csvRows.push('3A. FLAGGED TRANSACTIONS REQUIRING ACTION');
      csvRows.push('ID,Date,Category,Fund Source,Description,Amount (PHP),Audit Notes');
      a.flaggedTransactions.forEach(t => {
        csvRows.push([
          csvCell(t.id),
          csvCell(t.date),
          csvCell(t.category),
          csvCell(t.fundSource),
          csvCell(t.description),
          t.amount.toFixed(2),
          csvCell(t.auditNotes)
        ].join(','));
      });
      csvRows.push('');
      csvRows.push('3B. UNAUDITED TRANSACTIONS BACKLOG');
      csvRows.push('ID,Date,Type,Category,Fund Source,Description,Amount (PHP),Recorded By');
      a.unauditedTransactions.forEach(t => {
        csvRows.push([
          csvCell(t.id),
          csvCell(t.date),
          csvCell(t.type),
          csvCell(t.category),
          csvCell(t.fundSource),
          csvCell(t.description),
          t.amount.toFixed(2),
          csvCell(t.recordedBy)
        ].join(','));
      });
      csvRows.push('');
      csvRows.push('4A. EGG HARVEST VERIFICATION AUDIT');
      csvRows.push(`Total Submissions,${a.harvestAudit.totalBatches}`);
      csvRows.push(`Verified (Audited),${a.harvestAudit.auditedCount}`);
      csvRows.push(`Pending Audit,${a.harvestAudit.pendingAuditCount}`);
      csvRows.push(`Returned,${a.harvestAudit.returnedCount}`);
      csvRows.push(`Total Verified Eggs,${a.harvestAudit.verifiedEggTotal}`);
      csvRows.push('');
      csvRows.push('4B. LIVESTOCK HEADCOUNT VERIFICATION SNAPSHOT');
      csvRows.push('IGP Project,Stage,Head Count');
      a.livestockSnapshot.forEach(row => {
        csvRows.push([csvCell(row.produce), csvCell(row.stage), row.headCount].join(','));
      });
      csvRows.push('');
      csvRows.push('5. ASSOCIATION PROPERTY & CUSTODIAL INVENTORY REGISTRY (AUDITOR CUSTODY)');
      csvRows.push(`Total Registered Items,${a.inventorySummary.totalItems}`);
      csvRows.push(`Good Condition,${a.inventorySummary.goodCount}`);
      csvRows.push(`Needs Repair,${a.inventorySummary.needsRepairCount}`);
      csvRows.push(`Damaged / Lost,${a.inventorySummary.damagedLostCount}`);
      csvRows.push(`Total Units,${a.inventorySummary.totalUnits}`);
      csvRows.push(`Damaged Units,${a.inventorySummary.totalDamagedUnits}`);
      csvRows.push(`Available Units,${a.inventorySummary.totalAvailableUnits}`);
      csvRows.push('');
      csvRows.push('Item Name,Category,Total Qty,Damaged Qty,Available Qty,Unit,Condition,Location,Custodial Notes,Recorded By,Last Updated');
      a.inventoryRows.forEach(i => {
        csvRows.push([
          csvCell(i.name),
          csvCell(i.category),
          i.quantity,
          i.damagedQuantity,
          i.availableQuantity,
          csvCell(i.unit),
          csvCell(i.condition),
          csvCell(i.location),
          csvCell(i.notes),
          csvCell(i.recordedBy),
          csvCell(i.lastUpdated)
        ].join(','));
      });
    } else if (activeReportRole === 'Secretary' || activeReportRole === 'Assistant_Secretary') {
      csvRows.push(`AFA OFFICIAL ${activeReportRole === 'Assistant_Secretary' ? 'ASSISTANT SECRETARY' : 'SECRETARY'} ROSTER & LEGISLATIVE REPORT`);
      csvRows.push(`Date Generated,${reportDate}`);
      csvRows.push(`${activeReportRole === 'Assistant_Secretary' ? 'Assistant Secretary' : 'Secretary'},${getOfficerNameByRole(activeReportRole)}`);
      csvRows.push('');
      csvRows.push('MEMBERSHIP ROSTER');
      csvRows.push('ID,Surname,Name,Member ID,RSBSA Number,Sitio Location,Primary Crops,Status,Joined Date');
      membersBySurname.forEach(m => {
        const memberName = String(m.name || '');
        const memberLoc = String(m.farmLocation || '');
        const memberCrops = Array.isArray(m.primaryCrops) ? m.primaryCrops : [];
        csvRows.push([
          m.id,
          `"${getSurname(memberName).replace(/"/g, '""')}"`,
          `"${memberName.replace(/"/g, '""')}"`,
          `"${m.memberIdNumber || 'Pending'}"`,
          `"${m.rsbsaNumber || 'Pending'}"`,
          `"${memberLoc.replace(/"/g, '""')}"`,
          `"${memberCrops.join('; ').replace(/"/g, '""')}"`,
          m.status || 'Active',
          m.joinedDate || ''
        ].join(','));
      });
      csvRows.push('');
      csvRows.push('RESOLUTIONS');
      csvRows.push('Resolution Number,Title,Status,Moved By,Seconded By,In Favor,Against,Abstain');
      resolutions.forEach(r => {
        csvRows.push([
          `"${r.resolutionNumber.replace(/"/g, '""')}"`,
          `"${r.title.replace(/"/g, '""')}"`,
          r.status,
          `"${r.movedBy.replace(/"/g, '""')}"`,
          `"${r.secondedBy.replace(/"/g, '""')}"`,
          r.voteInFavor.toString(),
          r.voteAgainst.toString(),
          r.voteAbstain.toString()
        ].join(','));
      });
    } else if (activeReportRole === 'PIO') {
      csvRows.push('AFA OFFICIAL PIO COMMUNICATIONS & ACTIVITIES REPORT');
      csvRows.push(`Date Generated,${reportDate}`);
      csvRows.push(`PIO,${getOfficerNameByRole('PIO')}`);
      csvRows.push('');
      csvRows.push('ANNOUNCEMENTS LOG');
      csvRows.push('ID,Date Posted,Category,Title,Priority,Posted By');
      announcements.forEach(a => {
        csvRows.push([
          a.id,
          a.datePosted,
          `"${a.category.replace(/"/g, '""')}"`,
          `"${a.title.replace(/"/g, '""')}"`,
          a.priority,
          `"${a.postedBy.replace(/"/g, '""')}"`
        ].join(','));
      });
      csvRows.push('');
      csvRows.push('ACTIVITIES SUMMARY');
      csvRows.push(`Total Activities,${activities.length}`);
      csvRows.push(`Completed Activities,${completedActivities.length}`);
      csvRows.push(`Upcoming / In-Progress Activities,${upcomingActivities.length}`);
      csvRows.push(`Total Attendees (Completed),${totalActivityAttendees}`);
      csvRows.push('');
      csvRows.push('COMPLETE ASSOCIATION ACTIVITIES LOG');
      csvRows.push('ID,Date,Time,Title,Category,Location,Status,Organizer,Attendees,Documented Notes');
      activities.forEach(a => {
        csvRows.push([
          a.id,
          a.scheduledDate,
          `"${(a.scheduledTime || '').replace(/"/g, '""')}"`,
          `"${a.title.replace(/"/g, '""')}"`,
          `"${(a.category || '').replace(/"/g, '""')}"`,
          `"${(a.location || '').replace(/"/g, '""')}"`,
          a.status,
          `"${(a.organizer || '').replace(/"/g, '""')}"`,
          (a.attendeesCount ?? 0).toString(),
          `"${(a.documentedNotes || '').replace(/"/g, '""')}"`
        ].join(','));
      });
    } else if (activeReportRole === 'Vice_President') {
      csvRows.push('AFA OFFICIAL VICE PRESIDENT ADMINISTRATION REPORT');
      csvRows.push(`Date Generated,${reportDate}`);
      csvRows.push(`Vice President,${getOfficerNameByRole('Vice_President')}`);
      csvRows.push('');
      csvRows.push('ADMINISTRATION METRICS');
      csvRows.push(`Registered Members,${members.length}`);
      csvRows.push(`Active Members,${activeMembers.length}`);
      csvRows.push(`Net Fund Balance (PHP),${netBalance.toFixed(2)}`);
      csvRows.push(`Approved Resolutions,${resolutions.filter(r => r.status === 'Approved').length}`);
    } else {
      // UNIFIED SEGREGATED PRESIDENT'S EXECUTIVE SUMMARY CSV (mirrors DOLE letterhead report).
      const s = presidentReportData.summary;
      csvRows.push(`AFA PRESIDENT EXECUTIVE SUMMARY REPORT (${presidentReportData.year})`);
      csvRows.push(`Date Generated,${presidentReportData.generatedDate}`);
      csvRows.push(`DOLE Registration No.,${presidentReportData.org.doleRegNo}`);
      csvRows.push(`President,${csvCell(presidentReportData.president)}`);
      csvRows.push(`Secretary,${csvCell(presidentReportData.secretary)}`);
      csvRows.push(`Auditor,${csvCell(presidentReportData.auditor)}`);
      csvRows.push('');
      csvRows.push('1. EXECUTIVE KPI SNAPSHOT');
      csvRows.push('Indicator,Outcome');
      csvRows.push(`Registered Farmer Roster,${csvCell(`${s.totalMembers} Total (${s.activeMembers} Active, ${s.inactiveMembers} Inactive) across ${s.sitioCount} Sitio(s)`)}`);
      csvRows.push(`RSBSA Registered Members,${s.rsbsaRegistered}`);
      csvRows.push(`Annual Dues Compliance (${presidentReportData.year}),${csvCell(`${s.duesPaidCount} Paid (${s.duesComplianceRate}%)`)}`);
      csvRows.push(`Meetings Held,${csvCell(`${s.meetingsHeld} Sessions (Avg. ${s.avgMeetingAttendance} attendees; ${s.approvedMinutesCount} approved minutes)`)}`);
      csvRows.push(`Approved Legislative Resolutions,${csvCell(`${s.approvedResolutionsCount} of ${s.totalResolutionsCount}`)}`);
      csvRows.push(`Public Advisories Broadcasted,${csvCell(`${s.announcementsPublished} (${s.highPriorityAnnouncements} High Priority)`)}`);
      csvRows.push(`Financial Audit Compliance Rate (%),${s.auditComplianceRate}`);
      csvRows.push(`Audited Transactions Signed Off by President,${csvCell(`${s.presidentSignedTransactionsCount} of ${s.auditedTransactionsCount}`)}`);
      csvRows.push(`Active IGP Projects,${s.activeIgpProjectsCount}`);
      csvRows.push(`Signed Egg Harvest Batches,${csvCell(`${s.signedEggHarvestBatches} Batches (${s.verifiedEggsTotal} verified eggs)`)}`);
      csvRows.push(`Published Farmers Market Listings,${s.publishedMarketProducts}`);
      csvRows.push(`Custodial Asset Readiness,${csvCell(`${s.goodConditionInventoryItems} of ${s.totalInventoryItems} Good (${s.assetReadinessRate}%)`)}`);
      csvRows.push('');
      csvRows.push(`2. HIGHLIGHTS OF PROGRAMS & ACTIVITIES (${presidentReportData.year})`);
      if (presidentReportData.highlights.length === 0) {
        csvRows.push('No highlights recorded for this year.');
      } else {
        presidentReportData.highlights.forEach((h, idx) => csvRows.push(`${idx + 1},${csvCell(h)}`));
      }
      csvRows.push('');
      csvRows.push('3. APPROVED RESOLUTIONS');
      csvRows.push('Resolution Number,Title,Date Agreed,Vote Tally');
      presidentReportData.approvedResolutions.forEach(r => {
        csvRows.push([csvCell(r.resolutionNumber), csvCell(r.title), csvCell(r.dateAgreed), csvCell(r.voteSummary)].join(','));
      });
      csvRows.push('');
      csvRows.push('4. VICE PRESIDENT EXECUTIVE DELEGATIONS');
      csvRows.push('Requested By,Authorized Scopes,Effective Period,Reason,Status');
      presidentReportData.delegations.forEach(del => {
        csvRows.push([csvCell(del.requestedBy), csvCell(del.scopesLabel), csvCell(del.effectivePeriod), csvCell(del.reason), csvCell(del.status)].join(','));
      });
      csvRows.push('');
      csvRows.push(`5. PLANS & PROGRAMS FOR ${presidentReportData.year + 1}`);
      if (presidentReportData.plans.length === 0) {
        csvRows.push('No plans recorded for this year.');
      } else {
        presidentReportData.plans.forEach((p, idx) => csvRows.push(`${idx + 1},${csvCell(p)}`));
      }
      csvRows.push('');
      csvRows.push('6. COMPLETE DIRECTORY OF ASSOCIATION OFFICERS');
      csvRows.push('Position,Name,Contact Number');
      presidentReportData.officers.forEach(o => {
        csvRows.push([csvCell(o.position), csvCell(o.name), csvCell(o.contact || '')].join(','));
      });
      csvRows.push('');
      csvRows.push('NOTE: Segregation of duties — itemized financial ledgers are issued exclusively by the Treasurer; member rosters by the Secretary; custodial inventory by the Auditor; full bulletins & activity logs by the PIO.');
    }

    downloadBlobFile(
      ['\uFEFF', csvRows.join('\n')],
      `AFA_Report_${activeReportRole}_${reportDate}.csv`,
      'text/csv;charset=utf-8;'
    );
  };

  return (
    <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 z-[90] animate-fade-in text-left">
      <div className="bg-[#F7F4EF] border border-[#D5CFC1] w-full max-w-3xl rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] text-[#1B4332]">
        {/* MODAL HEADER */}
        <div className="p-4 sm:p-5 bg-[#F0EDE7] border-b border-[#D5CFC1] flex justify-between items-center gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 shrink-0">
              <FileText className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-black text-[#1B4332] uppercase tracking-wider flex flex-wrap items-center gap-2">
                <span className="truncate">{isPresident ? "Executive Summary & Export" : `${currentRole.replace('_', ' ')} Official Report Center`}</span>
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-[#4A5F57] hover:text-[#1B4332] p-2 rounded-xl bg-white border border-[#D5CFC1] transition-all cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* MODAL BODY */}
        <div className="p-4 sm:p-6 space-y-5 overflow-y-auto flex-1">
          {/* ROLE ACCESS BANNER */}
          {!isPresident && (
            <div className="bg-[#F0EDE7] border border-[#D5CFC1] p-3.5 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <ShieldCheck className="w-5 h-5 text-[#1B4332] shrink-0" />
                <div className="min-w-0">
                  <span className="font-extrabold text-[#1B4332] block">Official {currentRole.replace('_', ' ')} Department Report</span>
                  <p className="text-[11px] text-[#3A4A42]">
                    {isSecretaryReport
                      ? `As ${currentRole.replace('_', ' ')}, you can print or export the official DOLE Member Lists & Officers Roster, as well as secretariat membership, meeting, and resolution summaries.`
                      : `As ${currentRole.replace('_', ' ')}, you can export or print your department's official records with verified budget source allocations.`}
                  </p>
                </div>
              </div>
              <span className="bg-[#1B4332] text-[#D8F3DC] font-mono text-[10px] px-2.5 py-1 rounded-lg border border-[#2D6A4F] font-bold shrink-0">
                {currentRole} Report Only
              </span>
            </div>
          )}

          {isTreasurerReport && (
            <section aria-labelledby="treasurer-report-filters-heading" className="rounded-2xl border-2 border-[#B8CDBE] bg-white p-4 sm:p-6 space-y-5">
              <div>
                <h3 id="treasurer-report-filters-heading" className="text-xl font-black text-[#1B4332]">
                  Treasurer Activity Report
                </h3>
                <p className="mt-1 text-base text-[#33473D]">
                  Choose a day, week, or month, then print or export only the matching records.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="treasurer-report-period" className="block text-base font-bold text-[#1B4332] mb-1.5">
                    Report period
                  </label>
                  <select
                    id="treasurer-report-period"
                    value={reportPeriod}
                    onChange={event => setReportPeriod(event.target.value as 'day' | 'week' | 'month')}
                    className="w-full min-h-12 rounded-xl border border-[#8FA99A] bg-white px-3 py-2 text-base text-[#1B4332] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2D6A4F]"
                  >
                    <option value="day">One day</option>
                    <option value="week">One week (Monday to Sunday)</option>
                    <option value="month">One month</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="treasurer-report-date" className="block text-base font-bold text-[#1B4332] mb-1.5">
                    {reportPeriod === 'day' ? 'Report date' : 'Choose a date in the period'}
                  </label>
                  <input
                    id="treasurer-report-date"
                    type="date"
                    required
                    value={reportDate}
                    onChange={event => setReportDate(event.target.value)}
                    className="w-full min-h-12 rounded-xl border border-[#8FA99A] bg-white px-3 py-2 text-base text-[#1B4332] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2D6A4F]"
                  />
                </div>

                <div>
                  <label htmlFor="treasurer-report-kind" className="block text-base font-bold text-[#1B4332] mb-1.5">
                    Records to include
                  </label>
                  <select
                    id="treasurer-report-kind"
                    value={reportKind}
                    onChange={event => {
                      setReportKind(event.target.value as 'all' | 'income' | 'expenses' | 'livestock-sales');
                      setReportCategory('all');
                    }}
                    className="w-full min-h-12 rounded-xl border border-[#8FA99A] bg-white px-3 py-2 text-base text-[#1B4332] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2D6A4F]"
                  >
                    <option value="all">All transactions</option>
                    <option value="income">Income only</option>
                    <option value="expenses">Expenses only</option>
                    <option value="livestock-sales">Livestock sale proceeds only</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="treasurer-report-category" className="block text-base font-bold text-[#1B4332] mb-1.5">
                    Category
                  </label>
                  <select
                    id="treasurer-report-category"
                    value={reportCategory}
                    onChange={event => setReportCategory(event.target.value)}
                    className="w-full min-h-12 rounded-xl border border-[#8FA99A] bg-white px-3 py-2 text-base text-[#1B4332] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2D6A4F]"
                  >
                    <option value="all">All categories</option>
                    {treasurerCategories.map(category => <option key={category} value={category}>{category}</option>)}
                  </select>
                </div>

                <div className="sm:col-span-2 flex items-end">
                  <p className="w-full rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-base font-semibold text-[#1B4332]" aria-live="polite">
                    Period: {treasurerReportRange.label}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl border border-[#B8CDBE] bg-[#F7F9F7] p-4">
                  <span className="block text-sm font-bold uppercase text-[#33473D]">Matching records</span>
                  <span className="mt-1 block text-2xl font-black text-[#1B4332]">{treasurerReportRows.length}</span>
                </div>
                <div className="rounded-xl border border-[#B8CDBE] bg-[#F7F9F7] p-4">
                  <span className="block text-sm font-bold uppercase text-[#33473D]">Total amount in this report</span>
                  <span className="mt-1 block text-2xl font-black text-[#1B4332]">
                    PHP {treasurerReportTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>

              <ExportSectionSelector
                title="Choose Treasurer Activity Report Sections to Print / Export"
                options={TREASURER_ACTIVITY_SECTIONS}
                selected={treasurerActivitySections}
                onChange={setTreasurerActivitySections}
                compact
              />

              <div className="overflow-x-auto rounded-xl border border-[#B8CDBE]">
                <table className="w-full min-w-[760px] border-collapse text-left text-sm">
                  <thead className="bg-[#EAF6EE] text-[#1B4332]">
                    <tr>
                      <th scope="col" className="p-3 font-bold">Date</th>
                      <th scope="col" className="p-3 font-bold">Type</th>
                      <th scope="col" className="p-3 font-bold">Category</th>
                      <th scope="col" className="p-3 font-bold">Description</th>
                      <th scope="col" className="p-3 font-bold">Fund source</th>
                      <th scope="col" className="p-3 text-right font-bold">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {treasurerReportRows.length ? treasurerReportRows.map(row => (
                      <tr key={`${row.type}-${row.id}`} className="border-t border-[#D5CFC1] odd:bg-white even:bg-[#F7F9F7]">
                        <td className="p-3 whitespace-nowrap">{row.date}</td>
                        <td className="p-3">{row.type}</td>
                        <td className="p-3">{row.category}</td>
                        <td className="p-3">{row.description}</td>
                        <td className="p-3">{row.fundSource}</td>
                        <td className="p-3 text-right whitespace-nowrap font-mono font-bold">PHP {row.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                      </tr>
                    )) : (
                      <tr>
                        <td colSpan={6} className="p-6 text-center text-base font-semibold text-[#33473D]">
                          No records match these choices. Try another date, period, record type, or category.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* REPORT PREVIEW CARD */}
          <div className={isTreasurerReport ? 'hidden' : 'bg-[#F7F4EF] border border-[#D5CFC1] p-5 rounded-2xl space-y-4 text-xs text-[#1B4332]'}>
            <div className="flex flex-wrap justify-between items-center gap-2 border-b border-[#D5CFC1] pb-3">
              <div>
                <span className="text-[10px] font-black uppercase text-emerald-700 tracking-wider">Official Document Preview</span>
                <h3 className="text-sm font-black text-[#1B4332] mt-0.5">
                  {activeReportRole === 'Treasurer' && "Treasurer's Official Financial & Cash Flow Statement (With Budget Sources)"}
                  {activeReportRole === 'Assistant_Treasurer' && "Assistant Treasurer's Financial & Cash Flow Statement (With Budget Sources)"}
                  {activeReportRole === 'Auditor' && "Auditor's Financial Oversight & Allocation Compliance Inspection Report"}
                  {activeReportRole === 'Secretary' && "Secretary's Membership Roster & Legislative Assembly Report"}
                  {activeReportRole === 'Assistant_Secretary' && "Assistant Secretary's Membership Roster & Legislative Assembly Report"}
                  {activeReportRole === 'President' && "President's Executive Summary Report (Members → Secretary • Activities → PIO • Financials → Treasurer Dashboard)"}
                  {activeReportRole === 'Vice_President' && "Vice President's Administration & Oversight Report"}
                  {activeReportRole === 'PIO' && "Public Information Officer Communications & Activities Report"}
                </h3>
              </div>
              <div className="text-right">
                <span className="text-[10px] text-[#4A5F57]">Signing Officer:</span>
                <p className="font-extrabold text-[#1B4332]">{getOfficerNameByRole(activeReportRole)}</p>
              </div>
            </div>

            {/* QUICK PREVIEW METRICS */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
              {activeReportRole === 'Treasurer' && (
                <>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Total Income</span>
                    <p className="text-sm font-mono font-bold text-emerald-700">PHP {totalIncome.toLocaleString()}</p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Total Expenses</span>
                    <p className="text-sm font-mono font-bold text-rose-600">PHP {totalExpense.toLocaleString()}</p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Net Fund</span>
                    <p className="text-sm font-mono font-bold text-[#1B4332]">PHP {netBalance.toLocaleString()}</p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Fund Accounts</span>
                    <p className="text-sm font-mono font-bold text-emerald-700">{funds.length} Active Budgets</p>
                  </div>
                </>
              )}

              {activeReportRole === 'Assistant_Treasurer' && (
                <>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Total Income</span>
                    <p className="text-sm font-mono font-bold text-emerald-700">PHP {totalIncome.toLocaleString()}</p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Total Expenses</span>
                    <p className="text-sm font-mono font-bold text-rose-600">PHP {totalExpense.toLocaleString()}</p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Net Fund</span>
                    <p className="text-sm font-mono font-bold text-[#1B4332]">PHP {netBalance.toLocaleString()}</p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Fund Accounts</span>
                    <p className="text-sm font-mono font-bold text-emerald-700">{funds.length} Active Budgets</p>
                  </div>
                </>
              )}

              {activeReportRole === 'Auditor' && (
                <>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Evaluated</span>
                    <p className="text-sm font-mono font-bold text-[#1B4332]">{transactions.length} Tx</p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Audited OK</span>
                    <p className="text-sm font-mono font-bold text-emerald-700">{auditedCount} Verified</p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Flagged</span>
                    <p className="text-sm font-mono font-bold text-rose-600">{flaggedCount} Discrepancies</p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Compliance Rate</span>
                    <p className="text-sm font-mono font-bold text-emerald-700">{auditComplianceRate}%</p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Inventory Items</span>
                    <p className="text-sm font-mono font-bold text-emerald-700">{inventory.length} ({inventoryDamagedLost > 0 ? `${inventoryDamagedLost} issue(s)` : 'all good'})</p>
                  </div>
                </>
              )}

              {(activeReportRole === 'Secretary' || activeReportRole === 'Assistant_Secretary') && (
                <>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Active Roster</span>
                    <p className="text-sm font-mono font-bold text-emerald-700">{activeMembers.length} Members</p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Sitios Covered</span>
                    <p className="text-sm font-mono font-bold text-blue-700">{Object.keys(sitioCounts).length} Locations</p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Resolutions</span>
                    <p className="text-sm font-mono font-bold text-[#1B4332]">{resolutions.length} Passed</p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Meetings Logged</span>
                    <p className="text-sm font-mono font-bold text-amber-700">{meetings.length} Sessions</p>
                  </div>
                </>
              )}

              {activeReportRole === 'President' && (
                <>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Active Roster / RSBSA</span>
                    <p className="text-sm font-mono font-bold text-[#1B4332]">
                      {presidentReportData.summary.activeMembers} / {presidentReportData.summary.totalMembers} ({presidentReportData.summary.rsbsaRegistered} RSBSA)
                    </p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Dues Compliance ({presidentReportYear})</span>
                    <p className="text-sm font-mono font-bold text-emerald-700">
                      {presidentReportData.summary.duesComplianceRate}% ({presidentReportData.summary.duesPaidCount} Paid)
                    </p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Resolutions &amp; Meetings</span>
                    <p className="text-sm font-mono font-bold text-[#1B4332]">
                      {presidentReportData.summary.approvedResolutionsCount} Res. &bull; {presidentReportData.summary.meetingsHeld} Mtgs
                    </p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Audit &amp; Pres Sign-Off</span>
                    <p className="text-sm font-mono font-bold text-emerald-700">
                      {presidentReportData.summary.auditComplianceRate}% ({presidentReportData.summary.presidentSignedTransactionsCount}/{presidentReportData.summary.auditedTransactionsCount})
                    </p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">IGP &amp; Verified Eggs</span>
                    <p className="text-sm font-mono font-bold text-[#1B4332]">
                      {presidentReportData.summary.activeIgpProjectsCount} IGP &bull; {presidentReportData.summary.verifiedEggsTotal.toLocaleString()} Eggs
                    </p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Market &amp; Assets</span>
                    <p className="text-sm font-mono font-bold text-emerald-700">
                      {presidentReportData.summary.publishedMarketProducts} Items &bull; {presidentReportData.summary.assetReadinessRate}% Good
                    </p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Officers Listed</span>
                    <p className="text-sm font-mono font-bold text-[#1B4332]">
                      {presidentReportData.officers.length} Officers
                    </p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Financial Ledgers</span>
                    <p className="text-[11px] font-bold text-amber-700">Treasurer&apos;s Report Only</p>
                  </div>
                </>
              )}

              {(activeReportRole === 'Vice_President' || activeReportRole === 'PIO') && (
                <>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Total Members</span>
                    <p className="text-sm font-mono font-bold text-[#1B4332]">{members.length}</p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">General Fund</span>
                    <p className="text-sm font-mono font-bold text-emerald-700">PHP {netBalance.toLocaleString()}</p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Approved Res.</span>
                    <p className="text-sm font-mono font-bold text-purple-700">{resolutions.filter(r => r.status === 'Approved').length}</p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Bulletins Published</span>
                    <p className="text-sm font-mono font-bold text-pink-700">{announcements.length}</p>
                  </div>
                </>
              )}

              {activeReportRole === 'PIO' && (
                <>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Bulletins Published</span>
                    <p className="text-sm font-mono font-bold text-pink-700">{announcements.length}</p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Total Activities</span>
                    <p className="text-sm font-mono font-bold text-blue-700">{activities.length} Events</p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Completed</span>
                    <p className="text-sm font-mono font-bold text-emerald-700">{completedActivities.length} Done</p>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-[#D5CFC1]">
                    <span className="text-[10px] text-[#4A5F57] uppercase font-bold">Attendees Logged</span>
                    <p className="text-sm font-mono font-bold text-amber-700">{totalActivityAttendees}</p>
                  </div>
                </>
              )}
            </div>

            {/* UNIFIED PRESIDENT DOLE LETTERHEAD OPTIONS & PREVIEW */}
            {activeReportRole === 'President' && (
              <div className="bg-white p-4 rounded-xl border border-[#D5CFC1] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E0D5] pb-2.5">
                  <div>
                    <span className="text-[10px] font-black uppercase text-emerald-700 tracking-wider">
                      Unified DOLE Letterhead Report (5 Sections)
                    </span>
                    <p className="text-[11px] text-[#4A5F57] mt-0.5">
                      Auto-populates Executive KPIs, completed activities/achievements, approved resolutions, VP delegations, upcoming plans, and all officers.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <label htmlFor="president-report-year" className="text-[10px] font-black uppercase text-[#4A5F57]">
                      Year:
                    </label>
                    <input
                      id="president-report-year"
                      type="number"
                      min={2020}
                      max={2100}
                      value={presidentReportYear}
                      onChange={(e) => {
                        const nextYear = Number(e.target.value) || new Date().getFullYear();
                        setPresidentReportYear(nextYear);
                      }}
                      className="w-20 px-2.5 py-1.5 rounded-lg border border-[#D5CFC1] bg-[#F7F4EF] text-xs font-mono font-bold text-[#1B4332]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLetterheadPreview(prev => !prev)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-600/40 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-bold cursor-pointer transition-colors"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>{showLetterheadPreview ? 'Hide Letterhead Preview' : 'Preview DOLE Letterhead'}</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="president-extra-highlights" className="block text-[10px] font-black text-[#4A5F57] uppercase">
                      Additional Program Highlights (1 per line, optional)
                    </label>
                    <textarea
                      id="president-extra-highlights"
                      rows={3}
                      value={customHighlightsText}
                      onChange={(e) => setCustomHighlightsText(e.target.value)}
                      placeholder="Auto-filled from completed activities & achievements. Add extra narrative highlights here..."
                      className="w-full px-3 py-2 bg-[#F7F4EF] border border-[#D5CFC1] rounded-xl text-[#1B4332] text-xs focus:outline-none focus:border-emerald-500 font-sans"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="president-extra-plans" className="block text-[10px] font-black text-[#4A5F57] uppercase">
                      Additional Plans for {presidentReportYear + 1} (1 per line, optional)
                    </label>
                    <textarea
                      id="president-extra-plans"
                      rows={3}
                      value={customPlansText}
                      onChange={(e) => setCustomPlansText(e.target.value)}
                      placeholder="Auto-seeded from upcoming activities. Add strategic priorities here..."
                      className="w-full px-3 py-2 bg-[#F7F4EF] border border-[#D5CFC1] rounded-xl text-[#1B4332] text-xs focus:outline-none focus:border-emerald-500 font-sans"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="president-closing-line" className="block text-[10px] font-black text-[#4A5F57] uppercase">
                    Closing Line (Printed below {presidentReportYear + 1} Plans)
                  </label>
                  <input
                    id="president-closing-line"
                    type="text"
                    value={presidentClosingLine}
                    onChange={(e) => setPresidentClosingLine(e.target.value)}
                    className="w-full px-3 py-2 bg-[#F7F4EF] border border-[#D5CFC1] rounded-xl text-[#1B4332] text-xs focus:outline-none focus:border-emerald-500 font-sans"
                  />
                </div>

                <ExportSectionSelector
                  title="Choose Executive Report Pages to Print / Export"
                  options={PRESIDENT_REPORT_SECTIONS}
                  selected={presidentSections}
                  onChange={setPresidentSections}
                  compact
                />

                {showLetterheadPreview && (
                  <div className="mt-2 rounded-xl border border-[#D5CFC1] overflow-auto max-h-[52vh] bg-slate-200">
                    <PresidentReport
                      data={presidentReportData}
                      hideToolbar
                      includedSections={presidentSections}
                    />
                  </div>
                )}
              </div>
            )}

            {/* AUDITOR DOLE-LETTERHEAD REPORT PREVIEW */}
            {activeReportRole === 'Auditor' && (
              <div className="bg-white p-4 rounded-xl border border-[#D5CFC1] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-black uppercase text-emerald-700 tracking-wider">
                      Official DOLE-Letterhead Auditor Report
                    </span>
                    <p className="text-xs font-bold text-[#1B4332] mt-0.5">
                      Finding: {auditorReportData.opinion.label}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowLetterheadPreview((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D5CFC1] bg-[#F7F4EF] hover:bg-[#EDE7DC] text-[#1B4332] text-xs font-bold cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5 text-emerald-700" />
                    <span>{showLetterheadPreview ? 'Hide Letterhead Preview' : 'Show Letterhead Preview'}</span>
                  </button>
                </div>
                <ExportSectionSelector
                  title="Choose Audit Sections to Print / Export"
                  options={AUDITOR_REPORT_SECTIONS}
                  selected={auditorSections}
                  onChange={setAuditorSections}
                  compact
                />
                {showLetterheadPreview && (
                  <div className="mt-2 rounded-xl border border-[#D5CFC1] overflow-auto max-h-[52vh] bg-slate-200">
                    <AuditorOfficialReport
                      data={auditorReportData}
                      hideToolbar
                      includedSections={auditorSections}
                    />
                  </div>
                )}
              </div>
            )}

            {/* SECRETARY OFFICIAL PRINTABLE MEMBER LISTS & OFFICERS ROSTER (DOLE FORMAT) */}
            {isSecretaryReport && (
              <div className="space-y-3">
                <div className="bg-white p-4 rounded-xl border-2 border-emerald-600/30 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <span className="text-[10px] font-black uppercase text-emerald-700 tracking-wider inline-flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" />
                        <span>Official DOLE-Letterhead Printable Roster ({resolvedMembershipYear})</span>
                      </span>
                      <h4 className="text-sm font-black text-[#1B4332] mt-0.5">
                        Member Lists &amp; Officers (Print / Export PDF)
                      </h4>
                      <p className="text-[11px] text-[#4A5F57] mt-0.5">
                        Choose Officers Roster Only, Members Roster Only, or Both with Letter / A4 / Long / Legal paper sizing and Paid/Unpaid DOLE roster filter.
                      </p>
                    </div>
                    <button
                      id="secretary-member-lists-btn"
                      type="button"
                      onClick={() => setShowMemberLists(true)}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1B4332] hover:bg-[#143326] text-white text-xs font-black shadow-sm cursor-pointer transition-all shrink-0 whitespace-nowrap"
                    >
                      <Printer className="w-4 h-4 text-[#95D5B2] shrink-0" />
                      <span>Member Lists &amp; Officers (Print)</span>
                    </button>
                  </div>
                </div>

                <ExportSectionSelector
                  title="Choose Secretary Summary Report Sections to Print / Export"
                  options={SECRETARY_SUMMARY_SECTIONS}
                  selected={secretarySections}
                  onChange={setSecretarySections}
                  compact
                />
              </div>
            )}

            {activeReportRole === 'PIO' && (
              <ExportSectionSelector
                title="Choose PIO Report Sections to Print / Export"
                options={PIO_REPORT_SECTIONS}
                selected={pioSections}
                onChange={setPioSections}
                compact
              />
            )}

            {activeReportRole === 'Vice_President' && (
              <ExportSectionSelector
                title="Choose Vice President Report Sections to Print / Export"
                options={VP_REPORT_SECTIONS}
                selected={vpSections}
                onChange={setVpSections}
                compact
              />
            )}

            {/* REGISTERED BUDGET SOURCES CARD PREVIEW (excluded for President, Auditor & Secretary under Segregation of Duties) */}
            {activeReportRole !== 'President' && activeReportRole !== 'Auditor' && !isSecretaryReport && (
              <div className="bg-white p-3.5 rounded-xl border border-[#D5CFC1] space-y-2">
                <span className="text-[10px] font-black uppercase text-[#4A5F57] flex items-center gap-1.5">
                  <Wallet className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Source of Funds & Budget Allocations Included in Report:</span>
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {funds.map(f => (
                    <span key={f.id} className="text-[10px] bg-[#F7F4EF] px-2.5 py-1 rounded-lg border border-[#D5CFC1] text-[#1B4332] font-medium flex items-center gap-1">
                      <strong className="text-emerald-700 font-mono">{f.code}</strong>: {(f.name || '').split('/')[0]} (PHP {Number(f.currentBalance || 0).toLocaleString()})
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* CUSTOM REMARKS INPUT */}
            <div className="space-y-1.5 pt-1">
              <label className="block text-[10px] font-black text-[#4A5F57] uppercase">
                Special Remarks (Optional):
              </label>
              <textarea
                rows={2}
                value={customRemarks}
                onChange={(e) => setCustomRemarks(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] text-xs focus:outline-none focus:border-emerald-500 font-sans"              />
            </div>
          </div>
        </div>

        {/* MODAL FOOTER */}
        <div className="p-4 sm:p-5 bg-[#F0EDE7] border-t border-[#D5CFC1] flex flex-col sm:flex-row justify-between items-center gap-3 w-full">
          <div className="w-full sm:w-auto" />

          <div className="flex flex-wrap items-center justify-end gap-2.5 w-full sm:w-auto">
            <button
              type="button"
              onClick={handleExportCSV}
              className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-[#D5CFC1] bg-white hover:bg-[#F0EDE7] text-[#1B4332] text-xs font-bold transition-all cursor-pointer shadow-sm whitespace-nowrap"
            >
              <Download className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>Export CSV (Excel)</span>
            </button>

            <button
              type="button"
              onClick={() => handlePrint(true)}
              className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1B4332] hover:bg-[#143326] text-white text-xs font-black transition-all cursor-pointer shadow-md whitespace-nowrap"
            >
              <FileText className="w-4 h-4 shrink-0" />
              <span>Export PDF</span>
            </button>

            <button
              type="button"
              onClick={() => setShowOfficialPreview(true)}
              className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black transition-all cursor-pointer shadow-md whitespace-nowrap"
            >
              <Printer className="w-4 h-4 shrink-0" />
              <span>Preview &amp; Print Report</span>
            </button>
          </div>
        </div>
      </div>

      {/* OFFICIAL FULL-SCREEN DOCUMENT PREVIEW STUDIO (matches AFAMemberLists format) */}
      {showOfficialPreview && (() => {
        const previewTitleMap: Record<OfficerRole, string> = {
          Treasurer: "Treasurer's Official Activity & Financial Report",
          Assistant_Treasurer: "Assistant Treasurer's Official Activity & Financial Report",
          Auditor: "Auditor's Oversight & Custodial Inspection Report",
          Secretary: "Secretary's Membership & Legislative Minutes Report",
          Assistant_Secretary: "Assistant Secretary's Membership & Legislative Minutes Report",
          Board_Member: "Board Member's Policy & Resolution Report",
          President: "President's Executive Summary Report",
          Vice_President: "Vice President's Executive Administration Report",
          PIO: "Public Information Officer (PIO) Communications & Activities Report",
        };
        const previewTitle = previewTitleMap[activeReportRole] || 'AFA Official Officer Report';
        const previewFilename =
          activeReportRole === 'President'
            ? `AFA-President-Executive-Report-${presidentReportData.year}`
            : activeReportRole === 'Auditor'
              ? `AFA-Auditor-Report-${auditorReportData.year}`
              : isTreasurerReport
                ? `AFA-Treasurer-Report-${reportPeriod}-${reportAnchorDate}`
                : `AFA-${activeReportRole}-Report-${reportDate}`;

        const treasurerCategoryTotals = Array.from(
          treasurerReportRows.reduce((map, row) => {
            map.set(row.category, (map.get(row.category) || 0) + row.amount);
            return map;
          }, new Map<string, number>())
        );
        const treasurerTypeLabel =
          reportKind === 'all' ? 'All transactions' :
          reportKind === 'income' ? 'Income only' :
          reportKind === 'expenses' ? 'Expenses only' : 'Livestock sale proceeds';

        const previewControls =
          activeReportRole === 'President' ? (
            <ExportSectionSelector
              title="Choose Executive Report Pages to Print / Export"
              options={PRESIDENT_REPORT_SECTIONS}
              selected={presidentSections}
              onChange={setPresidentSections}
              compact
            />
          ) : activeReportRole === 'Auditor' ? (
            <ExportSectionSelector
              title="Choose Audit Sections to Print / Export"
              options={AUDITOR_REPORT_SECTIONS}
              selected={auditorSections}
              onChange={setAuditorSections}
              compact
            />
          ) : isTreasurerReport ? (
            <ExportSectionSelector
              title="Choose Treasurer Activity Report Sections to Print / Export"
              options={TREASURER_ACTIVITY_SECTIONS}
              selected={treasurerActivitySections}
              onChange={setTreasurerActivitySections}
              compact
            />
          ) : isSecretaryReport ? (
            <ExportSectionSelector
              title="Choose Secretary Summary Report Sections to Print / Export"
              options={SECRETARY_SUMMARY_SECTIONS}
              selected={secretarySections}
              onChange={setSecretarySections}
              compact
            />
          ) : activeReportRole === 'PIO' ? (
            <ExportSectionSelector
              title="Choose PIO Report Sections to Print / Export"
              options={PIO_REPORT_SECTIONS}
              selected={pioSections}
              onChange={setPioSections}
              compact
            />
          ) : activeReportRole === 'Vice_President' ? (
            <ExportSectionSelector
              title="Choose Vice President Report Sections to Print / Export"
              options={VP_REPORT_SECTIONS}
              selected={vpSections}
              onChange={setVpSections}
              compact
            />
          ) : undefined;

        const includePreviewRemarks =
          isTreasurerReport
            ? treasurerActivitySections.includes('remarks')
            : isSecretaryReport
              ? secretarySections.includes('remarks')
              : activeReportRole === 'PIO'
                ? pioSections.includes('remarks')
                : activeReportRole === 'Vice_President'
                  ? vpSections.includes('remarks')
                  : true;

        return (
          <OfficialPrintPreviewModal
            isOpen={showOfficialPreview}
            onClose={() => setShowOfficialPreview(false)}
            title={previewTitle}
            subtitle={
              isTreasurerReport
                ? `Period: ${treasurerReportRange.label} • ${treasurerTypeLabel}`
                : 'Official LGU & DOLE Registry Report'
            }
            filename={previewFilename}
            defaultOrientation={isTreasurerReport ? 'landscape' : 'portrait'}
            controls={previewControls}
            metaItems={
              activeReportRole === 'President' || activeReportRole === 'Auditor'
                ? []
                : isTreasurerReport
                  ? [
                      { label: 'Period', value: treasurerReportRange.label },
                      { label: 'Type', value: treasurerTypeLabel },
                      { label: 'Category', value: reportCategory === 'all' ? 'All categories' : reportCategory },
                      { label: 'Prepared By', value: getOfficerNameByRole(activeReportRole) },
                      { label: 'Records', value: String(treasurerReportRows.length) },
                      { label: 'Total', value: `PHP ${treasurerReportTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}` },
                    ]
                  : [
                      { label: 'Date Generated', value: reportDate },
                      { label: 'Prepared By', value: `${getOfficerNameByRole(activeReportRole)} (${activeReportRole.replace(/_/g, ' ')})` },
                      { label: 'Status', value: 'Official Certified Record' },
                    ]
            }
            signatories={
              activeReportRole === 'President' || activeReportRole === 'Auditor'
                ? []
                : [
                    { label: 'Prepared & Certified By:', name: getOfficerNameByRole(activeReportRole), role: activeReportRole.replace(/_/g, ' ') },
                    { label: 'Verified By:', name: getOfficerNameByRole('Auditor'), role: 'Auditor' },
                    { label: 'Attested By:', name: getOfficerNameByRole('President'), role: 'President' },
                  ]
            }
            footerNote={
              activeReportRole === 'President' || activeReportRole === 'Auditor'
                ? undefined
                : 'Certified Official Report of the Alegria Farmers Association (AFA) — Barangay Alegria, Tuburan, Cebu'
            }
            customSheetContent={
              activeReportRole === 'President' ? (
                <PresidentReport
                  data={presidentReportData}
                  hideToolbar
                  includedSections={presidentSections}
                />
              ) : activeReportRole === 'Auditor' ? (
                <AuditorOfficialReport
                  data={auditorReportData}
                  hideToolbar
                  includedSections={auditorSections}
                />
              ) : undefined
            }
            customPrintHtml={
              activeReportRole === 'President'
                ? () => buildPresidentReportPrintHtml(presidentReportData, presidentSections)
                : activeReportRole === 'Auditor'
                  ? () => buildAuditorReportPrintHtml(auditorReportData, auditorSections)
                  : undefined
            }
          >
            {isTreasurerReport && (
              <>
                {treasurerActivitySections.includes('totals') && (
                  <>
                    <h3 className="afa-doc-section-title">1. Totals by Category</h3>
                    {treasurerCategoryTotals.length > 0 ? (
                      <table className="afa-doc-table">
                        <thead>
                          <tr>
                            <th>Category</th>
                            <th className="num">Total (PHP)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {treasurerCategoryTotals.map(([cat, amt]) => (
                            <tr key={cat}>
                              <td>{cat}</td>
                              <td className="num">PHP {amt.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr>
                            <td>Total ({treasurerReportRows.length} records)</td>
                            <td className="num">PHP {treasurerReportTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                          </tr>
                        </tfoot>
                      </table>
                    ) : (
                      <p className="afa-doc-callout">No records match the selected period and filters.</p>
                    )}
                  </>
                )}

                {treasurerActivitySections.includes('ledger') && (
                  <>
                    <h3 className="afa-doc-section-title">2. Detailed Records</h3>
                    {treasurerReportRows.length > 0 ? (
                      <table className="afa-doc-table">
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>Type</th>
                            <th>Category</th>
                            <th>Fund Source</th>
                            <th>Description</th>
                            <th>Recorded By</th>
                            <th className="num">Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          {treasurerReportRows.map((row) => (
                            <tr key={`${row.type}-${row.id}`}>
                              <td>{row.date}</td>
                              <td>{row.type}</td>
                              <td>{row.category}</td>
                              <td>{row.fundSource}</td>
                              <td>{row.description}</td>
                              <td>{row.recordedBy}</td>
                              <td className="num">PHP {row.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <p className="afa-doc-callout">No detailed records to display for the selected filters.</p>
                    )}
                  </>
                )}
              </>
            )}

            {isSecretaryReport && (
              <>
                {secretarySections.includes('membership') && (
                  <>
                    <h3 className="afa-doc-section-title">1. Membership Roster &amp; RSBSA Registration Statistics</h3>
                    <table className="afa-doc-table">
                      <thead>
                        <tr>
                          <th>Secretariat Metric</th>
                          <th>Count</th>
                          <th>Remarks</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td>Total Active Registered Members</td>
                          <td className="inc">{activeMembers.length} Members</td>
                          <td>Eligible for 20% December Member Dividends (50/30/20 IGP Split) &amp; Seeds</td>
                        </tr>
                        <tr>
                          <td>Inactive / On-Leave Members</td>
                          <td>{inactiveMembers.length} Members</td>
                          <td>For active roster reactivation</td>
                        </tr>
                        <tr>
                          <td><strong>Total Registered Association Roster</strong></td>
                          <td><strong>{members.length} Members</strong></td>
                          <td><strong>DOLE &amp; RSBSA Official Roster</strong></td>
                        </tr>
                      </tbody>
                    </table>
                  </>
                )}

                {secretarySections.includes('sitios') && (
                  <>
                    <h3 className="afa-doc-section-title">2. Sitio Location Breakdown</h3>
                    <table className="afa-doc-table">
                      <thead>
                        <tr>
                          <th>Sitio Community Location</th>
                          <th>Registered Farmer Count</th>
                          <th className="num">Coverage Rate</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(sitioCounts).length === 0 ? (
                          <tr><td colSpan={3}>No member locations recorded.</td></tr>
                        ) : Object.entries(sitioCounts).map(([sitio, count]) => (
                          <tr key={sitio}>
                            <td>{sitio}</td>
                            <td>{count} Members</td>
                            <td className="num">{members.length > 0 ? ((count / members.length) * 100).toFixed(1) : '0.0'}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                )}

                {secretarySections.includes('resolutions') && (
                  <>
                    <h3 className="afa-doc-section-title">3. Legislative Resolutions &amp; Budget Approvals Summary</h3>
                    <table className="afa-doc-table">
                      <thead>
                        <tr>
                          <th>Res #</th>
                          <th>Title</th>
                          <th>Status</th>
                          <th>Moved By</th>
                          <th>Seconded By</th>
                          <th>Votes (For - Against - Abstain)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {resolutions.length === 0 ? (
                          <tr><td colSpan={6}>No resolutions recorded.</td></tr>
                        ) : resolutions.map((r) => (
                          <tr key={r.id}>
                            <td><strong>{r.resolutionNumber}</strong></td>
                            <td>{r.title}</td>
                            <td className={r.status === 'Approved' ? 'inc' : 'exp'}>{r.status}</td>
                            <td>{r.movedBy}</td>
                            <td>{r.secondedBy}</td>
                            <td>{r.voteInFavor} - {r.voteAgainst} - {r.voteAbstain}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                )}

                {secretarySections.includes('meetings') && (
                  <>
                    <h3 className="afa-doc-section-title">4. General Assembly Meetings Log</h3>
                    <table className="afa-doc-table">
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Title / Assembly</th>
                          <th>Location</th>
                          <th>Attendees Count</th>
                        </tr>
                      </thead>
                      <tbody>
                        {meetings.length === 0 ? (
                          <tr><td colSpan={4}>No meetings logged.</td></tr>
                        ) : meetings.map((m) => (
                          <tr key={m.id}>
                            <td>{m.date}</td>
                            <td>{m.title}</td>
                            <td>{m.location}</td>
                            <td>{m.attendanceCount} Members Present</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                )}
              </>
            )}

            {activeReportRole === 'PIO' && (
              <>
                {pioSections.includes('announcements_summary') && (
                  <>
                    <h3 className="afa-doc-section-title">1. Public Announcements &amp; Advisories Summary</h3>
                    <table className="afa-doc-table">
                      <thead><tr><th>Metric</th><th className="num">Count</th></tr></thead>
                      <tbody>
                        <tr><td>Total Bulletins Published</td><td className="num">{announcements.length} Announcement(s)</td></tr>
                        <tr><td>High Priority Advisories</td><td className="num">{announcements.filter(a => a.priority === 'High').length} Bulletin(s)</td></tr>
                      </tbody>
                    </table>
                  </>
                )}

                {pioSections.includes('broadcasts') && (
                  <>
                    <h3 className="afa-doc-section-title">2. Recent Bulletin Broadcasts</h3>
                    <table className="afa-doc-table">
                      <thead><tr><th>Date Posted</th><th>Category</th><th>Title</th><th>Priority</th><th>Posted By</th></tr></thead>
                      <tbody>
                        {announcements.length === 0 ? (
                          <tr><td colSpan={5}>No announcements recorded.</td></tr>
                        ) : announcements.map((a) => (
                          <tr key={a.id}>
                            <td>{a.datePosted}</td>
                            <td>{a.category}</td>
                            <td><strong>{a.title}</strong></td>
                            <td>{a.priority}</td>
                            <td>{a.postedBy}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                )}

                {pioSections.includes('activities_summary') && (
                  <>
                    <h3 className="afa-doc-section-title">3. Association Activities &amp; Events Summary</h3>
                    <table className="afa-doc-table">
                      <thead><tr><th>Activity Metric</th><th className="num">Count</th></tr></thead>
                      <tbody>
                        <tr><td>Total Activities Documented</td><td className="num">{activities.length} Activity/ies</td></tr>
                        <tr><td>Completed Activities</td><td className="num">{completedActivities.length} Event(s)</td></tr>
                        <tr><td>Upcoming / In-Progress Activities</td><td className="num">{upcomingActivities.length} Event(s)</td></tr>
                        <tr><td>Total Attendees (Completed)</td><td className="num">{totalActivityAttendees} Participants</td></tr>
                      </tbody>
                    </table>
                  </>
                )}

                {pioSections.includes('activities_log') && (
                  <>
                    <h3 className="afa-doc-section-title">4. Complete Association Activities Log</h3>
                    <table className="afa-doc-table">
                      <thead><tr><th>Date</th><th>Title</th><th>Category</th><th>Location</th><th>Status</th><th>Organizer</th><th className="num">Attendees</th></tr></thead>
                      <tbody>
                        {activities.length === 0 ? (
                          <tr><td colSpan={7}>No activities recorded.</td></tr>
                        ) : activities.map((a) => (
                          <tr key={a.id}>
                            <td>{a.scheduledDate}</td>
                            <td><strong>{a.title}</strong></td>
                            <td>{a.category}</td>
                            <td>{a.location}</td>
                            <td>{a.status}</td>
                            <td>{a.organizer}</td>
                            <td className="num">{a.attendeesCount ?? 0}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                )}

                {pioSections.includes('outcomes') && (
                  <>
                    <h3 className="afa-doc-section-title">5. Documented Activity Outcomes &amp; Notes</h3>
                    <table className="afa-doc-table">
                      <thead><tr><th>Activity</th><th>Documented Outcome / Notes</th></tr></thead>
                      <tbody>
                        {activities.filter(a => a.documentedNotes).length === 0 ? (
                          <tr><td colSpan={2}>No documented activity outcomes recorded.</td></tr>
                        ) : activities.filter(a => a.documentedNotes).map((a) => (
                          <tr key={a.id}>
                            <td><strong>{a.title}</strong></td>
                            <td>{a.documentedNotes}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                )}
              </>
            )}

            {activeReportRole === 'Vice_President' && vpSections.includes('overview') && (
              <>
                <h3 className="afa-doc-section-title">1. Vice President Administration &amp; Committee Report</h3>
                <table className="afa-doc-table">
                  <thead><tr><th>Executive Metric</th><th>Current Status</th></tr></thead>
                  <tbody>
                    <tr><td>Total Registered Farmer Members</td><td><strong>{members.length} Members ({activeMembers.length} Active)</strong></td></tr>
                    <tr><td>General Fund Financial Health</td><td><strong>PHP {netBalance.toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong></td></tr>
                    <tr><td>Committees Supervised</td><td>6 Active Operational Units</td></tr>
                    <tr><td>Passed Resolutions Oversight</td><td>{resolutions.filter(r => r.status === 'Approved').length} Approved Resolutions</td></tr>
                  </tbody>
                </table>
              </>
            )}

            {includePreviewRemarks && customRemarks.trim() && (
              <div className="afa-doc-callout">
                <strong>Officer Remarks &amp; Special Notes:</strong>{' '}
                <span style={{ whiteSpace: 'pre-line' }}>{customRemarks}</span>
              </div>
            )}
          </OfficialPrintPreviewModal>
        );
      })()}

      {/* OFFICIAL PRINTABLE OFFICERS & MEMBER ROSTERS (launched from Secretary Export Report) */}
      {showMemberLists && (
        <div className="fixed inset-0 z-[100] overflow-y-auto bg-slate-950/85 backdrop-blur-sm pt-[env(safe-area-inset-top)] print-modal-shell">
          <AFAMemberLists
            users={users}
            members={members}
            membershipPayments={membershipPayments}
            membershipYear={resolvedMembershipYear}
            onClose={() => setShowMemberLists(false)}
          />
        </div>
      )}
    </div>
  );
}
