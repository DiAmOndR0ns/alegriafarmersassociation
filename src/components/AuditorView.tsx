import React, { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, AlertTriangle, Check, CheckCircle, ChevronDown, FileText, Filter, ShieldCheck, Wallet, Package, Pencil, Boxes, Search, Wrench, ShoppingBag, PackageMinus, XCircle, Camera, Clock, Printer, Receipt, Upload, X } from 'lucide-react';
import { FinancialTransaction, FinancialAuditChecklist, LivestockIgpState, InventoryItem, InventoryAssetType, Product, AssociationActivity, Meeting, User } from '../types';
import { getTotalAvailableEggCount } from '../utils/eggInventory';
import AuditorEggAnalytics from './AuditorEggAnalytics';
import {
  FinancialApprovalGroup,
  LIQUIDATION_WINDOW_DAYS,
  computeBudgetVariance,
  computeReceiptFingerprint,
  formatApprovalDateRange,
  getLiquidationCountdown,
  getTransactionReceiptUrls,
  getUnauditedReadyForAuditTransactions,
  groupUnauditedTransactionsForAudit,
  hasAttachedReceipts,
  isAuditChecklistComplete,
} from '../utils/financialAudit';
import { compressImageFile } from '../utils/imageUpload';
import { resolveOfficerPrefixed } from '../utils/officers';
import { safePrintImageUrl } from '../utils/htmlEscape';
import OfficialPrintPreviewModal from './OfficialPrintPreviewModal';
import {
  getAvailableInventoryQuantity,
  getInventoryAssetType,
  getInventoryConditionForCounts,
  getInventoryDamagedQuantity,
  getInventoryLostQuantity,
  getInventoryUsedQuantity,
} from '../utils/inventory';

interface AuditorViewProps {
  transactions: FinancialTransaction[];
  activities?: AssociationActivity[];
  meetings?: Meeting[];
  livestockIgp: LivestockIgpState;
  onAuditTransaction: (
    id: string,
    status: 'Audited' | 'Flagged',
    notes: string,
    auditDetails?: {
      receiptNumber?: string;
      receiptImageUrl?: string;
      additionalReceiptUrls?: string[];
      liquidatedAmount?: number;
      checklist?: FinancialAuditChecklist;
    }
  ) => void;
  onAuditTransactionsBatch?: (
    ids: string[],
    notes: string,
    options?: {
      groupLabel?: string;
      checklist?: FinancialAuditChecklist;
    }
  ) => void;
  onSubmitReceipt?: (
    id: string,
    payload: {
      receiptNumber?: string;
      receiptImageUrl: string;
      additionalReceiptUrls?: string[];
      liquidatedAmount?: number;
      notes?: string;
    }
  ) => void;
  onOpenReportModal?: () => void;
  inventory?: InventoryItem[];
  products?: Product[];
  onUpdateInventory?: (item: InventoryItem) => void;
  onPublishRentalProduct?: (item: InventoryItem, listing: { price: number; unit: string; description: string }) => void;
  auditorName?: string;
  users?: User[];
}

export default function AuditorView({
  transactions,
  activities = [],
  meetings = [],
  livestockIgp,
  onAuditTransaction,
  onAuditTransactionsBatch,
  onSubmitReceipt,
  onOpenReportModal,
  inventory = [],
  products = [],
  onUpdateInventory,
  onPublishRentalProduct,
  auditorName = 'AFA Auditor',
  users = []
}: AuditorViewProps) {
  const [filterType, setFilterType] = useState<'all' | 'income' | 'expense'>('all');
  const [filterAudit, setFilterAudit] = useState<'all' | 'Pending Receipts' | 'Receipts Submitted' | 'Overdue' | 'Unaudited' | 'Audited' | 'Flagged'>('all');
  const [selectedTransaction, setSelectedTransaction] = useState<FinancialTransaction | null>(null);
  const [auditStatus, setAuditStatus] = useState<'Audited' | 'Flagged'>('Audited');
  const [auditNotes, setAuditNotes] = useState('');
  const [auditReceiptNumber, setAuditReceiptNumber] = useState('');
  const [auditLiquidatedAmount, setAuditLiquidatedAmount] = useState('');
  const [auditReceiptUrls, setAuditReceiptUrls] = useState<string[]>([]);
  const [auditReceiptBusy, setAuditReceiptBusy] = useState(false);
  const [auditError, setAuditError] = useState('');
  const [auditChecklist, setAuditChecklist] = useState<FinancialAuditChecklist>({
    receiptLegible: false,
    vendorAndDateMatch: false,
    amountAndVarianceVerified: false,
  });
  const [previewReceiptUrl, setPreviewReceiptUrl] = useState<string | null>(null);

  // Compiled group audit verification state (groups unaudited income + receipt-attached expenses by Type + Category)
  const [expandedAuditGroups, setExpandedAuditGroups] = useState<Record<string, boolean>>({});
  const [batchAuditTarget, setBatchAuditTarget] = useState<{
    title: string;
    subtitle: string;
    groupLabel: string;
    transactions: FinancialTransaction[];
    totalIncome: number;
    totalExpense: number;
    dateRange: string;
    includesExpenses: boolean;
  } | null>(null);
  const [batchAuditNotes, setBatchAuditNotes] = useState('');
  const [batchAuditError, setBatchAuditError] = useState('');
  const [batchAuditChecklist, setBatchAuditChecklist] = useState<FinancialAuditChecklist>({
    receiptLegible: false,
    vendorAndDateMatch: false,
    amountAndVarianceVerified: false,
  });

  // Inventory inspection state (Auditor inspects Treasurer-purchased assets; no manual add/delete)
  const [inventoryTab, setInventoryTab] = useState<'audit' | 'inventory' | 'eggs'>('audit');
  const [assetTypeTab, setAssetTypeTab] = useState<InventoryAssetType>('rental');
  const [showInventoryModal, setShowInventoryModal] = useState(false);
  const [editingInventoryItem, setEditingInventoryItem] = useState<InventoryItem | null>(null);
  const [invDamagedQuantity, setInvDamagedQuantity] = useState(0);
  const [invLostQuantity, setInvLostQuantity] = useState(0);
  const [invUsedQuantity, setInvUsedQuantity] = useState(0);
  const [invLocation, setInvLocation] = useState('');
  const [invNotes, setInvNotes] = useState('');
  const [inventoryError, setInventoryError] = useState('');
  const [inventorySearch, setInventorySearch] = useState('');
  const [inventoryCategoryFilter, setInventoryCategoryFilter] = useState('All');
  const [inventoryConditionFilter, setInventoryConditionFilter] = useState('All');
  const [rentalListingItem, setRentalListingItem] = useState<InventoryItem | null>(null);
  const [rentalPrice, setRentalPrice] = useState(0);
  const [rentalUnit, setRentalUnit] = useState('per day');
  const [rentalDescription, setRentalDescription] = useState('');

  const unauditedCount = transactions.filter(transaction => transaction.auditedStatus === 'Unaudited').length;
  const auditedCount = transactions.filter(transaction => transaction.auditedStatus === 'Audited').length;
  const flaggedCount = transactions.filter(transaction => transaction.auditedStatus === 'Flagged').length;
  const pendingReceiptsCount = transactions.filter(
    transaction => transaction.type === 'expense' && transaction.auditedStatus !== 'Audited' && !hasAttachedReceipts(transaction)
  ).length;
  const receiptsSubmittedCount = transactions.filter(
    transaction => transaction.type === 'expense' && transaction.auditedStatus !== 'Audited' && hasAttachedReceipts(transaction)
  ).length;
  const overdueCount = transactions.filter(
    transaction => transaction.type === 'expense' && transaction.auditedStatus !== 'Audited' && getLiquidationCountdown(transaction).isOverdue
  ).length;

  const filteredTransactions = transactions.filter(transaction => {
    const matchesType = filterType === 'all' || transaction.type === filterType;
    if (!matchesType) return false;
    if (filterAudit === 'all') return true;
    if (filterAudit === 'Pending Receipts') {
      return transaction.type === 'expense' && transaction.auditedStatus !== 'Audited' && !hasAttachedReceipts(transaction);
    }
    if (filterAudit === 'Receipts Submitted') {
      return transaction.type === 'expense' && transaction.auditedStatus !== 'Audited' && hasAttachedReceipts(transaction);
    }
    if (filterAudit === 'Overdue') {
      return transaction.type === 'expense' && transaction.auditedStatus !== 'Audited' && getLiquidationCountdown(transaction).isOverdue;
    }
    return transaction.auditedStatus === filterAudit;
  });
  const [visibleTransactionCount, setVisibleTransactionCount] = useState(10);
  const visibleTransactions = filteredTransactions.slice(0, visibleTransactionCount);

  const readyForAuditTx = useMemo(
    () => getUnauditedReadyForAuditTransactions(transactions),
    [transactions]
  );
  const readyForAuditGroups = useMemo(
    () => groupUnauditedTransactionsForAudit(readyForAuditTx),
    [readyForAuditTx]
  );
  const readyAuditTotals = useMemo(() => {
    let totalIncome = 0;
    let totalExpense = 0;
    for (const tx of readyForAuditTx) {
      if (tx.type === 'income') totalIncome += Number(tx.amount) || 0;
      else totalExpense += Number(tx.amount) || 0;
    }
    return {
      totalIncome: Math.round(totalIncome * 100) / 100,
      totalExpense: Math.round(totalExpense * 100) / 100,
    };
  }, [readyForAuditTx]);

  const toggleAuditGroupExpanded = (groupKey: string) => {
    setExpandedAuditGroups(prev => ({ ...prev, [groupKey]: !prev[groupKey] }));
  };

  const openGroupBatchAudit = (group: FinancialApprovalGroup) => {
    setBatchAuditTarget({
      title: `${group.category} (${group.type === 'income' ? 'Income' : 'Expense'})`,
      subtitle: `${group.count} unaudited ${group.count === 1 ? 'record' : 'records'} ready for verification`,
      groupLabel: group.category,
      transactions: group.transactions,
      totalIncome: group.type === 'income' ? group.totalAmount : 0,
      totalExpense: group.type === 'expense' ? group.totalAmount : 0,
      dateRange: formatApprovalDateRange(group.earliestDate, group.latestDate),
      includesExpenses: group.type === 'expense',
    });
    setBatchAuditNotes('');
    setBatchAuditError('');
    setBatchAuditChecklist({
      receiptLegible: false,
      vendorAndDateMatch: false,
      amountAndVarianceVerified: false,
    });
  };

  const openVerifyAllReadyAudit = () => {
    if (readyForAuditTx.length === 0) return;
    const dates = readyForAuditTx
      .map(tx => String(tx.date || '').slice(0, 10))
      .filter(Boolean)
      .sort();
    const includesExpenses = readyForAuditTx.some(tx => tx.type === 'expense');
    setBatchAuditTarget({
      title: 'All Ready-to-Audit Financial Records',
      subtitle: `${readyForAuditTx.length} unaudited ${readyForAuditTx.length === 1 ? 'record' : 'records'} across ${readyForAuditGroups.length} ${readyForAuditGroups.length === 1 ? 'group' : 'groups'}`,
      groupLabel: 'compiled financial',
      transactions: readyForAuditTx,
      totalIncome: readyAuditTotals.totalIncome,
      totalExpense: readyAuditTotals.totalExpense,
      dateRange: formatApprovalDateRange(dates[0] || '', dates[dates.length - 1] || ''),
      includesExpenses,
    });
    setBatchAuditNotes('');
    setBatchAuditError('');
    setBatchAuditChecklist({
      receiptLegible: false,
      vendorAndDateMatch: false,
      amountAndVarianceVerified: false,
    });
  };

  const handleConfirmBatchAudit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!batchAuditTarget) return;

    if (batchAuditTarget.includesExpenses && !isAuditChecklistComplete(batchAuditChecklist)) {
      setBatchAuditError(
        'Complete all 3 verification checklist items before verifying a batch that includes expense records.'
      );
      return;
    }

    const ids = batchAuditTarget.transactions.map(tx => tx.id);
    const defaultNote = batchAuditTarget.includesExpenses
      ? 'Verified compiled records against attached official receipts and 3-point audit checklist.'
      : 'Verified and approved compiled income records.';
    const finalNotes = batchAuditNotes.trim() || defaultNote;

    if (onAuditTransactionsBatch) {
      onAuditTransactionsBatch(ids, finalNotes, {
        groupLabel: batchAuditTarget.groupLabel,
        checklist: batchAuditTarget.includesExpenses ? batchAuditChecklist : undefined,
      });
    } else {
      for (const tx of batchAuditTarget.transactions) {
        const urls = getTransactionReceiptUrls(tx);
        onAuditTransaction(
          tx.id,
          'Audited',
          finalNotes,
          tx.type === 'expense'
            ? {
              receiptNumber: tx.receiptNumber,
              receiptImageUrl: urls[0],
              additionalReceiptUrls: urls.slice(1),
              liquidatedAmount: tx.liquidatedAmount ?? tx.amount,
              checklist: batchAuditChecklist,
            }
            : undefined
        );
      }
    }

    setBatchAuditTarget(null);
    setBatchAuditNotes('');
    setBatchAuditError('');
  };

  const openAudit = (transaction: FinancialTransaction, status: 'Audited' | 'Flagged') => {
    setSelectedTransaction(transaction);
    setAuditStatus(status);
    setAuditNotes(transaction.auditNotes || '');
    setAuditReceiptNumber(transaction.receiptNumber || '');
    setAuditLiquidatedAmount(String(transaction.liquidatedAmount ?? transaction.amount));
    setAuditReceiptUrls(getTransactionReceiptUrls(transaction));
    setAuditError('');
    setAuditChecklist(
      transaction.auditChecklist || {
        receiptLegible: transaction.auditedStatus === 'Audited' || hasAttachedReceipts(transaction),
        vendorAndDateMatch: transaction.auditedStatus === 'Audited',
        amountAndVarianceVerified: transaction.auditedStatus === 'Audited',
      }
    );
  };

  const handleUploadAuditReceipts = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setAuditReceiptBusy(true);
    setAuditError('');
    try {
      const compressed: string[] = [];
      for (const file of Array.from(files)) {
        const dataUrl = await compressImageFile(file, {
          maxWidth: 1100,
          maxHeight: 1400,
          quality: 0.82,
        });
        compressed.push(dataUrl);
      }
      setAuditReceiptUrls(prev => [...prev, ...compressed]);
      setAuditChecklist(prev => ({ ...prev, receiptLegible: true }));
    } catch (err: any) {
      setAuditError(err?.message || 'Unable to process receipt photo.');
    } finally {
      setAuditReceiptBusy(false);
    }
  };

  const [previewVoucherTx, setPreviewVoucherTx] = useState<FinancialTransaction | null>(null);

  const printAuditVoucher = (tx: FinancialTransaction) => {
    setPreviewVoucherTx(tx);
  };

  const resolveAcquisitionLink = (activityId?: string, meetingId?: string): string | null => {
    if (activityId) {
      const act = activities.find(a => a.id === activityId);
      return act ? `Event: ${act.title} (${act.scheduledDate})` : `Event ID: ${activityId}`;
    }
    if (meetingId) {
      const mt = meetings.find(m => m.id === meetingId);
      return mt ? `Meeting: ${mt.title} (${mt.date})` : `Meeting ID: ${meetingId}`;
    }
    return null;
  };

  const openEditInventory = (item: InventoryItem) => {
    setEditingInventoryItem(item);
    setInvDamagedQuantity(getInventoryDamagedQuantity(item));
    setInvLostQuantity(getInventoryLostQuantity(item));
    setInvUsedQuantity(getInventoryUsedQuantity(item));
    setInvLocation(item.location || '');
    setInvNotes(item.notes || '');
    setInventoryError('');
    setShowInventoryModal(true);
  };

  const handleSaveInventory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingInventoryItem) return;
    const quantity = Math.max(0, Math.floor(Number(editingInventoryItem.quantity) || 0));
    const damagedQuantity = Number(invDamagedQuantity);
    const lostQuantity = Number(invLostQuantity);
    const isRentalAsset = getInventoryAssetType(editingInventoryItem) === 'rental';
    const usedQuantity = isRentalAsset ? 0 : Number(invUsedQuantity);
    if (
      !Number.isInteger(damagedQuantity) || damagedQuantity < 0
      || !Number.isInteger(lostQuantity) || lostQuantity < 0
      || !Number.isInteger(usedQuantity) || usedQuantity < 0
      || damagedQuantity + lostQuantity + usedQuantity > quantity
    ) {
      setInventoryError('Enter whole-number counts. Damaged + Lost + Used/Consumed cannot exceed the purchased quantity.');
      return;
    }
    const condition = getInventoryConditionForCounts(quantity, damagedQuantity, lostQuantity);
    onUpdateInventory?.({
      ...editingInventoryItem,
      damagedQuantity,
      lostQuantity,
      usedQuantity,
      condition,
      location: invLocation.trim() || undefined,
      notes: invNotes.trim() || undefined,
      lastUpdated: new Date().toISOString().split('T')[0]
    });
    setShowInventoryModal(false);
  };

  const rentalInventory = inventory.filter(item => getInventoryAssetType(item) === 'rental');
  const usableInventory = inventory.filter(item => getInventoryAssetType(item) === 'usable');
  const activeTypeInventory = assetTypeTab === 'rental' ? rentalInventory : usableInventory;

  const filteredInventory = activeTypeInventory.filter(item => {
    const search = inventorySearch.trim().toLowerCase();
    const matchesSearch = !search || [item.name, item.category, item.location || '', item.notes || '']
      .some(value => value.toLowerCase().includes(search));
    const matchesCategory = inventoryCategoryFilter === 'All' || item.category === inventoryCategoryFilter;
    const matchesCondition = inventoryConditionFilter === 'All'
      || (inventoryConditionFilter === 'Available' ? getAvailableInventoryQuantity(item) > 0 : item.condition === inventoryConditionFilter);
    return matchesSearch && matchesCategory && matchesCondition;
  });
  const inventoryUnits = activeTypeInventory.reduce((sum, item) => sum + Math.max(0, Math.floor(Number(item.quantity) || 0)), 0);
  const damagedUnits = activeTypeInventory.reduce((sum, item) => sum + getInventoryDamagedQuantity(item), 0);
  const lostUnits = activeTypeInventory.reduce((sum, item) => sum + getInventoryLostQuantity(item), 0);
  const usedUnits = activeTypeInventory.reduce((sum, item) => sum + getInventoryUsedQuantity(item), 0);
  const availableUnits = activeTypeInventory.reduce((sum, item) => sum + getAvailableInventoryQuantity(item), 0);
  const inventoryCategories = [...new Set(activeTypeInventory.map(item => item.category))].sort();

  const saveInspectionCounts = (
    item: InventoryItem,
    damagedQuantity: number,
    lostQuantity: number,
    usedQuantity: number
  ) => {
    const total = Math.max(0, Math.floor(Number(item.quantity) || 0));
    if (damagedQuantity < 0 || lostQuantity < 0 || usedQuantity < 0) return;
    if (damagedQuantity + lostQuantity + usedQuantity > total) return;
    onUpdateInventory?.({
      ...item,
      damagedQuantity,
      lostQuantity,
      usedQuantity: getInventoryAssetType(item) === 'rental' ? 0 : usedQuantity,
      condition: getInventoryConditionForCounts(total, damagedQuantity, lostQuantity),
      lastUpdated: new Date().toISOString().split('T')[0]
    });
  };

  const openRentalListing = (item: InventoryItem) => {
    setRentalListingItem(item);
    setRentalPrice(0);
    setRentalUnit('per day');
    setRentalDescription(`${item.name} available for rent through the Alegria Farmers Association.`);
  };

  const saveRentalListing = (event: React.FormEvent) => {
    event.preventDefault();
    if (!rentalListingItem || !onPublishRentalProduct || !rentalUnit.trim() || !rentalDescription.trim()) return;
    onPublishRentalProduct(rentalListingItem, {
      price: Math.max(0, Number(rentalPrice)),
      unit: rentalUnit.trim(),
      description: rentalDescription.trim()
    });
    setRentalListingItem(null);
  };
  const eggHarvests = livestockIgp.eggHarvests || livestockIgp.choreLogs || [];
  const eggSales = livestockIgp.sales || [];
  const availableEggCount = getTotalAvailableEggCount(eggHarvests, eggSales);

  const submitAudit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedTransaction) return;

    const isExpense = selectedTransaction.type === 'expense';
    const parsedLiquidated = isExpense ? Number(auditLiquidatedAmount) : selectedTransaction.amount;
    if (isExpense && (!Number.isFinite(parsedLiquidated) || parsedLiquidated <= 0)) {
      setAuditError('Enter a valid actual receipt / liquidated amount greater than 0.');
      return;
    }

    if (auditStatus === 'Audited' && isExpense) {
      if (auditReceiptUrls.length === 0) {
        setAuditError(
          'An official receipt photo must be attached before marking an expense as Audited. Use the Phone Camera / Upload button below, or Flag this transaction if the receipt is missing.'
        );
        return;
      }
      if (!isAuditChecklistComplete(auditChecklist)) {
        setAuditError(
          'Complete all 3 verification checklist items before approving and marking this expense as Audited.'
        );
        return;
      }
    }

    onAuditTransaction(
      selectedTransaction.id,
      auditStatus,
      auditNotes.trim() || (auditStatus === 'Audited' ? (isExpense ? 'Verified against official receipt and 3-point audit checklist.' : 'Verified and approved income record.') : 'Flagged for follow-up.'),
      isExpense
        ? {
          receiptNumber: auditReceiptNumber.trim() || undefined,
          receiptImageUrl: auditReceiptUrls[0] || undefined,
          additionalReceiptUrls: auditReceiptUrls.length > 1 ? auditReceiptUrls.slice(1) : undefined,
          liquidatedAmount: parsedLiquidated,
          checklist: auditChecklist,
        }
        : undefined
    );
    setSelectedTransaction(null);
  };

  return (
    <div id="auditor-view-container" className="space-y-6">
      {/* MODULE TABS: Financial Audit vs Inventory Registry (Auditor is the custodian of inventory notes) */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D5CFC1] pb-3">
        <div className="flex space-x-4">
          <button
            onClick={() => setInventoryTab('audit')}
            className={`flex items-center gap-2 border-b-2 pb-2.5 text-sm font-bold transition-all cursor-pointer ${inventoryTab === 'audit'
              ? 'border-[#1B4332] text-[#1B4332]'
              : 'border-transparent text-[#6A7F72] hover:text-[#1B4332]'
              }`}
          >
            <ShieldCheck className="h-4 w-4" />
            <span>Financial Audit ({transactions.length})</span>
          </button>
          <button
            onClick={() => setInventoryTab('inventory')}
            className={`flex items-center gap-2 border-b-2 pb-2.5 text-sm font-bold transition-all cursor-pointer ${inventoryTab === 'inventory'
              ? 'border-[#2D6A4F] text-[#2D6A4F]'
              : 'border-transparent text-[#6A7F72] hover:text-[#1B4332]'
              }`}
          >
            <Boxes className="h-4 w-4" />
            <span>Inventory Registry ({inventory.length})</span>
          </button>
          <button
            onClick={() => setInventoryTab('eggs')}
            className={`flex items-center gap-2 border-b-2 pb-2.5 text-sm font-bold transition-all cursor-pointer ${inventoryTab === 'eggs'
              ? 'border-amber-600 text-amber-700'
              : 'border-transparent text-[#6A7F72] hover:text-[#1B4332]'
              }`}
          >
            <Package className="h-4 w-4" />
            <span>Egg Inventory ({availableEggCount})</span>
          </button>
        </div>
      </div>

      {inventoryTab === 'eggs' ? (
        <AuditorEggAnalytics harvests={eggHarvests} sales={eggSales} />
      ) : inventoryTab === 'inventory' ? (
        <section className="space-y-4" aria-label="Association inventory registry">
          <div className="rounded-2xl border border-[#B7D9BF] bg-[#EAF4EC] p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="rounded-xl border border-emerald-700/15 bg-white p-2.5">
                  <Package className="h-5 w-5 text-emerald-800" />
                </div>
                <div>
                  <h2 className="text-lg font-black text-[#1B4332]">Custodial Asset Inspection Registry</h2>
                  <p className="text-xs text-[#4A5F57]">
                    Assets are automatically added when the Treasurer logs an asset purchase. Inspect items below to mark damaged, lost, or consumed quantities.
                  </p>
                </div>
              </div>
              <div className="inline-flex rounded-xl border border-[#B7D9BF] bg-white p-1">
                <button
                  type="button"
                  onClick={() => { setAssetTypeTab('rental'); setInventoryCategoryFilter('All'); }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-black transition-all cursor-pointer ${assetTypeTab === 'rental'
                    ? 'bg-[#1B4332] text-white shadow-sm'
                    : 'text-[#4A5F57] hover:text-[#1B4332]'
                    }`}
                >
                  Rental Assets ({rentalInventory.length})
                </button>
                <button
                  type="button"
                  onClick={() => { setAssetTypeTab('usable'); setInventoryCategoryFilter('All'); }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-black transition-all cursor-pointer ${assetTypeTab === 'usable'
                    ? 'bg-[#1B4332] text-white shadow-sm'
                    : 'text-[#4A5F57] hover:text-[#1B4332]'
                    }`}
                >
                  Usable Assets &amp; Supplies ({usableInventory.length})
                </button>
              </div>
            </div>
            <div className={`mt-3 grid grid-cols-2 gap-3 ${assetTypeTab === 'usable' ? 'sm:grid-cols-5' : 'sm:grid-cols-4'}`}>
              <div className="rounded-xl border border-[#D5CFC1] bg-white p-3">
                <p className="text-[10px] font-bold uppercase text-[#4A5F57]">Purchased Units</p>
                <p className="text-lg font-black text-[#1B4332]">{inventoryUnits}</p>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                <p className="text-[10px] font-bold uppercase text-emerald-800">Available</p>
                <p className="text-lg font-black text-emerald-900">{availableUnits}</p>
              </div>
              {assetTypeTab === 'usable' && (
                <div className="rounded-xl border border-blue-200 bg-blue-50 p-3">
                  <p className="text-[10px] font-bold uppercase text-blue-800">Used / Consumed</p>
                  <p className="text-lg font-black text-blue-900">{usedUnits}</p>
                </div>
              )}
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                <p className="text-[10px] font-bold uppercase text-amber-800">Damaged</p>
                <p className="text-lg font-black text-amber-900">{damagedUnits}</p>
              </div>
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3">
                <p className="text-[10px] font-bold uppercase text-rose-800">Lost</p>
                <p className="text-lg font-black text-rose-900">{lostUnits}</p>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2 rounded-xl border border-[#D5CFC1] bg-white p-3 sm:flex-row">
            <label className="relative min-w-0 flex-1">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#6A7F72]" />
              <input
                type="search"
                value={inventorySearch}
                onChange={event => setInventorySearch(event.target.value)}
                placeholder="Search inventory name, category, location, or notes"
                aria-label="Search inventory"
                className="w-full rounded-lg border border-[#D5CFC1] bg-white py-2 pl-9 pr-3 text-sm text-[#1B4332] focus:border-emerald-600 focus:outline-none"
              />
            </label>
            <select
              value={inventoryCategoryFilter}
              onChange={event => setInventoryCategoryFilter(event.target.value)}
              aria-label="Filter inventory by category"
              className="rounded-lg border border-[#D5CFC1] bg-white px-3 py-2 text-sm text-[#1B4332] focus:border-emerald-600 focus:outline-none"
            >
              <option value="All">All categories</option>
              {inventoryCategories.map(category => <option key={category} value={category}>{category}</option>)}
            </select>
            <select
              value={inventoryConditionFilter}
              onChange={event => setInventoryConditionFilter(event.target.value)}
              aria-label="Filter inventory by condition"
              className="rounded-lg border border-[#D5CFC1] bg-white px-3 py-2 text-sm text-[#1B4332] focus:border-emerald-600 focus:outline-none"
            >
              <option value="All">All conditions</option>
              <option value="Available">Available</option>
              <option value="Good">Good</option>
              <option value="Needs Repair">Needs Repair</option>
              <option value="Damaged">Damaged</option>
              <option value="Lost">Lost</option>
            </select>
          </div>

          {filteredInventory.length ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {filteredInventory.map(item => {
                const isRentalAsset = getInventoryAssetType(item) === 'rental';
                const damagedQuantity = getInventoryDamagedQuantity(item);
                const lostQuantity = getInventoryLostQuantity(item);
                const usedQuantity = getInventoryUsedQuantity(item);
                const availableQuantity = getAvailableInventoryQuantity(item);
                const catalogProduct = products.find(product => product.id === item.catalogProductId);
                return (
                  <article
                    key={item.id}
                    className={`rounded-2xl border bg-white p-4 shadow-sm ${item.condition === 'Damaged' || item.condition === 'Lost'
                      ? 'border-rose-300'
                      : item.condition === 'Needs Repair'
                        ? 'border-amber-300'
                        : 'border-[#D5CFC1]'
                      }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`rounded-lg border px-2 py-0.5 text-[10px] font-black uppercase ${isRentalAsset
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : 'border-blue-200 bg-blue-50 text-blue-800'
                            }`}>
                            {isRentalAsset ? 'Rental Asset' : 'Usable / Supply'}
                          </span>
                          <span className="rounded-lg border border-[#D5CFC1] bg-[#F7F4EF] px-2 py-0.5 text-[10px] font-bold uppercase text-[#4A5F57]">{item.category}</span>
                        </div>
                        <h3 className="mt-1 break-words text-sm font-black text-[#1B4332]">{item.name}</h3>
                        <p className="font-mono text-xs text-[#4A5F57]">
                          {item.quantity} {item.unit} purchased · <strong>{availableQuantity}</strong> available
                          {!isRentalAsset && ` · ${usedQuantity} used`}
                          {` · ${damagedQuantity} damaged · ${lostQuantity} lost`}
                        </p>
                        {item.location && <p className="mt-0.5 text-[10px] text-[#4A5F57]">Location: {item.location}</p>}
                        {item.purchaseTransactionId && (
                          <p className="mt-0.5 font-mono text-[10px] text-emerald-800">Linked Purchase: {item.purchaseTransactionId}</p>
                        )}
                        {resolveAcquisitionLink(item.activityId, item.meetingId) && (
                          <p className="mt-0.5 inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                            Acquired for: {resolveAcquisitionLink(item.activityId, item.meetingId)}
                          </p>
                        )}
                      </div>
                      <span className={`shrink-0 rounded-lg px-2 py-0.5 text-[10px] font-black uppercase ${item.condition === 'Good'
                        ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
                        : item.condition === 'Needs Repair'
                          ? 'border border-amber-200 bg-amber-50 text-amber-800'
                          : 'border border-rose-200 bg-rose-50 text-rose-800'
                        }`}>
                        {item.condition}
                      </span>
                    </div>
                    {item.notes && (
                      <div className="mt-2.5 rounded-xl border border-[#D5CFC1] bg-[#F7F4EF] p-2.5">
                        <span className="flex items-center gap-1 text-[10px] font-black uppercase text-emerald-700">
                          <FileText className="h-3 w-3" />
                          Auditor&apos;s Inspection Notes:
                        </span>
                        <p className="mt-1 break-words text-xs italic text-[#33473D]">{item.notes}</p>
                      </div>
                    )}
                    <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-[#E9E4D9] bg-[#FAF8F5] p-2.5">
                      <span className="mr-auto text-xs font-bold text-[#33473D]">Inspection</span>
                      <button
                        type="button"
                        disabled={!onUpdateInventory || availableQuantity === 0}
                        onClick={() => saveInspectionCounts(item, damagedQuantity + 1, lostQuantity, usedQuantity)}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2 py-1.5 text-[11px] font-bold text-amber-900 hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                      >
                        <AlertTriangle className="h-3.5 w-3.5" /> +1 Damaged
                      </button>
                      <button
                        type="button"
                        disabled={!onUpdateInventory || damagedQuantity === 0}
                        onClick={() => saveInspectionCounts(item, damagedQuantity - 1, lostQuantity, usedQuantity)}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2 py-1.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                      >
                        <Wrench className="h-3.5 w-3.5" /> Repaired
                      </button>
                      <button
                        type="button"
                        disabled={!onUpdateInventory || availableQuantity === 0}
                        onClick={() => saveInspectionCounts(item, damagedQuantity, lostQuantity + 1, usedQuantity)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-1.5 text-[11px] font-bold text-rose-800 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                      >
                        <XCircle className="h-3.5 w-3.5" /> +1 Lost
                      </button>
                      {!isRentalAsset && (
                        <button
                          type="button"
                          disabled={!onUpdateInventory || availableQuantity === 0}
                          onClick={() => saveInspectionCounts(item, damagedQuantity, lostQuantity, usedQuantity + 1)}
                          className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-2 py-1.5 text-[11px] font-bold text-blue-800 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                        >
                          <PackageMinus className="h-3.5 w-3.5" /> +1 Used
                        </button>
                      )}
                      {isRentalAsset && (
                        catalogProduct ? (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2 py-1.5 text-[11px] font-bold text-emerald-800">
                            <ShoppingBag className="h-3.5 w-3.5" /> In product catalog
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={!onPublishRentalProduct}
                            onClick={() => openRentalListing(item)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#1B4332] px-2 py-1.5 text-[11px] font-bold text-white hover:bg-[#143326] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                          >
                            <ShoppingBag className="h-3.5 w-3.5" /> Publish Rental
                          </button>
                        )
                      )}
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t border-[#E9E4D9] pt-2.5">
                      <span className="font-mono text-[10px] text-[#4A5F57]">Logged by: {item.recordedBy} • Updated: {item.lastUpdated}</span>
                      <button
                        type="button"
                        onClick={() => openEditInventory(item)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#F5FAF6] px-2.5 py-1 text-[11px] font-bold text-[#1B4332] hover:bg-[#E3F2E8] cursor-pointer"
                        title="Inspect & update asset status"
                      >
                        <Pencil className="h-3 w-3" />
                        <span>Inspect</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="rounded-2xl border border-[#D5CFC1] bg-white p-8 text-center text-sm text-[#4A5F57]">
              {activeTypeInventory.length
                ? 'No inventory items match these filters.'
                : assetTypeTab === 'rental'
                  ? 'No rental assets purchased yet. When the Treasurer logs a Rental Asset expense (e.g., chairs, tables, tents), it will appear here automatically.'
                  : 'No usable assets or supplies purchased yet. When the Treasurer logs an Equipment or Office Supplies expense (e.g., laptop, bond paper), it will appear here automatically.'}
            </div>
          )}
        </section>
      ) : (
        <>
          <section className="space-y-4" aria-label="Auditor dashboard">
            <div className="flex flex-col gap-4 rounded-2xl border border-bafa-neutral-300 bg-[#F7F4EF] p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="rounded-xl border border-emerald-700/15 bg-emerald-700/10 p-2.5">
                  <ShieldCheck className="h-5 w-5 text-emerald-800" />
                </div>
                <div>
                  <h2 className="text-lg font-black text-[#1B4332]">Auditor Review &amp; 20-Day Receipt Liquidation Desk</h2>
                  <p className="mt-1 text-sm text-[#4A5F57]">
                    Every transaction starts a {LIQUIDATION_WINDOW_DAYS}-day receipt countdown upon Treasurer logging. Verify digital receipts, budget variance, and 3-point checklist before marking Audited.
                  </p>
                </div>
              </div>
              {onOpenReportModal && (
                <button
                  id="auditor-report-btn"
                  type="button"
                  onClick={onOpenReportModal}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-700/25 bg-white px-4 py-2.5 text-sm font-bold text-[#1B4332] transition-colors hover:bg-[#EAF6EE] sm:w-auto"
                >
                  <FileText className="h-4 w-4" />
                  <span>Export Auditor Report</span>
                </button>
              )}
            </div>

            {(overdueCount > 0 || pendingReceiptsCount > 0) && (
              <div className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${overdueCount > 0 ? 'border-rose-300 bg-rose-50' : 'border-amber-300 bg-amber-50'
                }`}>
                <div className="flex items-start gap-3">
                  <div className={`p-2 rounded-xl shrink-0 ${overdueCount > 0 ? 'bg-rose-700 text-white' : 'bg-amber-700 text-white'
                    }`}>
                    <Clock className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className={`text-xs font-black uppercase tracking-wider ${overdueCount > 0 ? 'text-rose-900' : 'text-amber-900'
                      }`}>
                      {overdueCount > 0
                        ? `${overdueCount} Transaction${overdueCount === 1 ? ' has' : 's have'} Exceeded the ${LIQUIDATION_WINDOW_DAYS}-Day Liquidation Deadline!`
                        : `${pendingReceiptsCount} Expense${pendingReceiptsCount === 1 ? ' is' : 's are'} Awaiting Official Receipt Photo (${LIQUIDATION_WINDOW_DAYS}-Day Countdown Active)`}
                    </h3>
                    <p className="text-xs text-[#33473D] mt-0.5">
                      Monitor pending receipts below, flag overdue unliquidated disbursements, or verify submitted receipt photos.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  {overdueCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setFilterAudit('Overdue')}
                      className="rounded-xl bg-rose-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-800 cursor-pointer"
                    >
                      Filter Overdue ({overdueCount})
                    </button>
                  )}
                  {pendingReceiptsCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setFilterAudit('Pending Receipts')}
                      className="rounded-xl border border-amber-400 bg-white px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
                    >
                      Pending Receipts ({pendingReceiptsCount})
                    </button>
                  )}
                  {receiptsSubmittedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setFilterAudit('Receipts Submitted')}
                      className="rounded-xl border border-emerald-400 bg-white px-3 py-1.5 text-xs font-bold text-emerald-900 hover:bg-emerald-50 cursor-pointer"
                    >
                      Ready to Audit ({receiptsSubmittedCount})
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
              <div className="rounded-xl border border-bafa-neutral-300 bg-white p-4">
                <p className="text-xs font-semibold uppercase text-[#4A5F57]">All Records</p>
                <p className="mt-1 text-2xl font-black text-[#1B4332]">{transactions.length}</p>
                <p className="mt-1 text-xs text-[#4A5F57]">Total ledger entries</p>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                <p className="text-xs font-semibold uppercase text-amber-800">Pending Receipts</p>
                <p className="mt-1 text-2xl font-black text-amber-900">{pendingReceiptsCount}</p>
                <p className="mt-1 text-xs text-amber-800">20-day timer active</p>
              </div>
              <div className="rounded-xl border border-sky-200 bg-sky-50 p-4">
                <p className="text-xs font-semibold uppercase text-sky-800">Receipts Attached</p>
                <p className="mt-1 text-2xl font-black text-sky-900">{receiptsSubmittedCount}</p>
                <p className="mt-1 text-xs text-sky-800">Ready for verification</p>
              </div>
              <div className="rounded-xl border border-rose-300 bg-rose-100/70 p-4">
                <p className="text-xs font-semibold uppercase text-rose-900">Overdue (&gt;20d)</p>
                <p className="mt-1 text-2xl font-black text-rose-900">{overdueCount}</p>
                <p className="mt-1 text-xs text-rose-800">Past 20-day window</p>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                <p className="text-xs font-semibold uppercase text-emerald-800">Audited</p>
                <p className="mt-1 text-2xl font-black text-emerald-900">{auditedCount}</p>
                <p className="mt-1 text-xs text-emerald-800">Verified w/ receipt</p>
              </div>
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-4">
                <p className="text-xs font-semibold uppercase text-rose-800">Flagged</p>
                <p className="mt-1 text-2xl font-black text-rose-900">{flaggedCount}</p>
                <p className="mt-1 text-xs text-rose-800">Requiring follow-up</p>
              </div>
            </div>
          </section>

          {readyForAuditGroups.length > 0 && (
            <section className="rounded-2xl border border-emerald-300 bg-white shadow-sm overflow-hidden text-left" aria-label="Compiled group verification">
              <div className="bg-[#1B4332] text-[#F4EFE6] px-4 py-3.5 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                  <ShieldCheck className="h-5 w-5 text-[#D8F3DC] shrink-0 mt-0.5 sm:mt-0" />
                  <div className="min-w-0">
                    <h3 className="text-sm font-extrabold text-white">Compiled Group Verification</h3>
                    <p className="text-[11px] text-[#B7E4C7] font-medium">
                      {readyForAuditTx.length} unaudited {readyForAuditTx.length === 1 ? 'record' : 'records'} ready to verify across {readyForAuditGroups.length} {readyForAuditGroups.length === 1 ? 'group' : 'groups'}
                      {pendingReceiptsCount > 0 ? ` • ${pendingReceiptsCount} expense${pendingReceiptsCount === 1 ? '' : 's'} still awaiting receipts` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <div className="flex items-center gap-3 text-xs font-mono font-black">
                    {readyAuditTotals.totalIncome > 0 && (
                      <span className="text-[#D8F3DC]">+ PHP {readyAuditTotals.totalIncome.toLocaleString()}</span>
                    )}
                    {readyAuditTotals.totalExpense > 0 && (
                      <span className="text-rose-200">- PHP {readyAuditTotals.totalExpense.toLocaleString()}</span>
                    )}
                  </div>
                  {readyForAuditTx.length > 1 && (
                    <button
                      type="button"
                      onClick={openVerifyAllReadyAudit}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-xs font-extrabold text-white shadow-sm transition-all cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>Verify All Ready ({readyForAuditTx.length})</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="p-4 space-y-3 bg-[#FAF8F5]">
                {readyForAuditGroups.map((group) => {
                  const isExpanded = Boolean(expandedAuditGroups[group.key]);
                  const dateRangeLabel = formatApprovalDateRange(group.earliestDate, group.latestDate);
                  return (
                    <div
                      key={group.key}
                      className="rounded-2xl border border-[#D5CFC1] bg-white overflow-hidden hover:border-emerald-600/60 transition-all"
                    >
                      <div className="p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`text-base font-black font-mono ${group.type === 'income' ? 'text-emerald-700' : 'text-rose-700'}`}>
                              {group.type === 'income' ? '+' : '-'} PHP {group.totalAmount.toLocaleString()}
                            </span>
                            <span className={`text-[9px] font-black uppercase tracking-wide px-2 py-0.5 rounded-full border ${group.type === 'income'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-rose-50 text-rose-800 border-rose-200'
                              }`}>
                              {group.type === 'income' ? 'Income' : 'Expense'}
                            </span>
                            <span className="text-[9px] font-black uppercase tracking-wide px-2 py-0.5 rounded-full bg-amber-50 text-amber-900 border border-amber-200">
                              {group.count} {group.count === 1 ? 'record' : 'records'}
                            </span>
                            <span className="text-[9px] font-black uppercase tracking-wide px-2 py-0.5 rounded-full bg-sky-100 text-sky-900 border border-sky-300">
                              {group.type === 'expense' ? 'Receipts Attached' : 'Ready to Verify'}
                            </span>
                          </div>
                          <p className="text-sm font-extrabold text-[#1B4332]">{group.category}</p>
                          <p className="text-[11px] text-[#4A5F57] font-medium">
                            {dateRangeLabel}
                            {group.fundSources.length > 0 ? ` • ${group.fundSources.join(', ')}` : ''}
                            {group.recordedByList.length > 0 ? ` • Logged by ${group.recordedByList.join(', ')}` : ''}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
                          <button
                            type="button"
                            onClick={() => toggleAuditGroupExpanded(group.key)}
                            aria-expanded={isExpanded}
                            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1 rounded-xl border border-[#D5CFC1] bg-[#FAF8F5] hover:bg-[#EFEBE2] px-3 py-2 text-xs font-bold text-[#1B4332] transition-all cursor-pointer"
                          >
                            <span>{isExpanded ? 'Hide Details' : 'View Details'}</span>
                            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={() => openGroupBatchAudit(group)}
                            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1B4332] hover:bg-[#143326] px-4 py-2 text-xs font-extrabold text-white shadow-sm transition-all cursor-pointer"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            <span>{group.count === 1 ? 'Verify & Audit' : `Verify Group (${group.count})`}</span>
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="border-t border-[#E9E4D9] bg-[#FAF8F5] px-4 py-3 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-black uppercase tracking-wider text-[#4A5F57] px-1">
                            <span>Individual Records in This Group ({group.count})</span>
                            <span>Inspect or flag individually before verifying the rest</span>
                          </div>
                          <div className="divide-y divide-[#E9E4D9] max-h-64 overflow-y-auto pr-1">
                            {group.transactions.map((tx) => {
                              const receipts = getTransactionReceiptUrls(tx);
                              return (
                                <div key={tx.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                  <div className="min-w-0 space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className={`text-xs font-black font-mono ${tx.type === 'income' ? 'text-emerald-700' : 'text-rose-700'}`}>
                                        {tx.type === 'income' ? '+' : '-'} PHP {tx.amount.toLocaleString()}
                                      </span>
                                      <span className="text-xs font-bold text-[#1B4332] truncate">{tx.description}</span>
                                    </div>
                                    <p className="text-[10px] text-[#4A5F57] font-medium">
                                      {tx.date} • Logged by {tx.recordedBy}
                                      {tx.receiptNumber ? ` • OR #${tx.receiptNumber}` : ''}
                                      {receipts.length > 0 ? ` • ${receipts.length} receipt photo${receipts.length === 1 ? '' : 's'}` : ''}
                                    </p>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                    {receipts.length > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => setPreviewReceiptUrl(receipts[0])}
                                        className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-900 hover:bg-sky-100 cursor-pointer"
                                      >
                                        <Receipt className="h-3 w-3" />
                                        <span>Receipt</span>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => openAudit(tx, 'Flagged')}
                                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-800 hover:bg-rose-100 cursor-pointer"
                                    >
                                      <AlertTriangle className="h-3 w-3" />
                                      <span>Flag</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => openAudit(tx, 'Audited')}
                                      className="inline-flex items-center gap-1 rounded-lg border border-[#D5CFC1] bg-white px-2.5 py-1 text-[11px] font-bold text-[#1B4332] hover:bg-[#EAF4EE] cursor-pointer"
                                    >
                                      <ShieldCheck className="h-3 w-3" />
                                      <span>Inspect</span>
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <section className="space-y-4" aria-label="Transaction audit queue">
            <div className="flex flex-col gap-3 rounded-xl border border-bafa-neutral-300 bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase text-[#4A5F57]">
                <Filter className="h-3.5 w-3.5" />
                <span>Audit &amp; Liquidation Queue</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <select
                  aria-label="Filter transactions by type"
                  value={filterType}
                  onChange={event => setFilterType(event.target.value as typeof filterType)}
                  className="rounded-lg border border-bafa-neutral-300 bg-white px-3 py-1.5 text-xs text-[#1B4332] focus:border-emerald-600 focus:outline-none"
                >
                  <option value="all">All Types</option>
                  <option value="income">Income Only</option>
                  <option value="expense">Expenses Only</option>
                </select>
                <select
                  aria-label="Filter transactions by audit status"
                  value={filterAudit}
                  onChange={event => setFilterAudit(event.target.value as typeof filterAudit)}
                  className="rounded-lg border border-bafa-neutral-300 bg-white px-3 py-1.5 text-xs text-[#1B4332] focus:border-emerald-600 focus:outline-none"
                >
                  <option value="all">All Audit Statuses ({transactions.length})</option>
                  <option value="Pending Receipts">Pending Receipts — 20-Day Countdown ({pendingReceiptsCount})</option>
                  <option value="Receipts Submitted">Receipts Submitted — Ready to Audit ({receiptsSubmittedCount})</option>
                  <option value="Overdue">Overdue (&gt;20 Days) ({overdueCount})</option>
                  <option value="Unaudited">All Unaudited ({unauditedCount})</option>
                  <option value="Audited">Audited ({auditedCount})</option>
                  <option value="Flagged">Flagged / Action Required ({flaggedCount})</option>
                </select>
              </div>
            </div>

            <div className="space-y-3">
              {filteredTransactions.length ? visibleTransactions.map(transaction => {
                const countdown = getLiquidationCountdown(transaction);
                const receiptUrls = getTransactionReceiptUrls(transaction);
                const variance = computeBudgetVariance(
                  transaction.approvedAmount ?? transaction.amount,
                  transaction.liquidatedAmount ?? transaction.amount
                );
                return (
                  <article
                    key={transaction.id}
                    className={`flex flex-col justify-between gap-4 rounded-2xl border bg-white p-4 shadow-sm md:flex-row ${transaction.auditedStatus === 'Flagged' || countdown.isOverdue
                      ? 'border-rose-300'
                      : transaction.auditedStatus === 'Audited'
                        ? 'border-emerald-200'
                        : 'border-bafa-neutral-300'
                      }`}
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <div className={`shrink-0 rounded-xl border p-2.5 ${transaction.type === 'income'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : 'border-rose-200 bg-rose-50 text-rose-700'
                        }`}>
                        {transaction.type === 'income' ? <ArrowUpRight className="h-5 w-5" /> : <ArrowDownRight className="h-5 w-5" />}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-lg border border-bafa-neutral-300 bg-[#F7F4EF] px-2 py-0.5 text-xs font-semibold text-[#4A5F57]">{transaction.category}</span>
                          <span className="font-mono text-xs text-[#4A5F57]">{transaction.date}</span>
                          <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                            <Wallet className="h-3 w-3" />
                            {transaction.type === 'income' ? 'Deposited to: ' : 'Budget source: '}
                            {transaction.fundSource || 'Unspecified'}
                          </span>
                          {resolveAcquisitionLink(transaction.activityId, transaction.meetingId) && (
                            <span className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                              {resolveAcquisitionLink(transaction.activityId, transaction.meetingId)}
                            </span>
                          )}
                          {transaction.type === 'expense' && (
                            <span
                              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-black ${transaction.auditedStatus === 'Audited'
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                : countdown.isOverdue
                                  ? 'border-rose-300 bg-rose-100 text-rose-900'
                                  : receiptUrls.length > 0
                                    ? 'border-sky-300 bg-sky-50 text-sky-900'
                                    : 'border-amber-300 bg-amber-50 text-amber-900'
                                }`}
                              title={`20-day countdown started on ${countdown.openedDate} • Deadline: ${countdown.deadline}`}
                            >
                              <Clock className="h-3 w-3" />
                              <span>
                                {transaction.auditedStatus === 'Audited'
                                  ? 'Audited w/ Receipt'
                                  : receiptUrls.length > 0
                                    ? `Receipt Attached (${receiptUrls.length}) • ${countdown.label}`
                                    : `${countdown.label} (Due ${countdown.deadline})`}
                              </span>
                            </span>
                          )}
                          {transaction.presidentApprovalStatus === 'Approved' ? (
                            <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-900">
                              <CheckCircle className="h-3 w-3" />
                              President Approved (Visible to Members)
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                              President Approval: {transaction.presidentApprovalStatus || 'Pending'}
                            </span>
                          )}
                        </div>
                        <p className="mt-1.5 break-words text-sm font-semibold text-[#1B4332]">{transaction.description}</p>
                        <p className="mt-1 text-[10px] text-[#4A5F57]">Logged by: {transaction.recordedBy}</p>

                        {/* Receipt Metadata, Variance & Photo Thumbnails (Expenses only) */}
                        {transaction.type === 'expense' && (
                          <>
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              {transaction.receiptNumber && (
                                <span className="inline-flex items-center gap-1 rounded-md border border-[#D5CFC1] bg-[#FAF8F5] px-2 py-0.5 text-[10px] font-mono font-bold text-[#1B4332]">
                                  <Receipt className="h-3 w-3 text-emerald-700" />
                                  OR #: {transaction.receiptNumber}
                                </span>
                              )}
                              {variance.hasVariance && (
                                <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-mono font-bold ${variance.varianceAmount > 0
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                  : 'border-amber-200 bg-amber-50 text-amber-900'
                                  }`}>
                                  Approved: PHP {variance.approvedAmount.toLocaleString()} → Actual: PHP {variance.liquidatedAmount.toLocaleString()}
                                  {variance.varianceAmount > 0
                                    ? ` (+PHP ${variance.varianceAmount.toLocaleString()} returned)`
                                    : ` (-PHP ${Math.abs(variance.varianceAmount).toLocaleString()} over)`}
                                </span>
                              )}
                              {transaction.receiptHash && (
                                <span
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[9px] font-mono text-slate-600"
                                  title={`Tamper-Evident Receipt Fingerprint: ${transaction.receiptHash}`}
                                >
                                  SHA-256: {transaction.receiptHash.slice(0, 14)}…
                                </span>
                              )}
                            </div>

                            {receiptUrls.length > 0 && (
                              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                                {receiptUrls.map((url, idx) => (
                                  <button
                                    key={`${transaction.id}-aud-receipt-${idx}`}
                                    type="button"
                                    onClick={() => setPreviewReceiptUrl(url)}
                                    className="group relative h-12 w-12 overflow-hidden rounded-lg border border-emerald-300 bg-white shadow-xs hover:ring-2 hover:ring-emerald-600 cursor-pointer"
                                    title={`Click to inspect Official Receipt photo #${idx + 1}`}
                                  >
                                    <img src={url} alt={`Receipt ${idx + 1}`} className="h-full w-full object-cover" />
                                  </button>
                                ))}
                              </div>
                            )}
                          </>
                        )}

                        {transaction.auditedStatus !== 'Unaudited' && (
                          <div className={`mt-3 rounded-xl border p-2.5 text-xs ${transaction.auditedStatus === 'Flagged'
                            ? 'border-rose-200 bg-rose-50'
                            : 'border-emerald-200 bg-emerald-50'
                            }`}>
                            <div className="mb-0.5 flex items-center gap-1.5 font-bold">
                              {transaction.auditedStatus === 'Flagged'
                                ? <AlertTriangle className="h-3.5 w-3.5 text-rose-700" />
                                : <CheckCircle className="h-3.5 w-3.5 text-emerald-700" />}
                              <span>{transaction.auditedStatus === 'Flagged' ? 'Flagged for follow-up' : 'Audited and approved'}</span>
                            </div>
                            <p className="break-words leading-relaxed text-[#33473d]">{transaction.auditNotes || 'No audit comments.'}</p>
                            <p className="mt-1 font-mono text-[9px] text-[#4A5F57]">By: {transaction.auditedBy} on {transaction.auditedDate}</p>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-bafa-neutral-300 pt-3 md:flex-col md:items-end md:border-t-0 md:pt-0">
                      <p className={`font-mono text-lg font-bold ${transaction.type === 'income' ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {transaction.type === 'income' ? '+' : '-'} PHP {transaction.amount.toLocaleString()}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {transaction.type === 'expense' && (
                          <button
                            type="button"
                            onClick={() => printAuditVoucher(transaction)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#D5CFC1] bg-[#FAF8F5] px-2.5 py-1 text-[11px] font-bold text-[#1B4332] hover:bg-[#EAF4EE] cursor-pointer"
                            title="Print Liquidation & Receipt Audit Voucher Sheet"
                          >
                            <Printer className="h-3 w-3" />
                            <span>Voucher</span>
                          </button>
                        )}
                        {transaction.auditedStatus === 'Unaudited' ? (
                          <>
                            <button type="button" onClick={() => openAudit(transaction, 'Flagged')} className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-800 hover:bg-rose-100 cursor-pointer">
                              <AlertTriangle className="h-3 w-3" /><span>Flag</span>
                            </button>
                            <button type="button" onClick={() => openAudit(transaction, 'Audited')} className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer">
                              <ShieldCheck className="h-3 w-3" /><span>Verify &amp; Audit</span>
                            </button>
                          </>
                        ) : (
                          <button type="button" onClick={() => openAudit(transaction, transaction.auditedStatus === 'Audited' ? 'Audited' : 'Flagged')} className="text-[11px] font-bold text-[#1B4332] underline hover:text-emerald-800 cursor-pointer">
                            Re-evaluate Audit
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              }) : (
                <div className="rounded-2xl border border-bafa-neutral-300 bg-white p-8 text-center text-sm text-[#4A5F57]">
                  {transactions.length ? 'No transactions match the selected filters.' : 'No transactions are available for review.'}
                </div>
              )}
              {visibleTransactionCount < filteredTransactions.length && (
                <div className="flex items-center justify-between rounded-xl border-[#D5CFC1] bg-white p-3">
                  <span className="text-xs font-semibold text-[#33473D]">Showing {visibleTransactions.length} of {filteredTransactions.length} records</span>
                  <button type="button" onClick={() => setVisibleTransactionCount(count => count + 10)} className="rounded-lg bg-[#1B4332] px-3 py-2 text-xs font-bold text-white">Load 10 more</button>
                </div>
              )}
            </div>
          </section>
        </>
      )}

      {/* INSPECT INVENTORY ITEM MODAL (Auditor inspection only — no manual add/delete) */}
      {showInventoryModal && editingInventoryItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4" role="presentation">
          <div role="dialog" aria-modal="true" className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-[#D5CFC1] bg-[#F7F4EF] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#D5CFC1] bg-[#EAF4EC] px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-[#1B4332]">Inspect Asset &amp; Record Condition</h2>
                <p className="text-xs text-[#4A5F57]">
                  {editingInventoryItem.name} · {getInventoryAssetType(editingInventoryItem) === 'rental' ? 'Rental Asset' : 'Usable Asset / Supply'} · {editingInventoryItem.quantity} {editingInventoryItem.unit} purchased
                </p>
              </div>
              <button type="button" onClick={() => setShowInventoryModal(false)} className="text-xl font-bold text-[#4A5F57] hover:text-[#1B4332]" aria-label="Close inventory dialog">&times;</button>
            </div>
            <form onSubmit={handleSaveInventory} className="space-y-3.5 p-5">
              <div className="rounded-xl border border-[#D5CFC1] bg-white p-3 text-xs text-[#33473D]">
                <div className="flex flex-wrap justify-between gap-2">
                  <span><strong>Purchased Total:</strong> {editingInventoryItem.quantity} {editingInventoryItem.unit}</span>
                  <span>
                    <strong>Live Available:</strong>{' '}
                    <span className="font-mono font-black text-emerald-800">
                      {Math.max(
                        0,
                        editingInventoryItem.quantity
                        - (Number(invDamagedQuantity) || 0)
                        - (Number(invLostQuantity) || 0)
                        - (getInventoryAssetType(editingInventoryItem) === 'rental' ? 0 : (Number(invUsedQuantity) || 0))
                      )} {editingInventoryItem.unit}
                    </span>
                  </span>
                </div>
                {editingInventoryItem.purchaseTransactionId && (
                  <p className="mt-1 font-mono text-[10px] text-[#4A5F57]">
                    Purchase Ref: {editingInventoryItem.purchaseTransactionId} (Quantity is locked to Treasurer&apos;s expense ledger)
                  </p>
                )}
              </div>

              <div className={`grid gap-3 ${getInventoryAssetType(editingInventoryItem) === 'usable' ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2'}`}>
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase text-amber-900">Damaged Units</label>
                  <input
                    type="number"
                    min={0}
                    max={Math.max(0, editingInventoryItem.quantity)}
                    step={1}
                    required
                    value={invDamagedQuantity}
                    onChange={e => setInvDamagedQuantity(Number(e.target.value))}
                    className="w-full rounded-xl border border-[#D5CFC1] bg-white px-3.5 py-2.5 font-mono text-sm text-[#1B4332] focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase text-rose-800">Lost Units</label>
                  <input
                    type="number"
                    min={0}
                    max={Math.max(0, editingInventoryItem.quantity)}
                    step={1}
                    required
                    value={invLostQuantity}
                    onChange={e => setInvLostQuantity(Number(e.target.value))}
                    className="w-full rounded-xl border border-[#D5CFC1] bg-white px-3.5 py-2.5 font-mono text-sm text-[#1B4332] focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                {getInventoryAssetType(editingInventoryItem) === 'usable' && (
                  <div>
                    <label className="mb-1 block text-xs font-bold uppercase text-blue-800">Used / Consumed</label>
                    <input
                      type="number"
                      min={0}
                      max={Math.max(0, editingInventoryItem.quantity)}
                      step={1}
                      required
                      value={invUsedQuantity}
                      onChange={e => setInvUsedQuantity(Number(e.target.value))}
                      className="w-full rounded-xl border border-[#D5CFC1] bg-white px-3.5 py-2.5 font-mono text-sm text-[#1B4332] focus:border-emerald-600 focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-[#4A5F57]">Storage Location (Optional)</label>
                <input type="text" value={invLocation} onChange={e => setInvLocation(e.target.value)} placeholder="Barangay Alegria Covered Court Storage" className="w-full rounded-xl border border-[#D5CFC1] bg-white px-3.5 py-2.5 text-sm text-[#1B4332] focus:border-emerald-600 focus:outline-none" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-[#4A5F57]">Custodial / Inspection Notes (Optional)</label>
                <textarea rows={3} value={invNotes} onChange={e => setInvNotes(e.target.value)} placeholder="Physical count remarks, damaged/lost explanation, or supply consumption notes." className="w-full rounded-xl border border-[#D5CFC1] bg-white px-3.5 py-2.5 text-sm text-[#1B4332] focus:border-emerald-600 focus:outline-none" />
              </div>
              {inventoryError && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">{inventoryError}</p>}
              <div className="flex gap-3 pt-1">
                <button type="button" onClick={() => setShowInventoryModal(false)} className="flex-1 rounded-xl border border-[#D5CFC1] px-3 py-2.5 text-sm font-semibold text-[#1B4332] hover:bg-[#EAF4EE]">Cancel</button>
                <button type="submit" className="flex-1 rounded-xl bg-emerald-700 px-3 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800">Save Inspection</button>
              </div>
            </form>
          </div>
        </div>
      )}
      {rentalListingItem && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/70 p-4" role="presentation">
          <div role="dialog" aria-modal="true" aria-labelledby="rental-listing-title" className="w-full max-w-xl rounded-2xl border border-[#D5CFC1] bg-[#F7F4EF] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#D5CFC1] bg-[#EAF4EC] px-5 py-4">
              <div>
                <h2 id="rental-listing-title" className="text-base font-bold text-[#1B4332]">Add Rental to Product Catalog</h2>
                <p className="mt-0.5 text-xs text-[#4A5F57]">{rentalListingItem.name} · {getAvailableInventoryQuantity(rentalListingItem)} available</p>
              </div>
              <button type="button" onClick={() => setRentalListingItem(null)} className="text-xl font-bold text-[#4A5F57] hover:text-[#1B4332]" aria-label="Close rental listing dialog">&times;</button>
            </div>
            <form onSubmit={saveRentalListing} className="space-y-4 p-5">
              <label className="block text-xs font-bold uppercase text-[#4A5F57]">
                Rental Rate (PHP)
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  required
                  value={rentalPrice}
                  onChange={event => setRentalPrice(Number(event.target.value))}
                  className="mt-1 w-full rounded-xl border border-[#D5CFC1] bg-white px-3 py-2.5 font-mono text-sm text-[#1B4332] focus:border-emerald-600 focus:outline-none"
                />
              </label>
              <label className="block text-xs font-bold uppercase text-[#4A5F57]">
                Rate Unit
                <input
                  type="text"
                  required
                  value={rentalUnit}
                  onChange={event => setRentalUnit(event.target.value)}
                  placeholder="per day, per event, per unit"
                  className="mt-1 w-full rounded-xl border border-[#D5CFC1] bg-white px-3 py-2.5 text-sm text-[#1B4332] focus:border-emerald-600 focus:outline-none"
                />
              </label>
              <label className="block text-xs font-bold uppercase text-[#4A5F57]">
                Public Description
                <textarea
                  rows={3}
                  required
                  value={rentalDescription}
                  onChange={event => setRentalDescription(event.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#D5CFC1] bg-white px-3 py-2.5 text-sm font-normal normal-case text-[#1B4332] focus:border-emerald-600 focus:outline-none"
                />
              </label>
              <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                The rental will appear in the public product catalog. Its availability will follow the inventory count and damaged-unit updates.
              </p>
              <div className="flex gap-3">
                <button type="button" onClick={() => setRentalListingItem(null)} className="flex-1 rounded-xl border border-[#D5CFC1] px-3 py-2.5 text-sm font-semibold text-[#1B4332] hover:bg-[#EAF4EE]">Cancel</button>
                <button type="submit" className="flex-1 rounded-xl bg-[#1B4332] px-3 py-2.5 text-sm font-semibold text-white hover:bg-[#143326]">Publish Rental</button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* AUDIT VERDICT MODAL WITH 20-DAY COUNTDOWN, RECEIPT CAMERA/UPLOAD, VARIANCE & 3-POINT CHECKLIST */}
      {selectedTransaction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4" role="presentation">
          <div role="dialog" aria-modal="true" aria-labelledby="auditor-modal-title" className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border border-bafa-neutral-300 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-bafa-neutral-300 bg-[#F7F4EF] px-5 py-4">
              <div>
                <h2 id="auditor-modal-title" className="text-base font-bold text-[#1B4332]">Conduct Financial Audit &amp; Receipt Verification</h2>
                <p className="text-xs text-[#4A5F57] mt-0.5">
                  {selectedTransaction.category} • {selectedTransaction.description} • Logged {selectedTransaction.date}
                </p>
              </div>
              <button type="button" onClick={() => setSelectedTransaction(null)} className="p-1 text-xl font-bold text-[#4A5F57] hover:text-[#1B4332]" aria-label="Close audit dialog">&times;</button>
            </div>
            <form onSubmit={submitAudit} className="space-y-4 p-5">
              {selectedTransaction.type === 'expense' ? (
                <>
                  {(() => {
                    const cd = getLiquidationCountdown(selectedTransaction);
                    const approvedAmt = Number(selectedTransaction.approvedAmount ?? selectedTransaction.amount) || 0;
                    const parsedActual = Number(auditLiquidatedAmount);
                    const actualAmt = Number.isFinite(parsedActual) && parsedActual > 0 ? parsedActual : approvedAmt;
                    const varianceAmt = Math.round((approvedAmt - actualAmt) * 100) / 100;
                    return (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div className="rounded-xl border border-[#D5CFC1] bg-[#FAF8F5] p-3">
                          <p className="text-[10px] font-bold uppercase text-[#4A5F57]">Approved / Logged Budget</p>
                          <p className="text-base font-black text-[#1B4332] font-mono">
                            PHP {approvedAmt.toLocaleString()}
                          </p>
                          <p className="text-[10px] text-[#4A5F57] truncate">{selectedTransaction.fundSource}</p>
                        </div>
                        <div className="rounded-xl border border-[#D5CFC1] bg-[#FAF8F5] p-3">
                          <p className="text-[10px] font-bold uppercase text-[#4A5F57]">20-Day Liquidation Timer</p>
                          <p className={`text-xs font-black mt-0.5 ${cd.isOverdue ? 'text-rose-800' : cd.isWarning ? 'text-amber-800' : 'text-emerald-800'
                            }`}>
                            {cd.label}
                          </p>
                          <p className="text-[10px] text-[#4A5F57] font-mono">Deadline: {cd.deadline}</p>
                        </div>
                        <div className={`rounded-xl border p-3 ${varianceAmt > 0
                          ? 'border-emerald-200 bg-emerald-50'
                          : varianceAmt < 0
                            ? 'border-amber-200 bg-amber-50'
                            : 'border-[#D5CFC1] bg-[#FAF8F5]'
                          }`}>
                          <p className="text-[10px] font-bold uppercase text-[#4A5F57]">Actual vs. Budget Variance</p>
                          <p className={`text-sm font-black font-mono ${varianceAmt > 0 ? 'text-emerald-800' : varianceAmt < 0 ? 'text-amber-900' : 'text-[#1B4332]'
                            }`}>
                            {varianceAmt > 0
                              ? `+PHP ${varianceAmt.toLocaleString()} returned`
                              : varianceAmt < 0
                                ? `-PHP ${Math.abs(varianceAmt).toLocaleString()} over`
                                : 'PHP 0 (Exact)'}
                          </p>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Receipt Number & Actual Liquidated Amount */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block text-xs font-bold uppercase text-[#4A5F57]">
                      Official Receipt / Invoice No.
                      <input
                        type="text"
                        maxLength={80}
                        value={auditReceiptNumber}
                        onChange={event => setAuditReceiptNumber(event.target.value)}
                        placeholder="e.g., OR-2026-00412"
                        className="mt-1 block w-full rounded-xl border border-bafa-neutral-300 bg-white px-3.5 py-2 text-sm font-mono text-[#1B4332] focus:border-emerald-600 focus:outline-none"
                      />
                    </label>
                    <label className="block text-xs font-bold uppercase text-[#4A5F57]">
                      Verified Receipt Amount (PHP)
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={auditLiquidatedAmount}
                        onChange={event => setAuditLiquidatedAmount(event.target.value)}
                        className="mt-1 block w-full rounded-xl border border-bafa-neutral-300 bg-white px-3.5 py-2 text-sm font-mono font-bold text-[#1B4332] focus:border-emerald-600 focus:outline-none"
                      />
                    </label>
                  </div>

                  {/* Official Receipt Photo Gallery & Phone Camera Capture */}
                  <div className="rounded-2xl border border-[#D5CFC1] bg-[#FAF8F5] p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-black uppercase text-[#1B4332] flex items-center gap-1.5">
                          <Receipt className="h-4 w-4 text-emerald-700" />
                          Official Receipt Photo Verification ({auditReceiptUrls.length} attached)
                        </span>
                        <p className="text-[11px] text-[#4A5F57]">
                          Inspect the Treasurer&apos;s uploaded receipt or snap/attach a receipt photo directly from your phone camera.
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <label className="inline-flex items-center gap-1.5 rounded-xl bg-[#1B4332] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#143326] cursor-pointer">
                          <Camera className="h-3.5 w-3.5" />
                          <span>{auditReceiptBusy ? 'Processing...' : 'Use Phone Camera'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            capture="environment"
                            disabled={auditReceiptBusy}
                            onChange={e => {
                              void handleUploadAuditReceipts(e.target.files);
                              e.currentTarget.value = '';
                            }}
                            className="hidden"
                          />
                        </label>
                        <label className="inline-flex items-center gap-1.5 rounded-xl border border-[#1B4332] bg-white px-3 py-1.5 text-xs font-bold text-[#1B4332] hover:bg-[#EAF4EE] cursor-pointer">
                          <Upload className="h-3.5 w-3.5" />
                          <span>Upload Receipt</span>
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            disabled={auditReceiptBusy}
                            onChange={e => {
                              void handleUploadAuditReceipts(e.target.files);
                              e.currentTarget.value = '';
                            }}
                            className="hidden"
                          />
                        </label>
                      </div>
                    </div>

                    {auditReceiptUrls.length > 0 ? (
                      <div className="flex flex-wrap gap-2.5 pt-1">
                        {auditReceiptUrls.map((url, idx) => (
                          <div
                            key={`modal-audit-receipt-${idx}`}
                            className="relative h-20 w-20 overflow-hidden rounded-xl border border-emerald-300 bg-white shadow-xs"
                          >
                            <img
                              src={url}
                              alt={`Official Receipt ${idx + 1}`}
                              onClick={() => setPreviewReceiptUrl(url)}
                              className="h-full w-full object-cover cursor-zoom-in"
                            />
                            <button
                              type="button"
                              onClick={() => setAuditReceiptUrls(prev => prev.filter((_, i) => i !== idx))}
                              className="absolute right-1 top-1 rounded-full bg-rose-700 p-0.5 text-white shadow hover:bg-rose-800 cursor-pointer"
                              title="Remove receipt image"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                        No receipt photo attached yet. For expenses, a digital receipt photo is required before marking as Audited.
                      </p>
                    )}
                  </div>
                </>
              ) : (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs text-[#163327]">
                  <p className="font-bold text-[#1B4332]">
                    Income Record: +PHP {selectedTransaction.amount.toLocaleString()} ({selectedTransaction.fundSource})
                  </p>
                  <p className="mt-0.5 text-[#4A5F57]">
                    Official Receipt attachment and the 20-day liquidation countdown apply only to expenses. Verify the deposited income amount and remarks below.
                  </p>
                </div>
              )}

              <div>
                <span className="mb-2 block text-xs font-bold uppercase text-[#4A5F57]">Audit Verdict</span>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => { setAuditStatus('Audited'); setAuditError(''); }} aria-pressed={auditStatus === 'Audited'} className={`rounded-lg border px-3 py-2 text-xs font-bold cursor-pointer ${auditStatus === 'Audited' ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-bafa-neutral-300 bg-white text-[#1B4332]'}`}>
                    Verify &amp; Approve (Audited)
                  </button>
                  <button type="button" onClick={() => { setAuditStatus('Flagged'); setAuditError(''); }} aria-pressed={auditStatus === 'Flagged'} className={`rounded-lg border px-3 py-2 text-xs font-bold cursor-pointer ${auditStatus === 'Flagged' ? 'border-rose-700 bg-rose-700 text-white' : 'border-bafa-neutral-300 bg-white text-[#1B4332]'}`}>
                    Flag / Action Required
                  </button>
                </div>
              </div>

              {/* 3-POINT MANDATORY AUDITOR VERIFICATION CHECKLIST GATE (Expenses Only) */}
              {auditStatus === 'Audited' && selectedTransaction.type === 'expense' && (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black uppercase text-emerald-950">
                      Mandatory 3-Point Auditor Verification Checklist
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setAuditChecklist({
                          receiptLegible: true,
                          vendorAndDateMatch: true,
                          amountAndVarianceVerified: true,
                        })
                      }
                      className="text-[11px] font-bold text-emerald-800 underline hover:text-emerald-950 cursor-pointer"
                    >
                      Check All 3
                    </button>
                  </div>
                  <label className="flex items-start gap-2.5 text-xs font-semibold text-[#163327] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={auditChecklist.receiptLegible}
                      onChange={e => setAuditChecklist(prev => ({ ...prev, receiptLegible: e.target.checked }))}
                      className="mt-0.5 h-4 w-4 rounded border-emerald-400 text-emerald-700 focus:ring-emerald-600"
                    />
                    <span>1. Official Receipt / Invoice photo is attached, legible, and unaltered.</span>
                  </label>
                  <label className="flex items-start gap-2.5 text-xs font-semibold text-[#163327] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={auditChecklist.vendorAndDateMatch}
                      onChange={e => setAuditChecklist(prev => ({ ...prev, vendorAndDateMatch: e.target.checked }))}
                      className="mt-0.5 h-4 w-4 rounded border-emerald-400 text-emerald-700 focus:ring-emerald-600"
                    />
                    <span>2. Payee/Vendor, date, and items match the approved purpose &amp; linked activity/meeting.</span>
                  </label>
                  <label className="flex items-start gap-2.5 text-xs font-semibold text-[#163327] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={auditChecklist.amountAndVarianceVerified}
                      onChange={e => setAuditChecklist(prev => ({ ...prev, amountAndVarianceVerified: e.target.checked }))}
                      className="mt-0.5 h-4 w-4 rounded border-emerald-400 text-emerald-700 focus:ring-emerald-600"
                    />
                    <span>3. Actual liquidated amount and any unspent change returned to the fund are verified.</span>
                  </label>
                </div>
              )}

              <label className="block text-xs font-bold uppercase text-[#4A5F57]">
                Audit Comments
                <textarea
                  rows={3}
                  required
                  value={auditNotes}
                  onChange={event => setAuditNotes(event.target.value)}
                  placeholder={auditStatus === 'Audited' ? 'Describe how the receipt, amount, and purpose were verified.' : 'Describe the missing receipt or discrepancy and required follow-up.'}
                  className="mt-1 block w-full rounded-xl border border-bafa-neutral-300 bg-white px-3.5 py-2.5 text-sm font-normal normal-case text-[#1B4332] focus:border-emerald-600 focus:outline-none"
                />
              </label>

              {auditError && (
                <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800">
                  {auditError}
                </p>
              )}

              <div className="flex gap-3 pt-1">
                <button type="button" onClick={() => setSelectedTransaction(null)} className="flex-1 rounded-xl border border-bafa-neutral-300 px-3 py-2.5 text-sm font-semibold text-[#1B4332] hover:bg-[#F7F4EF] cursor-pointer">Cancel</button>
                <button
                  type="submit"
                  disabled={auditReceiptBusy}
                  className={`flex-1 rounded-xl px-3 py-2.5 text-sm font-semibold text-white cursor-pointer disabled:opacity-50 ${auditStatus === 'Flagged' ? 'bg-rose-700 hover:bg-rose-800' : 'bg-emerald-700 hover:bg-emerald-800'
                    }`}
                >
                  {auditStatus === 'Flagged' ? 'Submit Flag Decision' : 'Submit Audited Verdict'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* COMPILED GROUP AUDIT VERIFICATION MODAL */}
      {batchAuditTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs text-left" role="presentation">
          <div role="dialog" aria-modal="true" aria-labelledby="batch-audit-modal-title" className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-[#D5CFC1] bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#D5CFC1] bg-[#1B4332] px-5 py-4 text-white">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-[#D8F3DC]" />
                <h2 id="batch-audit-modal-title" className="text-sm font-extrabold">Verify &amp; Audit Compiled Records</h2>
              </div>
              <button
                type="button"
                onClick={() => setBatchAuditTarget(null)}
                aria-label="Close compiled audit modal"
                className="rounded-lg bg-[#2D6A4F] p-1 text-[#D8F3DC] hover:bg-[#40916C] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmBatchAudit} className="space-y-4 p-5">
              <div className="rounded-2xl border border-[#E9E4D9] bg-[#FAF8F5] p-4 space-y-1.5">
                <p className="text-sm font-black text-[#1B4332]">{batchAuditTarget.title}</p>
                <p className="text-xs font-semibold text-[#4A5F57]">{batchAuditTarget.subtitle}</p>
                <div className="flex flex-wrap gap-3 pt-1">
                  {batchAuditTarget.totalIncome > 0 && (
                    <span className="text-sm font-black font-mono text-emerald-700">
                      Income: + PHP {batchAuditTarget.totalIncome.toLocaleString()}
                    </span>
                  )}
                  {batchAuditTarget.totalExpense > 0 && (
                    <span className="text-sm font-black font-mono text-rose-700">
                      Expense: - PHP {batchAuditTarget.totalExpense.toLocaleString()}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#4A5F57] font-medium">{batchAuditTarget.dateRange}</p>
              </div>

              <div className="rounded-2xl border border-[#E9E4D9] overflow-hidden">
                <div className="bg-[#FAF8F5] px-3.5 py-2 border-b border-[#E9E4D9] text-[10px] font-black uppercase tracking-wider text-[#4A5F57]">
                  Records Included ({batchAuditTarget.transactions.length})
                </div>
                <div className="divide-y divide-[#EFEBE2] max-h-40 overflow-y-auto px-3.5">
                  {batchAuditTarget.transactions.map((tx) => (
                    <div key={tx.id} className="py-2 flex items-center justify-between gap-2 text-[11px]">
                      <div className="min-w-0">
                        <p className="font-bold text-[#1B4332] truncate">{tx.description}</p>
                        <p className="text-[10px] text-[#4A5F57]">{tx.date} • {tx.category}</p>
                      </div>
                      <span className={`font-black font-mono shrink-0 ${tx.type === 'income' ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {tx.type === 'income' ? '+' : '-'} PHP {tx.amount.toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {batchAuditTarget.includesExpenses && (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 space-y-2">
                  <p className="text-[11px] font-black uppercase tracking-wider text-emerald-900">
                    Required 3-Point Expense Receipt Checklist
                  </p>
                  <label className="flex items-start gap-2 text-xs text-[#1B4332] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={batchAuditChecklist.receiptLegible}
                      onChange={e => {
                        setBatchAuditChecklist(prev => ({ ...prev, receiptLegible: e.target.checked }));
                        setBatchAuditError('');
                      }}
                      className="mt-0.5 rounded border-emerald-400 accent-emerald-700"
                    />
                    <span>Attached official receipt photos are clear, legible, and untampered.</span>
                  </label>
                  <label className="flex items-start gap-2 text-xs text-[#1B4332] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={batchAuditChecklist.vendorAndDateMatch}
                      onChange={e => {
                        setBatchAuditChecklist(prev => ({ ...prev, vendorAndDateMatch: e.target.checked }));
                        setBatchAuditError('');
                      }}
                      className="mt-0.5 rounded border-emerald-400 accent-emerald-700"
                    />
                    <span>Vendor details, OR numbers, and dates match the logged expense entries.</span>
                  </label>
                  <label className="flex items-start gap-2 text-xs text-[#1B4332] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={batchAuditChecklist.amountAndVarianceVerified}
                      onChange={e => {
                        setBatchAuditChecklist(prev => ({ ...prev, amountAndVarianceVerified: e.target.checked }));
                        setBatchAuditError('');
                      }}
                      className="mt-0.5 rounded border-emerald-400 accent-emerald-700"
                    />
                    <span>Logged amounts and any liquidation variances have been verified.</span>
                  </label>
                </div>
              )}

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-[#4A5F57] mb-1">
                  Audit Verification Remarks (optional — applied to all {batchAuditTarget.transactions.length} records)
                </label>
                <textarea
                  rows={2}
                  value={batchAuditNotes}
                  onChange={e => setBatchAuditNotes(e.target.value)}
                  placeholder="Add verification notes for this compiled batch..."
                  className="w-full rounded-xl border border-[#D5CFC1] bg-[#FAF8F5] px-3.5 py-2 text-xs text-[#1B4332] focus:border-emerald-600 focus:outline-none"
                />
              </div>

              {batchAuditError && (
                <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
                  {batchAuditError}
                </p>
              )}

              <div className="flex gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setBatchAuditTarget(null);
                    setBatchAuditNotes('');
                    setBatchAuditError('');
                  }}
                  className="flex-1 rounded-xl border border-[#D5CFC1] bg-white px-3 py-2.5 text-xs font-bold text-[#1B4332] hover:bg-[#FAF8F5] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-3 py-2.5 text-xs font-extrabold text-white cursor-pointer"
                >
                  Verify &amp; Audit {batchAuditTarget.transactions.length} {batchAuditTarget.transactions.length === 1 ? 'Record' : 'Records'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* RECEIPT PHOTO LIGHTBOX ZOOM MODAL */}
      {previewReceiptUrl && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-4"
          onClick={() => setPreviewReceiptUrl(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Receipt image preview"
        >
          <div
            className="relative max-w-3xl max-h-[90vh] bg-white rounded-2xl p-3 shadow-2xl overflow-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#D5CFC1]">
              <span className="text-xs font-black uppercase text-[#1B4332] flex items-center gap-1.5">
                <Receipt className="w-4 h-4 text-emerald-700" />
                Official Receipt Digital Copy
              </span>
              <button
                type="button"
                onClick={() => setPreviewReceiptUrl(null)}
                className="rounded-lg bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-800 hover:bg-rose-100 cursor-pointer"
              >
                Close ✕
              </button>
            </div>
            <img
              src={previewReceiptUrl}
              alt="Official Receipt Full Size"
              className="max-h-[78vh] w-auto mx-auto rounded-lg object-contain"
            />
          </div>
        </div>
      )}
      {/* OFFICIAL LIQUIDATION & RECEIPT AUDIT VOUCHER PREVIEW STUDIO */}
      {previewVoucherTx && (() => {
        const tx = previewVoucherTx;
        const countdown = getLiquidationCountdown(tx);
        const variance = computeBudgetVariance(
          tx.approvedAmount ?? tx.amount,
          tx.liquidatedAmount ?? tx.amount
        );
        const receipts = getTransactionReceiptUrls(tx);
        const hash = tx.receiptHash || computeReceiptFingerprint({
          transactionId: tx.id,
          receiptNumber: tx.receiptNumber,
          liquidatedAmount: variance.liquidatedAmount,
          receiptUrls: receipts,
        });
        const linkedEvent = resolveAcquisitionLink(tx.activityId, tx.meetingId) || 'General Association Operations';
        const treasurerSig = tx.recordedBy || resolveOfficerPrefixed(users, 'Treasurer');
        const auditorSig = tx.auditedBy || auditorName || resolveOfficerPrefixed(users, 'Auditor');
        const presidentSig = tx.presidentApprovedBy || resolveOfficerPrefixed(users, 'President');

        return (
          <OfficialPrintPreviewModal
            isOpen={Boolean(previewVoucherTx)}
            onClose={() => setPreviewVoucherTx(null)}
            title="Official Liquidation & Receipt Audit Voucher"
            subtitle={`Transaction ID: ${tx.id}`}
            filename={`AFA-Audit-Voucher-${tx.id}`}
            defaultOrientation="portrait"
            signatories={[
              { label: 'Logged & Liquidated By:', name: treasurerSig, role: 'Treasurer' },
              { label: 'Verified & Audited By:', name: auditorSig, role: 'Auditor' },
              { label: 'Noted & Approved By:', name: presidentSig, role: 'President' },
            ]}
          >
            <table className="afa-doc-table">
              <tbody>
                <tr>
                  <th>Transaction ID</th><td>{tx.id}</td>
                  <th>Date Logged</th><td>{tx.liquidationOpenedDate || tx.date}</td>
                </tr>
                <tr>
                  <th>20-Day Liquidation Deadline</th><td>{countdown.deadline} ({countdown.label})</td>
                  <th>Audit Verdict</th><td><strong>{tx.auditedStatus}</strong></td>
                </tr>
                <tr>
                  <th>Category &amp; Type</th><td>{tx.category} ({tx.type.toUpperCase()})</td>
                  <th>Fund Source</th><td>{tx.fundSource || 'Unspecified'}</td>
                </tr>
                <tr>
                  <th>Linked Activity / Meeting</th><td colSpan={3}>{linkedEvent}</td>
                </tr>
                <tr>
                  <th>Description &amp; Purpose</th>
                  <td colSpan={3}>
                    {tx.description}
                    {tx.purpose && tx.purpose !== tx.description ? ` — Purpose: ${tx.purpose}` : ''}
                  </td>
                </tr>
                <tr>
                  <th>Official Receipt / Invoice No.</th><td>{tx.receiptNumber || 'None Recorded'}</td>
                  <th>Digital Receipt Hash (SHA-256)</th>
                  <td style={{ fontFamily: 'monospace', fontSize: '8pt', wordBreak: 'break-all' }}>
                    {hash || 'N/A — No digital receipt attached'}
                  </td>
                </tr>
                <tr>
                  <th>Approved Budget</th>
                  <td>PHP {variance.approvedAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</td>
                  <th>Actual Liquidated Spent</th>
                  <td><strong>PHP {variance.liquidatedAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</strong></td>
                </tr>
                <tr>
                  <th>Budget Variance / Unspent Change</th>
                  <td colSpan={3}>
                    {variance.varianceAmount > 0
                      ? `+PHP ${variance.varianceAmount.toLocaleString('en-PH', { minimumFractionDigits: 2 })} unspent change returned to ${tx.fundSource || 'Fund'}`
                      : variance.varianceAmount < 0
                        ? `-PHP ${Math.abs(variance.varianceAmount).toLocaleString('en-PH', { minimumFractionDigits: 2 })} over approved budget`
                        : 'PHP 0.00 (Exact budget utilization)'}
                  </td>
                </tr>
                <tr>
                  <th>Auditor Verification Remarks</th>
                  <td colSpan={3}>{tx.auditNotes || 'No remarks recorded.'}</td>
                </tr>
              </tbody>
            </table>

            {receipts.length > 0 ? (
              <>
                <h3 className="afa-doc-section-title">Attached Official Receipt Photo(s) ({receipts.length})</h3>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', marginTop: '6px' }}>
                  {receipts.map((u, idx) => {
                    const safeUrl = safePrintImageUrl(u);
                    return safeUrl ? (
                      <img
                        key={idx}
                        src={safeUrl}
                        alt={`Receipt ${idx + 1}`}
                        style={{ maxWidth: '220px', maxHeight: '260px', border: '1px solid #94a3b8', borderRadius: '6px', padding: '4px', objectFit: 'contain' }}
                      />
                    ) : null;
                  })}
                </div>
              </>
            ) : (
              <p className="afa-doc-callout" style={{ borderLeftColor: '#991b1b', color: '#991b1b' }}>
                No digital receipt photo attached to this record.
              </p>
            )}
          </OfficialPrintPreviewModal>
        );
      })()}

    </div>
  );
}
