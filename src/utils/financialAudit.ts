import {
  FinancialAuditChecklist,
  FinancialAuditRecord,
  FinancialAuditStage,
  FinancialTransaction
} from '../types';

export const LIQUIDATION_WINDOW_DAYS = 20;

export function getLocalIsoDate(date: Date = new Date()): string {
  const copy = new Date(date.getTime());
  copy.setMinutes(copy.getMinutes() - copy.getTimezoneOffset());
  return copy.toISOString().slice(0, 10);
}

/**
 * Computes the 20-day liquidation deadline starting immediately from the date
 * the Treasurer logs the financial transaction.
 */
export function computeLiquidationDeadline(
  loggedDateStr: string | undefined,
  days: number = LIQUIDATION_WINDOW_DAYS
): string {
  const clean = (loggedDateStr || '').trim().slice(0, 10);
  const base = /^\d{4}-\d{2}-\d{2}$/.test(clean)
    ? new Date(`${clean}T00:00:00Z`)
    : new Date();
  if (Number.isNaN(base.getTime())) {
    const fallback = new Date();
    fallback.setUTCDate(fallback.getUTCDate() + days);
    return fallback.toISOString().slice(0, 10);
  }
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

export function getTransactionReceiptUrls(
  tx: Pick<FinancialTransaction, 'receiptImageUrl' | 'additionalReceiptUrls'> | null | undefined
): string[] {
  if (!tx) return [];
  const urls: string[] = [];
  if (typeof tx.receiptImageUrl === 'string' && tx.receiptImageUrl.trim()) {
    urls.push(tx.receiptImageUrl.trim());
  }
  if (Array.isArray(tx.additionalReceiptUrls)) {
    for (const u of tx.additionalReceiptUrls) {
      if (typeof u === 'string' && u.trim() && !urls.includes(u.trim())) {
        urls.push(u.trim());
      }
    }
  }
  return urls;
}

export function hasAttachedReceipts(
  tx: Pick<FinancialTransaction, 'receiptImageUrl' | 'additionalReceiptUrls'> | null | undefined
): boolean {
  return getTransactionReceiptUrls(tx).length > 0;
}

export function deriveAuditStage(
  tx: Pick<FinancialTransaction, 'auditedStatus' | 'receiptImageUrl' | 'additionalReceiptUrls' | 'auditStage'> & {
    type?: FinancialTransaction['type'];
  }
): FinancialAuditStage {
  if (tx.auditedStatus === 'Audited') return 'Audited';
  if (tx.auditedStatus === 'Flagged') return 'Flagged';
  // Only expenses require a receipt attachment; income entries are immediately ready for audit.
  if (tx.type === 'income') return 'Receipts Submitted';
  if (hasAttachedReceipts(tx)) return 'Receipts Submitted';
  return 'Pending Receipts';
}

export function computeBudgetVariance(
  approvedAmount: number,
  liquidatedAmount?: number | null
): {
  approvedAmount: number;
  liquidatedAmount: number;
  varianceAmount: number;
  hasVariance: boolean;
  isUnderBudget: boolean;
  isOverBudget: boolean;
} {
  const approved = Math.round((Number(approvedAmount) || 0) * 100) / 100;
  const actual =
    liquidatedAmount !== undefined &&
    liquidatedAmount !== null &&
    Number.isFinite(Number(liquidatedAmount)) &&
    Number(liquidatedAmount) > 0
      ? Math.round(Number(liquidatedAmount) * 100) / 100
      : approved;
  const varianceAmount = Math.round((approved - actual) * 100) / 100;
  return {
    approvedAmount: approved,
    liquidatedAmount: actual,
    varianceAmount,
    hasVariance: Math.abs(varianceAmount) >= 0.01,
    isUnderBudget: varianceAmount >= 0.01,
    isOverBudget: varianceAmount <= -0.01
  };
}

export interface LiquidationCountdownStatus {
  openedDate: string;
  deadline: string;
  daysRemaining: number;
  hasReceipts: boolean;
  stage: FinancialAuditStage;
  isOverdue: boolean;
  isDueSoon: boolean;
  isWarning: boolean;
  badgeTone: 'emerald' | 'amber' | 'rose' | 'sky' | 'slate';
  label: string;
}

export function getLiquidationCountdown(
  tx: Pick<
    FinancialTransaction,
    | 'type'
    | 'date'
    | 'activityId'
    | 'liquidationOpenedDate'
    | 'liquidationDeadline'
    | 'auditedStatus'
    | 'receiptImageUrl'
    | 'additionalReceiptUrls'
    | 'auditStage'
  >,
  referenceDateStr?: string
): LiquidationCountdownStatus {
  const openedDate = (tx.liquidationOpenedDate || tx.date || getLocalIsoDate()).slice(0, 10);
  const deadline = (tx.liquidationDeadline || computeLiquidationDeadline(openedDate)).slice(0, 10);
  const todayStr = (referenceDateStr || getLocalIsoDate()).slice(0, 10);

  const todayMs = new Date(`${todayStr}T00:00:00Z`).getTime();
  const deadlineMs = new Date(`${deadline}T00:00:00Z`).getTime();
  const daysRemaining = Number.isFinite(todayMs) && Number.isFinite(deadlineMs)
    ? Math.round((deadlineMs - todayMs) / (1000 * 60 * 60 * 24))
    : LIQUIDATION_WINDOW_DAYS;

  const hasReceipts = hasAttachedReceipts(tx);
  const stage = deriveAuditStage(tx);
  const isExpense = tx.type !== 'income';
  const isOverdue = isExpense && tx.auditedStatus !== 'Audited' && !hasReceipts && daysRemaining < 0;
  const isDueSoon = isExpense && tx.auditedStatus !== 'Audited' && !hasReceipts && daysRemaining >= 0 && daysRemaining <= 5;

  if (!isExpense) {
    return {
      openedDate,
      deadline,
      daysRemaining: LIQUIDATION_WINDOW_DAYS,
      hasReceipts,
      stage,
      isOverdue: false,
      isDueSoon: false,
      isWarning: false,
      badgeTone: tx.auditedStatus === 'Audited' ? 'emerald' : tx.auditedStatus === 'Flagged' ? 'rose' : 'slate',
      label:
        tx.auditedStatus === 'Audited'
          ? 'Audited & Verified'
          : tx.auditedStatus === 'Flagged'
            ? 'Flagged • Action Required'
            : 'Income Entry • No Receipt Required'
    };
  }

  if (tx.auditedStatus === 'Audited') {
    return {
      openedDate,
      deadline,
      daysRemaining,
      hasReceipts,
      stage,
      isOverdue: false,
      isDueSoon: false,
      isWarning: false,
      badgeTone: 'emerald',
      label: hasReceipts ? 'Audited with Digital Receipt' : 'Audited & Verified'
    };
  }

  if (tx.auditedStatus === 'Flagged') {
    return {
      openedDate,
      deadline,
      daysRemaining,
      hasReceipts,
      stage,
      isOverdue,
      isDueSoon: false,
      isWarning: false,
      badgeTone: 'rose',
      label: hasReceipts
        ? 'Flagged • Receipt Discrepancy'
        : isOverdue
          ? `Flagged • Overdue by ${Math.abs(daysRemaining)}d (Missing Receipt)`
          : 'Flagged • Action Required'
    };
  }

  if (hasReceipts) {
    return {
      openedDate,
      deadline,
      daysRemaining,
      hasReceipts: true,
      stage: 'Receipts Submitted',
      isOverdue: false,
      isDueSoon: false,
      isWarning: false,
      badgeTone: 'sky',
      label: 'Receipts Attached • Ready for Auditor'
    };
  }

  if (isOverdue) {
    const overdueDays = Math.abs(daysRemaining);
    return {
      openedDate,
      deadline,
      daysRemaining,
      hasReceipts: false,
      stage: 'Pending Receipts',
      isOverdue: true,
      isDueSoon: false,
      isWarning: false,
      badgeTone: 'rose',
      label: `OVERDUE by ${overdueDays} ${overdueDays === 1 ? 'day' : 'days'} • Receipt Required (Due ${deadline})`
    };
  }

  if (daysRemaining === 0) {
    return {
      openedDate,
      deadline,
      daysRemaining: 0,
      hasReceipts: false,
      stage: 'Pending Receipts',
      isOverdue: false,
      isDueSoon: true,
      isWarning: true,
      badgeTone: 'amber',
      label: `Due TODAY (${deadline}) • 20-Day Receipt Countdown`
    };
  }

  return {
    openedDate,
    deadline,
    daysRemaining,
    hasReceipts: false,
    stage: 'Pending Receipts',
    isOverdue: false,
    isDueSoon,
    isWarning: isDueSoon,
    badgeTone: isDueSoon ? 'amber' : 'slate',
    label: `${daysRemaining} ${daysRemaining === 1 ? 'day' : 'days'} left to attach receipt (Due ${deadline})`
  };
}

/**
 * Deterministic 64-character hex fingerprint of the receipt image(s), OR number,
 * and liquidated amount so that once a receipt is attached, any tampering is detectable.
 */
export function computeReceiptFingerprint(params: {
  receiptUrls: string[];
  receiptNumber?: string;
  liquidatedAmount?: number;
  transactionId?: string;
}): string {
  const cleanUrls = (params.receiptUrls || []).map((u) => u.trim()).filter(Boolean);
  if (cleanUrls.length === 0) return '';
  const payload = [
    params.transactionId || '',
    params.receiptNumber?.trim() || '',
    params.liquidatedAmount !== undefined ? String(params.liquidatedAmount) : '',
    ...cleanUrls
  ].join('|');

  // Generate 8 independent 32-bit FNV-1alanes -> 64 hex chars (256-bit fingerprint)
  const seeds = [
    0x811c9dc5,
    0x01000193,
    0x9e3779b9,
    0x85ebca6b,
    0xc2b2ae35,
    0x27d4eb2f,
    0x165667b1,
    0xd3a2646c
  ];
  return seeds
    .map((seed, lane) => {
      let h = (seed ^ (lane * 0x1f123bb5)) >>> 0;
      for (let i = 0; i < payload.length; i++) {
        h ^= payload.charCodeAt(i) + ((i + lane) & 0xff);
        h = Math.imul(h, 0x01000193) >>> 0;
      }
      return h.toString(16).padStart(8, '0');
    })
    .join('');
}

export function isAuditChecklistComplete(checklist?: FinancialAuditChecklist | null): boolean {
  if (!checklist) return false;
  return Boolean(
    checklist.receiptLegible &&
    checklist.vendorAndDateMatch &&
    checklist.amountAndVarianceVerified
  );
}

export function buildFinancialAuditRecord(
  tx: FinancialTransaction,
  fallbackAuditorId?: string
): FinancialAuditRecord {
  const openedDate = (tx.liquidationOpenedDate || tx.date || getLocalIsoDate()).slice(0, 10);
  const deadline = (tx.liquidationDeadline || computeLiquidationDeadline(openedDate)).slice(0, 10);
  const receiptUrls = getTransactionReceiptUrls(tx);
  const primaryReceipt = receiptUrls[0];
  const additionalReceipts = receiptUrls.slice(1);
  const approvedAmt = Number(tx.approvedAmount ?? tx.amount ?? 0);
  const variance = computeBudgetVariance(approvedAmt, tx.liquidatedAmount);
  const receiptHash =
    tx.receiptHash ||
    (receiptUrls.length > 0
      ? computeReceiptFingerprint({
          receiptUrls,
          receiptNumber: tx.receiptNumber,
          liquidatedAmount: variance.liquidatedAmount,
          transactionId: tx.id
        })
      : undefined);

  return {
    id: tx.auditId || `audit-${tx.id}`,
    transactionId: tx.id,
    auditorId: tx.auditorId || fallbackAuditorId || undefined,
    activityId: tx.activityId || undefined,
    approvedAmount: variance.approvedAmount,
    liquidatedAmount: tx.liquidatedAmount !== undefined ? variance.liquidatedAmount : undefined,
    varianceAmount: tx.liquidatedAmount !== undefined ? variance.varianceAmount : undefined,
    receiptNumber: tx.receiptNumber?.trim() || undefined,
    receiptImageUrl: primaryReceipt,
    additionalReceiptUrls: additionalReceipts.length > 0 ? additionalReceipts : undefined,
    receiptHash,
    liquidationOpenedDate: openedDate,
    liquidationDeadline: deadline,
    receiptSubmittedBy: tx.receiptSubmittedBy || undefined,
    receiptSubmittedDate: tx.receiptSubmittedDate || undefined,
    auditStatus: deriveAuditStage(tx),
    auditorName: tx.auditedBy || undefined,
    auditedDate: tx.auditedDate || undefined,
    auditNotes: tx.auditNotes || undefined,
    checklist: tx.auditChecklist
  };
}

export interface FinancialApprovalGroup {
  key: string;
  type: 'income' | 'expense';
  category: string;
  transactions: FinancialTransaction[];
  count: number;
  totalAmount: number;
  earliestDate: string;
  latestDate: string;
  fundSources: string[];
  auditors: string[];
  recordedByList: string[];
}

export function getAuditedPendingPresidentTransactions(
  transactions: FinancialTransaction[]
): FinancialTransaction[] {
  return (Array.isArray(transactions) ? transactions : []).filter(
    t =>
      t &&
      t.auditedStatus === 'Audited' &&
      t.presidentApprovalStatus !== 'Approved' &&
      t.presidentApprovalStatus !== 'Returned'
  );
}

/**
 * A transaction is ready for batch Auditor verification when it is currently
 * Unaudited and either (a) is an income entry (no receipt required) or (b) is
 * an expense entry that already has at least one official receipt photo attached.
 */
export function isTransactionReadyForBatchAudit(
  tx: FinancialTransaction | null | undefined
): boolean {
  if (!tx || tx.auditedStatus !== 'Unaudited') return false;
  if (tx.type === 'income') return true;
  return hasAttachedReceipts(tx);
}

export function getUnauditedReadyForAuditTransactions(
  transactions: FinancialTransaction[]
): FinancialTransaction[] {
  return (Array.isArray(transactions) ? transactions : []).filter(isTransactionReadyForBatchAudit);
}

function buildTransactionGroupsByTypeAndCategory(
  items: FinancialTransaction[]
): FinancialApprovalGroup[] {
  const groupMap = new Map<string, FinancialTransaction[]>();

  for (const tx of items) {
    const rawCategory = (tx.category || 'Uncategorized').trim() || 'Uncategorized';
    const key = `${tx.type}::${rawCategory.toLowerCase()}`;
    const bucket = groupMap.get(key);
    if (bucket) {
      bucket.push(tx);
    } else {
      groupMap.set(key, [tx]);
    }
  }

  const groups: FinancialApprovalGroup[] = [];
  for (const [key, list] of groupMap.entries()) {
    const sorted = [...list].sort((a, b) => {
      const dateCmp = String(b.date || '').localeCompare(String(a.date || ''));
      if (dateCmp !== 0) return dateCmp;
      return String(b.id || '').localeCompare(String(a.id || ''));
    });

    const first = sorted[0];
    const displayCategory =
      sorted
        .map(item => (item.category || '').trim())
        .find(cat => Boolean(cat) && /[A-Z]/.test(cat)) ||
      (first.category || 'Uncategorized').trim() ||
      'Uncategorized';
    const totalAmount =
      Math.round(sorted.reduce((sum, item) => sum + (Number(item.amount) || 0), 0) * 100) / 100;

    const dates = sorted
      .map(item => String(item.date || '').slice(0, 10))
      .filter(Boolean)
      .sort();
    const earliestDate = dates[0] || '';
    const latestDate = dates[dates.length - 1] || '';

    const fundSources = Array.from(
      new Set(sorted.map(item => (item.fundSource || '').trim()).filter(Boolean))
    );
    const auditors = Array.from(
      new Set(sorted.map(item => (item.auditedBy || '').trim()).filter(Boolean))
    );
    const recordedByList = Array.from(
      new Set(sorted.map(item => (item.recordedBy || '').trim()).filter(Boolean))
    );

    groups.push({
      key,
      type: first.type,
      category: displayCategory,
      transactions: sorted,
      count: sorted.length,
      totalAmount,
      earliestDate,
      latestDate,
      fundSources,
      auditors,
      recordedByList
    });
  }

  return groups.sort((a, b) => {
    // Income groups (like Membership Dues) appear before Expense groups,
    // then larger batches first, then newest date, then category name.
    if (a.type !== b.type) return a.type === 'income' ? -1 : 1;
    if (b.count !== a.count) return b.count - a.count;
    const dateCmp = b.latestDate.localeCompare(a.latestDate);
    if (dateCmp !== 0) return dateCmp;
    return a.category.localeCompare(b.category);
  });
}

/**
 * Compiles audited financial transactions awaiting President approval into
 * grouped summaries keyed by transaction type (`income` | `expense`) and
 * category (e.g., all "Membership Dues" entries grouped together).
 */
export function groupAuditedTransactionsForApproval(
  transactions: FinancialTransaction[]
): FinancialApprovalGroup[] {
  return buildTransactionGroupsByTypeAndCategory(
    getAuditedPendingPresidentTransactions(transactions)
  );
}

/**
 * Compiles unaudited financial transactions that are ready for Auditor
 * verification (all unaudited income + unaudited expenses with attached
 * receipts) into grouped summaries keyed by type and category.
 */
export function groupUnauditedTransactionsForAudit(
  transactions: FinancialTransaction[]
): FinancialApprovalGroup[] {
  return buildTransactionGroupsByTypeAndCategory(
    getUnauditedReadyForAuditTransactions(transactions)
  );
}

export function formatApprovalDateRange(earliestDate: string, latestDate: string): string {
  const formatSingle = (iso: string): string => {
    const clean = iso.trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
    const parsed = new Date(`${clean}T00:00:00Z`);
    if (Number.isNaN(parsed.getTime())) return clean;
    return parsed.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC'
    });
  };
  if (!earliestDate && !latestDate) return 'Date not specified';
  if (!earliestDate || earliestDate === latestDate) return formatSingle(latestDate || earliestDate);
  return `${formatSingle(earliestDate)} – ${formatSingle(latestDate)}`;
}
