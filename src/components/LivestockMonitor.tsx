import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  EGG_SIZES, EggSize, EggSizeBreakdown, FundChannel, LivestockIgpState, LivestockMortalityLog, IgpProjectHandler, IgpStage, IgpExpense, IgpSale, EggHarvestLog, Member, User, Meeting, OrganizationFund, MembershipPayment
} from '../types';
import {
  Briefcase, Plus, Trash2, Printer, Calculator, Lock, ArrowDownRight, ArrowUpRight,
  Pencil, X, PiggyBank, Sparkles, Filter, CheckCircle, AlertTriangle, FileText, Users, UserPlus, UserCheck, UserX, Archive, ArchiveRestore
} from 'lucide-react';
import AttendanceDividendCalculatorModal from './AttendanceDividendCalculatorModal';
import ArchiveRecordModal from './ArchiveRecordModal';
import PermanentDeleteModal from './PermanentDeleteModal';
import { HANDLERS_SHARE_RATE } from '../utils/igpDividends';
import {
  EGG_SIZE_SHORT_LABELS,
  formatEggSizeBreakdown,
  getAvailableEggCount,
  getAvailableEggsBySize,
  resolveSaleEggSize
} from '../utils/eggInventory';
import { getIgpInventoryStageCount, getIgpInventoryTotal, getIgpMortalityCount, isIgpStockPurchaseCategory } from '../utils/igpInventory';
import { openPrintDocument } from '../utils/htmlEscape';
import { downloadHtmlAsPdf } from '../utils/pdfExport';
import { AFA_LETTERHEAD_CSS, buildAfaLetterheadHtml } from '../utils/exportHeader';
import { ExportSectionSelector, type ExportSectionOption } from './ExportSectionSelector';
import OfficialPrintPreviewModal from './OfficialPrintPreviewModal';
import { resolveOfficerName } from '../utils/officers';

type IgpReportSectionId = 'quarters' | 'allocation' | 'ledger';
const IGP_REPORT_SECTIONS: readonly ExportSectionOption<IgpReportSectionId>[] = [
  { id: 'quarters', label: 'Quarterly Performance Table' },
  { id: 'allocation', label: '50/30/20 Net Split Summary' },
  { id: 'ledger', label: 'Itemized Year Ledger' },
];

interface LivestockMonitorProps {
  state: LivestockIgpState;
  funds?: OrganizationFund[];
  members: Member[];
  meetings?: Meeting[];
  onAddExpense: (expense: Omit<IgpExpense, 'id' | 'recordedBy'>) => void;
  onUpdateExpense?: (expense: IgpExpense) => void;
  onToggleArchiveExpense?: (expenseId: string, archive: boolean, reason?: string) => void;
  onDeleteExpense?: (expenseId: string, reason?: string) => void;
  onAddSale: (sale: Omit<IgpSale, 'id' | 'recordedBy'>) => void;
  onUpdateSale?: (sale: IgpSale) => void;
  onToggleArchiveSale?: (saleId: string, archive: boolean, reason?: string) => void;
  onDeleteSale?: (saleId: string, reason?: string) => void;
  // Egg harvest workflow: members submit, Auditor verifies, President signs off
  onSubmitEggHarvest?: (harvest: Omit<EggHarvestLog, 'id' | 'status'>) => void;
  onUpdateEggHarvestStatus?: (id: string, action: 'audit' | 'return', remarks?: string) => void;
  onAddMortality?: (entry: Omit<LivestockMortalityLog, 'id' | 'recordedBy'>) => void;
  onAddHandler?: (entry: Omit<IgpProjectHandler, 'id' | 'assignedBy'>) => void;
  onToggleHandlerStatus?: (handlerId: string) => void;
  onToggleArchiveHandler?: (handlerId: string, archive: boolean, reason?: string) => void;
  onDeleteHandler?: (handlerId: string, reason?: string) => void;
  isAuditor?: boolean;
  isPresident?: boolean;
  onAddProduce?: (produce: string) => void;
  onDeleteProduce?: (produce: string) => void;
  isTreasurerOrOfficer: boolean;
  /** Only the treasurer may record, edit or delete expenses. Pass e.g. currentUser.role === 'Treasurer'. */
  isTreasurer: boolean;
  /** Whether the user can add or remove IGP projects (Treasurer, Assistant Treasurer, President, or delegated Vice President). */
  canManageProjects?: boolean;
  currentUser: User;
  isOfficerMode?: boolean;
  users?: User[];
  membershipPayments?: MembershipPayment[];
  membershipYear?: number;
  closedYears?: number[];
  onCloseDecemberBook?: (year: number) => void;
}

const QUARTERS = [
  { name: 'Q1', label: 'Jan – Mar', months: ['01', '02', '03'] },
  { name: 'Q2', label: 'Apr – Jun', months: ['04', '05', '06'] },
  { name: 'Q3', label: 'Jul – Sep', months: ['07', '08', '09'] },
  { name: 'Q4', label: 'Oct – Dec', months: ['10', '11', '12'] },
];

const peso = (n: number) => `₱${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const toInt = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0));
// Local date (not UTC), so entries made between 12:00 AM and 8:00 AM in the Philippines get the right day.
const today = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().split('T')[0];
};
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
const isRental = (p: string) => /rental|lingkoranan|sako/i.test(p);

const isSwineProject = (p: string) => /swine|hog|baboy|pig/i.test(p);
const isCattleProject = (p: string) => /cattle|baka/i.test(p);
const isPoultryProject = (p: string) => /poultry|rtl|manok|chicken|egg|layer/i.test(p);
const isLivestockProject = (p: string) =>
  isSwineProject(p) ||
  isCattleProject(p) ||
  isPoultryProject(p) ||
  /goat|kanding|sheep|duck|itik|pato|carabao|kalabaw|rabbit|livestock|animal|broiler|quail|turkey|tilapia|fish/i.test(p);

const getProjectDisplayTitle = (p: string) => {
  if (isSwineProject(p)) return 'Swine';
  if (isCattleProject(p)) return 'Cattle';
  if (isPoultryProject(p)) return 'Poultry';
  return p.replace(/[\p{Extended_Pictographic}\u2600-\u27BF]/gu, '').trim() || p;
};

const getExpenseCategories = (produce: string): string[] => {
  if (isSwineProject(produce)) return ['Feeds', 'Piglets / Stock', 'Breeding / AI Service', 'Vitamins & Medicines', 'Pen Care & Utilities', 'Other'];
  if (isCattleProject(produce)) return ['Feed Supplements / Silage', 'Calves / Cattle Stock', 'Veterinary Care & Vaccines', 'Pasture & Fencing', 'Other'];
  if (isPoultryProject(produce)) return ['Layer Feeds', 'RTL Pullets Stock', 'Vitamins & Antibiotics', 'Coop Maintenance', 'Egg Trays & Packaging', 'Other'];
  if (/\b(goat|sheep|rabbit|duck|quail|livestock)\b/i.test(produce)) return ['Animal Feeds', 'Animal Stock', 'Veterinary Care & Vaccines', 'Shelter & Fencing', 'Other'];
  if (/chairs|lingkoranan/i.test(produce)) return ['New Chairs', 'Repairs & Maintenance', 'Transport', 'Other'];
  if (/sacks|sako/i.test(produce)) return ['New Sacks', 'Washing & Drying', 'Repairs', 'Other'];
  return ['Supplies & Materials', 'Equipment', 'Maintenance & Repairs', 'Other'];
};

const inputCls = 'form-input px-3.5 py-2.5 text-sm font-semibold text-[#163327]';
const labelCls = 'block text-xs font-extrabold text-[#1B4332] uppercase mb-1';
const fundSourceValue = (fund: OrganizationFund) => `${fund.code} (${fund.name})`;

export default function LivestockMonitor({
  state,
  funds = [],
  members,
  meetings = [],
  onAddExpense,
  onUpdateExpense,
  onToggleArchiveExpense,
  onDeleteExpense,
  onAddSale,
  onUpdateSale,
  onToggleArchiveSale,
  onDeleteSale,
  onAddProduce,
  onDeleteProduce,
  isTreasurerOrOfficer,
  isTreasurer,
  canManageProjects = isTreasurer,
  currentUser,
  users = [],
  membershipPayments = [],
  membershipYear,
  closedYears = state.closedYears || [],
  onCloseDecemberBook,
  onSubmitEggHarvest,
  onUpdateEggHarvestStatus,
  onAddMortality,
  onAddHandler,
  onToggleHandlerStatus,
  onToggleArchiveHandler,
  onDeleteHandler,
  isAuditor = false,
  isPresident = false,
}: LivestockMonitorProps) {
  const [archiveTarget, setArchiveTarget] = useState<{
    type: 'expense' | 'handler';
    id: string;
    title: string;
    subtitle?: string;
  } | null>(null);
  const [permDeleteTarget, setPermDeleteTarget] = useState<{
    type: 'expense' | 'handler';
    id: string;
    title: string;
    archivedDate?: string;
    archivedBy?: string;
    archiveReason?: string;
  } | null>(null);
  const [showArchivedHandlers, setShowArchivedHandlers] = useState(false);
  // ---------- Projects (no hardcoded defaults — every IGP is addable and deletable) ----------
  const rawProduces = Array.isArray(state.produces) ? state.produces : [];
  const produces = useMemo(
    () => Array.from(new Set(rawProduces.filter((p) => p && p.trim() && !/tilapia/i.test(p)))),
    [rawProduces]
  );
  const [selected, setSelected] = useState<string>(produces[0] || '');
  const projectSelectionMadeRef = useRef(false);
  const selectProject = (project: string) => {
    projectSelectionMadeRef.current = true;
    setSelected(project);
  };
  useEffect(() => {
    if (produces.length === 0) {
      if (selected !== '') setSelected('');
    } else if (!produces.includes(selected)) {
      setSelected(produces[0]);
    } else if (!projectSelectionMadeRef.current) {
      const latestProject = [...state.expenses, ...state.sales]
        .filter(record => record.produce && produces.includes(record.produce))
        .sort((left, right) => right.date.localeCompare(left.date))[0]?.produce;
      if (latestProject && latestProject !== selected) setSelected(latestProject);
    }
  }, [produces, selected, state.expenses, state.sales]);

  const [showAddProject, setShowAddProject] = useState(false);
  const [newProject, setNewProject] = useState('');
  const addProject = (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    onAddProduce?.(clean);
    selectProject(clean);
    setNewProject('');
    setShowAddProject(false);
  };

  const isSwine = Boolean(selected) && isSwineProject(selected);
  const isCattle = Boolean(selected) && isCattleProject(selected);
  const isPoultry = Boolean(selected) && isPoultryProject(selected);
  const isLivestock = Boolean(selected) && isLivestockProject(selected);

  // Selected-project active records (archived items excluded from live totals/inventory).
  const activeStateExpenses = useMemo(() => state.expenses.filter((e) => !e.isArchived), [state.expenses]);
  const activeStateSales = useMemo(() => state.sales.filter((s) => !s.isArchived), [state.sales]);
  const expenses = useMemo(
    () => (selected ? activeStateExpenses.filter((e) => (e.produce || produces[0]) === selected) : []),
    [activeStateExpenses, selected, produces]
  );
  const sales = useMemo(
    () => (selected ? activeStateSales.filter((s) => (s.produce || produces[0]) === selected) : []),
    [activeStateSales, selected, produces]
  );

  const livestockInventory = state.livestockInventory || [];
  const mortalityLogs = state.mortalityLogs || [];
  const inventoryFor = (produce: string) => (produce ? livestockInventory.find((item) => item.produce === produce) : undefined);
  const currentStageCount = (produce: string, stages: string[]) =>
    produce ? getIgpInventoryStageCount(produce, stages, livestockInventory, activeStateExpenses, activeStateSales, produces[0], mortalityLogs) : 0;
  const currentInventoryTotal = (produce: string) =>
    produce ? getIgpInventoryTotal(produce, livestockInventory, activeStateExpenses, activeStateSales, produces[0], mortalityLogs) : 0;
  const projectMortalities = useMemo(
    () => mortalityLogs.filter((m) => (m.produce || produces[0]) === selected).sort((a, b) => b.date.localeCompare(a.date)),
    [mortalityLogs, selected, produces]
  );
  const totalProjectMortalities = useMemo(
    () => (selected ? getIgpMortalityCount(selected, mortalityLogs, undefined, produces[0]) : 0),
    [selected, mortalityLogs, produces]
  );
  const allProjectHandlers = state.projectHandlers || [];
  const selectedProjectHandlers = useMemo(
    () =>
      allProjectHandlers.filter(
        (h) => !h.isArchived && h.produce.trim().toLowerCase() === (selected || '').trim().toLowerCase()
      ),
    [allProjectHandlers, selected]
  );
  const archivedProjectHandlers = useMemo(
    () =>
      allProjectHandlers.filter(
        (h) => Boolean(h.isArchived) && h.produce.trim().toLowerCase() === (selected || '').trim().toLowerCase()
      ),
    [allProjectHandlers, selected]
  );
  const activeProjectHandlers = useMemo(
    () => selectedProjectHandlers.filter((h) => h.status !== 'Inactive'),
    [selectedProjectHandlers]
  );
  const [handlerMemberId, setHandlerMemberId] = useState('');
  const [handlerRoleLabel, setHandlerRoleLabel] = useState('Lead Handler');
  const [handlerNotes, setHandlerNotes] = useState('');
  const [handlerFormError, setHandlerFormError] = useState('');
  const assignableMembers = useMemo(
    () =>
      [...members]
        .filter((m) => m && !m.isArchived && m.id && m.name)
        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))),
    [members]
  );
  const submitAssignHandler = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isTreasurer || !onAddHandler || !selected) return;
    const chosen = assignableMembers.find((m) => m.id === handlerMemberId);
    if (!chosen) {
      setHandlerFormError('Please select a member to assign as handler.');
      return;
    }
    const alreadyActive = activeProjectHandlers.some((h) => h.memberId === chosen.id);
    if (alreadyActive) {
      setHandlerFormError(`${chosen.name} is already an active handler for ${selected}.`);
      return;
    }
    onAddHandler({
      produce: selected,
      memberId: chosen.id,
      memberName: chosen.name,
      roleLabel: handlerRoleLabel.trim() || 'Handler',
      assignedDate: today(),
      status: 'Active',
      notes: handlerNotes.trim() || undefined,
    });
    setHandlerMemberId('');
    setHandlerNotes('');
    setHandlerFormError('');
  };
  const swineProduce = produces.find(isSwineProject) || '';
  const cattleProduce = produces.find(isCattleProject) || '';
  const poultryProduce = produces.find(isPoultryProject) || '';

  const currentSwineFattening = currentStageCount(swineProduce, ['Fattening']);
  const currentSwineBreeding = currentStageCount(swineProduce, ['Breeding', 'Gestation']);
  const currentSwineDispersal = currentStageCount(swineProduce, ['Dispersal']);
  const currentSwineLactating = currentStageCount(swineProduce, ['Lactating']);
  const totalSwine = currentSwineFattening + currentSwineBreeding + currentSwineDispersal + currentSwineLactating;

  const currentCattleFattening = currentStageCount(cattleProduce, ['Fattening']);
  const currentCattleDispersal = currentStageCount(cattleProduce, ['Dispersal']);
  const totalCattle = currentCattleFattening + currentCattleDispersal;

  const currentRtl = currentStageCount(poultryProduce, ['RTL']);
  const selectedInventory = inventoryFor(selected);
  const selectedInventoryTotal = currentInventoryTotal(selected);
  const currentEggStock = useMemo(
    () => (isPoultry
      ? getAvailableEggsBySize(state.eggHarvests || [], state.sales || [], selected)
      : {
        bySize: {
          'Small': 0,
          'Medium': 0,
          'Large': 0,
          'Extra Large (XL)': 0,
          'Jumbo': 0,
          'Cracked / Slightly Broken': 0,
        } as Record<EggSize, number>,
        unsegregated: 0,
        total: 0,
      }),
    [isPoultry, state.eggHarvests, state.sales, selected]
  );
  const currentEggInventory = currentEggStock.total;

  // ---------- Finance Totals ----------
  const totalExpenses = expenses.reduce((sum, e) => sum + e.amount, 0);
  const totalRevenue = sales.reduce((sum, s) => sum + s.revenue, 0);
  const net = totalRevenue - totalExpenses;

  // ---------- Ledger Table (with CRUD) ----------
  const STANDARD_SALE_STAGES = useMemo(
    () => new Set(['fattening', 'breeding', 'gestation', 'lactating', 'dispersal', 'rtl', 'eggs', 'general']),
    []
  );
  const ledger = useMemo(() => [
    ...expenses.map((e) => ({
      id: e.id,
      itemType: 'expense' as const,
      rawExpense: e,
      date: e.date,
      kind: 'Expense' as const,
      stage: e.stage,
      label: e.category,
      detail: e.description,
      qty: e.quantity,
      amount: -e.amount,
      by: e.recordedBy
    })),
    ...sales.map((s) => {
      const saleEggSize = resolveSaleEggSize(s);
      const customSaleLabel = s.stage && !STANDARD_SALE_STAGES.has(s.stage.toLowerCase()) ? s.stage : null;
      return {
        id: s.id,
        itemType: 'sale' as const,
        rawSale: s,
        date: s.date,
        kind: 'Income' as const,
        stage: saleEggSize ? `Eggs (${saleEggSize})` : s.stage,
        label: customSaleLabel || (isRental(selected) ? 'Rental' : 'Sale'),
        detail: s.notes || '',
        qty: s.quantity,
        amount: s.revenue,
        by: s.recordedBy
      };
    }),
  ].sort((a, b) => b.date.localeCompare(a.date)), [expenses, sales, selected, STANDARD_SALE_STAGES]);

  const [view, setView] = useState<'ledger' | 'report' | 'handlers'>('ledger');
  const [reportYear, setReportYear] = useState<number>(new Date().getFullYear());
  const [reportSections, setReportSections] = useState<IgpReportSectionId[]>(['quarters', 'allocation', 'ledger']);
  const [showReportPreview, setShowReportPreview] = useState<boolean>(false);
  const yearOptions = useMemo(() => {
    const years = new Set<number>([new Date().getFullYear()]);
    [...state.expenses, ...state.sales].forEach((r) => { const y = parseInt(r.date?.substring(0, 4)); if (y) years.add(y); });
    return Array.from(years).sort((a, b) => b - a);
  }, [state.expenses, state.sales]);

  const quarters = QUARTERS.map((q) => {
    const inQ = (d: string) => parseInt(d.substring(0, 4)) === reportYear && q.months.includes(d.substring(5, 7));
    const exp = expenses.filter((e) => inQ(e.date)).reduce((s, e) => s + e.amount, 0);
    const rev = sales.filter((s) => inQ(s.date)).reduce((sum, s) => sum + s.revenue, 0);
    const units = sales.filter((s) => inQ(s.date)).reduce((sum, s) => sum + toInt(s.quantity), 0);
    return { ...q, exp, rev, units, net: rev - exp };
  });
  const yearTotals = quarters.reduce((t, q) => ({ exp: t.exp + q.exp, rev: t.rev + q.rev, units: t.units + q.units }), { exp: 0, rev: 0, units: 0 });
  const isYearClosed = closedYears.includes(reportYear);

  const printReport = (downloadPdf = false) => {
    const rows = quarters.map((q) => `<tr><td>${q.name} (${q.label})</td><td class="num">${q.units}</td><td class="num">${peso(q.rev)}</td><td class="num">${peso(q.exp)}</td><td class="num">${peso(q.net)}</td></tr>`).join('');
    const yearNet = yearTotals.rev - yearTotals.exp;
    const distributable = Math.max(0, yearNet);
    const yearLedger = ledger.filter((entry) => parseInt(entry.date?.substring(0, 4)) === reportYear);
    const ledgerRowsHtml = yearLedger.map((entry) => `
      <tr>
        <td>${esc(entry.date)}</td>
        <td>${esc(entry.kind)}</td>
        <td>${esc(entry.label)}</td>
        <td>${esc(entry.stage || '—')}</td>
        <td>${esc(entry.detail || '—')}</td>
        <td class="num">${entry.qty ?? '—'}</td>
        <td class="num" style="color:${entry.amount >= 0 ? '#047857' : '#be123c'};font-weight:700;">${entry.amount >= 0 ? '+' : ''}${peso(entry.amount)}</td>
      </tr>
    `).join('');
    const safeProject = esc(selected);
    const projectSlug = String(selected || 'IGP').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'IGP';
    const includeQuarters = reportSections.includes('quarters');
    const includeAllocation = reportSections.includes('allocation');
    const includeLedger = reportSections.includes('ledger');

    const html = `<!doctype html><html><head><title>${safeProject} – ${reportYear} Report</title>
      <style>
        @page { size: portrait; margin: 14mm; }
        body{font-family:Arial,sans-serif;padding:24px;color:#1B4332;font-size:12px}
        ${AFA_LETTERHEAD_CSS}
        h2{font-size:13px;margin:16px 0 8px;color:#1B4332;text-transform:uppercase;border-bottom:1px solid #cbd5e1;padding-bottom:3px}
        p{margin:4px 0 12px;font-size:11px;color:#475569}
        table{width:100%;border-collapse:collapse;font-size:11px;margin-bottom:14px}
        th,td{border:1px solid #cbd5e1;padding:7px;text-align:left}
        th{background:#EAF4EC;color:#1B4332;font-weight:700}
        .num{text-align:right;white-space:nowrap;font-family:monospace}
        tfoot td{font-weight:bold;background:#f7f7f7}
        .alloc-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:10px 0 16px}
        .alloc-card{border:1px solid #cbd5e1;border-radius:6px;padding:8px 10px;background:#faf8f5}
        .alloc-lbl{font-size:9px;text-transform:uppercase;color:#475569;font-weight:700}
        .alloc-val{font-size:14px;font-weight:900;font-family:monospace;color:#1B4332;margin-top:3px}
        @media print { body { padding: 0; } tr { break-inside: avoid; } }
      </style></head><body>
      ${buildAfaLetterheadHtml({
        title: `Quarterly IGP Report — ${selected}`,
        subtitle: `Fiscal Year ${reportYear}${isYearClosed ? ' • BOOK CLOSED' : ''}`,
      })}
      ${includeQuarters ? `
      <h2>Quarterly Performance Summary</h2>
      <table><thead><tr><th>Quarter</th><th class="num">Units Sold</th><th class="num">Revenue</th><th class="num">Expenses</th><th class="num">Net</th></tr></thead><tbody>${rows}</tbody>
      <tfoot><tr><td>Total (${reportYear})</td><td class="num">${yearTotals.units}</td><td class="num">${peso(yearTotals.rev)}</td><td class="num">${peso(yearTotals.exp)}</td><td class="num">${peso(yearNet)}</td></tr></tfoot></table>
      ` : ''}
      ${includeAllocation ? `
      <h2>Official 50 / 30 / 20 Net Income Distribution</h2>
      <div class="alloc-grid">
        <div class="alloc-card"><div class="alloc-lbl">50% Rolling Capital</div><div class="alloc-val">${peso(distributable * 0.5)}</div></div>
        <div class="alloc-card"><div class="alloc-lbl">30% Handlers Cut</div><div class="alloc-val">${peso(distributable * HANDLERS_SHARE_RATE)}</div></div>
        <div class="alloc-card"><div class="alloc-lbl">20% Member Dividends</div><div class="alloc-val">${peso(distributable * 0.2)}</div></div>
      </div>
      ` : ''}
      ${includeLedger ? `
      <h2>Itemized ${reportYear} Project Ledger (${yearLedger.length} Entries)</h2>
      ${ledgerRowsHtml
        ? `<table><thead><tr><th>Date</th><th>Type</th><th>Category</th><th>Stage</th><th>Details</th><th class="num">Qty</th><th class="num">Amount</th></tr></thead><tbody>${ledgerRowsHtml}</tbody></table>`
        : '<p>No expenses or sales recorded for this year.</p>'}
      ` : ''}
      <p style="margin-top:18px">Generated ${esc(new Date().toLocaleString())}</p></body></html>`;
    const filename = `AFA-IGP-${projectSlug}-${reportYear}-Report`;
    if (downloadPdf) {
      downloadHtmlAsPdf(html, filename, {
        orientation: 'portrait',
        title: `AFA ${selected} – ${reportYear} Quarterly IGP Report`,
      });
      return;
    }
    openPrintDocument(html, { waitForImages: true, documentTitle: filename });
  };

  // ---------- Modals State (Create & Edit) ----------
  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [editingExpense, setEditingExpense] = useState<IgpExpense | null>(null);

  const [showSaleModal, setShowSaleModal] = useState(false);
  const [editingSale, setEditingSale] = useState<IgpSale | null>(null);

  const [showDividends, setShowDividends] = useState(false);
  const [formError, setFormError] = useState('');

  // Expense Form Fields
  const [expStage, setExpStage] = useState<IgpStage>('Fattening');
  const [expCategory, setExpCategory] = useState('Feeds');
  const [expCustom, setExpCustom] = useState('');
  const [expQty, setExpQty] = useState('');
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(today());
  const [expFundSource, setExpFundSource] = useState('');
  const [expFundChannel, setExpFundChannel] = useState<FundChannel>('cash');

  // Sale Form Fields
  const [saleStage, setSaleStage] = useState<IgpStage>('Fattening');
  const [saleCustomStage, setSaleCustomStage] = useState('');
  const [saleEggSize, setSaleEggSize] = useState<EggSize | ''>('');
  const [saleQty, setSaleQty] = useState('');
  const [saleRevenue, setSaleRevenue] = useState('');
  const [saleDate, setSaleDate] = useState(today());
  const [saleNotes, setSaleNotes] = useState('');
  const [saleFundSource, setSaleFundSource] = useState('');
  const [saleFundChannel, setSaleFundChannel] = useState<FundChannel>('cash');

  useEffect(() => {
    if (!funds.some(fund => fundSourceValue(fund) === expFundSource)) {
      setExpFundSource(funds[0] ? fundSourceValue(funds[0]) : '');
    }
    if (!funds.some(fund => fundSourceValue(fund) === saleFundSource)) {
      setSaleFundSource(funds[0] ? fundSourceValue(funds[0]) : '');
    }
  }, [funds, expFundSource, saleFundSource]);

  // Egg Harvest Submission Form Fields (member daily harvest segregated by size)
  const EMPTY_EGG_SIZE_INPUTS: Record<EggSize, string> = {
    'Small': '',
    'Medium': '',
    'Large': '',
    'Extra Large (XL)': '',
    'Jumbo': '',
    'Cracked / Slightly Broken': '',
  };
  const [showEggModal, setShowEggModal] = useState(false);
  const [eggSizeInputs, setEggSizeInputs] = useState<Record<EggSize, string>>(EMPTY_EGG_SIZE_INPUTS);
  const [eggCount, setEggCount] = useState('');
  const [eggDate, setEggDate] = useState(today());
  const [eggNotes, setEggNotes] = useState('');
  const [approvalRemarks, setApprovalRemarks] = useState('');

  // Livestock / Chicken Mortality Form Fields (immediately deducts from live headcount)
  const [showMortalityModal, setShowMortalityModal] = useState(false);
  const [mortStage, setMortStage] = useState<IgpStage>('RTL');
  const [mortQty, setMortQty] = useState('1');
  const [mortDate, setMortDate] = useState(today());
  const [mortCause, setMortCause] = useState('Illness / Disease');
  const [mortNotes, setMortNotes] = useState('');

  const openAddMortality = () => {
    setMortStage(isPoultry ? 'RTL' : isSwine ? 'Fattening' : isCattle ? 'Fattening' : 'General');
    setMortQty('1');
    setMortDate(today());
    setMortCause('Illness / Disease');
    setMortNotes('');
    setFormError('');
    setShowMortalityModal(true);
  };

  const submitMortality = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onAddMortality) return;
    const qty = Math.floor(Number(mortQty) || 0);
    if (qty < 1) {
      setFormError('Enter at least 1 head/bird for mortality.');
      return;
    }
    const closed = closedMsg(mortDate);
    if (closed) {
      setFormError(closed);
      return;
    }
    onAddMortality({
      produce: selected,
      stage: mortStage || (isPoultry ? 'RTL' : 'General'),
      date: mortDate,
      quantity: qty,
      cause: mortCause,
      notes: mortNotes.trim() || undefined,
    });
    setShowMortalityModal(false);
  };

  const segregatedEggSum = useMemo(
    () => EGG_SIZES.reduce((sum, size) => sum + Math.max(0, Math.floor(Number(eggSizeInputs[size]) || 0)), 0),
    [eggSizeInputs]
  );

  const handleEggSizeInputChange = (size: EggSize, value: string) => {
    setEggSizeInputs((prev) => {
      const next = { ...prev, [size]: value };
      const sum = EGG_SIZES.reduce((acc, s) => acc + Math.max(0, Math.floor(Number(next[s]) || 0)), 0);
      setEggCount(sum > 0 ? String(sum) : '');
      return next;
    });
  };

  const submitEggHarvest = (e: React.FormEvent) => {
    e.preventDefault();
    if (currentUser?.role !== 'Member' || !onSubmitEggHarvest) {
      setFormError('Only member accounts may submit egg harvests.');
      return;
    }
    const breakdown: EggSizeBreakdown = {};
    let breakdownTotal = 0;
    for (const size of EGG_SIZES) {
      const val = Math.max(0, Math.floor(Number(eggSizeInputs[size]) || 0));
      if (val > 0) {
        breakdown[size] = val;
        breakdownTotal += val;
      }
    }
    const count = breakdownTotal > 0 ? breakdownTotal : parseInt(eggCount, 10);
    if (!(count >= 1)) return setFormError('Please enter the number of eggs harvested (segregated by size or total of at least 1).');
    const closed = closedMsg(eggDate);
    if (closed) return setFormError(closed);

    onSubmitEggHarvest?.({
      produce: selected,
      date: eggDate,
      time: new Date().toLocaleTimeString('en-PH', { hour: '2-digit', minute: '2-digit' }),
      collectedBy: currentUser?.name || 'Member',
      eggCount: count,
      ...(breakdownTotal > 0 ? { sizeBreakdown: breakdown } : {}),
      notes: eggNotes.trim() || undefined,
    });
    setEggSizeInputs(EMPTY_EGG_SIZE_INPUTS);
    setEggCount('');
    setEggNotes('');
    setEggDate(today());
    setShowEggModal(false);
  };

  const openAddExpense = () => {
    setEditingExpense(null);
    setExpCategory(getExpenseCategories(selected)[0] || 'Feeds');
    setExpStage(isSwine ? 'Fattening' : isCattle ? 'Fattening' : isPoultry ? 'RTL' : 'General');
    setExpCustom('');
    setExpQty('');
    setExpDesc('');
    setExpAmount('');
    setExpDate(today());
    setExpFundSource(funds[0] ? fundSourceValue(funds[0]) : '');
    setExpFundChannel('cash');
    setFormError('');
    setShowExpenseModal(true);
  };

  const openEditExpense = (expense: IgpExpense) => {
    setEditingExpense(expense);
    const knownCategories = getExpenseCategories(expense.produce || selected);
    if (knownCategories.includes(expense.category) && expense.category !== 'Other') {
      setExpCategory(expense.category);
      setExpCustom('');
    } else {
      setExpCategory('Other');
      setExpCustom(expense.category === 'Other' ? '' : expense.category);
    }
    setExpStage(expense.stage || (isSwine ? 'Fattening' : isCattle ? 'Fattening' : isPoultry ? 'RTL' : 'General'));
    setExpQty(expense.quantity ? String(expense.quantity) : '');
    setExpDesc(expense.description);
    setExpAmount(String(expense.amount));
    setExpDate(expense.date);
    setExpFundSource(expense.fundSource || (funds[0] ? fundSourceValue(funds[0]) : ''));
    setExpFundChannel(expense.fundChannel || 'cash');
    setFormError('');
    setShowExpenseModal(true);
  };

  const openAddSale = () => {
    setEditingSale(null);
    setSaleStage(isSwine ? 'Fattening' : isCattle ? 'Fattening' : isPoultry ? 'Eggs' : 'General');
    setSaleCustomStage('');
    setSaleEggSize('');
    setSaleQty('');
    setSaleRevenue('');
    setSaleNotes('');
    setSaleDate(today());
    setSaleFundSource(funds[0] ? fundSourceValue(funds[0]) : '');
    setSaleFundChannel('cash');
    setFormError('');
    setShowSaleModal(true);
  };

  const openEditSale = (sale: IgpSale) => {
    setEditingSale(sale);
    const detectedEggSize = resolveSaleEggSize(sale);
    const standardStages = isSwine
      ? ['Fattening', 'Breeding', 'Dispersal']
      : isCattle
        ? ['Fattening', 'Dispersal']
        : isPoultry
          ? ['Eggs', 'RTL']
          : null;
    if (standardStages) {
      if (isPoultry && detectedEggSize) {
        setSaleStage('Eggs');
        setSaleCustomStage('');
      } else if (sale.stage && standardStages.includes(sale.stage)) {
        setSaleStage(sale.stage);
        setSaleCustomStage('');
      } else {
        setSaleStage('Other');
        setSaleCustomStage(sale.stage && sale.stage !== 'Other' ? sale.stage : '');
      }
    } else {
      setSaleStage(sale.stage || 'General');
      setSaleCustomStage('');
    }
    setSaleEggSize(detectedEggSize || '');
    setSaleQty(String(sale.quantity || ''));
    setSaleRevenue(String(sale.revenue));
    setSaleNotes(sale.notes || '');
    setSaleDate(sale.date);
    setSaleFundSource(sale.fundSource || (funds[0] ? fundSourceValue(funds[0]) : ''));
    setSaleFundChannel(sale.fundChannel || 'cash');
    setFormError('');
    setShowSaleModal(true);
  };

  const closedMsg = (date: string) => {
    const yr = parseInt(date.substring(0, 4));
    return closedYears.includes(yr) ? `The ${yr} financial book is already closed.` : '';
  };

  const submitExpense = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isTreasurer) return setFormError('Only the treasurer can record or change expenses.');
    if (!funds.some(fund => fundSourceValue(fund) === expFundSource)) {
      return setFormError('Select a registered budget source before recording this expense.');
    }
    const amount = parseFloat(expAmount);
    if (!(amount > 0) || !expDesc.trim()) return setFormError('Please enter a valid amount and description.');
    const closed = closedMsg(expDate);
    if (closed) return setFormError(closed);

    if (expCategory === 'Other' && !expCustom.trim()) {
      return setFormError('Please specify what this expense is for.');
    }
    const cat = expCategory === 'Other' ? expCustom.trim() : expCategory;
    // Quantity only means "heads purchased" for stock categories; ignore it everywhere else.
    const qty = expQty && isIgpStockPurchaseCategory(cat) ? parseInt(expQty, 10) : undefined;

    if (editingExpense) {
      onUpdateExpense?.({
        ...editingExpense,
        produce: selected,
        stage: expStage,
        category: cat,
        quantity: qty,
        description: expDesc.trim(),
        amount,
        date: expDate,
        fundSource: expFundSource,
        fundChannel: expFundChannel,
      });
    } else {
      onAddExpense({
        produce: selected,
        stage: expStage,
        category: cat,
        quantity: qty,
        description: expDesc.trim(),
        amount,
        date: expDate,
        fundSource: expFundSource,
        fundChannel: expFundChannel,
      });
    }
    setShowExpenseModal(false);
  };

  const submitSale = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isTreasurer) return setFormError('Only the treasurer can record or change income.');
    if (!funds.some(fund => fundSourceValue(fund) === saleFundSource)) {
      return setFormError('Select a registered deposit destination before recording this income.');
    }
    const isCustomSaleStage = (isSwine || isCattle || isPoultry) && saleStage === 'Other';
    if (isCustomSaleStage && !saleCustomStage.trim()) {
      return setFormError('Please specify what this income is for.');
    }
    const resolvedSaleStage = isCustomSaleStage ? saleCustomStage.trim() : saleStage;

    const isDispersalSale = resolvedSaleStage === 'Dispersal';
    const revenue = saleRevenue.trim() === '' && isDispersalSale ? 0 : parseFloat(saleRevenue);
    const qty = parseInt(saleQty, 10);
    if (!(revenue >= (isDispersalSale ? 0 : 0.01)) || !(qty >= 1)) {
      return setFormError(
        isDispersalSale
          ? 'Please enter a valid quantity. Revenue can be 0 for a free dispersal.'
          : 'Please enter a valid quantity and amount.'
      );
    }
    if (isPoultry && resolvedSaleStage === 'Eggs') {
      const stock = getAvailableEggsBySize(
        state.eggHarvests || [],
        state.sales || [],
        selected,
        editingSale?.id
      );
      if (saleEggSize) {
        const availableForSize = stock.bySize[saleEggSize] + stock.unsegregated;
        if (qty > availableForSize) {
          return setFormError(
            `Only ${stock.bySize[saleEggSize]} ${saleEggSize} eggs${stock.unsegregated > 0 ? ` (+ ${stock.unsegregated} unsegregated)` : ''} are available to sell.`
          );
        }
      } else if (qty > stock.total) {
        return setFormError(`Only ${stock.total} verified eggs are available to sell.`);
      }
    }
    const closed = closedMsg(saleDate);
    if (closed) return setFormError(closed);

    const chosenEggSize = isPoultry && resolvedSaleStage === 'Eggs' && saleEggSize ? saleEggSize : undefined;

    if (editingSale) {
      onUpdateSale?.({
        ...editingSale,
        produce: selected,
        stage: resolvedSaleStage,
        eggSize: chosenEggSize,
        date: saleDate,
        quantity: qty,
        revenue,
        notes: saleNotes.trim() || undefined,
        fundSource: saleFundSource,
        fundChannel: saleFundChannel,
      });
    } else {
      onAddSale({
        produce: selected,
        stage: resolvedSaleStage,
        eggSize: chosenEggSize,
        date: saleDate,
        quantity: qty,
        revenue,
        notes: saleNotes.trim() || undefined,
        fundSource: saleFundSource,
        fundChannel: saleFundChannel,
      });
    }
    setShowSaleModal(false);
  };

  return (
    <div id="livestock-monitor-container" className="space-y-6 text-left">

      {/* ========================================================================= */}
      {/* 1. MASTER ASSOCIATION LIVESTOCK STATUS BAR (EXECUTIVE OVERVIEW)           */}
      {/* ========================================================================= */}
      <section className="bg-white text-slate-900 rounded-2xl border-[#D5CFC1] p-4 sm:p-5 shadow-sm space-y-4 min-w-0">
        <div className="flex min-w-0 flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-[#E9E4D9] pb-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-300">
                Live Cooperative Assets
              </span>
            </div>
            <h2 className="text-lg sm:text-xl font-black font-display tracking-tight mt-2 text-[#1B4332] flex items-start sm:items-center gap-2 min-w-0">
              <Briefcase className="w-5 h-5 text-emerald-800 shrink-0 mt-0.5 sm:mt-0" />
              <span className="min-w-0 break-words [overflow-wrap:anywhere] leading-tight">AFA Livestock &amp; IGP Monitoring</span>
            </h2>
          </div>

          {canManageProjects && (
            <button
              type="button"
              onClick={() => setShowAddProject(true)}
              className="min-h-10 w-full sm:w-auto px-3.5 py-2 rounded-lg bg-[#1B4332] text-white hover:bg-[#143326] text-sm font-bold transition-colors cursor-pointer flex items-center justify-center gap-2 shrink-0 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300"
            >
              <Plus className="w-4 h-4 text-white" />
              <span>Add New IGP</span>
            </button>
          )}
        </div>

        {/* All Association IGP Portfolios (Automatically renders a card for each active or added IGP) */}
        {produces.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#D5CFC1] bg-[#FAF8F5] p-6 text-center space-y-2">
            <p className="text-sm font-bold text-[#1B4332]">No active IGP projects registered yet.</p>
            <p className="text-xs text-[#4A5F57]">
              {canManageProjects
                ? 'Click "Add New IGP" above to add an association livelihood project (such as RTL Chickens, Swine Raising, or Chairs Rental). Egg harvest tracking automatically appears when an RTL Chicken / Poultry IGP is added.'
                : 'The Treasurer has not registered any active IGP projects yet.'}
            </p>
          </div>
        ) : (
        <div className={`grid min-w-0 grid-cols-1 sm:grid-cols-2 ${
          produces.length <= 2
            ? 'lg:grid-cols-2'
            : produces.length === 3
            ? 'lg:grid-cols-3'
            : 'lg:grid-cols-3 xl:grid-cols-4'
        } gap-2.5`}>
          {produces.map((p) => {
            const isSelected = selected === p;
            const isSwine = isSwineProject(p);
            const isCattle = isCattleProject(p);
            const isPoultry = isPoultryProject(p);

            // Project financial & ledger summary
            const pExpenses = state.expenses.filter((e) => (e.produce || produces[0]) === p);
            const pSales = state.sales.filter((s) => (s.produce || produces[0]) === p);
            const pTotalExp = pExpenses.reduce((sum, e) => sum + e.amount, 0);
            const pTotalRev = pSales.reduce((sum, s) => sum + s.revenue, 0);
            const pNet = pTotalRev - pTotalExp;
            const pUnits = pSales.reduce((sum, s) => sum + toInt(s.quantity), 0);
            const pInventory = inventoryFor(p);
            const pInventoryTotal = currentInventoryTotal(p);

            // Clean title without any livestock emoji
            const displayTitle = getProjectDisplayTitle(p);

            // Badge pill at top right
            let badgeText = 'Active IGP';
            if (isSwine || isCattle || isPoultry) badgeText = `${pInventoryTotal} Head`;
            else if (pInventory) badgeText = `${pInventoryTotal} Units`;
            else if (pUnits > 0) badgeText = `${pUnits} ${isRental(p) ? 'Rented' : 'Units'}`;
            else if (pTotalRev > 0) badgeText = peso(pTotalRev);

            // 3 structured metric rows
            type MetricRow = { label: string; value: string; highlight?: 'emerald' | 'amber' };
            let row1: MetricRow = { label: 'Revenue', value: peso(pTotalRev) };
            let row2: MetricRow = { label: 'Expenses', value: peso(pTotalExp) };
            let row3: MetricRow = {
              label: 'Net Balance',
              value: peso(pNet),
              highlight: pNet >= 0 ? 'emerald' : 'amber'
            };

            if (isSwine) {
              row1 = { label: 'Fattening', value: String(currentStageCount(p, ['Fattening'])) };
              row2 = { label: 'Breeding (Anay)', value: String(currentStageCount(p, ['Breeding', 'Gestation'])) };
              row3 = { label: 'For Dispersal', value: String(currentStageCount(p, ['Dispersal'])), highlight: 'amber' };
            } else if (isCattle) {
              row1 = { label: 'Fattening', value: String(currentStageCount(p, ['Fattening'])) };
              row2 = { label: 'For Dispersal', value: String(currentStageCount(p, ['Dispersal'])), highlight: 'amber' };
              row3 = { label: 'Status', value: 'Active Livelihood' };
            } else if (isPoultry) {
              row1 = { label: 'Ready-to-Lay (RTL)', value: String(currentStageCount(p, ['RTL'])) };
              row2 = {
                label: 'Eggs Available',
                value: String(getAvailableEggCount(state.eggHarvests || [], state.sales || [], p)),
                highlight: 'emerald'
              };
              row3 = { label: 'Coop Setup', value: 'Layer Cages' };
            } else if (pInventory || pInventoryTotal > 0) {
              const stageNames = Object.keys(pInventory.stageBreakdown || {});
              const stageMetric = (index: number, fallback: MetricRow): MetricRow => {
                const stage = stageNames[index];
                return stage ? { label: stage, value: String(currentStageCount(p, [stage])) } : fallback;
              };
              row1 = stageMetric(0, { label: 'Opening Inventory', value: String(pInventoryTotal) });
              row2 = stageMetric(1, { label: 'Gross Revenue', value: peso(pTotalRev) });
              row3 = stageMetric(2, { label: 'Net Balance', value: peso(pNet), highlight: pNet >= 0 ? 'emerald' : 'amber' });
            } else if (pUnits > 0) {
              row1 = { label: isRental(p) ? 'Units Rented' : 'Units Sold', value: String(pUnits) };
              row2 = { label: 'Gross Revenue', value: peso(pTotalRev) };
              row3 = { label: 'Net Balance', value: peso(pNet), highlight: pNet >= 0 ? 'emerald' : 'amber' };
            }

            return (
              <button
                key={p}
                type="button"
                aria-pressed={isSelected}
                onClick={() => selectProject(p)}
                className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300/70 flex flex-col justify-between ${
                  isSelected
                    ? 'bg-emerald-50 text-slate-900 border-emerald-700 shadow-sm'
                    : 'bg-white hover:bg-slate-50 text-slate-900 border-[#D5CFC1]'
                }`}
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                    <span className="text-xs font-black uppercase tracking-wide leading-snug text-[#1B4332]">
                      {displayTitle}
                    </span>
                    <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-full shrink-0 whitespace-nowrap bg-emerald-100 text-[#1B4332]">
                      {badgeText}
                    </span>
                  </div>

                  <div className="mt-2.5 space-y-1 text-xs">
                    <div className="flex justify-between items-center gap-2 font-bold">
                      <span className="text-slate-700">{row1.label}</span>
                      <span className="font-mono font-black text-[#1B4332]">{row1.value}</span>
                    </div>
                    <div className="flex justify-between items-center gap-2 font-bold">
                      <span className="text-slate-700">{row2.label}</span>
                      <span className="font-mono font-black text-[#1B4332]">{row2.value}</span>
                    </div>
                    <div className="flex justify-between items-center gap-2 font-bold">
                      <span className="text-slate-700">{row3.label}</span>
                      <span className={`font-mono font-black ${
                        row3.highlight === 'amber'
                          ? 'text-amber-800'
                          : row3.highlight === 'emerald'
                          ? 'text-emerald-800'
                          : 'text-slate-600'
                      }`}>
                        {row3.value}
                      </span>
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
        )}
      </section>

      {produces.length > 0 && selected && (
      <>
      {/* ========================================================================= */}
      {/* 2. PROJECT SWITCHER BAR                                                   */}
      {/* ========================================================================= */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-4 rounded-2xl border border-[#D5CFC1] bg-white">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-black uppercase text-[#1B4332] flex items-center gap-1.5 mr-1">
            <Filter className="w-4 h-4 text-emerald-700" />
            <span>Select Project:</span>
          </span>
          {produces.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => selectProject(p)}
              aria-pressed={selected === p}
              className={`min-h-11 px-3.5 py-2 rounded-xl text-sm font-bold border transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300 ${
                selected === p
                  ? 'bg-[#1B4332] text-white border-[#1B4332] shadow-sm'
                  : 'bg-[#FAF8F5] text-[#1B4332] border-[#D5CFC1] hover:bg-[#EAF4EC]'
              }`}
            >
              {getProjectDisplayTitle(p)}
            </button>
          ))}
        </div>

        {canManageProjects && (
          <button
            type="button"
            onClick={() => setShowAddProject(true)}
            className="px-3.5 py-2 text-xs font-black rounded-xl border border-dashed border-[#1B4332]/50 text-[#1B4332] hover:bg-[#EAF4EC] cursor-pointer flex items-center gap-1.5 shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add New IGP</span>
          </button>
        )}
      </div>

      {/* ========================================================================= */}
      {/* 3. ACTIVE PROJECT LIVESTOCK & FINANCIAL METRIC CARDS                      */}
      {/* ========================================================================= */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-black uppercase tracking-wider text-[#1B4332]">
            {getProjectDisplayTitle(selected)} — Active Status
          </h3>
          {canManageProjects && onDeleteProduce && Boolean(selected) && (
            <button
              type="button"
              onClick={() => {
                if (window.confirm(`Are you sure you want to remove the "${selected}" project?`)) {
                  onDeleteProduce(selected);
                }
              }}
              className="text-xs text-rose-700 hover:text-rose-900 font-bold flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Remove Project
            </button>
          )}
        </div>

        {isPoultry ? (
          <div className="space-y-3">
            {/* Operational Row: Flock Headcount & Egg Stock */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Headcount Card */}
              <div className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
                <div className="min-w-0">
                  <span className="text-[11px] font-black uppercase tracking-wider text-emerald-800 block">
                    Total RTL Birds
                  </span>
                  <div className="text-2xl font-black text-[#1B4332] font-mono tabular-nums mt-1">
                    {currentRtl} birds
                  </div>
                  {totalProjectMortalities > 0 && (
                    <p className="mt-1 text-xs font-bold text-rose-800">
                      Mortality deducted: -{totalProjectMortalities} bird(s)
                    </p>
                  )}
                </div>
                {onAddMortality && (
                  <button
                    type="button"
                    onClick={openAddMortality}
                    className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-900 border border-rose-300 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>Log Dead Chickens</span>
                  </button>
                )}
              </div>

              {/* Eggs Available Card */}
              <div className="p-4 rounded-2xl border border-amber-200 bg-amber-50/70 min-w-0">
                <span className="text-[11px] font-black uppercase tracking-wider text-amber-800 block">Eggs Available for Sale</span>
                <div className="text-2xl font-black text-[#1B4332] font-mono tabular-nums mt-1">{currentEggInventory} eggs</div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {EGG_SIZES.map((size) => (
                    <span
                      key={size}
                      className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded border whitespace-nowrap ${
                        size === 'Cracked / Slightly Broken'
                          ? currentEggStock.bySize[size] > 0
                            ? 'bg-amber-100 text-amber-950 border-amber-400'
                            : 'bg-amber-100/50 text-amber-800/70 border-amber-200'
                          : currentEggStock.bySize[size] > 0
                            ? 'bg-white text-[#1B4332] border-amber-300'
                            : 'bg-amber-100/50 text-amber-800/70 border-amber-200'
                      }`}
                      title={`${size}: ${currentEggStock.bySize[size]} available`}
                    >
                      {EGG_SIZE_SHORT_LABELS[size]}: {currentEggStock.bySize[size]}
                    </span>
                  ))}
                  {currentEggStock.unsegregated > 0 && (
                    <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded border bg-white text-amber-900 border-amber-300 whitespace-nowrap">
                      Unclassified: {currentEggStock.unsegregated}
                    </span>
                  )}
                </div>
                <p className="mt-1.5 text-[11px] font-semibold text-amber-900">Segregated by size • Approved harvests minus eggs sold</p>
              </div>
            </div>

            {/* Financial Summary Row */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Revenue Card */}
              <div className="p-4 rounded-2xl border border-emerald-200 bg-white min-w-0">
                <span className="text-xs font-bold uppercase tracking-wide text-slate-700 block">Gross Revenue</span>
                <div className="text-xl lg:text-2xl font-black text-emerald-700 font-mono tabular-nums whitespace-nowrap mt-1">{peso(totalRevenue)}</div>
              </div>

              {/* Expenses Card */}
              <div className="p-4 rounded-2xl border border-rose-200 bg-white min-w-0">
                <span className="text-xs font-bold uppercase tracking-wide text-slate-700 block">Total Expenses</span>
                <div className="text-xl lg:text-2xl font-black text-rose-700 font-mono tabular-nums whitespace-nowrap mt-1">{peso(totalExpenses)}</div>
              </div>

              {/* Net Margin Card */}
              <div className="p-4 rounded-2xl border border-[#D5CFC1] bg-white min-w-0">
                <span className="text-xs font-bold uppercase tracking-wide text-slate-700 block">Net Proceeds</span>
                <div className={`text-xl lg:text-2xl font-black font-mono tabular-nums whitespace-nowrap mt-1 ${net >= 0 ? 'text-[#1B4332]' : 'text-rose-700'}`}>
                  {peso(net)}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            {/* Headcount Card */}
            <div className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50/70 flex flex-col justify-between min-w-0">
              <div>
                <span className="text-[11px] font-black uppercase tracking-wider text-emerald-800 block">
                  {isSwine ? 'Total Swine Heads' : isCattle ? 'Total Cattle Heads' : 'Inventory / Units'}
                </span>
                <div className="text-xl 2xl:text-2xl font-black text-[#1B4332] font-mono tabular-nums mt-1">
                  {isSwine ? `${totalSwine} heads` : isCattle ? `${totalCattle} heads` : selectedInventory || selectedInventoryTotal > 0 ? `${selectedInventoryTotal} units` : 'Active'}
                </div>
                {isLivestock && totalProjectMortalities > 0 && (
                  <p className="mt-1.5 text-[11px] font-bold text-rose-800">
                    Mortality deducted: -{totalProjectMortalities} head(s)
                  </p>
                )}
              </div>
              {isLivestock && onAddMortality && (
                <button
                  type="button"
                  onClick={openAddMortality}
                  className="mt-2.5 w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-900 border border-rose-300 text-xs font-bold transition-colors cursor-pointer"
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>Log Mortality / Loss</span>
                </button>
              )}
            </div>

            {/* Revenue Card */}
            <div className="p-4 rounded-2xl border border-emerald-200 bg-white min-w-0">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-700 block">Gross Revenue</span>
              <div className="text-xl 2xl:text-2xl font-black text-emerald-700 font-mono tabular-nums whitespace-nowrap mt-1">{peso(totalRevenue)}</div>
            </div>

            {/* Expenses Card */}
            <div className="p-4 rounded-2xl border border-rose-200 bg-white min-w-0">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-700 block">Total Expenses</span>
              <div className="text-xl 2xl:text-2xl font-black text-rose-700 font-mono tabular-nums whitespace-nowrap mt-1">{peso(totalExpenses)}</div>
            </div>

            {/* Net Margin Card */}
            <div className="p-4 rounded-2xl border border-[#D5CFC1] bg-white min-w-0">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-700 block">Net Proceeds</span>
              <div className={`text-xl 2xl:text-2xl font-black font-mono tabular-nums whitespace-nowrap mt-1 ${net >= 0 ? 'text-[#1B4332]' : 'text-rose-700'}`}>
                {peso(net)}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* ========================================================================= */}
      {/* 4. LEDGER & QUARTERLY REPORT (WITH FULL CRUD)                             */}
      {/* ========================================================================= */}
      <section className="rounded-3xl border border-[#D5CFC1] bg-white p-5 space-y-4 shadow-sm">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex rounded-xl border border-[#D5CFC1] overflow-hidden">
            <button
              type="button"
              aria-pressed={view === 'ledger'}
              onClick={() => setView('ledger')}
              className={`min-h-11 px-4 py-2 text-sm font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300 ${
                view === 'ledger' ? 'bg-[#1B4332] text-white' : 'bg-white text-[#1B4332] hover:bg-[#EAF4EC]'
              }`}
            >
              Project Ledger
            </button>
            <button
              type="button"
              aria-pressed={view === 'report'}
              onClick={() => setView('report')}
              className={`min-h-11 px-4 py-2 text-sm font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300 ${
                view === 'report' ? 'bg-[#1B4332] text-white' : 'bg-white text-[#1B4332] hover:bg-[#EAF4EC]'
              }`}
            >
              Quarterly Report
            </button>
            <button
              type="button"
              aria-pressed={view === 'handlers'}
              onClick={() => setView('handlers')}
              className={`min-h-11 px-4 py-2 text-sm font-bold cursor-pointer flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300 ${
                view === 'handlers' ? 'bg-[#1B4332] text-white' : 'bg-white text-[#1B4332] hover:bg-[#EAF4EC]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Handlers</span>
              <span
                className={`text-[10px] font-mono font-black px-1.5 py-0.5 rounded-full ${
                  view === 'handlers' ? 'bg-white/20 text-white' : 'bg-[#EAF4EC] text-[#1B4332]'
                }`}
              >
                {activeProjectHandlers.length}
              </span>
            </button>
          </div>

          {/* Action Buttons for Authorized Officers (Auditor, Treasurer, President, VP) */}
          {isTreasurerOrOfficer && view === 'ledger' && (
            <div className="flex items-center gap-2">
              {isTreasurer && (
              <button
                type="button"
                onClick={openAddExpense}
                className="px-3.5 py-2 text-xs font-black rounded-xl border border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100 cursor-pointer flex items-center gap-1.5 shadow-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Expense</span>
              </button>
              )}
              {isTreasurer && (
              <button
                type="button"
                onClick={openAddSale}
                className="min-h-11 px-3.5 py-2 text-sm font-bold rounded-xl bg-[#1B4332] text-white hover:bg-[#143326] cursor-pointer flex items-center gap-1.5 shadow-xs focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Sale / Income</span>
              </button>
              )}
            </div>
          )}

          {/* Member/Officer: Submit Daily Egg Harvest (replaces old chore log) */}
          {currentUser.role === 'Member' && onSubmitEggHarvest && isPoultry && view === 'ledger' && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowEggModal(true)}
                className="min-h-11 px-3.5 py-2 text-sm font-bold rounded-xl bg-amber-500 text-white hover:bg-amber-600 cursor-pointer flex items-center gap-1.5 shadow-xs focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Submit Egg Harvest (Today)</span>
              </button>
            </div>
          )}
        </div>

        {/* VIEW 1: LEDGER TABLE WITH EDIT & DELETE */}
        {view === 'ledger' ? (
          ledger.length === 0 ? (
            <div className="text-center py-12 bg-[#FAF8F5] rounded-2xl border border-dashed border-[#D5CFC1] space-y-2">
              <p className="text-sm font-semibold text-slate-700">No transactions recorded for {selected} yet.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                    <th className="py-2.5 pr-3 font-black">Date</th>
                    <th className="py-2.5 pr-3 font-black">Type / Category</th>
                    <th className="py-2.5 pr-3 font-black">Stage / Tag</th>
                    <th className="py-2.5 pr-3 font-black">Description & Notes</th>
                    <th className="py-2.5 pr-3 text-right font-black">Qty / Heads</th>
                    <th className="py-2.5 pr-3 text-right font-black">Amount</th>
                    <th className="py-2.5 pr-3 font-black">Recorded By</th>
                    {isTreasurerOrOfficer && <th className="py-2.5 text-center font-black">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ledger.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-2.5 pr-3 font-mono text-slate-600 whitespace-nowrap">{r.date}</td>
                      <td className="py-2.5 pr-3 font-black text-[#1B4332] whitespace-nowrap">
                        <span className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          r.kind === 'Expense' ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'
                        }`}>
                          {r.label}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600 font-bold whitespace-nowrap">
                        {r.stage ? (
                          <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                            {r.stage}
                          </span>
                        ) : '—'}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-700 max-w-xs whitespace-normal break-words">{r.detail}</td>
                      <td className="py-2.5 pr-3 text-right font-mono font-bold text-slate-800">
                        {r.qty ? `${r.qty}` : '—'}
                      </td>
                      <td className={`py-2.5 pr-3 text-right font-mono font-black whitespace-nowrap ${
                        r.amount < 0 ? 'text-rose-700' : 'text-emerald-700'
                      }`}>
                        {r.amount < 0 ? '−' : '+'}{peso(Math.abs(r.amount))}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-500 text-[10px] font-bold whitespace-nowrap">{r.by || 'Officer'}</td>

                      {/* CRUD Actions: Edit & Delete (Expenses only; Sales are final & cannot be edited; no sales approval required) */}
                      {isTreasurerOrOfficer && (
                        <td className="py-2.5 text-center whitespace-nowrap">
                        {r.itemType === 'sale' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold" title="Sales are final upon recording — cannot be edited and require no separate approval">
                            <Lock className="w-2.5 h-2.5" /> Final Sale
                          </span>
                        ) : isTreasurer ? (
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                const locked = closedMsg(r.date);
                                if (locked) {
                                  window.alert(locked);
                                  return;
                                }
                                openEditExpense(r.rawExpense);
                              }}
                              className="p-1 rounded-lg hover:bg-slate-200 text-[#1B4332] transition-colors cursor-pointer"
                              title="Edit expense"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {onToggleArchiveExpense && (
                              <button
                                type="button"
                                onClick={() => {
                                  const locked = closedMsg(r.date);
                                  if (locked) {
                                    window.alert(locked);
                                    return;
                                  }
                                  setArchiveTarget({
                                    type: 'expense',
                                    id: r.id,
                                    title: `${r.detail} (${peso(Math.abs(r.amount))})`,
                                    subtitle: `${r.date} • ${selected}`,
                                  });
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-[10px] font-bold transition-colors cursor-pointer"
                                title="Archive expense (recoverable anytime)"
                              >
                                <Archive className="w-3 h-3" />
                                <span>Archive</span>
                              </button>
                            )}
                          </div>
                          ) : (
                            <span className="text-[10px] font-bold text-slate-400">Treasurer only</span>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : view === 'report' ? (
          /* VIEW 2: QUARTERLY FINANCIAL REPORT */
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={reportYear}
                onChange={(e) => setReportYear(Number(e.target.value))}
                aria-label="Report year"
                className="px-3 py-2 text-sm rounded-xl border border-[#D5CFC1] bg-white font-black text-[#1B4332]"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>

              {isYearClosed && (
                <span className="text-[11px] font-black px-2.5 py-1 rounded-full bg-[#1B4332] text-white flex items-center gap-1">
                  <Lock className="w-3 h-3" /> Book Closed
                </span>
              )}

              <div className="ml-auto flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => printReport(true)}
                  className="px-3.5 py-2 text-xs font-black rounded-xl bg-[#1B4332] text-white hover:bg-[#143326] cursor-pointer flex items-center gap-1"
                >
                  <FileText className="w-3.5 h-3.5" /> Export PDF
                </button>
                <button
                  type="button"
                  onClick={() => setShowReportPreview(true)}
                  className="px-3.5 py-2 text-xs font-black rounded-xl border border-[#D5CFC1] text-[#1B4332] hover:bg-[#EAF4EC] cursor-pointer flex items-center gap-1"
                >
                  <Printer className="w-3.5 h-3.5" /> Preview &amp; Print Report
                </button>
                <button
                  type="button"
                  onClick={() => setShowDividends(true)}
                  className="px-3.5 py-2 text-xs font-black rounded-xl border border-[#D5CFC1] text-[#1B4332] hover:bg-[#EAF4EC] cursor-pointer flex items-center gap-1"
                >
                  <Calculator className="w-3.5 h-3.5" /> Dividends Calculator
                </button>
                {isTreasurerOrOfficer && onCloseDecemberBook && !isYearClosed && (
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(`Close the ${reportYear} financial book? No further modifications can be made for ${reportYear}.`)) {
                        onCloseDecemberBook(reportYear);
                      }
                    }}
                    className="px-3.5 py-2 text-xs font-black rounded-xl bg-[#1B4332] text-white hover:bg-[#143326] cursor-pointer flex items-center gap-1"
                  >
                    <Lock className="w-3.5 h-3.5" /> Close {reportYear} Book
                  </button>
                )}
              </div>
            </div>

            <ExportSectionSelector
              title="Choose IGP Report Sections to Print / Export"
              options={IGP_REPORT_SECTIONS}
              selected={reportSections}
              onChange={setReportSections}
              compact
            />

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                    <th className="py-2.5 pr-3 font-black">Quarter Period</th>
                    <th className="py-2.5 pr-3 text-right font-black">Units / Heads Sold</th>
                    <th className="py-2.5 pr-3 text-right font-black">Gross Revenue</th>
                    <th className="py-2.5 pr-3 text-right font-black">Expenses</th>
                    <th className="py-2.5 text-right font-black">Net Proceeds</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {quarters.map((q) => (
                    <tr key={q.name}>
                      <td className="py-2.5 pr-3 font-sans font-black text-[#1B4332]">
                        {q.name} <span className="font-semibold text-slate-500">({q.label})</span>
                      </td>
                      <td className="py-2.5 pr-3 text-right">{q.units}</td>
                      <td className="py-2.5 pr-3 text-right text-emerald-700">{peso(q.rev)}</td>
                      <td className="py-2.5 pr-3 text-right text-rose-700">{peso(q.exp)}</td>
                      <td className={`py-2.5 text-right font-black ${q.net >= 0 ? 'text-[#1B4332]' : 'text-rose-700'}`}>
                        {peso(q.net)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 font-mono font-black text-sm">
                    <td className="py-3 pr-3 font-sans text-[#1B4332]">Annual Total ({reportYear})</td>
                    <td className="py-3 pr-3 text-right">{yearTotals.units}</td>
                    <td className="py-3 pr-3 text-right text-emerald-700">{peso(yearTotals.rev)}</td>
                    <td className="py-3 pr-3 text-right text-rose-700">{peso(yearTotals.exp)}</td>
                    <td className="py-3 text-right text-[#1B4332]">{peso(yearTotals.rev - yearTotals.exp)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <OfficialPrintPreviewModal
              isOpen={showReportPreview}
              onClose={() => setShowReportPreview(false)}
              title={`Quarterly IGP Report — ${selected}`}
              subtitle={`Fiscal Year ${reportYear}${isYearClosed ? ' • BOOK CLOSED' : ''}`}
              filename={`AFA-IGP-${String(selected || 'IGP').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'IGP'}-${reportYear}-Report`}
              defaultOrientation="portrait"
              controls={
                <ExportSectionSelector
                  title="Choose IGP Report Sections to Print / Export"
                  options={IGP_REPORT_SECTIONS}
                  selected={reportSections}
                  onChange={setReportSections}
                  compact
                />
              }
              signatories={[
                { label: 'Prepared By:', name: resolveOfficerName(users, 'Treasurer'), role: 'Treasurer, AFA' },
                { label: 'Verified By:', name: resolveOfficerName(users, 'Auditor'), role: 'Auditor, AFA' },
                { label: 'Attested By:', name: resolveOfficerName(users, 'President'), role: 'President, AFA' },
              ]}
            >
              {reportSections.includes('quarters') && (
                <>
                  <h3 className="afa-doc-section-title">Quarterly Performance Summary ({reportYear})</h3>
                  <table className="afa-doc-table">
                    <thead>
                      <tr>
                        <th>Quarter</th>
                        <th className="num">Units Sold</th>
                        <th className="num">Revenue</th>
                        <th className="num">Expenses</th>
                        <th className="num">Net Proceeds</th>
                      </tr>
                    </thead>
                    <tbody>
                      {quarters.map((q) => (
                        <tr key={q.name}>
                          <td><strong>{q.name}</strong> ({q.label})</td>
                          <td className="num">{q.units}</td>
                          <td className="num inc">{peso(q.rev)}</td>
                          <td className="num exp">{peso(q.exp)}</td>
                          <td className="num">{peso(q.net)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td>Annual Total ({reportYear})</td>
                        <td className="num">{yearTotals.units}</td>
                        <td className="num">{peso(yearTotals.rev)}</td>
                        <td className="num">{peso(yearTotals.exp)}</td>
                        <td className="num">{peso(yearTotals.rev - yearTotals.exp)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </>
              )}

              {reportSections.includes('allocation') && (() => {
                const distributable = Math.max(0, yearTotals.rev - yearTotals.exp);
                return (
                  <>
                    <h3 className="afa-doc-section-title">Official 50 / 30 / 20 Net Income Distribution</h3>
                    <div className="afa-doc-kpi-grid">
                      <div className="afa-doc-kpi-card">
                        <div className="afa-doc-kpi-label">50% Rolling Capital</div>
                        <div className="afa-doc-kpi-value">{peso(distributable * 0.5)}</div>
                      </div>
                      <div className="afa-doc-kpi-card">
                        <div className="afa-doc-kpi-label">30% Handlers Cut</div>
                        <div className="afa-doc-kpi-value">{peso(distributable * HANDLERS_SHARE_RATE)}</div>
                      </div>
                      <div className="afa-doc-kpi-card">
                        <div className="afa-doc-kpi-label">20% Member Dividends</div>
                        <div className="afa-doc-kpi-value">{peso(distributable * 0.2)}</div>
                      </div>
                    </div>
                  </>
                );
              })()}

              {reportSections.includes('ledger') && (() => {
                const yearLedger = ledger.filter((entry) => parseInt(entry.date?.substring(0, 4)) === reportYear);
                return (
                  <>
                    <h3 className="afa-doc-section-title">Itemized {reportYear} Project Ledger ({yearLedger.length} Entries)</h3>
                    {yearLedger.length === 0 ? (
                      <p className="afa-doc-callout">No expenses or sales recorded for {reportYear}.</p>
                    ) : (
                      <table className="afa-doc-table">
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>Type</th>
                            <th>Category</th>
                            <th>Stage</th>
                            <th>Details</th>
                            <th className="num">Qty</th>
                            <th className="num">Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          {yearLedger.map((entry) => (
                            <tr key={`${entry.itemType}-${entry.id}`}>
                              <td>{entry.date}</td>
                              <td>{entry.kind}</td>
                              <td>{entry.label}</td>
                              <td>{entry.stage || '—'}</td>
                              <td>{entry.detail || '—'}</td>
                              <td className="num">{entry.qty ?? '—'}</td>
                              <td className={`num ${entry.amount >= 0 ? 'inc' : 'exp'}`}>
                                {entry.amount >= 0 ? '+' : ''}{peso(entry.amount)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </>
                );
              })()}
            </OfficialPrintPreviewModal>
          </div>
        ) : null}

        {/* VIEW 3: PROJECT HANDLERS (30% CUT ASSIGNMENT — TREASURER MANAGED) */}
        {view === 'handlers' && (() => {
          const projectNet = Math.max(0, net);
          const handlersPool = projectNet * HANDLERS_SHARE_RATE;
          const estPerHandler = activeProjectHandlers.length > 0 ? handlersPool / activeProjectHandlers.length : 0;
          return (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-2xl border border-[#D5CFC1] bg-[#FAF8F5] p-3.5">
                  <div className="text-[11px] font-black uppercase tracking-wider text-slate-600">
                    {selected} Net Income
                  </div>
                  <div className="text-lg font-black font-mono tabular-nums text-[#1B4332] mt-0.5">
                    {peso(projectNet)}
                  </div>
                </div>
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                  <div className="text-[11px] font-black uppercase tracking-wider text-emerald-900">
                    30% Handlers Cut Pool
                  </div>
                  <div className="text-lg font-black font-mono tabular-nums text-emerald-800 mt-0.5">
                    {peso(handlersPool)}
                  </div>
                </div>
                <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-black uppercase tracking-wider text-amber-900">
                      Est. Share / Active Handler ({activeProjectHandlers.length})
                    </div>
                    <div className="text-lg font-black font-mono tabular-nums text-amber-900 mt-0.5">
                      {activeProjectHandlers.length > 0 ? peso(estPerHandler) : 'Unassigned'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowDividends(true)}
                    className="px-2.5 py-1.5 text-[11px] font-black rounded-xl bg-[#1B4332] text-white hover:bg-[#143326] cursor-pointer flex items-center gap-1 shrink-0"
                  >
                    <Calculator className="w-3.5 h-3.5" />
                    <span>Calculator</span>
                  </button>
                </div>
              </div>

              {isTreasurer && onAddHandler ? (
                <form
                  onSubmit={submitAssignHandler}
                  className="rounded-2xl border border-[#B7CDBB] bg-[#FAF8F5] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-black uppercase tracking-wider text-[#1B4332] flex items-center gap-1.5">
                      <UserPlus className="w-4 h-4 text-emerald-700" />
                      <span>Assign Handler to {selected}</span>
                    </h4>
                    <span className="text-[10px] font-bold text-slate-600">
                      Equal split of 30% net income across active handlers
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                    <div className="md:col-span-5">
                      <label className="block text-[10px] font-black uppercase text-[#1B4332] mb-1">
                        Association Member
                      </label>
                      <select
                        value={handlerMemberId}
                        onChange={(e) => {
                          setHandlerMemberId(e.target.value);
                          setHandlerFormError('');
                        }}
                        className="w-full form-input px-3 py-2 text-xs font-semibold text-[#163327]"
                        required
                      >
                        <option value="">Select member...</option>
                        {assignableMembers.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}{m.farmLocation ? ` — ${m.farmLocation}` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="md:col-span-3">
                      <label className="block text-[10px] font-black uppercase text-[#1B4332] mb-1">
                        Handler Duty / Role
                      </label>
                      <select
                        value={handlerRoleLabel}
                        onChange={(e) => setHandlerRoleLabel(e.target.value)}
                        className="w-full form-input px-3 py-2 text-xs font-semibold text-[#163327]"
                      >
                        <option value="Lead Handler">Lead Handler</option>
                        <option value="Co-Handler">Co-Handler</option>
                        <option value="Caretaker">Caretaker</option>
                        <option value="Project Handler">Project Handler</option>
                      </select>
                    </div>
                    <div className="md:col-span-4">
                      <label className="block text-[10px] font-black uppercase text-[#1B4332] mb-1">
                        Notes (Optional)
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={handlerNotes}
                          onChange={(e) => setHandlerNotes(e.target.value)}
                          placeholder="e.g. Daily feeding & coop care"
                          className="w-full form-input px-3 py-2 text-xs font-semibold text-[#163327]"
                        />
                        <button
                          type="submit"
                          className="px-3.5 py-2 rounded-xl bg-[#1B4332] hover:bg-[#143326] text-white text-xs font-black cursor-pointer shrink-0"
                        >
                          Assign
                        </button>
                      </div>
                    </div>
                  </div>
                  {handlerFormError && (
                    <p className="text-xs font-bold text-rose-700">{handlerFormError}</p>
                  )}
                </form>
              ) : (
                <div className="rounded-xl border border-[#D5CFC1] bg-[#FAF8F5] px-3.5 py-2.5 text-xs text-slate-600 font-semibold">
                  Project handler assignments are managed exclusively by the Treasurer or Assistant Treasurer.
                </div>
              )}

              {selectedProjectHandlers.length === 0 ? (
                <div className="text-center py-10 bg-[#FAF8F5] rounded-2xl border border-dashed border-[#D5CFC1] space-y-1.5">
                  <Users className="w-8 h-8 text-[#2D6A4F]/60 mx-auto" />
                  <p className="text-sm font-bold text-[#1B4332]">No handlers assigned to {selected} yet</p>
                  <p className="text-xs text-slate-600">
                    Assign one or more association members above so their 30% handlers cut is calculated automatically in the Dividends Calculator.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 bg-slate-50 border-b border-slate-200">
                        <th className="py-2.5 px-3 font-black">Handler Name</th>
                        <th className="py-2.5 px-3 font-black">Duty / Role</th>
                        <th className="py-2.5 px-3 font-black">Assigned Date</th>
                        <th className="py-2.5 px-3 font-black">Status</th>
                        <th className="py-2.5 px-3 text-right font-black">Est. 30% Share</th>
                        {isTreasurer && <th className="py-2.5 px-3 text-center font-black">Actions</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedProjectHandlers.map((h) => {
                        const isActiveHandler = h.status !== 'Inactive';
                        const linkedMember = members.find((m) => m.id === h.memberId);
                        return (
                          <tr key={h.id} className={!isActiveHandler ? 'bg-slate-50/70 opacity-75' : 'hover:bg-slate-50'}>
                            <td className="py-2.5 px-3">
                              <div className="font-bold text-[#1B4332]">{h.memberName}</div>
                              <div className="text-[10px] text-slate-500">
                                {linkedMember?.farmLocation || 'Association Member'}
                                {h.notes ? ` • ${h.notes}` : ''}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 font-semibold text-slate-700">{h.roleLabel || 'Handler'}</td>
                            <td className="py-2.5 px-3 font-mono text-slate-600">{h.assignedDate || '—'}</td>
                            <td className="py-2.5 px-3">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black ${
                                  isActiveHandler
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-slate-200 text-slate-700'
                                }`}
                              >
                                {isActiveHandler ? <UserCheck className="w-3 h-3" /> : <UserX className="w-3 h-3" />}
                                {isActiveHandler ? 'Active' : 'Inactive'}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-black text-emerald-800">
                              {isActiveHandler ? peso(estPerHandler) : '₱0.00'}
                            </td>
                            {isTreasurer && (
                              <td className="py-2.5 px-3">
                                <div className="flex items-center justify-center gap-1.5">
                                  {onToggleHandlerStatus && (
                                    <button
                                      type="button"
                                      onClick={() => onToggleHandlerStatus(h.id)}
                                      className="px-2 py-1 text-[10px] font-bold rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
                                    >
                                      {isActiveHandler ? 'Deactivate' : 'Reactivate'}
                                    </button>
                                  )}
                                  {onToggleArchiveHandler && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setArchiveTarget({
                                          type: 'handler',
                                          id: h.id,
                                          title: h.memberName,
                                          subtitle: `${h.roleLabel || 'Handler'} • ${selected}`,
                                        })
                                      }
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-100 cursor-pointer"
                                      title="Archive handler"
                                      aria-label={`Archive ${h.memberName}`}
                                    >
                                      <Archive className="w-3 h-3" />
                                      <span>Archive</span>
                                    </button>
                                  )}
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {archivedProjectHandlers.length > 0 && (
                <div className="pt-2 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => setShowArchivedHandlers((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-800 hover:underline cursor-pointer"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    <span>{showArchivedHandlers ? 'Hide' : 'Show'} Archived Handlers ({archivedProjectHandlers.length})</span>
                  </button>
                  {showArchivedHandlers && (
                    <div className="mt-2 space-y-1.5">
                      {archivedProjectHandlers.map((h) => (
                        <div key={h.id} className="flex items-center justify-between gap-2 bg-amber-50/70 border border-amber-200 rounded-xl px-3 py-2 text-xs">
                          <div>
                            <span className="font-bold text-slate-900">{h.memberName}</span>
                            <span className="text-slate-600 ml-2">({h.roleLabel || 'Handler'})</span>
                            {h.archivedDate && (
                              <span className="text-[11px] text-amber-800 ml-2">• Archived {h.archivedDate}</span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            {onToggleArchiveHandler && (
                              <button
                                type="button"
                                onClick={() => onToggleArchiveHandler(h.id, false)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-300 font-bold text-[11px] cursor-pointer"
                              >
                                <ArchiveRestore className="w-3 h-3" />
                                <span>Restore</span>
                              </button>
                            )}
                            {isPresident && onDeleteHandler && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPermDeleteTarget({
                                    type: 'handler',
                                    id: h.id,
                                    title: h.memberName,
                                    archivedDate: h.archivedDate,
                                    archivedBy: h.archivedBy,
                                    archiveReason: h.archiveReason,
                                  })
                                }
                                className="p-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 cursor-pointer"
                                title="Delete Permanently (President Only)"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}
      </section>

      {/* ========================================================================= */}
      {/* 4b. LIVESTOCK / POULTRY MORTALITY LOG (AUTO-DEDUCTED FROM LIVE HEADCOUNT) */}
      {/* ========================================================================= */}
      {isLivestock && (projectMortalities.length > 0 || onAddMortality) && (
        <section className="rounded-3xl border border-rose-200/80 bg-white p-5 space-y-3 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-rose-100 pb-3">
            <div>
              <h3 className="text-sm font-black uppercase tracking-wider text-rose-900 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" />
                <span>{isPoultry ? 'Poultry Mortality Log' : 'Livestock Mortality / Loss Log'}</span>
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Deaths noted here automatically deduct from the active headcount ({totalProjectMortalities} {isPoultry ? 'bird(s)' : 'head(s)'} total). Once recorded, mortality entries are finalized and cannot be deleted.
              </p>
            </div>
            {onAddMortality && (
              <button
                type="button"
                onClick={openAddMortality}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Record {isPoultry ? 'Chicken' : 'Livestock'} Mortality</span>
              </button>
            )}
          </div>

          {projectMortalities.length === 0 ? (
            <p className="text-xs text-slate-500 italic py-2">
              No mortalities recorded for {getProjectDisplayTitle(selected)}.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                    <th className="py-2 pr-3 font-black">Date</th>
                    <th className="py-2 pr-3 font-black">Stage</th>
                    <th className="py-2 pr-3 font-black text-right">Deducted</th>
                    <th className="py-2 pr-3 font-black">Cause</th>
                    <th className="py-2 pr-3 font-black">Notes</th>
                    <th className="py-2 pr-3 font-black">Recorded By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {projectMortalities.map((m) => (
                    <tr key={m.id} className="hover:bg-rose-50/40">
                      <td className="py-2.5 pr-3 font-mono text-slate-700 whitespace-nowrap">{m.date}</td>
                      <td className="py-2.5 pr-3 font-bold text-[#1B4332]">{m.stage || 'General'}</td>
                      <td className="py-2.5 pr-3 text-right font-mono font-black text-rose-700 whitespace-nowrap">
                        -{m.quantity} {isPoultry ? 'bird(s)' : 'head(s)'}
                      </td>
                      <td className="py-2.5 pr-3 font-semibold text-slate-800">{m.cause || 'Unspecified'}</td>
                      <td className="py-2.5 pr-3 text-slate-600">{m.notes || '—'}</td>
                      <td className="py-2.5 pr-3 text-slate-600 whitespace-nowrap">{m.recordedBy}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
      </>
      )}

      {/* ========================================================================= */}
      {/* 5. MODAL: ADD / EDIT EXPENSE                                              */}
      {/* ========================================================================= */}
      {showExpenseModal && (
        <Modal
          title={editingExpense ? `Edit Expense — ${selected}` : `Add Expense — ${selected}`}
          onClose={() => setShowExpenseModal(false)}
        >
          <form onSubmit={submitExpense} className="space-y-3.5 text-left">
            {/* Stage Selector */}
            {isSwine && (
              <div>
                <label className={labelCls}>Swine Stage / Classification</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['Fattening', 'Breeding', 'Dispersal'] as IgpStage[]).map((stg) => (
                    <button
                      key={stg}
                      type="button"
                      onClick={() => setExpStage(stg)}
                      aria-pressed={expStage === stg}
                      className={`min-h-11 py-2 text-sm font-bold rounded-lg border cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300 ${
                        expStage === stg ? 'bg-[#1B4332] text-white border-[#1B4332]' : 'bg-white text-[#1B4332] border-[#D5CFC1]'
                      }`}
                    >
                      {stg}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {isCattle && (
              <div>
                <label className={labelCls}>Cattle Stage / Classification</label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(['Fattening', 'Dispersal'] as IgpStage[]).map((stg) => (
                    <button
                      key={stg}
                      type="button"
                      onClick={() => setExpStage(stg)}
                      aria-pressed={expStage === stg}
                      className={`min-h-11 py-2 text-sm font-bold rounded-lg border cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300 ${
                        expStage === stg ? 'bg-[#1B4332] text-white border-[#1B4332]' : 'bg-white text-[#1B4332] border-[#D5CFC1]'
                      }`}
                    >
                      {stg === 'Fattening' ? 'Cattle Fattening' : 'Cattle Dispersal'}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {isPoultry && (
              <div>
                <label className={labelCls}>Poultry Classification</label>
                <div className="p-2 bg-emerald-50 rounded-lg border border-emerald-200 text-xs font-black text-[#1B4332]">
                  Ready-to-Lay (RTL) Layer Portfolio
                </div>
              </div>
            )}

            {!isSwine && !isCattle && !isPoultry && (
              <div>
                <label className={labelCls}>Stage / Classification</label>
                <input type="text" value={expStage} onChange={(event) => setExpStage(event.target.value)} className={inputCls} />
              </div>
            )}

            <div>
              <label className={labelCls}>Expense Category</label>
              <select
                value={expCategory}
                onChange={(e) => setExpCategory(e.target.value)}
                className={inputCls}
              >
                {getExpenseCategories(selected).map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            {expCategory === 'Other' && (
              <div>
                <label className={labelCls}>Specify Custom Category</label>
                <input
                  type="text"
                  required
                  value={expCustom}
                  onChange={(e) => setExpCustom(e.target.value)}
                  className={inputCls}
                />
              </div>
            )}

            {/* Heads purchased: only for stock-purchase categories */}
            {isIgpStockPurchaseCategory(expCategory === 'Other' ? expCustom : expCategory) && (
              <div>
                <label className={labelCls}>Heads Purchased</label>
                <input
                  type="number"
                  min={0}
                  value={expQty}
                  onChange={(e) => setExpQty(e.target.value)}
                  className={inputCls}
                  placeholder="Quantity"
                />
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Amount (₱)</label>
                <input
                  type="number"
                  min={0.01}
                  step="0.01"
                  required
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  className={inputCls}
                  placeholder="0.00"
                />
              </div>
              <div>
                <label className={labelCls}>Disbursement Date</label>
                <input
                  type="date"
                  required
                  value={expDate}
                  onChange={(e) => setExpDate(e.target.value)}
                  className={inputCls}
                />
              </div>
            </div>

            <div>
              <label className={labelCls} htmlFor="livestock-expense-fund">
                Registered Budget Source
              </label>
              <select
                id="livestock-expense-fund"
                required
                value={expFundSource}
                onChange={(e) => setExpFundSource(e.target.value)}
                className={inputCls}
              >
                <option value="" disabled>
                  {funds.length ? 'Select a registered fund' : 'No registered funds available'}
                </option>
                {funds.map(fund => (
                  <option key={fund.id} value={fundSourceValue(fund)}>
                    {fund.code} - {fund.name}
                  </option>
                ))}
              </select>
              {!funds.length && <p className="mt-1 text-sm text-rose-800">Register a budget source in the Treasurer dashboard first.</p>}
            </div>

            <div>
              <label className={labelCls} htmlFor="livestock-expense-channel">
                Custody Channel
              </label>
              <select
                id="livestock-expense-channel"
                value={expFundChannel === 'fcct' ? 'fcct' : 'cash'}
                onChange={(e) => setExpFundChannel(e.target.value as FundChannel)}
                className={inputCls}
              >
                <option value="cash">Cash on Hand</option>
                <option value="fcct">Savings Deposit (FCCT)</option>
              </select>
            </div>

            <div>
              <label className={labelCls}>Description / Purpose</label>
              <input
                type="text"
                required
                value={expDesc}
                onChange={(e) => setExpDesc(e.target.value)}
                className={inputCls}
                placeholder="Purchase description"
              />
            </div>

            {formError && <p className="text-xs font-bold text-rose-700">{formError}</p>}
            <ModalActions
              onCancel={() => setShowExpenseModal(false)}
              submitLabel={editingExpense ? 'Save Changes' : 'Record Expense'}
            />
          </form>
        </Modal>
      )}

      {/* ========================================================================= */}
      {/* 7. MODAL: ADD / EDIT SALE / REVENUE                                       */}
      {/* ========================================================================= */}
      {showSaleModal && (
        <Modal
          title={editingSale ? `Edit Revenue — ${selected}` : `Add Revenue — ${selected}`}
          onClose={() => setShowSaleModal(false)}
        >
          <form onSubmit={submitSale} className="space-y-3.5 text-left">
            {/* Stage Selector */}
            {isSwine && (
              <div>
                <label className={labelCls}>Swine Stage / Income Type</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {(['Fattening', 'Breeding', 'Dispersal', 'Other'] as IgpStage[]).map((stg) => (
                    <button
                      key={stg}
                      type="button"
                      onClick={() => setSaleStage(stg)}
                      aria-pressed={saleStage === stg}
                      className={`min-h-11 py-2 text-sm font-bold rounded-lg border cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300 ${
                        saleStage === stg ? 'bg-[#1B4332] text-white border-[#1B4332]' : 'bg-white text-[#1B4332] border-[#D5CFC1]'
                      }`}
                    >
                      {stg === 'Other' ? 'Other income' : stg}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {isCattle && (
              <div>
                <label className={labelCls}>Cattle Stage / Income Type</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['Fattening', 'Dispersal', 'Other'] as IgpStage[]).map((stg) => (
                    <button
                      key={stg}
                      type="button"
                      onClick={() => setSaleStage(stg)}
                      aria-pressed={saleStage === stg}
                      className={`min-h-11 py-2 text-sm font-bold rounded-lg border cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300 ${
                        saleStage === stg ? 'bg-[#1B4332] text-white border-[#1B4332]' : 'bg-white text-[#1B4332] border-[#D5CFC1]'
                      }`}
                    >
                      {stg === 'Fattening' ? 'Cattle Fattening' : stg === 'Dispersal' ? 'Cattle Dispersal' : 'Other income'}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {isPoultry && (
              <div>
                <label className={labelCls}>What Was Sold?</label>
                <div className="grid grid-cols-2 gap-1.5">
                  {([['Eggs', 'Eggs (deducts egg inventory)'], ['Other', 'Other income'], ['RTL', 'Birds (reduces RTL count)']] as [IgpStage, string][]).map(([stg, label]) => (
                    <button
                      key={stg}
                      type="button"
                      onClick={() => setSaleStage(stg)}
                      aria-pressed={saleStage === stg}
                      className={`min-h-11 py-2 text-sm font-bold rounded-lg border cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300 ${
                        saleStage === stg ? 'bg-[#1B4332] text-white border-[#1B4332]' : 'bg-white text-[#1B4332] border-[#D5CFC1]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {(isSwine || isCattle || isPoultry) && saleStage === 'Other' && (
              <div>
                <label className={labelCls}>Specify What This Income Is For</label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={saleCustomStage}
                  onChange={(e) => setSaleCustomStage(e.target.value)}
                  placeholder="e.g., Organic Manure Fertilizer, Culled Stock, By-products..."
                  className={inputCls}
                />
              </div>
            )}

            {!isSwine && !isCattle && !isPoultry && (
              <div>
                <label className={labelCls}>Stage / Classification</label>
                <input type="text" value={saleStage} onChange={(event) => setSaleStage(event.target.value)} className={inputCls} />
              </div>
            )}

            {isPoultry && saleStage === 'Eggs' && (
              <div>
                <label className={labelCls}>Egg Size Classification</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSaleEggSize('')}
                    aria-pressed={saleEggSize === ''}
                    className={`min-h-10 px-2.5 py-1.5 text-xs font-bold rounded-lg border cursor-pointer ${
                      saleEggSize === ''
                        ? 'bg-[#1B4332] text-white border-[#1B4332]'
                        : 'bg-white text-[#1B4332] border-[#D5CFC1]'
                    }`}
                  >
                    Assorted / All ({currentEggStock.total})
                  </button>
                  {EGG_SIZES.map((size) => (
                    <button
                      key={size}
                      type="button"
                      onClick={() => setSaleEggSize(size)}
                      aria-pressed={saleEggSize === size}
                      className={`min-h-10 px-2.5 py-1.5 text-xs font-bold rounded-lg border cursor-pointer ${
                        saleEggSize === size
                          ? 'bg-[#1B4332] text-white border-[#1B4332]'
                          : 'bg-white text-[#1B4332] border-[#D5CFC1]'
                      }`}
                    >
                      {EGG_SIZE_SHORT_LABELS[size]} ({currentEggStock.bySize[size]})
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>
                  {isPoultry && saleStage === 'Eggs'
                    ? `Eggs Sold${saleEggSize ? ` (${saleEggSize})` : ''}`
                    : 'Quantity Sold / Rental Units'}
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={saleQty}
                  onChange={(e) => setSaleQty(e.target.value)}
                  className={inputCls}
                  placeholder="Quantity"
                />
              </div>
              <div>
                <label className={labelCls}>Sale / Rental Date</label>
                <input
                  type="date"
                  required
                  value={saleDate}
                  onChange={(e) => setSaleDate(e.target.value)}
                  className={inputCls}
                />
              </div>
            </div>

            <div>
              <label className={labelCls}>
                Total Revenue Collected (₱){saleStage === 'Dispersal' ? ' — leave blank if free' : ''}
              </label>
              <input
                type="number"
                min={saleStage === 'Dispersal' ? 0 : 0.01}
                step="0.01"
                required={saleStage !== 'Dispersal'}
                value={saleRevenue}
                onChange={(e) => setSaleRevenue(e.target.value)}
                className={inputCls}
                placeholder="0.00"
              />
            </div>

            <div>
              <label className={labelCls} htmlFor="livestock-sale-fund">
                Registered Deposit Destination
              </label>
              <select
                id="livestock-sale-fund"
                required
                value={saleFundSource}
                onChange={(e) => setSaleFundSource(e.target.value)}
                className={inputCls}
              >
                <option value="" disabled>
                  {funds.length ? 'Select a registered fund' : 'No registered funds available'}
                </option>
                {funds.map(fund => (
                  <option key={fund.id} value={fundSourceValue(fund)}>
                    {fund.code} - {fund.name}
                  </option>
                ))}
              </select>
              {!funds.length && <p className="mt-1 text-sm text-rose-800">Register a deposit destination in the Treasurer dashboard first.</p>}
            </div>

            <div>
              <label className={labelCls} htmlFor="livestock-sale-channel">
                Custody Channel
              </label>
              <select
                id="livestock-sale-channel"
                value={saleFundChannel === 'fcct' ? 'fcct' : 'cash'}
                onChange={(e) => setSaleFundChannel(e.target.value as FundChannel)}
                className={inputCls}
              >
                <option value="cash">Cash on Hand</option>
                <option value="fcct">Savings Deposit (FCCT)</option>
              </select>
            </div>

            <div>
              <label className={labelCls}>Buyer / Transaction Notes</label>
              <input
                type="text"
                value={saleNotes}
                onChange={(e) => setSaleNotes(e.target.value)}
                className={inputCls}
                placeholder="Optional"
              />
            </div>

            {formError && <p className="text-xs font-bold text-rose-700">{formError}</p>}
            <ModalActions
              onCancel={() => setShowSaleModal(false)}
              submitLabel={editingSale ? 'Save Changes' : 'Record Revenue'}
            />
          </form>
        </Modal>
      )}

      {/* ========================================================================= */}
      {/* 8. MODAL: SUBMIT EGG HARVEST (MEMBER DAILY SUBMISSION — CONDITIONAL ON RTL/POULTRY IGP) */}
      {/* ========================================================================= */}
      {showEggModal && isPoultry && (
        <Modal title="Submit Daily Egg Harvest (Segregated by Size)" onClose={() => setShowEggModal(false)}>
          <form onSubmit={submitEggHarvest} className="space-y-3.5 text-left">
            <div className="p-2 bg-amber-50 rounded-lg border border-amber-200 text-xs font-bold text-[#8A4B08]">
              Segregate harvested eggs by size (Small, Medium, Large, Extra Large, Jumbo) plus any Cracked / Slightly Broken eggs that can still be sold at a discounted price. Once the Auditor verifies the count, the eggs immediately enter sellable stock.
              <span className="block mt-1 text-[10px] font-semibold text-[#4A5F57]">
                Enter the count per egg grade below; the total eggs harvested is computed automatically. You may also enter a single total if unsegregated.
              </span>
            </div>

            <div>
              <label className={labelCls}>Segregate Harvested Eggs by Size</label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 bg-[#FAF8F5] p-3 rounded-xl border border-[#D5CFC1]">
                {EGG_SIZES.map((size) => (
                  <div key={size}>
                    <label className="block text-[11px] font-extrabold text-[#1B4332] mb-1">
                      {size}
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={eggSizeInputs[size]}
                      onChange={(e) => handleEggSizeInputChange(size, e.target.value)}
                      className={inputCls}
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>
                  Total Eggs Harvested {segregatedEggSum > 0 ? '(Auto-summed)' : ''}
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  readOnly={segregatedEggSum > 0}
                  value={segregatedEggSum > 0 ? String(segregatedEggSum) : eggCount}
                  onChange={(e) => setEggCount(e.target.value)}
                  className={`${inputCls} ${segregatedEggSum > 0 ? 'bg-emerald-50 font-mono font-black' : ''}`}
                />
              </div>
              <div>
                <label className={labelCls}>Harvest Date</label>
                <input
                  type="date"
                  required
                  value={eggDate}
                  onChange={(e) => setEggDate(e.target.value)}
                  className={inputCls}
                />
              </div>
            </div>

            <div>
              <label className={labelCls}>Notes (Optional)</label>
              <input
                type="text"
                value={eggNotes}
                onChange={(e) => setEggNotes(e.target.value)}
                className={inputCls}
              />
            </div>

            {formError && <p className="text-xs font-bold text-rose-700">{formError}</p>}
            <ModalActions onCancel={() => setShowEggModal(false)} submitLabel="Submit Harvest" />
          </form>
        </Modal>
      )}

      {/* ========================================================================= */}
      {/* 8a. MODAL: RECORD LIVESTOCK / CHICKEN MORTALITY                           */}
      {/* ========================================================================= */}
      {showMortalityModal && isLivestock && (
        <Modal
          title={`Log ${isPoultry ? 'Chicken' : 'Livestock'} Mortality — ${getProjectDisplayTitle(selected)}`}
          onClose={() => setShowMortalityModal(false)}
        >
          <form onSubmit={submitMortality} className="space-y-3.5 text-left">
            <div className="p-2.5 bg-rose-50 rounded-xl border border-rose-200 text-xs font-semibold text-rose-900">
              Any deaths recorded here will immediately deduct from the live headcount for <strong>{getProjectDisplayTitle(selected)}</strong>. Please verify the count carefully — once submitted, mortality records are finalized and cannot be deleted.
            </div>

            {isSwine && (
              <div>
                <label className={labelCls}>Swine Stage</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['Fattening', 'Breeding', 'Dispersal'] as IgpStage[]).map((stg) => (
                    <button
                      key={stg}
                      type="button"
                      onClick={() => setMortStage(stg)}
                      className={`min-h-10 py-1.5 text-xs font-bold rounded-lg border cursor-pointer ${
                        mortStage === stg ? 'bg-[#1B4332] text-white border-[#1B4332]' : 'bg-white text-[#1B4332] border-[#D5CFC1]'
                      }`}
                    >
                      {stg}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {isCattle && (
              <div>
                <label className={labelCls}>Cattle Stage</label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(['Fattening', 'Dispersal'] as IgpStage[]).map((stg) => (
                    <button
                      key={stg}
                      type="button"
                      onClick={() => setMortStage(stg)}
                      className={`min-h-10 py-1.5 text-xs font-bold rounded-lg border cursor-pointer ${
                        mortStage === stg ? 'bg-[#1B4332] text-white border-[#1B4332]' : 'bg-white text-[#1B4332] border-[#D5CFC1]'
                      }`}
                    >
                      {stg}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>
                  Number of {isPoultry ? 'Chickens' : 'Heads'} Died
                </label>
                <input
                  type="number"
                  min={1}
                  step={1}
                  required
                  value={mortQty}
                  onChange={(e) => setMortQty(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Date Noted</label>
                <input
                  type="date"
                  required
                  value={mortDate}
                  onChange={(e) => setMortDate(e.target.value)}
                  className={inputCls}
                />
              </div>
            </div>

            <div>
              <label className={labelCls}>Cause of Death</label>
              <select
                value={mortCause}
                onChange={(e) => setMortCause(e.target.value)}
                className={inputCls}
              >
                <option value="Illness / Disease">Illness / Disease</option>
                <option value="Heat Stress">Heat Stress</option>
                <option value="Predator">Predator</option>
                <option value="Injury / Accident">Injury / Accident</option>
                <option value="Age / Weak">Age / Weak</option>
                <option value="Other / Unknown">Other / Unknown</option>
              </select>
            </div>

            <div>
              <label className={labelCls}>Notes / Remarks (Optional)</label>
              <input
                type="text"
                value={mortNotes}
                onChange={(e) => setMortNotes(e.target.value)}
                placeholder="e.g. Found in Coop 2 during morning check"
                className={inputCls}
              />
            </div>

            {formError && <p className="text-xs font-bold text-rose-700">{formError}</p>}
            <ModalActions onCancel={() => setShowMortalityModal(false)} submitLabel="Record & Deduct Headcount" />
          </form>
        </Modal>
      )}

      {/* ========================================================================= */}
      {/* 8b. MODAL: ADD IGP PROJECT                                                */}
      {/* ========================================================================= */}
      {showAddProject && canManageProjects && (
        <Modal title="Add New Association IGP Project" onClose={() => setShowAddProject(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              addProject(newProject);
            }}
            className="space-y-4 text-left"
          >
            <div>
              <label className={labelCls}>Project Name</label>
              <input
                type="text"
                required
                value={newProject}
                onChange={(e) => setNewProject(e.target.value)}
                className={inputCls}
                placeholder="Enter project name"
              />
            </div>

            <div className="space-y-1.5">
              <span className="text-sm font-semibold text-slate-700 block">Suggestions</span>
              <div className="flex flex-wrap gap-1.5">
                {[
                  'RTL Chickens (Poultry / Eggs)',
                  'Swine Raising (Baboyan)',
                  'Cattle Raising (Bakahan)',
                  'Chairs Rental (Abang sa Lingkoranan)',
                  'Sacks Rental (Abang sa Sako)',
                  'Corn Production',
                ].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setNewProject(s)}
                    className="text-[11px] font-bold px-2.5 py-1 rounded-lg border border-[#D5CFC1] bg-white hover:bg-emerald-50 text-[#1B4332] cursor-pointer"
                  >
                    + {s}
                  </button>
                ))}
              </div>
            </div>

            <ModalActions onCancel={() => setShowAddProject(false)} submitLabel="Register Project" />
          </form>
        </Modal>
      )}

      {/* ========================================================================= */}
      {/* 9. EGG HARVEST APPROVAL WORKFLOW                                          */}
      {/*     Member submits -> Auditor verifies -> Immediately enters egg stock    */}
      {/* ========================================================================= */}
      {(onUpdateEggHarvestStatus || onSubmitEggHarvest) && isPoultry && (
        <section className="bg-[#FDFBF4] text-slate-900 rounded-2xl border border-amber-200 p-4 sm:p-5 shadow-sm space-y-4 min-w-0">
          <div className="flex min-w-0 flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-amber-100 pb-4">
            <div className="min-w-0 flex-1">
              <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-amber-400/20 text-amber-800 border border-amber-400/30">
                Daily Harvest Registry
              </span>
              <h2 className="text-lg sm:text-xl font-black font-display tracking-tight mt-2 text-[#1B4332] flex items-start sm:items-center gap-2 min-w-0">
                <Sparkles className="w-5 h-5 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
                <span className="min-w-0 break-words [overflow-wrap:anywhere] leading-tight">Chicken Egg Harvest Submissions</span>
              </h2>
              <p className="text-xs text-[#4A5F57] mt-1">
                Workflow: Member submits the day's egg count → Auditor verifies the count → Verified eggs immediately enter sellable stock.
              </p>
            </div>
          </div>

          {isAuditor && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs font-bold text-[#8A4B08]">
              As Auditor, check that each submitted egg count is accurate, then verify it to release the batch into available market stock.
              <div className="mt-2">
                <input
                  type="text"
                  value={approvalRemarks}
                  onChange={(e) => setApprovalRemarks(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-amber-300 rounded-lg font-semibold text-[#1B4332]"
                  placeholder="Verification remarks (optional)…"
                />
              </div>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
                  <th className="py-2.5 pr-3 font-black">Date & Time</th>
                  <th className="py-2.5 pr-3 font-black">Collected By</th>
                  <th className="py-2.5 pr-3 text-right font-black">Total Eggs</th>
                  <th className="py-2.5 pr-3 font-black">Size Segregation</th>
                  <th className="py-2.5 pr-3 font-black">Notes</th>
                  <th className="py-2.5 pr-3 font-black">Status</th>
                  {isAuditor && <th className="py-2.5 text-center font-black">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(state.eggHarvests || []).length === 0 ? (
                  <tr><td colSpan={isAuditor ? 7 : 6} className="py-6 text-center text-slate-500">No egg harvest submitted yet.</td></tr>
                ) : null}
                {(state.eggHarvests || []).map((h) => {
                  const formattedSizes = formatEggSizeBreakdown(h.sizeBreakdown);
                  const isVerified = h.status === 'Audited' || h.status === 'Signed';
                  return (
                  <tr key={h.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-2.5 pr-3 font-mono text-slate-600 whitespace-nowrap">{h.date} {h.time}</td>
                    <td className="py-2.5 pr-3 text-slate-700 font-bold">{h.collectedBy}</td>
                    <td className="py-2.5 pr-3 text-right font-mono font-black text-[#1B4332]">{h.eggCount}</td>
                    <td className="py-2.5 pr-3 text-slate-700">
                      {formattedSizes ? (
                        <span className="inline-block font-mono text-[11px] font-bold bg-amber-50 text-[#1B4332] border border-amber-200 px-2 py-0.5 rounded-lg">
                          {formattedSizes}
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-400">Unsegregated</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-700 max-w-xs whitespace-normal break-words">{h.notes || '—'}</td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <span className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold ${
                        h.status === 'Pending Audit' ? 'bg-amber-100 text-amber-800' :
                        isVerified ? 'bg-[#1B4332] text-white' :
                        'bg-rose-100 text-rose-800'
                      }`}>
                        {isVerified ? 'Verified (Audited)' : h.status}{isVerified && (h.auditRemarks || h.signatureRemarks) ? ` — ${h.auditRemarks || h.signatureRemarks}` : h.status === 'Returned' && h.auditRemarks ? ` — ${h.auditRemarks}` : ''}
                      </span>
                      {h.auditedBy && (
                        <span className="block mt-1 text-[10px] text-slate-500">Verified by {h.auditedBy}{h.auditedDate ? ` on ${h.auditedDate}` : ''}</span>
                      )}
                    </td>
                    {isAuditor && (
                      <td className="py-2.5 text-center whitespace-nowrap">
                        {h.status === 'Pending Audit' ? (
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onUpdateEggHarvestStatus?.(h.id, 'audit', approvalRemarks.trim() || undefined)}
                              className="px-2 py-1 text-[10px] font-bold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                              title="Verify count and release eggs into available stock"
                            >
                              Verify
                            </button>
                            <button
                              type="button"
                              onClick={() => onUpdateEggHarvestStatus?.(h.id, 'return', approvalRemarks.trim() || 'Amount inaccurate')}
                              className="px-2 py-1 text-[10px] font-bold rounded-lg bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
                              title="Return to member: amount inaccurate"
                            >
                              Return
                            </button>
                          </div>
                        ) : (
                          <span className="text-[10px] font-bold text-slate-400">
                            {isVerified ? 'Verified' : 'Awaiting resubmission'}
                          </span>
                        )}
                      </td>
                    )}
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ========================================================================= */}
      {/* 9b. ATTENDANCE DIVIDEND CALCULATOR MODAL                                    */}
      {/* ========================================================================= */}
      <AttendanceDividendCalculatorModal
        isOpen={showDividends}
        onClose={() => setShowDividends(false)}
        members={members}
        meetings={meetings}
        livestockIgpState={{ ...state, expenses: activeStateExpenses, sales: activeStateSales, projectHandlers: allProjectHandlers.filter(h => !h.isArchived) }}
        users={users}
        membershipPayments={membershipPayments}
        membershipYear={membershipYear}
      />

      <ArchiveRecordModal
        isOpen={Boolean(archiveTarget)}
        entityLabel={archiveTarget?.type === 'handler' ? 'IGP Project Handler' : 'IGP Expense'}
        recordTitle={archiveTarget?.title || ''}
        recordSubtitle={archiveTarget?.subtitle}
        impactNote={
          archiveTarget?.type === 'handler'
            ? 'Archiving removes this caretaker from active 30% handler dividend calculations without deleting historical assignment logs.'
            : 'Archiving removes this open-year expense from live totals and headcount while keeping it recoverable from the Archive Vault.'
        }
        onClose={() => setArchiveTarget(null)}
        onConfirm={(reason) => {
          if (!archiveTarget) return;
          if (archiveTarget.type === 'expense') onToggleArchiveExpense?.(archiveTarget.id, true, reason);
          else onToggleArchiveHandler?.(archiveTarget.id, true, reason);
          setArchiveTarget(null);
        }}
      />

      <PermanentDeleteModal
        isOpen={Boolean(permDeleteTarget)}
        entityLabel={permDeleteTarget?.type === 'handler' ? 'IGP Project Handler' : 'IGP Expense'}
        recordTitle={permDeleteTarget?.title || ''}
        archivedDate={permDeleteTarget?.archivedDate}
        archivedBy={permDeleteTarget?.archivedBy}
        archiveReason={permDeleteTarget?.archiveReason}
        onClose={() => setPermDeleteTarget(null)}
        onConfirm={(reason) => {
          if (!permDeleteTarget) return;
          if (permDeleteTarget.type === 'expense') onDeleteExpense?.(permDeleteTarget.id, reason);
          else onDeleteHandler?.(permDeleteTarget.id, reason);
          setPermDeleteTarget(null);
        }}
      />

    </div>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="modal-backdrop z-[70] text-left animate-fade-in" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="igp-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="modal-panel !max-w-4xl p-4 sm:p-6"
      >
        <div className="w-11 h-1 rounded-full bg-[#1B4332]/20 mx-auto mb-3 sm:hidden" aria-hidden="true" />
        <div className="flex justify-between items-center mb-4 border-b border-[#E3EFE6] pb-3 gap-2">
          <h3 id="igp-modal-title" className="font-display text-lg sm:text-xl font-bold text-[#1B4332]">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Close dialog" className="min-w-11 min-h-11 inline-flex items-center justify-center rounded-xl text-[#455C50] hover:bg-[#EAF6EE] hover:text-[#1B4332] cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function ModalActions({ onCancel, submitLabel }: { onCancel: () => void; submitLabel: string }) {
  return (
    <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2.5 pt-3 border-t border-[#E3EFE6]">
      <button
        type="button"
        onClick={onCancel}
        className="btn-bevel-secondary min-h-11 px-4 py-2.5 text-sm font-extrabold rounded-xl cursor-pointer"
      >
        Cancel
      </button>
      <button
        type="submit"
        className="btn-bevel-forest min-h-11 px-5 py-2.5 text-sm font-extrabold rounded-xl cursor-pointer"
      >
        {submitLabel}
      </button>
    </div>
  );
}
