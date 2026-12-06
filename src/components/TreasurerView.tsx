import React, { useState, useMemo, useEffect } from 'react';
import {
  FinancialTransaction, FundChannel, OrganizationFund, LivestockIgpState, User, OfficerRole, InventoryItem, InventoryAssetType, AssociationActivity, Meeting,
  Member, PendingMember, MembershipPayment, MembershipPaymentMethod, MembershipYearSnapshot
} from '../types';
import { getInventoryAssetType } from '../utils/inventory';
import {
  ANNUAL_MEMBERSHIP_FEE,
  ANNUAL_SINKING_FUND,
  DEFAULT_MEMBERSHIP_DUES,
  MONTHLY_SINKING_FUND,
  PENDING_MEMBER_ID_LABEL,
  getDuesCollected,
  getMembershipReceiptLabel,
  getMembershipStanding,
  hasAssignedMemberId,
  hasPaymentForYear,
  isEffectivePayment
} from '../utils/membership';
import { resolveOfficerPrefixed } from '../utils/officers';
import { isActivityOpenForExpenses } from '../utils/activityExpenses';
import {
  computeBudgetVariance,
  computeLiquidationDeadline,
  getLiquidationCountdown,
  getTransactionReceiptUrls,
  hasAttachedReceipts
} from '../utils/financialAudit';
import { compressImageFile } from '../utils/imageUpload';
import { getSecureItem, setSecureItem } from '../utils/secureStorage';
import { INITIAL_FUNDS, INITIAL_LIVESTOCK_IGP } from '../initialData';
import FinancialStatement from './FinancialStatement';
import ArchiveRecordModal from './ArchiveRecordModal';
import PermanentDeleteModal from './PermanentDeleteModal';
import { printElementAsDocument } from '../utils/htmlEscape';
import { downloadElementAsPdf } from '../utils/pdfExport';
import { getTreasurerAnalytics } from '../utils/treasurerAnalytics';
import {
  FUND_CHANNEL_LABELS,
  FUND_CHANNEL_SHORT_LABELS,
  applyFundChannelTransfer,
  getFundChannelBreakdown,
  getInitialFund,
  getTotalChannelBreakdown,
  normalizeFundChannel,
  reconcileFundBreakdown
} from '../utils/fundBalance';
import {
  Coins, ArrowUpRight, ArrowDownRight, ArrowLeftRight, Plus,
  Search, ShieldCheck, AlertTriangle, CheckCircle,
  XCircle, Filter, FileText, Info, Building2, Wallet, Database, Landmark,
  Briefcase, BarChart3, Calendar, Sparkles, Trash2, Users, Camera, Upload, Clock, Eye, Receipt, X, Archive, ArchiveRestore
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend
} from 'recharts';

interface TreasurerViewProps {
  transactions: FinancialTransaction[];
  activities?: AssociationActivity[];
  meetings?: Meeting[];
  funds?: OrganizationFund[];
  livestockIgp?: LivestockIgpState;
  inventory?: InventoryItem[];
  onAddTransaction: (tx: Omit<FinancialTransaction, 'id' | 'auditedStatus'>) => void;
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
  onToggleArchiveTransaction?: (id: string, archive: boolean, reason?: string) => void;
  onDeleteTransaction?: (id: string, reason?: string) => void;
  onAddFund?: (fund: Omit<OrganizationFund, 'id' | 'lastUpdated'>) => void;
  onUpdateFund?: (fund: OrganizationFund, auditDetail?: string) => void;
  onToggleArchiveFund?: (id: string, archive: boolean, reason?: string) => void;
  onDeleteFund?: (id: string, reason?: string) => void;
  onOpenReportModal?: () => void;
  users?: User[];
  currentUser?: User;
  currentRole?: OfficerRole;
  // Annual membership dues (calendar year). Recording a payment is what puts a
  // member back on the roster; closing the year freezes that roster.
  members?: Member[];
  pendingMembers?: PendingMember[];
  membershipPayments?: MembershipPayment[];
  membershipYearSnapshots?: MembershipYearSnapshot[];
  duesAmount?: number;
  onRecordMembershipPayment?: (
    input: {
      memberId: string;
      year: number;
      amount: number;
      datePaid: string;
      method: MembershipPaymentMethod;
      referenceNo?: string;
      notes?: string;
    },
    options?: { verifyImmediately?: boolean }
  ) => boolean;
  onVoidMembershipPayment?: (paymentId: string, reason: string) => void;
  onCloseMembershipYear?: (year: number, remarks?: string) => void;
  onUpdateDuesAmount?: (amount: number) => void;
}

const getFundSourceValue = (fund: OrganizationFund) => `${fund.code} (${fund.name})`;

export default function TreasurerView({
  transactions,
  activities = [],
  meetings = [],
  funds = INITIAL_FUNDS,
  livestockIgp = INITIAL_LIVESTOCK_IGP,
  inventory = [],
  onAddTransaction,
  onSubmitReceipt,
  onToggleArchiveTransaction,
  onDeleteTransaction,
  onAddFund,
  onUpdateFund,
  onToggleArchiveFund,
  onDeleteFund,
  onOpenReportModal,
  users = [],
  currentUser,
  currentRole = 'Treasurer',
  members = [],
  pendingMembers = [],
  membershipPayments = [],
  membershipYearSnapshots = [],
  duesAmount = DEFAULT_MEMBERSHIP_DUES,
  onRecordMembershipPayment,
  onVoidMembershipPayment,
  onCloseMembershipYear,
  onUpdateDuesAmount
}: TreasurerViewProps) {
  // Membership dues year selector + payment form state
  const [fundArchiveFilter, setFundArchiveFilter] = useState<'active' | 'archived'>('active');
  const [fundToArchive, setFundToArchive] = useState<OrganizationFund | null>(null);
  const [fundToDelete, setFundToDelete] = useState<OrganizationFund | null>(null);
  const [txToArchive, setTxToArchive] = useState<FinancialTransaction | null>(null);
  const activeFunds = useMemo(() => funds.filter(f => !f.isArchived), [funds]);
  const archivedFunds = useMemo(() => funds.filter(f => Boolean(f.isArchived)), [funds]);
  const visibleFunds = fundArchiveFilter === 'active' ? activeFunds : archivedFunds;
  const activeTransactions = useMemo(() => transactions.filter(t => !t.isArchived), [transactions]);
  const isPresident = currentRole === 'President';

  const [duesYear, setDuesYear] = useState<number>(new Date().getFullYear());
  const [showDuesModal, setShowDuesModal] = useState(false);
  const [duesMemberId, setDuesMemberId] = useState('');
  const [duesMemberSearch, setDuesMemberSearch] = useState('');
  const [duesStandingFilter, setDuesStandingFilter] = useState<'All' | 'Unpaid' | 'Paid' | 'Pending Secretary' | 'Inactive'>('All');
  const [duesTableSearch, setDuesTableSearch] = useState('');
  const [duesPaymentAmount, setDuesPaymentAmount] = useState(String(duesAmount));
  const [duesDatePaid, setDuesDatePaid] = useState(new Date().toISOString().split('T')[0]);
  const [duesMethod, setDuesMethod] = useState<MembershipPaymentMethod>('Cash');
  const [duesCustomMethod, setDuesCustomMethod] = useState('');
  const [duesReference, setDuesReference] = useState('');
  const [duesNotes, setDuesNotes] = useState('');
  const [duesAmountInput, setDuesAmountInput] = useState(String(duesAmount));
  const [filterType, setFilterType] = useState<'all' | 'income' | 'expense'>('all');
  const [filterAudit, setFilterAudit] = useState<'all' | 'Unaudited' | 'Audited' | 'Flagged'>('all');
  const [showAddModal, setShowAddModal] = useState(false);

  // The association's official FINANCIAL STATEMENT (segregated exportable).
  const [showFinancialStatement, setShowFinancialStatement] = useState(false);

  // Financial analytics year filter.
  const [chartYear, setChartYear] = useState<string>('all');

  // Add Transaction Form
  const [txType, setTxType] = useState<'income' | 'expense'>('income');
  const [txCategory, setTxCategory] = useState('Membership Dues');
  const [txCustomCategory, setTxCustomCategory] = useState('');
  const [customCategories, setCustomCategories] = useState<string[]>([]);
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [txFundSource, setTxFundSource] = useState('');
  const [txFundChannel, setTxFundChannel] = useState<FundChannel>('cash');
  const [txFundSourceError, setTxFundSourceError] = useState('');
  const [txAmount, setTxAmount] = useState('');
  const [txDate, setTxDate] = useState(new Date().toISOString().split('T')[0]);
  const [txDesc, setTxDesc] = useState('');
  const [txPurpose, setTxPurpose] = useState('');
  const [txActivityId, setTxActivityId] = useState('');
  const [txMeetingId, setTxMeetingId] = useState('');
  const [txActivityError, setTxActivityError] = useState('');
  const [txReceiptNumber, setTxReceiptNumber] = useState('');
  const [txReceiptUrls, setTxReceiptUrls] = useState<string[]>([]);
  const [txReceiptBusy, setTxReceiptBusy] = useState(false);
  const [txReceiptError, setTxReceiptError] = useState('');

  // Liquidate / Attach Official Receipt Modal for existing transactions (20-day countdown)
  const [liquidatingTx, setLiquidatingTx] = useState<FinancialTransaction | null>(null);
  const [liqReceiptNumber, setLiqReceiptNumber] = useState('');
  const [liqActualAmount, setLiqActualAmount] = useState('');
  const [liqReceiptUrls, setLiqReceiptUrls] = useState<string[]>([]);
  const [liqBusy, setLiqBusy] = useState(false);
  const [liqError, setLiqError] = useState('');
  const [previewReceiptUrl, setPreviewReceiptUrl] = useState<string | null>(null);

  // Asset / Inventory Purchase link (only for expense transactions)
  const [isAssetPurchase, setIsAssetPurchase] = useState(false);
  const [assetPurchaseMode, setAssetPurchaseMode] = useState<'new' | 'existing'>('new');
  const [assetExistingId, setAssetExistingId] = useState('');
  const [assetType, setAssetType] = useState<InventoryAssetType>('usable');
  const [assetName, setAssetName] = useState('');
  const [assetCategory, setAssetCategory] = useState<InventoryItem['category']>('Office Supplies');
  const [assetCustomCategory, setAssetCustomCategory] = useState('');
  const [assetQuantity, setAssetQuantity] = useState('1');
  const [assetUnit, setAssetUnit] = useState('pieces');
  const [assetLocation, setAssetLocation] = useState('');
  const [assetError, setAssetError] = useState('');

  // Add Organization Fund Modal
  const [showAddFundModal, setShowAddFundModal] = useState(false);
  const [fundFormName, setFundFormName] = useState('');
  const [fundFormCode, setFundFormCode] = useState('');
  const [fundFormCategory, setFundFormCategory] = useState('Grant');
  const [fundFormCustomCategory, setFundFormCustomCategory] = useState('');
  const [fundFormSource, setFundFormSource] = useState('');
  const [fundFormInitialFund, setFundFormInitialFund] = useState('');
  const [fundFormInitialFcct, setFundFormInitialFcct] = useState('');
  const [fundFormInitialCash, setFundFormInitialCash] = useState('');
  const [fundFormInitialCollectibles, setFundFormInitialCollectibles] = useState('');
  // Fund Breakdown & Channel Transfer Modal
  const [editingFundBreakdown, setEditingFundBreakdown] = useState<OrganizationFund | null>(null);
  const [breakdownModalTab, setBreakdownModalTab] = useState<'transfer' | 'reconcile'>('transfer');
  const [transferFromChannel, setTransferFromChannel] = useState<FundChannel>('cash');
  const [transferToChannel, setTransferToChannel] = useState<FundChannel>('fcct');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferNote, setTransferNote] = useState('');
  const [transferError, setTransferError] = useState('');
  const [reconcileFcct, setReconcileFcct] = useState('');
  const [reconcileCash, setReconcileCash] = useState('');
  const [reconcileCollectibles, setReconcileCollectibles] = useState('');
  const [reconcileError, setReconcileError] = useState('');
  const defaultCustodian = useMemo(() => {
    if (currentRole === 'Assistant_Treasurer') {
      return `Assistant Treasurer ${currentUser?.name || resolveOfficerPrefixed(users, 'Assistant_Treasurer')}`;
    }
    return resolveOfficerPrefixed(users, 'Treasurer' as OfficerRole);
  }, [currentRole, currentUser, users]);
  const [fundFormCustodian, setFundFormCustodian] = useState(defaultCustodian);
  const [fundFormDescription, setFundFormDescription] = useState('');

  // Audit Form

  const CATEGORIES = {
    income: ['Membership Dues', 'Donation', 'Livelihood Assistance', 'Produce Sales', 'Coop Fee', 'Other Income'],
    expense: ['Seeds & Seedlings', 'Fertilizer Depot', 'Equipment Purchase', 'Rental Asset Purchase', 'Office Supplies', 'Equipment Maintenance', 'Meeting Snacks & Logistics', 'Honorarium', 'Other Expense']
  };

  useEffect(() => {
    let active = true;
    void getSecureItem<string[]>('bafa_treasurer_categories').then((stored) => {
      if (active && Array.isArray(stored)) setCustomCategories(stored);
    }).catch(() => {
      if (active) setCustomCategories([]);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!funds.some(fund => getFundSourceValue(fund) === txFundSource)) {
      setTxFundSource(funds[0] ? getFundSourceValue(funds[0]) : '');
    }
  }, [funds, txFundSource]);

  const availableCategories = [...CATEGORIES[txType], ...customCategories.filter(category => !CATEGORIES[txType].includes(category))];

  const handleAddCategory = (event: React.FormEvent) => {
    event.preventDefault();
    const category = newCategoryName.trim();
    if (!category || availableCategories.some(existing => existing.toLowerCase() === category.toLowerCase())) return;
    const nextCategories = [...customCategories, category];
    setCustomCategories(nextCategories);
    void setSecureItem('bafa_treasurer_categories', nextCategories).catch(() => undefined);
    setTxCategory(category);
    setNewCategoryName('');
    setShowCategoryModal(false);
  };

  // The analytics year filter covers both association ledger and IGP entries.
  const availableYears = useMemo(() => {
    const yearsSet = new Set<string>();
    transactions.forEach(transaction => {
      if (transaction.date && transaction.date.length >= 4) yearsSet.add(transaction.date.substring(0, 4));
    });
    (livestockIgp?.expenses || []).forEach(e => {
      if (e.date && e.date.length >= 4) yearsSet.add(e.date.substring(0, 4));
    });
    (livestockIgp?.sales || []).forEach(s => {
      if (s.date && s.date.length >= 4) yearsSet.add(s.date.substring(0, 4));
    });
    return Array.from(yearsSet).sort().reverse();
  }, [transactions, livestockIgp]);

  // Dues ledger view for the selected membership year: one row per member with
  // their standing and the receipt that put them there (if any).
  const isMemberPendingSecApproval = (member: Member) => {
    const linked = users.find(u =>
      u.id === member.id ||
      (member.memberIdNumber && u.memberIdNumber === member.memberIdNumber) ||
      (u.role === 'Member' && u.name.trim().toLowerCase() === member.name.trim().toLowerCase())
    );
    return (
      member.registrationStatus === 'Pending Secretary Approval' ||
      member.inactiveReason === 'Pending Secretary Approval' ||
      Boolean(linked && linked.role === 'Member' && !linked.isApproved)
    );
  };

  const activeMembers = useMemo(() => members.filter(m => !m.isArchived), [members]);

  const duesRows = useMemo(() => activeMembers.map(member => {
    const payment = membershipPayments.find(p =>
      p.memberId === member.id && Number(p.year) === duesYear && isEffectivePayment(p)
    );
    const pendingSecretary = isMemberPendingSecApproval(member);
    const standing = getMembershipStanding(member, membershipPayments, duesYear);
    return { member, payment, standing, pendingSecretary };
  }).sort((a, b) => {
    // Unpaid first: that is the list the Treasurer works through.
    const rank = (s: string) => (s === 'Unpaid' ? 0 : 1);
    return rank(a.standing) - rank(b.standing) || a.member.name.localeCompare(b.member.name);
  }), [activeMembers, membershipPayments, duesYear, users]);

  const filteredDuesRows = useMemo(() => duesRows.filter(row => {
    const q = duesTableSearch.trim().toLowerCase();
    const matchesSearch = !q ||
      row.member.name.toLowerCase().includes(q) ||
      (row.member.memberIdNumber || '').toLowerCase().includes(q) ||
      (row.member.farmLocation || '').toLowerCase().includes(q);
    if (!matchesSearch) return false;
    if (duesStandingFilter === 'All') return true;
    if (duesStandingFilter === 'Pending Secretary') return row.pendingSecretary;
    if (duesStandingFilter === 'Unpaid') return row.standing === 'Unpaid';
    if (duesStandingFilter === 'Paid') return row.standing === 'Paid';
    return row.standing === 'Inactive';
  }), [duesRows, duesStandingFilter, duesTableSearch]);

  const visiblePendingMembers = useMemo(() => pendingMembers.filter(pm => {
    const pmId = String(pm?.id || '').trim();
    const pmName = String(pm?.name || '').trim().toLowerCase();
    return !members.some(
      m => (pmId && m.id === pmId) || (pmName && m.name.trim().toLowerCase() === pmName)
    );
  }), [pendingMembers, members]);

  const searchableDuesMembers = useMemo(() => {
    const q = duesMemberSearch.trim().toLowerCase();
    // Combine Secretary-approved pending applicants (awaiting Treasurer fee confirmation & ID assignment)
    // and existing official members so the Treasurer can select either from the searchable dropdown.
    const pendingAsCandidateMembers: Member[] = visiblePendingMembers
      .filter(pm => pm.registrationStatus === 'Awaiting Treasurer Fee')
      .map(pm => ({
        id: pm.id,
        name: pm.name,
        memberIdNumber: undefined,
        rsbsaNumber: pm.rsbsaNumber,
        isRsbsaRegistered: pm.isRsbsaRegistered,
        farmLocation: pm.farmLocation,
        primaryCrops: pm.primaryCrops,
        contactNumber: pm.contactNumber,
        status: 'Inactive',
        joinedDate: pm.joinedDate,
        gender: pm.gender,
        birthDate: pm.birthDate,
        affiliations: pm.affiliations
      }));
    const combined = [...pendingAsCandidateMembers, ...activeMembers];
    return combined.filter(member => {
      if (!q) return true;
      return (
        member.name.toLowerCase().includes(q) ||
        (member.memberIdNumber || '').toLowerCase().includes(q) ||
        (member.farmLocation || '').toLowerCase().includes(q)
      );
    });
  }, [activeMembers, visiblePendingMembers, duesMemberSearch]);

  const duesStats = useMemo(() => {
    const paid = duesRows.filter(row => row.standing === 'Paid').length;
    const unpaid = duesRows.filter(row => row.standing === 'Unpaid').length;
    const collected = getDuesCollected(membershipPayments, duesYear);
    const collectibles = unpaid * duesAmount;
    return { paid, unpaid, collected, collectibles };
  }, [duesRows, membershipPayments, duesYear, duesAmount]);

  const closedYearSnapshot = membershipYearSnapshots.find(s => Number(s.year) === duesYear);
  const duesYearClosed = Boolean(closedYearSnapshot);

  useEffect(() => { setDuesAmountInput(String(duesAmount)); }, [duesAmount]);
  useEffect(() => { setDuesPaymentAmount(String(duesAmount)); }, [duesAmount]);

  const treasurerAnalytics = useMemo(
    () => getTreasurerAnalytics(transactions, livestockIgp, activities, funds, chartYear),
    [transactions, livestockIgp, activities, funds, chartYear]
  );
  const currentRegisteredFundBalance = funds.reduce((total, fund) => total + (Number(fund.currentBalance) || 0), 0);
  const totalChannelBreakdown = useMemo(
    () => getTotalChannelBreakdown(funds, transactions),
    [funds, transactions]
  );

  const openFundBreakdownModal = (fund: OrganizationFund, initialTab: 'transfer' | 'reconcile' = 'transfer') => {
    const live = getFundChannelBreakdown(fund, transactions);
    setEditingFundBreakdown(fund);
    setBreakdownModalTab(initialTab);
    setTransferFromChannel('cash');
    setTransferToChannel('fcct');
    setTransferAmount('');
    setTransferNote('');
    setTransferError('');
    setReconcileFcct(String(Number(live.fcct.toFixed(2))));
    setReconcileCash(String(Number(live.cash.toFixed(2))));
    setReconcileCollectibles(String(Number(live.collectibles.toFixed(2))));
    setReconcileError('');
  };

  const handleFundTransferSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFundBreakdown || !onUpdateFund) return;
    const amt = parseFloat(transferAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setTransferError('Enter a transfer amount greater than 0.');
      return;
    }
    if (transferFromChannel === transferToChannel) {
      setTransferError('Source and destination channels must be different.');
      return;
    }
    const nextFund = applyFundChannelTransfer(
      editingFundBreakdown,
      transferFromChannel,
      transferToChannel,
      amt
    );
    const noteSuffix = transferNote.trim() ? ` — Ref/Note: ${transferNote.trim()}` : '';
    onUpdateFund(
      nextFund,
      `Transferred PHP ${amt.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} within "${editingFundBreakdown.name}" (${editingFundBreakdown.code}) from ${FUND_CHANNEL_LABELS[transferFromChannel]} to ${FUND_CHANNEL_LABELS[transferToChannel]}${noteSuffix}.`
    );
    setEditingFundBreakdown(null);
  };

  const handleFundReconcileSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFundBreakdown || !onUpdateFund) return;
    const targetFcct = parseFloat(reconcileFcct) || 0;
    const targetCash = parseFloat(reconcileCash) || 0;
    const targetCollectibles = parseFloat(reconcileCollectibles) || 0;
    const targetTotal = Math.round((targetFcct + targetCash + targetCollectibles) * 100) / 100;
    const expectedTotal = Math.round((Number(editingFundBreakdown.currentBalance) || 0) * 100) / 100;
    if (Math.abs(targetTotal - expectedTotal) > 0.01) {
      setReconcileError(
        `Breakdown total (PHP ${targetTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}) must equal the fund's live balance (PHP ${expectedTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}).`
      );
      return;
    }
    const nextFund = reconcileFundBreakdown(editingFundBreakdown, transactions, {
      fcct: targetFcct,
      cash: targetCash,
      collectibles: targetCollectibles
    });
    onUpdateFund(
      nextFund,
      `Reconciled "${editingFundBreakdown.name}" (${editingFundBreakdown.code}) breakdown: FCCT Savings PHP ${targetFcct.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}, Cash on Hand PHP ${targetCash.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}, Collectibles PHP ${targetCollectibles.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.`
    );
    setEditingFundBreakdown(null);
  };

  const isOtherTxCategory = txCategory === 'Other Income' || txCategory === 'Other Expense' || txCategory === 'Other';

  const handleTypeChange = (type: 'income' | 'expense') => {
    setTxType(type);
    setTxCategory(CATEGORIES[type][0]);
    setTxCustomCategory('');
    setTxPurpose('');
    if (type === 'income') {
      setTxReceiptNumber('');
      setTxReceiptUrls([]);
      setTxReceiptError('');
      setIsAssetPurchase(false);
    }
  };

  const handleAddFundSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedFundCategory = fundFormCategory === 'Other' ? fundFormCustomCategory.trim() : fundFormCategory.trim();
    if (!onAddFund || !fundFormName.trim() || !resolvedFundCategory || !fundFormSource.trim()) return;

    const hasChannelInputs =
      fundFormInitialFcct.trim() !== '' ||
      fundFormInitialCash.trim() !== '' ||
      fundFormInitialCollectibles.trim() !== '';
    const parsedFcct = parseFloat(fundFormInitialFcct) || 0;
    const parsedCash = parseFloat(fundFormInitialCash) || 0;
    const parsedCollectibles = parseFloat(fundFormInitialCollectibles) || 0;
    const initialFund = hasChannelInputs
      ? Math.round((parsedFcct + parsedCash + parsedCollectibles) * 100) / 100
      : (parseFloat(fundFormInitialFund) || 0);
    const code = fundFormCode.trim().toUpperCase() ||
      fundFormName.trim().split(/\s+/).map(w => w[0]).join('').toUpperCase().slice(0, 8);

    onAddFund({
      name: fundFormName.trim(),
      code,
      category: resolvedFundCategory,
      source: fundFormSource.trim(),
      initialFund,
      // A brand-new fund has no ledger yet, so its live balance equals the initial fund.
      currentBalance: initialFund,
      initialFcct: hasChannelInputs ? parsedFcct : 0,
      initialCash: hasChannelInputs ? parsedCash : initialFund,
      initialCollectibles: hasChannelInputs ? parsedCollectibles : 0,
      savingsDepositFcct: hasChannelInputs ? parsedFcct : 0,
      cashOnHand: hasChannelInputs ? parsedCash : initialFund,
      collectibles: hasChannelInputs ? parsedCollectibles : 0,
      custodian: fundFormCustodian.trim() || resolveOfficerPrefixed(users, 'Treasurer' as OfficerRole),
      description: fundFormDescription.trim() || 'Official association fund'
    });

    // Set this newly created fund as active in the transaction modal
    setTxFundSource(`${code} (${fundFormName.trim()})`);
    setTxFundSourceError('');

    // Reset fund form
    setFundFormName('');
    setFundFormCode('');
    setFundFormCategory('Grant');
    setFundFormCustomCategory('');
    setFundFormSource('');
    setFundFormInitialFund('');
    setFundFormInitialFcct('');
    setFundFormInitialCash('');
    setFundFormInitialCollectibles('');
    setFundFormCustodian(defaultCustodian);
    setFundFormDescription('');
    setShowAddFundModal(false);
  };

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedCategory = isOtherTxCategory ? txCustomCategory.trim() : txCategory.trim();
    if (!resolvedCategory || !txAmount || parseFloat(txAmount) <= 0 || !txDesc.trim()) return;
    const selectedFund = funds.find(fund => getFundSourceValue(fund) === txFundSource);
    if (!selectedFund) {
      setTxFundSourceError('Choose a registered fund source, or add and register one before recording this transaction.');
      return;
    }
    setTxFundSourceError('');
    if (txType === 'expense' && !txPurpose.trim()) return;
    if (txType === 'expense' && txActivityId) {
      const selectedActivity = activities.find(activity => activity.id === txActivityId);
      if (!selectedActivity || !isActivityOpenForExpenses(selectedActivity)) {
        setTxActivityError('This activity is closed for new expenses. Choose a scheduled or in-progress activity.');
        return;
      }
    }

    let assetPurchasePayload: FinancialTransaction['assetPurchase'];
    if (txType === 'expense' && isAssetPurchase) {
      const parsedQty = Number(assetQuantity);
      if (!Number.isInteger(parsedQty) || parsedQty < 1) {
        setAssetError('Enter a whole-number quantity of at least 1 for the purchased asset.');
        return;
      }
      if (assetPurchaseMode === 'existing') {
        const existing = inventory.find(item => item.id === assetExistingId);
        if (!existing) {
          setAssetError('Select an existing inventory item to add stock to, or switch to New Asset Item.');
          return;
        }
        assetPurchasePayload = {
          mode: 'existing',
          existingInventoryId: existing.id,
          assetType: getInventoryAssetType(existing),
          itemName: existing.name,
          category: existing.category,
          quantity: parsedQty,
          unit: existing.unit
        };
      } else {
        if (!assetName.trim()) {
          setAssetError('Enter the asset or supply name to add to the custodial inventory.');
          return;
        }
        const resolvedAssetCategory = assetType === 'rental'
          ? 'Rental Assets'
          : (assetCategory === 'Other' ? assetCustomCategory.trim() : assetCategory);
        if (!resolvedAssetCategory) {
          setAssetError('Specify what category this asset or supply is for.');
          return;
        }
        assetPurchasePayload = {
          mode: 'new',
          assetType,
          itemName: assetName.trim(),
          category: resolvedAssetCategory,
          quantity: parsedQty,
          unit: assetUnit.trim() || 'pieces',
          location: assetLocation.trim() || undefined
        };
      }
      setAssetError('');
    }

    const effectivePurpose = txPurpose.trim() || txDesc.trim();
    const parsedAmount = parseFloat(txAmount);
    const isExpense = txType === 'expense';
    const liquidationDeadline = isExpense ? computeLiquidationDeadline(txDate) : undefined;

    onAddTransaction({
      type: txType,
      category: resolvedCategory,
      amount: parsedAmount,
      ...(isExpense ? { approvedAmount: parsedAmount } : {}),
      date: txDate,
      description: txDesc,
      activityId: txActivityId || undefined,
      meetingId: txMeetingId || undefined,
      purpose: effectivePurpose,
      ...(isExpense
        ? {
          liquidationOpenedDate: txDate,
          liquidationDeadline,
          receiptNumber: txReceiptNumber.trim() || undefined,
          receiptImageUrl: txReceiptUrls[0] || undefined,
          additionalReceiptUrls: txReceiptUrls.length > 1 ? txReceiptUrls.slice(1) : undefined,
        }
        : {}),
      fundSource: getFundSourceValue(selectedFund),
      fundChannel: txFundChannel,
      recordedBy: defaultCustodian,
      assetPurchase: assetPurchasePayload
    });

    setTxAmount('');
    setTxFundChannel('cash');
    setTxCustomCategory('');
    setTxDesc('');
    setTxPurpose('');
    setTxActivityId('');
    setTxMeetingId('');
    setTxActivityError('');
    setTxReceiptNumber('');
    setTxReceiptUrls([]);
    setTxReceiptError('');
    setIsAssetPurchase(false);
    setAssetPurchaseMode('new');
    setAssetExistingId('');
    setAssetType('usable');
    setAssetName('');
    setAssetCategory('Office Supplies');
    setAssetCustomCategory('');
    setAssetQuantity('1');
    setAssetUnit('pieces');
    setAssetLocation('');
    setAssetError('');
    setTxDate(new Date().toISOString().split('T')[0]);
    setShowAddModal(false);
  };

  // Filter Transactions (active non-archived entries only)
  const filteredTx = activeTransactions.filter(t => {
    const matchesType = filterType === 'all' || t.type === filterType;
    const matchesAudit = filterAudit === 'all' || t.auditedStatus === filterAudit;
    return matchesType && matchesAudit;
  });

  const handleUploadReceiptFiles = async (
    files: FileList | null,
    target: 'create' | 'liquidate'
  ) => {
    if (!files || files.length === 0) return;
    if (target === 'create') {
      setTxReceiptBusy(true);
      setTxReceiptError('');
    } else {
      setLiqBusy(true);
      setLiqError('');
    }
    try {
      const compressedList: string[] = [];
      for (const file of Array.from(files)) {
        const dataUrl = await compressImageFile(file, {
          maxWidth: 1100,
          maxHeight: 1400,
          quality: 0.82
        });
        compressedList.push(dataUrl);
      }
      if (target === 'create') {
        setTxReceiptUrls(prev => [...prev, ...compressedList]);
      } else {
        setLiqReceiptUrls(prev => [...prev, ...compressedList]);
      }
    } catch (err: any) {
      const msg = err?.message || 'Unable to process receipt photo. Please select a valid image.';
      if (target === 'create') setTxReceiptError(msg);
      else setLiqError(msg);
    } finally {
      if (target === 'create') setTxReceiptBusy(false);
      else setLiqBusy(false);
    }
  };

  const openLiquidateModal = (tx: FinancialTransaction) => {
    setLiquidatingTx(tx);
    setLiqReceiptNumber(tx.receiptNumber || '');
    setLiqActualAmount(String(tx.liquidatedAmount ?? tx.amount));
    setLiqReceiptUrls(getTransactionReceiptUrls(tx));
    setLiqError('');
  };

  const handleLiquidateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!liquidatingTx || !onSubmitReceipt) return;
    if (liqReceiptUrls.length === 0) {
      setLiqError('Please snap or upload at least one official receipt photo.');
      return;
    }
    const parsedActual = Number(liqActualAmount);
    if (!Number.isFinite(parsedActual) || parsedActual <= 0) {
      setLiqError('Enter a valid actual receipt amount greater than 0.');
      return;
    }
    onSubmitReceipt(liquidatingTx.id, {
      receiptNumber: liqReceiptNumber.trim() || undefined,
      receiptImageUrl: liqReceiptUrls[0],
      additionalReceiptUrls: liqReceiptUrls.length > 1 ? liqReceiptUrls.slice(1) : undefined,
      liquidatedAmount: parsedActual
    });
    setLiquidatingTx(null);
  };

  const pendingReceiptExpenses = useMemo(
    () =>
      activeTransactions.filter(
        t => t.type === 'expense' && t.auditedStatus !== 'Audited' && !hasAttachedReceipts(t)
      ),
    [activeTransactions]
  );
  const overdueReceiptExpenses = useMemo(
    () => pendingReceiptExpenses.filter(t => getLiquidationCountdown(t).isOverdue),
    [pendingReceiptExpenses]
  );

  return (
    <div id="treasurer-view-container" className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-[#F7F4EF] p-4 rounded-2xl border border-[#D5CFC1]">
        <div>
          <h2 className="text-xl font-bold text-[#1B4332] flex items-center gap-2">
            <Coins className="w-5 h-5 text-amber-600" />
            <span>Treasurer Dashboard</span>
            {currentRole === 'Assistant_Treasurer' && (
              <span className="text-[10px] bg-emerald-100 text-emerald-800 font-extrabold px-2.5 py-0.5 rounded-full border border-emerald-300">
                Assistant Treasurer Access
              </span>
            )}
          </h2>
          <p className="text-xs text-[#4A5F57] mt-1">
            Manage organization funds, record financial transactions, and generate official statements.
          </p>
        </div>
      </div>

      {/* REGISTERED ORGANIZATION FUNDS & TREASURY ACCOUNTS */}
      <div className="bg-[#F7F4EF] border border-[#D5CFC1] p-5 rounded-2xl space-y-4 shadow-md">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 pb-3 border-b border-[#D5CFC1]">
          <div>
            <h3 className="text-sm font-black text-[#1B4332] uppercase tracking-wide flex items-center gap-2">
              <Wallet className="w-4 h-4 text-emerald-600" />
              <span>Registered Organization Fund Accounts & Database Audits</span>
            </h3>
          </div>
          <div className="flex items-center gap-2">
            {onAddFund && (
              <button
                type="button"
                onClick={() => setShowAddFundModal(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-[#1B4332] hover:bg-[#143326] text-white rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Fund Source</span>
              </button>
            )}
          </div>
        </div>

        {funds.length === 0 ? (
          <div className="bg-white border border-[#D5CFC1] p-6 rounded-xl text-center space-y-3">
            <Wallet className="w-8 h-8 text-[#5D6B54] mx-auto opacity-60" />
            <p className="text-sm font-bold text-[#1B4332]">No fund accounts are registered.</p>
            <p className="text-xs text-[#4A5F57] max-w-md mx-auto">
              Add a fund source such as DSWD-SLP, Department of Agriculture assistance, local government aid, or member capital build-up to track association funds.
            </p>
            <button
              type="button"
              onClick={() => setShowAddFundModal(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#1B4332] hover:bg-[#143326] text-white rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add the First Fund Source</span>
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Consolidated Custody Breakdown across all registered funds */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="bg-sky-50/90 border border-sky-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-sky-800 flex items-center gap-1">
                    <Landmark className="w-3 h-3 shrink-0" />
                    <span>Savings Deposit (FCCT)</span>
                  </span>
                  <p className="text-sm sm:text-base font-mono font-black text-sky-950 tabular-nums mt-0.5">
                    PHP {totalChannelBreakdown.fcct.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                </div>
              </div>
              <div className="bg-emerald-50/90 border border-emerald-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 flex items-center gap-1">
                    <Wallet className="w-3 h-3 shrink-0" />
                    <span>Cash on Hand</span>
                  </span>
                  <p className="text-sm sm:text-base font-mono font-black text-emerald-950 tabular-nums mt-0.5">
                    PHP {totalChannelBreakdown.cash.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                </div>
              </div>
              <div className="bg-amber-50/90 border border-amber-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 flex items-center gap-1">
                    <Receipt className="w-3 h-3 shrink-0" />
                    <span>Collectibles</span>
                  </span>
                  <p className="text-sm sm:text-base font-mono font-black text-amber-950 tabular-nums mt-0.5">
                    PHP {totalChannelBreakdown.collectibles.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setFundArchiveFilter('active')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${fundArchiveFilter === 'active' ? 'bg-[#1B4332] text-white' : 'bg-white text-[#1B4332] border border-[#D5CFC1]'}`}
                >
                  Active Funds ({activeFunds.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFundArchiveFilter('archived')}
                  className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${fundArchiveFilter === 'archived' ? 'bg-amber-700 text-white' : 'bg-white text-[#1B4332] border border-[#D5CFC1]'}`}
                >
                  <Archive className="w-3.5 h-3.5" />
                  <span>Archived ({archivedFunds.length})</span>
                </button>
              </div>
              <span className="text-[11px] text-[#4A5F57]">
                Funds must be archived first. Only the President may permanently delete archived zero-balance funds.
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {visibleFunds.map((fund) => {
                const breakdown = getFundChannelBreakdown(fund, activeTransactions);
                return (
                  <div key={fund.id} className={`border p-4 rounded-xl space-y-2.5 relative overflow-hidden group hover:border-[#1B4332]/40 transition-all ${fund.isArchived ? 'bg-[#FAF8F5] border-amber-300' : 'bg-white border-[#D5CFC1]'}`}>
                    <div className="flex justify-between items-start gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-mono font-bold bg-emerald-500/20 text-emerald-700 border border-emerald-500/30 px-2 py-0.5 rounded">
                            {fund.code}
                          </span>
                          <h4 className="font-bold text-[#1B4332] text-sm">{fund.name}</h4>
                          {fund.isArchived && (
                            <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
                              Archived
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5 mt-1">
                          {fund.category && <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-200 px-2 py-0.5 rounded-full">{fund.category}</span>}
                          {fund.source && <span className="text-[10px] text-slate-600">From: {fund.source}</span>}
                        </div>
                        <p className="text-xs text-slate-600 mt-1">{fund.description}</p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {!fund.isArchived ? (
                          <>
                            {onUpdateFund && (
                              <button
                                type="button"
                                onClick={() => openFundBreakdownModal(fund, 'transfer')}
                                title="Transfer between FCCT Savings, Cash on Hand, and Collectibles or reconcile breakdown"
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-bold text-[#1B4332] bg-[#EAF4EC] hover:bg-emerald-200/80 border border-[#B8CDBE] rounded-lg transition-colors cursor-pointer"
                              >
                                <ArrowLeftRight className="w-3 h-3" />
                                <span>Breakdown</span>
                              </button>
                            )}
                            {onToggleArchiveFund && (
                              <button
                                type="button"
                                title="Archive this fund source"
                                onClick={() => setFundToArchive(fund)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-bold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-lg transition-colors cursor-pointer"
                              >
                                <Archive className="w-3 h-3" />
                                <span>Archive</span>
                              </button>
                            )}
                          </>
                        ) : (
                          <>
                            {onToggleArchiveFund && (
                              <button
                                type="button"
                                title="Restore this fund source"
                                onClick={() => onToggleArchiveFund(fund.id, false)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-lg transition-colors cursor-pointer"
                              >
                                <ArchiveRestore className="w-3 h-3" />
                                <span>Restore</span>
                              </button>
                            )}
                            {isPresident && onDeleteFund && Math.abs(Number(fund.currentBalance || 0)) <= 0.005 && (
                              <button
                                type="button"
                                title="Permanently delete archived zero-balance fund (President Only)"
                                onClick={() => setFundToDelete(fund)}
                                className="text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 p-1 rounded-lg transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    <div className="pt-2 border-t border-[#D5CFC1] grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <span className="text-[10px] uppercase font-semibold text-[#4A5F57] block">Initial Fund</span>
                        <span className="font-mono font-bold text-[#1B4332] tabular-nums">PHP {getInitialFund(fund).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase font-semibold text-[#4A5F57] block">Audited Live Balance</span>
                        <span className="font-mono font-black text-emerald-700 tabular-nums">PHP {fund.currentBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                      </div>
                    </div>

                    {/* Per-Fund Breakdown: Savings Deposit (FCCT), Cash on Hand, Collectibles */}
                    <div className="bg-[#F7F4EF] border border-[#E5E0D5] rounded-lg p-2.5 grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold text-sky-800 block truncate">Savings (FCCT)</span>
                        <span className="font-mono font-bold text-sky-950 tabular-nums whitespace-nowrap">
                          PHP {breakdown.fcct.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold text-emerald-800 block truncate">Cash on Hand</span>
                        <span className="font-mono font-bold text-emerald-950 tabular-nums whitespace-nowrap">
                          PHP {breakdown.cash.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold text-amber-800 block truncate">Collectibles</span>
                        <span className="font-mono font-bold text-amber-950 tabular-nums whitespace-nowrap">
                          PHP {breakdown.collectibles.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>
                    </div>

                    <div className="pt-1 flex items-center justify-between text-[11px] text-[#4A5F57] font-medium">
                      <span className="truncate">Custodian: <strong className="text-[#1B4332]">{fund.custodian}</strong></span>
                      <span className="text-[#4A5F57] shrink-0">Updated: {fund.lastUpdated}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* ASSOCIATION-WIDE FINANCIAL ANALYTICS */}
      <div className="bg-[#F7F4EF] border border-[#B8CDBE] p-5 sm:p-6 rounded-2xl space-y-6 shadow-lg relative">
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 pb-4 border-b border-[#B8CDBE]">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <div className="p-2.5 bg-emerald-100 border border-emerald-300 rounded-xl">
                <Briefcase className="w-6 h-6 text-emerald-800" />
              </div>
              <div>
                <h3 className="text-lg sm:text-xl font-black text-[#1B4332] flex flex-wrap items-center gap-2">
                  <span>Association Financial Analytics</span>
                  <span className="text-xs uppercase font-bold px-2.5 py-1 rounded-md bg-emerald-100 text-emerald-900 border border-emerald-300">
                    Ledger + Livestock IGP
                  </span>
                </h3>
                <p className="text-sm sm:text-base text-[#33473D] mt-1">
                  Income and expenses from every association fund source, linked activities, and livestock projects
                </p>
              </div>
            </div>
          </div>

          {/* Interactive Filters */}
          <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
            <label htmlFor="treasurer-analytics-year" className="flex items-center gap-2 bg-white px-3 py-2.5 rounded-xl border border-[#8FA99A] text-sm">
              <Calendar className="w-5 h-5 text-[#1B4332]" aria-hidden="true" />
              <span className="text-[#1B4332] font-bold">Show year:</span>
              <select
                id="treasurer-analytics-year"
                value={chartYear}
                onChange={(e) => setChartYear(e.target.value)}
                className="min-h-11 bg-transparent text-[#1B4332] font-bold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2D6A4F] cursor-pointer"
              >
                <option value="all" className="bg-white text-[#1B4332]">All Years</option>
                {availableYears.map(y => (
                  <option key={y} value={y} className="bg-white text-[#1B4332]">{y}</option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {/* SUMMARY KPI CARDS */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="bg-white border border-[#B8CDBE] p-4 sm:p-5 rounded-xl shadow-sm">
            <span className="text-sm font-bold text-[#33473D] uppercase tracking-wide block">Total Income</span>
            <div className="text-xl sm:text-2xl font-black text-emerald-800 font-mono mt-1">
              PHP {treasurerAnalytics.totalIncome.toLocaleString('en-US')}
            </div>
            <span className="text-sm text-[#33473D] mt-1.5 block">
              Association ledger + livestock IGP
            </span>
          </div>

          <div className="bg-white border border-[#B8CDBE] p-4 sm:p-5 rounded-xl shadow-sm">
            <span className="text-sm font-bold text-[#33473D] uppercase tracking-wide block">Total Expenses</span>
            <div className="text-xl sm:text-2xl font-black text-rose-800 font-mono mt-1">
              PHP {treasurerAnalytics.totalExpenses.toLocaleString('en-US')}
            </div>
            <span className="text-sm text-[#33473D] mt-1.5 block">
              Recorded expenses + livestock costs
            </span>
          </div>

          <div className="bg-white border border-[#B8CDBE] p-4 sm:p-5 rounded-xl shadow-sm">
            <span className="text-sm font-bold text-[#33473D] uppercase tracking-wide block">Net Cash Flow</span>
            <div className={`text-xl sm:text-2xl font-black font-mono mt-1 ${treasurerAnalytics.totalIncome - treasurerAnalytics.totalExpenses >= 0 ? 'text-emerald-800' : 'text-rose-800'}`}>
              {treasurerAnalytics.totalIncome >= treasurerAnalytics.totalExpenses ? '+' : ''}PHP {(treasurerAnalytics.totalIncome - treasurerAnalytics.totalExpenses).toLocaleString('en-US')}
            </div>
            <span className="text-sm text-[#33473D] mt-1.5 block">
              {funds.length} registered sources · PHP {currentRegisteredFundBalance.toLocaleString('en-US')} balance
            </span>
          </div>

        </div>

        {/* RECHARTS BAR CHART CANVAS */}
        {treasurerAnalytics.months.length > 0 ? (
          <div className="space-y-4">
            <div className="h-[340px] sm:h-[380px] w-full bg-white p-3 sm:p-5 rounded-xl border border-[#B8CDBE]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={treasurerAnalytics.months}
                  margin={{ top: 15, right: 20, left: 10, bottom: 5 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#D5CFC1" vertical={false} opacity={0.8} />
                  <XAxis
                    dataKey="shortMonth"
                    stroke="#647A6E"
                    tick={{ fill: '#33473D', fontSize: 14, fontWeight: 600 }}
                    tickLine={{ stroke: '#B8CDBE' }}
                  />
                  <YAxis
                    stroke="#647A6E"
                    tick={{ fill: '#33473D', fontSize: 14 }}
                    tickLine={{ stroke: '#B8CDBE' }}
                    tickFormatter={(val) => `₱${val >= 1000 ? `${(val / 1000).toFixed(0)}k` : val}`}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (active && payload && payload.length) {
                        const data = payload[0].payload;
                        return (
                          <div className="bg-white border border-[#8FA99A] p-4 rounded-xl shadow-lg text-sm space-y-3 min-w-[240px]">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#B8CDBE] pb-2">
                              <span className="font-bold text-[#1B4332] text-sm">{data.monthLabel}</span>
                              <span className="text-xs font-mono text-emerald-900 font-bold bg-emerald-100 px-2 py-1 rounded border border-emerald-300">
                                Association + IGP
                              </span>
                            </div>

                            <div className="space-y-1.5">
                              <div className="flex justify-between items-center gap-4">
                                <span className="text-emerald-800 flex items-center gap-1.5 font-medium">
                                  <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" />
                                  Income:
                                </span>
                                <span className="font-mono font-bold text-emerald-800">
                                  PHP {Number(data.income).toLocaleString('en-US')}
                                </span>
                              </div>

                              <div className="flex justify-between items-center gap-4">
                                <span className="text-rose-800 flex items-center gap-1.5 font-medium">
                                  <span className="w-2.5 h-2.5 rounded-sm bg-rose-500 inline-block" />
                                  Expenses:
                                </span>
                                <span className="font-mono font-bold text-rose-800">
                                  PHP {Number(data.expenses).toLocaleString('en-US')}
                                </span>
                              </div>

                              {data.associationIncome > 0 && (
                                <div className="pl-4 text-sm text-[#33473D] flex justify-between">
                                  <span>• Association income:</span>
                                  <span className="font-mono">PHP {data.associationIncome.toLocaleString('en-US')}</span>
                                </div>
                              )}
                              {data.igpIncome > 0 && (
                                <div className="pl-4 text-sm text-[#33473D] flex justify-between">
                                  <span>• Livestock IGP income:</span>
                                  <span className="font-mono">PHP {data.igpIncome.toLocaleString('en-US')}</span>
                                </div>
                              )}
                              {data.associationExpenses > 0 && (
                                <div className="pl-4 text-sm text-[#33473D] flex justify-between">
                                  <span>• Association expenses:</span>
                                  <span className="font-mono">PHP {data.associationExpenses.toLocaleString('en-US')}</span>
                                </div>
                              )}
                              {data.igpExpenses > 0 && (
                                <div className="pl-4 text-sm text-[#33473D] flex justify-between">
                                  <span>• Livestock IGP expenses:</span>
                                  <span className="font-mono">PHP {data.igpExpenses.toLocaleString('en-US')}</span>
                                </div>
                              )}
                            </div>

                            <div className="pt-2 border-t border-[#D5CFC1] flex justify-between items-center gap-4">
                              <span className="text-[#1B4332] font-semibold">Net Cash Flow:</span>
                              <span className={`font-mono font-bold ${data.net >= 0 ? 'text-emerald-800' : 'text-rose-800'}`}>
                                {data.net >= 0 ? '+' : ''}PHP {Number(data.net).toLocaleString('en-US')}
                              </span>
                            </div>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Legend
                    verticalAlign="top"
                    align="right"
                    iconType="circle"
                    wrapperStyle={{ paddingBottom: '10px', fontSize: '14px' }}
                    formatter={(value) => <span className="text-[#1B4332] font-semibold text-sm mr-3">{value}</span>}
                  />
                  <Bar
                    dataKey="income"
                    name="Total Income"
                    fill="#10B981"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={42}
                  />
                  <Bar
                    dataKey="expenses"
                    name="Total Expenses"
                    fill="#F43F5E"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={42}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>

            {/* MONTHLY SUMMARY CHIPS */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 pt-1">
              {treasurerAnalytics.months.map((m) => (
                <div key={m.monthKey} className="bg-white border border-[#B8CDBE] p-3.5 rounded-xl space-y-2 text-sm shadow-sm min-w-0 overflow-hidden">
                  <span className="font-bold text-[#1B4332] block text-base">{m.shortMonth}</span>
                  <div className="space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2 text-emerald-800">
                      <span className="font-semibold">Income</span>
                      <span className="font-mono font-bold tabular-nums whitespace-nowrap">
                        +{m.income >= 1000 ? `${(m.income / 1000).toFixed(0)}k` : m.income.toLocaleString('en-US')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-rose-800">
                      <span className="font-semibold">Expenses</span>
                      <span className="font-mono font-bold tabular-nums whitespace-nowrap">
                        -{m.expenses >= 1000 ? `${(m.expenses / 1000).toFixed(0)}k` : m.expenses.toLocaleString('en-US')}
                      </span>
                    </div>
                  </div>
                  <div className={`flex items-center justify-between gap-2 text-xs font-mono font-bold px-2.5 py-1.5 rounded-lg ${m.net >= 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                    }`}>
                    <span className="font-sans font-bold">Net</span>
                    <span className="tabular-nums whitespace-nowrap">
                      {m.net >= 0 ? '+' : '-'}₱{Math.abs(m.net).toLocaleString('en-US')}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="bg-[#EAF6EE] border border-[#83C99A] p-8 sm:p-10 rounded-xl text-center space-y-3">
            <BarChart3 className="w-10 h-10 text-[#1B5E3B] mx-auto" aria-hidden="true" />
            <p className="text-base sm:text-lg font-bold text-[#1B4332]">No financial activity recorded for the selected year.</p>
            <p className="text-base text-[#2B3D33]">Choose another year or record an association transaction or livestock sale/expense.</p>
          </div>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <div className="bg-white border border-[#B8CDBE] rounded-xl p-4 sm:p-5 shadow-sm">
            <h4 className="text-base sm:text-lg font-bold text-[#1B4332] mb-4">Expenses linked to activities</h4>
            {treasurerAnalytics.eventExpenses.length ? (
              <div className="space-y-4">
                {treasurerAnalytics.eventExpenses.map(item => (
                  <div key={item.name} className="space-y-2">
                    <div className="flex flex-col sm:flex-row sm:justify-between gap-1 sm:gap-3 text-base">
                      <span className="text-[#243B31] break-words">{item.name}</span>
                      <span className="text-rose-800 font-mono font-bold shrink-0">PHP {item.expenses.toLocaleString('en-US')}</span>
                    </div>
                    <div className="h-3 bg-[#E4EBE6] rounded-full overflow-hidden" aria-hidden="true">
                      <div
                        className="h-full bg-rose-700 rounded-full"
                        style={{ width: `${Math.min(100, item.expenses / Math.max(...treasurerAnalytics.eventExpenses.map(event => event.expenses)) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : <p className="text-base text-[#33473D]">No ledger expenses are linked to activities in this period.</p>}
          </div>

          <div className="bg-white border border-[#B8CDBE] rounded-xl p-4 sm:p-5 shadow-sm">
            <h4 className="text-base sm:text-lg font-bold text-[#1B4332] mb-4">Livestock project expenses</h4>
            {treasurerAnalytics.livestockExpenses.length ? (
              <div className="space-y-4">
                {treasurerAnalytics.livestockExpenses.map(item => (
                  <div key={item.name} className="space-y-2">
                    <div className="flex flex-col sm:flex-row sm:justify-between gap-1 sm:gap-3 text-base">
                      <span className="text-[#243B31] break-words">{item.name}</span>
                      <span className="text-amber-800 font-mono font-bold shrink-0">PHP {item.expenses.toLocaleString('en-US')}</span>
                    </div>
                    <div className="h-3 bg-[#E4EBE6] rounded-full overflow-hidden" aria-hidden="true">
                      <div
                        className="h-full bg-amber-700 rounded-full"
                        style={{ width: `${Math.min(100, item.expenses / Math.max(...treasurerAnalytics.livestockExpenses.map(expense => expense.expenses)) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : <p className="text-base text-[#33473D]">No livestock expenses are recorded in this period.</p>}
          </div>
        </div>
      </div>

      {/* ANNUAL MEMBERSHIP DUES LEDGER — the year-end book. Status is derived from
          these receipts: a member is listed only for a year they paid. */}
      {onRecordMembershipPayment && onCloseMembershipYear && (
        <div id="membership-dues-panel" className="bg-[#F7F4EF] border border-[#D5CFC1] p-5 rounded-2xl space-y-4 shadow-md">
          <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3 pb-3 border-b border-[#D5CFC1]">
            <div>
              <h3 className="text-sm font-black text-[#1B4332] uppercase tracking-wide flex items-center gap-2">
                <Users className="w-4 h-4 text-emerald-700" />
                <span>Annual Membership &amp; Sinking Fund Collection (Jan 31 DOLE Roster) — {duesYear}</span>
              </h3>
              <p className="text-sm text-[#4A5F57] mt-1">
                Membership opens every <strong>January (Jan 1 – Jan 31)</strong> for the annual report submitted to <strong>DOLE every January 31</strong>. Each member pays <strong>PHP {duesAmount.toLocaleString()}</strong> (<strong>PHP {ANNUAL_MEMBERSHIP_FEE}</strong> Annual Membership + <strong>PHP {ANNUAL_SINKING_FUND}</strong> Sinking Fund at PHP {MONTHLY_SINKING_FUND}/month × 12). Members who do not pay before <strong>January 31</strong> are not included in the official roster submitted to DOLE.
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-100/80 text-emerald-950 border border-emerald-300 text-xs font-extrabold">
                  <span>Annual Membership:</span>
                  <span className="font-mono">PHP {ANNUAL_MEMBERSHIP_FEE}.00</span>
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-100/80 text-amber-950 border border-amber-300 text-xs font-extrabold">
                  <span>Sinking Fund (PHP {MONTHLY_SINKING_FUND}/mo × 12, collected in Jan):</span>
                  <span className="font-mono">PHP {ANNUAL_SINKING_FUND}.00</span>
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#1B4332] text-[#FFF0C2] text-xs font-extrabold">
                  <span>Total Annual Collection (Jan 31 DOLE Cutoff):</span>
                  <span className="font-mono">PHP {duesAmount.toLocaleString()}.00</span>
                </span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
              <label className="flex items-center gap-1.5 text-sm font-bold text-[#1B4332]">
                <span>Dues (PHP)</span>
                <input
                  type="number"
                  min="1"
                  step="any"
                  value={duesAmountInput}
                  onChange={(e) => setDuesAmountInput(e.target.value)}
                  onBlur={() => onUpdateDuesAmount && onUpdateDuesAmount(parseFloat(duesAmountInput) || duesAmount)}
                  className="w-24 min-h-11 px-2.5 py-1.5 bg-white border border-[#8FA99A] rounded-lg font-mono text-[#1B4332]"
                  aria-label="Annual membership dues amount"
                />
              </label>
              <button
                type="button"
                onClick={() => setShowDuesModal(true)}
                className="flex min-h-11 items-center gap-1.5 px-3 py-2 text-sm font-bold bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl transition-all cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Record Dues Payment</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="bg-white border border-[#B8CDBE] p-3 rounded-xl">
              <span className="text-[11px] font-bold text-[#33473D] uppercase block">Active / Paid</span>
              <span className="text-lg font-black text-emerald-800 font-mono">{duesStats.paid.toLocaleString()}</span>
            </div>
            <div className="bg-white border border-[#B8CDBE] p-3 rounded-xl">
              <span className="text-[11px] font-bold text-[#33473D] uppercase block">Unpaid Members</span>
              <span className="text-lg font-black text-rose-800 font-mono">{duesStats.unpaid.toLocaleString()}</span>
            </div>
            <div className="bg-rose-50 border border-rose-300 p-3 rounded-xl">
              <span className="text-[11px] font-bold text-rose-900 uppercase block">Collectibles (Unpaid)</span>
              <span className="text-lg font-black text-rose-800 font-mono">PHP {duesStats.collectibles.toLocaleString()}</span>
              <span className="block text-[10px] font-semibold text-rose-700">{duesStats.unpaid} unpaid × PHP {duesAmount.toLocaleString()}</span>
            </div>
            <div className="bg-white border border-[#B8CDBE] p-3 rounded-xl">
              <span className="text-[11px] font-bold text-[#33473D] uppercase block">Collected</span>
              <span className="text-lg font-black text-[#1B4332] font-mono">PHP {duesStats.collected.toLocaleString()}</span>
            </div>
            <div className="bg-white border border-[#B8CDBE] p-3 rounded-xl">
              <span className="text-[11px] font-bold text-[#33473D] uppercase block">Expected Total</span>
              <span className="text-lg font-black text-[#1B4332] font-mono">PHP {(duesAmount * activeMembers.length).toLocaleString()}</span>
            </div>
          </div>

          {/* SEPARATE PENDING NEW MEMBER REGISTRATIONS TABLE (Awaiting Treasurer Membership Fee Confirmation & Member ID Issuance) */}
          {visiblePendingMembers.length > 0 && (
            <div id="treasurer-pending-members-table" className="bg-amber-50/80 border border-amber-300 rounded-xl p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-black uppercase tracking-wider text-amber-950 flex items-center gap-2">
                    <span>Pending New Member Registrations ({visiblePendingMembers.length})</span>
                    <span className="text-[10px] font-mono bg-amber-200/80 text-amber-950 px-2 py-0.5 rounded-full border border-amber-400">
                      Not Yet in Official Members Table
                    </span>
                  </h4>
                  <p className="text-xs text-amber-900 mt-0.5">
                    Confirming a pending applicant&apos;s Membership Fee automatically issues their official sequential <strong>AFA Member ID</strong> and moves them into the official <strong>Members</strong> table.
                  </p>
                </div>
              </div>
              <div className="overflow-x-auto bg-white border border-amber-300 rounded-xl">
                <table className="w-full min-w-[680px] text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-amber-100/80 text-amber-950 font-extrabold uppercase tracking-wider border-b border-amber-300">
                      <th className="px-3 py-2">Applicant</th>
                      <th className="px-3 py-2">Member ID Status</th>
                      <th className="px-3 py-2">Sitio &amp; Crops</th>
                      <th className="px-3 py-2">Secretary Review</th>
                      <th className="px-3 py-2 text-right">Membership Fee Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-amber-200 text-[#1B4332]">
                    {visiblePendingMembers.map(pm => {
                      const awaitingSec = pm.registrationStatus === 'Pending Secretary Approval';
                      return (
                        <tr key={pm.id} className="hover:bg-amber-50/40">
                          <td className="px-3 py-2.5">
                            <span className="font-extrabold text-[#1B4332] text-sm">{pm.name}</span>
                            <span className="block text-[10px] font-mono text-[#4A5F57]">Applied: {pm.joinedDate}</span>
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="inline-flex items-center gap-1 bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-mono font-bold px-2 py-0.5 rounded">
                              {PENDING_MEMBER_ID_LABEL}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="font-semibold">{pm.farmLocation}</span>
                            <span className="block text-[10px] text-[#4A5F57]">{(pm.primaryCrops || []).join(', ')}</span>
                          </td>
                          <td className="px-3 py-2.5">
                            {awaitingSec ? (
                              <span className="inline-flex items-center gap-1 bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-black px-2 py-0.5 rounded-full">
                                <AlertTriangle className="w-3 h-3" /> Awaiting Secretary Approval
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10px] font-black px-2 py-0.5 rounded-full">
                                <CheckCircle className="w-3 h-3" /> Approved by Secretary
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            {awaitingSec ? (
                              <span className="text-[11px] text-amber-800 font-semibold">Waiting for Secretary</span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => { setDuesMemberId(pm.id); setDuesMemberSearch(''); setShowDuesModal(true); }}
                                className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold cursor-pointer shadow-xs"
                              >
                                Confirm Fee &amp; Issue Member ID
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Search & Unpaid Filtering Toolbar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 bg-white border border-[#D5CFC1] p-3 rounded-xl">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#4A5F57] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search member name, AFA ID, or Sitio..."
                value={duesTableSearch}
                onChange={(e) => setDuesTableSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm bg-[#FAF8F5] border border-[#D5CFC1] rounded-lg text-[#1B4332] font-semibold focus:outline-none focus:border-emerald-700"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {([
                { key: 'All', label: `All (${duesRows.length})` },
                { key: 'Unpaid', label: `Unpaid Only (${duesStats.unpaid})` },
                { key: 'Paid', label: `Paid / Active (${duesStats.paid})` },
                { key: 'Pending Secretary', label: 'Awaiting Sec. Approval' },
                { key: 'Inactive', label: 'Delisted / Inactive' }
              ] as const).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setDuesStandingFilter(tab.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-extrabold border transition-all cursor-pointer ${duesStandingFilter === tab.key
                    ? 'bg-[#1B4332] text-white border-[#1B4332]'
                    : 'bg-[#FAF8F5] text-[#1B4332] border-[#D5CFC1] hover:bg-[#EAF4EC]'
                    }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto overflow-y-auto max-h-[615px] rounded-xl border border-[#D5CFC1]/80">
            <table className="w-full min-w-[720px] text-left text-sm border-collapse">
              <thead className="sticky top-0 z-10">
                <tr className="bg-[#F0EAE1] text-[#4A5F57] text-[11px] uppercase tracking-wider shadow-[inset_0_-1px_0_#D5CFC1]">
                  <th className="px-3 py-2 bg-[#F0EAE1]">Member</th>
                  <th className="px-3 py-2 bg-[#F0EAE1]">Standing</th>
                  <th className="px-3 py-2 bg-[#F0EAE1]">Receipt</th>
                  <th className="px-3 py-2 text-right bg-[#F0EAE1]">Paid / Collectible</th>
                  <th className="px-3 py-2 text-right bg-[#F0EAE1]">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D5CFC1]">
                {filteredDuesRows.length === 0 ? (
                  <tr><td colSpan={5} className="px-3 py-6 text-center text-[#4A5F57]">No members match the selected filter.</td></tr>
                ) : filteredDuesRows.map(row => (
                  <tr key={row.member.id} className={row.payment ? 'bg-emerald-50/40' : ''}>
                    <td className="px-3 py-2.5">
                      <span className="font-bold text-[#1B4332]">{row.member.name}</span>
                      <span className="block text-[10px] font-mono text-[#3A4A42]">
                        {hasAssignedMemberId(row.member.memberIdNumber)
                          ? row.member.memberIdNumber
                          : `ID: ${PENDING_MEMBER_ID_LABEL}`} · {row.member.farmLocation}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      {row.pendingSecretary ? (
                        <span className="inline-flex items-center gap-1 bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-black px-2 py-0.5 rounded-full">
                          <AlertTriangle className="w-3 h-3" /> Pending Secretary Approval
                        </span>
                      ) : row.standing === 'Paid' ? (
                        <span className="inline-flex items-center gap-1 bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10px] font-black px-2 py-0.5 rounded-full">
                          <CheckCircle className="w-3 h-3" /> In DOLE Roster / Fee Paid
                        </span>
                      ) : row.standing === 'Inactive' ? (
                        <span className="inline-flex items-center gap-1 bg-slate-200 text-slate-800 border border-slate-400 text-[10px] font-black px-2 py-0.5 rounded-full" title={row.member.inactiveReason}>
                          <XCircle className="w-3 h-3" /> {row.member.inactiveReason || 'Inactive'}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 bg-rose-50 text-rose-900 border border-rose-300 text-[10px] font-black px-2 py-0.5 rounded-full">
                          <AlertTriangle className="w-3 h-3" /> Unpaid • Not in DOLE Roster
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-[11px] text-[#3A4A42]">
                      {row.payment ? (
                        <>
                          <span className="font-mono">{getMembershipReceiptLabel(row.payment)}</span>
                          <span className="block">{row.payment.datePaid} · {row.payment.method} · {row.payment.status}</span>
                        </>
                      ) : <span className="text-[#8A9A92]">—</span>}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-[#1B4332]">
                      {row.payment ? (
                        <span className="text-emerald-800">Paid PHP {row.payment.amount.toLocaleString()}</span>
                      ) : row.standing === 'Unpaid' ? (
                        <span className="text-rose-700">Collectible PHP {duesAmount.toLocaleString()}</span>
                      ) : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      {row.payment ? (
                        row.payment.status === 'Voided' ? (
                          <span className="text-[11px] text-[#8A9A92]">Voided</span>
                        ) : null
                      ) : row.standing === 'Inactive' ? (
                        // Removed by an officer (resigned, expelled): paying dues is
                        // not what brings them back, so no payment shortcut here.
                        <span className="text-[11px] text-[#8A9A92]" title={row.member.inactiveReason}>Delisted</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => { setDuesMemberId(row.member.id); setDuesMemberSearch(''); setShowDuesModal(true); }}
                          className="text-[11px] font-bold text-emerald-800 hover:text-emerald-950 underline cursor-pointer"
                        >
                          Approve &amp; Record Fee
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {filteredDuesRows.length > 10 && (
            <p className="text-[11px] font-semibold text-[#4A5F57] text-right">
              Showing up to 10 visible members at a time ({filteredDuesRows.length} total) — scroll inside the list to view the rest.
            </p>
          )}

          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pt-3 border-t border-[#D5CFC1]">
            <p className="text-sm text-[#33473D]">
              The association does not close; however, every <strong>January 31</strong> the Official Roster of Members is submitted to <strong>DOLE</strong>. Members who do not pay their dues before January 31 are not included in the official DOLE roster.
            </p>
            <button
              type="button"
              disabled={duesYearClosed}
              onClick={() => {
                if (window.confirm(`Finalize the January 31, ${duesYear} Official Roster of Members for DOLE submission? Members who have not paid their dues before January 31 will not be included in the official DOLE roster.`)) {
                  const remarks = window.prompt('Remarks for the January 31 DOLE Official Roster report (optional):') || undefined;
                  onCloseMembershipYear(duesYear, remarks);
                }
              }}
              className={`flex min-h-11 items-center gap-1.5 px-4 py-2 text-sm font-bold rounded-xl transition-all shrink-0 ${duesYearClosed ? 'bg-slate-300 text-slate-600 cursor-not-allowed' : 'bg-[#14532D] hover:bg-[#123F25] text-white cursor-pointer'}`}
            >
              <Calendar className="w-4 h-4" />
              <span>{duesYearClosed ? `Jan 31, ${duesYear} DOLE Roster Finalized` : `Finalize Jan 31 DOLE Roster (${duesYear})`}</span>
            </button>
          </div>

          {duesYearClosed && (
            <p className="text-sm font-bold text-emerald-900 bg-emerald-50 border border-emerald-300 rounded-xl p-3">
              The January 31, {duesYear} Official Roster of Members for DOLE submission is finalized
              {closedYearSnapshot ? ` — ${closedYearSnapshot.paidMembers} included in the official DOLE roster, ${closedYearSnapshot.unpaidMembers} excluded (unpaid before Jan 31), PHP ${closedYearSnapshot.totalCollected.toLocaleString()} collected.` : '.'}
            </p>
          )}
        </div>
      )}

      {/* RECORD DUES PAYMENT MODAL */}
      {showDuesModal && onRecordMembershipPayment && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const resolvedDuesMethod = duesMethod === 'Other' ? duesCustomMethod.trim() : duesMethod;
              if (!resolvedDuesMethod) return;
              const ok = onRecordMembershipPayment({
                memberId: duesMemberId,
                year: duesYear,
                amount: parseFloat(duesPaymentAmount) || 0,
                datePaid: duesDatePaid,
                method: resolvedDuesMethod,
                referenceNo: duesReference,
                notes: duesNotes
              }, { verifyImmediately: true });
              if (ok) {
                setDuesCustomMethod('');
                setShowDuesModal(false);
              }
            }}
            className="bg-white w-full max-w-lg rounded-2xl shadow-2xl p-5 space-y-3"
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#D5CFC1] pb-3">
              <div>
                <h3 className="text-lg font-black text-[#1B4332]">Record Annual Membership &amp; Sinking Fund</h3>
                <p className="text-sm text-[#4A5F57]">
                  Membership year {duesYear} · Collected in January · PHP {duesAmount.toLocaleString()} per member (PHP {ANNUAL_MEMBERSHIP_FEE} Membership + PHP {ANNUAL_SINKING_FUND} Sinking Fund @ PHP {MONTHLY_SINKING_FUND}/mo)
                </p>
              </div>
              <button type="button" onClick={() => setShowDuesModal(false)} className="text-2xl leading-none text-[#33473D] hover:text-[#1B4332] cursor-pointer" aria-label="Close">&times;</button>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-[#18372D] uppercase">Member (Search &amp; Select)</label>
              <div className="relative">
                <Search className="w-4 h-4 text-[#4A5F57] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Type name, AFA ID, or Sitio to filter dropdown..."
                  value={duesMemberSearch}
                  onChange={(e) => setDuesMemberSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-xs bg-[#FAF8F5] border border-[#8FA99A] rounded-xl text-[#1B4332] font-semibold focus:outline-none focus:border-emerald-700"
                />
              </div>
              <select
                required
                value={duesMemberId}
                onChange={(e) => setDuesMemberId(e.target.value)}
                className="w-full min-h-12 px-3 py-2 bg-white border border-[#8FA99A] rounded-xl text-[#1B4332] font-semibold"
              >
                <option value="">Select a registered member ({searchableDuesMembers.length} shown)</option>
                {searchableDuesMembers.map(member => (
                  <option key={member.id} value={member.id}>
                    {member.name} — {hasAssignedMemberId(member.memberIdNumber) ? member.memberIdNumber : 'ID Pending'} ({member.farmLocation}){hasPaymentForYear(membershipPayments, member.id, duesYear) ? ' [Already Paid]' : ' [Unpaid • Assigns Member ID]'}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-bold text-[#18372D] uppercase mb-1">Amount Received (PHP)</label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  value={duesPaymentAmount}
                  onChange={(e) => setDuesPaymentAmount(e.target.value)}
                  className="w-full min-h-12 px-3 py-2 bg-white border border-[#8FA99A] rounded-xl font-mono text-[#1B4332]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#18372D] uppercase mb-1">Date Paid</label>
                <input
                  type="date"
                  required
                  value={duesDatePaid}
                  onChange={(e) => setDuesDatePaid(e.target.value)}
                  className="w-full min-h-12 px-3 py-2 bg-white border border-[#8FA99A] rounded-xl text-[#1B4332]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-bold text-[#18372D] uppercase mb-1">Method</label>
                <select
                  value={duesMethod}
                  onChange={(e) => {
                    const nextMethod = e.target.value as MembershipPaymentMethod;
                    setDuesMethod(nextMethod);
                    if (nextMethod !== 'Other') setDuesCustomMethod('');
                  }}
                  className="w-full min-h-12 px-3 py-2 bg-white border border-[#8FA99A] rounded-xl text-[#1B4332]"
                >
                  {(['Cash', 'GCash', 'Bank Transfer', 'In-Kind', 'Other'] as MembershipPaymentMethod[]).map(m => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#18372D] uppercase mb-1">OR / Reference No.</label>
                <input
                  type="text"
                  value={duesReference}
                  onChange={(e) => setDuesReference(e.target.value)}
                  className="w-full min-h-12 px-3 py-2 bg-white border border-[#8FA99A] rounded-xl text-[#1B4332]"
                />
              </div>
            </div>

            {duesMethod === 'Other' && (
              <div>
                <label className="block text-xs font-bold text-[#18372D] uppercase mb-1">Specify Payment Method</label>
                <input
                  type="text"
                  required
                  maxLength={50}
                  value={duesCustomMethod}
                  onChange={(e) => setDuesCustomMethod(e.target.value)}
                  placeholder="e.g., Maya, Palawan Express, Check, Money Order..."
                  className="w-full min-h-12 px-3 py-2 bg-white border border-[#8FA99A] rounded-xl text-[#1B4332]"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-[#18372D] uppercase mb-1">Notes (optional)</label>
              <textarea
                rows={2}
                value={duesNotes}
                onChange={(e) => setDuesNotes(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-[#8FA99A] rounded-xl text-[#1B4332]"
              />
            </div>

            <div className="flex gap-3 pt-1">
              <button type="button" onClick={() => setShowDuesModal(false)} className="flex-1 min-h-12 py-2.5 text-sm font-bold bg-white border-2 border-[#B8CDBE] rounded-xl text-[#1B4332] cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="flex-1 min-h-12 py-2.5 text-sm font-bold bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl cursor-pointer">
                Save Dues Payment
              </button>
            </div>
          </form>
        </div>
      )}

      {/* OFFICER SUMMARY DESCRIPTION AND TOOLS */}
      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 bg-[#F7F4EF] p-4 sm:p-5 rounded-2xl border border-[#B8CDBE]">
        <div>
          <h3 className="text-lg sm:text-xl font-bold text-[#1B4332] flex items-center gap-2">
            <Coins className="w-6 h-6 text-emerald-800" />
            <span>Treasurer Financial Ledger</span>
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:flex items-stretch gap-3 w-full xl:w-auto">
          {/* SEGREGATED EXPORTABLE — the association's official FINANCIAL STATEMENT format,
              kept separate from the Treasurer's other exports (OfficerReportModal etc.). */}
          <button
            id="treasurer-financial-statement-btn"
            type="button"
            onClick={() => setShowFinancialStatement(true)}
            className="flex min-h-14 items-center justify-center gap-2 px-4 py-3 text-base font-bold bg-[#14532D] hover:bg-[#123F25] text-white border border-[#14532D] rounded-xl shadow-sm transition-all w-full xl:w-auto cursor-pointer focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#2D6A4F]"
          >
            <FileText className="w-5 h-5 shrink-0" />
            <span>Financial Statement (Official Format)</span>
          </button>

          {onOpenReportModal && (
            <button
              id="treasurer-report-btn"
              type="button"
              onClick={onOpenReportModal}
              className="flex min-h-14 items-center justify-center gap-2 px-4 py-3 text-base font-bold bg-white hover:bg-emerald-50 text-[#14532D] border border-[#2D6A4F] rounded-xl shadow-sm transition-all w-full xl:w-auto cursor-pointer focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#2D6A4F]"
            >
              <FileText className="w-5 h-5 shrink-0" />
              <span>Export Financial Report</span>
            </button>
          )}

          <button
            id="record-tx-btn"
            onClick={() => setShowAddModal(true)}
            className="flex min-h-14 items-center justify-center gap-2 px-4 py-3 text-base font-bold bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl shadow-sm transition-all w-full xl:w-auto focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#2D6A4F]"
          >
            <Plus className="w-5 h-5" />
            <span>Log Transaction</span>
          </button>
        </div>
      </div>

      {/* FILTER & LEDGER LIST */}
      <div className="space-y-4">
        {/* 20-DAY RECEIPT LIQUIDATION COUNTDOWN MONITOR BANNER */}
        {pendingReceiptExpenses.length > 0 && (
          <div
            className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${overdueReceiptExpenses.length > 0
              ? 'bg-rose-50 border-rose-300 text-rose-950'
              : 'bg-amber-50 border-amber-300 text-amber-950'
              }`}
          >
            <div className="flex items-start gap-3">
              <div
                className={`p-2.5 rounded-xl shrink-0 ${overdueReceiptExpenses.length > 0
                  ? 'bg-rose-600 text-white'
                  : 'bg-amber-600 text-white'
                  }`}
              >
                <Clock className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-black uppercase tracking-wide">
                  {overdueReceiptExpenses.length > 0
                    ? `⚠️ ${overdueReceiptExpenses.length} Expense Transaction(s) Overdue for 20-Day Receipt Liquidation`
                    : `20-Day Receipt Liquidation Countdown Active (${pendingReceiptExpenses.length} Pending Receipt${pendingReceiptExpenses.length === 1 ? '' : 's'})`}
                </h4>
                <p className="text-xs mt-0.5 leading-relaxed">
                  Every logged expense starts a <strong>20-day countdown</strong> to attach a digital photo of the Official Receipt (OR) or invoice using your phone camera. The Auditor can only mark a transaction <strong>Audited</strong> once the receipt photo and actual spent amount are attached.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                const firstTarget = overdueReceiptExpenses[0] || pendingReceiptExpenses[0];
                if (firstTarget) openLiquidateModal(firstTarget);
              }}
              className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1B4332] hover:bg-[#123326] text-white text-xs font-extrabold cursor-pointer shadow-xs"
            >
              <Camera className="w-4 h-4" />
              <span>Attach Receipt Now</span>
            </button>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#EAF6EE] p-4 rounded-xl border border-[#B8CDBE]">
          <div className="flex items-center gap-2 text-base font-bold text-[#1B4332] uppercase shrink-0">
            <Filter className="w-5 h-5" />
            <span>Filters:</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value as any)}
              aria-label="Filter transactions by type"
              className="min-h-12 px-4 py-2 text-base bg-white border border-[#8FA99A] rounded-lg text-[#1B4332] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2D6A4F]"
            >
              <option value="all">All Types</option>
              <option value="income">Income Only</option>
              <option value="expense">Expenses Only</option>
            </select>

            <select
              value={filterAudit}
              onChange={(e) => setFilterAudit(e.target.value as any)}
              aria-label="Filter transactions by audit status"
              className="min-h-12 px-4 py-2 text-base bg-white border border-[#8FA99A] rounded-lg text-[#1B4332] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2D6A4F]"
            >
              <option value="all">All Audit Statuses</option>
              <option value="Unaudited">Unaudited</option>
              <option value="Audited">Audited</option>
              <option value="Flagged">Flagged / Action Required</option>
            </select>
          </div>
        </div>

        <div className={`space-y-3 ${filteredTx.length > 10 ? 'max-h-[1150px] overflow-y-auto pr-1.5' : ''}`}>
          {filteredTx.length > 0 ? (
            filteredTx.map((tx) => (
              <div
                key={tx.id}
                className={`bg-white border rounded-2xl p-4.5 transition-all shadow-sm flex flex-col md:flex-row justify-between gap-4 ${tx.auditedStatus === 'Flagged'
                  ? 'border-rose-300 bg-rose-50/40'
                  : tx.auditedStatus === 'Audited'
                    ? 'border-emerald-300'
                    : 'border-[#D5CFC1]'
                  }`}
              >
                {/* LHS: Info */}
                <div className="flex items-start gap-3.5">
                  <div className={`p-2.5 rounded-xl shrink-0 border ${tx.type === 'income'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    : 'bg-rose-50 border-rose-200 text-rose-700'
                    }`}>
                    {tx.type === 'income' ? <ArrowUpRight className="w-5 h-5" /> : <ArrowDownRight className="w-5 h-5" />}
                  </div>

                  <div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-xs font-semibold text-[#1B4332] bg-[#F7F4EF] px-2 py-0.5 rounded-lg border border-[#D5CFC1]">
                        {tx.category}
                      </span>
                      <span className="text-xs text-[#4A5F57] font-mono">{tx.date}</span>
                      <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-lg border border-emerald-200 flex items-center gap-1">
                        <Wallet className="w-2.5 h-2.5" />
                        <span>
                          {tx.type === 'income' ? 'Deposited To: ' : 'Budget Source: '}
                          {tx.fundSource || 'General Operational Fund'}
                        </span>
                      </span>
                      {(() => {
                        const ch = normalizeFundChannel(tx.fundChannel);
                        const chStyle = ch === 'fcct'
                          ? 'bg-sky-50 text-sky-900 border-sky-200'
                          : ch === 'collectibles'
                            ? 'bg-amber-50 text-amber-900 border-amber-200'
                            : 'bg-slate-50 text-slate-700 border-slate-200';
                        return (
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-lg border inline-flex items-center gap-1 ${chStyle}`}>
                            {ch === 'fcct' && <Landmark className="w-2.5 h-2.5 shrink-0" />}
                            <span>{FUND_CHANNEL_SHORT_LABELS[ch]}</span>
                          </span>
                        );
                      })()}
                    </div>
                    <p className="text-sm font-semibold text-[#1B4332] mt-1.5">{tx.description}</p>
                    {tx.purpose && (
                      <p className="text-[11px] text-amber-900 mt-1.5">
                        <span className="font-bold text-amber-800">Purpose:</span> {tx.purpose}
                      </p>
                    )}
                    {tx.activityId && (
                      <p className="text-[11px] text-sky-900 font-semibold mt-1">
                        Activity: {activities.find(activity => activity.id === tx.activityId)?.title || 'Activity no longer listed'}
                      </p>
                    )}
                    {(() => {
                      if (tx.type !== 'expense') {
                        return tx.presidentApprovalStatus === 'Approved' ? (
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-extrabold bg-emerald-100 text-emerald-950 border border-emerald-300">
                              <ShieldCheck className="w-3 h-3" /> President Approved (Visible to Members)
                            </span>
                          </div>
                        ) : null;
                      }
                      const countdown = getLiquidationCountdown(tx);
                      const receiptUrls = getTransactionReceiptUrls(tx);
                      const variance =
                        tx.liquidatedAmount !== undefined
                          ? computeBudgetVariance(tx.approvedAmount ?? tx.amount, tx.liquidatedAmount)
                          : null;
                      return (
                        <div className="mt-2 space-y-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-extrabold border ${countdown.badgeTone === 'emerald'
                                ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                                : countdown.badgeTone === 'sky'
                                  ? 'bg-sky-50 text-sky-900 border-sky-300'
                                  : countdown.badgeTone === 'rose'
                                    ? 'bg-rose-100 text-rose-900 border-rose-300'
                                    : countdown.badgeTone === 'amber'
                                      ? 'bg-amber-100 text-amber-950 border-amber-300'
                                      : 'bg-[#F7F4EF] text-[#33473D] border-[#D5CFC1]'
                                }`}
                            >
                              <Clock className="w-3 h-3 shrink-0" />
                              <span>{countdown.label}</span>
                            </span>
                            {tx.receiptNumber && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-mono font-extrabold bg-[#FAF8F5] text-[#1B4332] border border-[#D5CFC1]">
                                OR / Ref: {tx.receiptNumber}
                              </span>
                            )}
                            {tx.presidentApprovalStatus === 'Approved' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-extrabold bg-emerald-100 text-emerald-950 border border-emerald-300">
                                <ShieldCheck className="w-3 h-3" /> President Approved (Visible to Members)
                              </span>
                            )}
                          </div>

                          {variance && variance.hasVariance && (
                            <p className="text-[11px] font-mono font-bold text-[#1B4332] bg-[#FAF8F5] border border-[#D5CFC1] rounded-lg px-2.5 py-1 inline-block">
                              Approved Budget: PHP {variance.approvedAmount.toLocaleString()} • Actual Receipt: PHP {variance.liquidatedAmount.toLocaleString()} •{' '}
                              <span className={variance.isUnderBudget ? 'text-emerald-800' : 'text-rose-700'}>
                                {variance.isUnderBudget
                                  ? `Unspent Change Returned: +PHP ${variance.varianceAmount.toLocaleString()}`
                                  : `Over Budget: -PHP ${Math.abs(variance.varianceAmount).toLocaleString()}`}
                              </span>
                            </p>
                          )}

                          {receiptUrls.length > 0 && (
                            <div className="flex flex-wrap items-center gap-2 pt-0.5">
                              {receiptUrls.map((url, idx) => (
                                <button
                                  key={`${tx.id}-rec-${idx}`}
                                  type="button"
                                  onClick={() => setPreviewReceiptUrl(url)}
                                  className="group relative w-12 h-12 rounded-lg overflow-hidden border border-[#1B4332]/30 bg-white shadow-2xs cursor-pointer"
                                  title={`View Receipt Photo #${idx + 1}`}
                                >
                                  <img src={url} alt={`Receipt ${idx + 1}`} className="w-full h-full object-cover" />
                                  <span className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity">
                                    <Eye className="w-3.5 h-3.5" />
                                  </span>
                                </button>
                              ))}
                              {tx.receiptHash && (
                                <span
                                  className="text-[10px] font-mono text-[#4A5F57]"
                                  title={`Tamper-Evident Receipt SHA-256: ${tx.receiptHash}`}
                                >
                                  SHA-256: {tx.receiptHash.slice(0, 12)}…
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                    <p className="text-[10px] text-[#4A5F57] mt-1">Logged by: {tx.recordedBy}</p>

                    {/* Audit Details Sub-Block */}
                    {tx.auditedStatus !== 'Unaudited' && (
                      <div className={`mt-3 p-2.5 rounded-xl text-xs border ${tx.auditedStatus === 'Flagged'
                        ? 'bg-rose-50 border-rose-200 text-rose-900'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        }`}>
                        <div className="flex items-center gap-1.5 font-bold mb-0.5">
                          {tx.auditedStatus === 'Flagged' ? (
                            <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                          ) : (
                            <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          )}
                          <span>
                            {tx.auditedStatus === 'Flagged' ? 'Audit Note / Flagged' : 'Audited and Approved'}
                          </span>
                        </div>
                        <p className="leading-relaxed text-slate-700 italic">"{tx.auditNotes}"</p>
                        <p className="text-[9px] text-slate-500 mt-1 font-mono">
                          By: {tx.auditedBy} on {tx.auditedDate}
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {/* RHS: Value and Action */}
                <div className="flex md:flex-col justify-between items-end gap-3 shrink-0 border-t md:border-t-0 border-[#D5CFC1] pt-3 md:pt-0">
                  <div className={`text-lg font-bold font-mono ${tx.type === 'income' ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {tx.type === 'income' ? '+' : '-'} PHP {tx.amount.toLocaleString()}
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {onSubmitReceipt && tx.type === 'expense' && tx.auditedStatus !== 'Audited' && (
                      <button
                        type="button"
                        onClick={() => openLiquidateModal(tx)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-extrabold border cursor-pointer transition-colors ${hasAttachedReceipts(tx)
                          ? 'bg-sky-50 text-sky-900 border-sky-300 hover:bg-sky-100'
                          : 'bg-amber-100 text-amber-950 border-amber-400 hover:bg-amber-200'
                          }`}
                        title="Snap or upload Official Receipt photo and liquidate actual amount"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>{hasAttachedReceipts(tx) ? 'Update Receipt / OR' : 'Attach Receipt (Camera)'}</span>
                      </button>
                    )}
                    {/* Display Audit Status Badge to Treasurer */}
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider ${tx.auditedStatus === 'Audited'
                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                      : tx.auditedStatus === 'Flagged'
                        ? 'bg-rose-100 text-rose-800 border border-rose-200 animate-pulse'
                        : 'bg-[#F7F4EF] text-[#4A5F57] border border-[#D5CFC1]'
                      }`}>
                      {tx.auditedStatus}
                    </span>
                    {onToggleArchiveTransaction && currentRole !== 'Treasurer' && currentRole !== 'Assistant_Treasurer' && (
                      <button
                        id={`archive-tx-${tx.id}`}
                        type="button"
                        onClick={() => setTxToArchive(tx)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-bold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-lg transition-colors cursor-pointer"
                        title="Archive transaction record"
                      >
                        <Archive className="w-3 h-3" />
                        <span>Archive</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))
          ) : (
            <div className="bg-white border border-[#D5CFC1] rounded-2xl p-8 text-center text-[#4A5F57]">
              No transactions match selected filter.
            </div>
          )}
        </div>
        {filteredTx.length > 10 && (
          <p className="text-[11px] font-semibold text-[#4A5F57] text-right mt-2">
            Showing up to 10 visible ledger records at a time ({filteredTx.length} total) — scroll inside the ledger to view the rest.
          </p>
        )}
      </div>

      {/* TREASURER ADD TRANSACTION MODAL */}
      {showAddModal && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-[#F7F4EF] border border-[#D5CFC1] w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className={`px-4 py-2 border-b flex justify-between items-center shrink-0 ${txType === 'income'
              ? 'bg-emerald-50 border-emerald-200'
              : 'bg-rose-50 border-rose-200'
              }`}>
              <div className="flex items-center gap-2.5 flex-1 min-w-0">
                <div className={`p-1.5 rounded-xl border shrink-0 ${txType === 'income'
                  ? 'bg-emerald-100 border-emerald-200 text-emerald-700'
                  : 'bg-rose-100 border-rose-200 text-rose-700'
                  }`}>
                  {txType === 'income' ? <ArrowUpRight className="w-5 h-5" /> : <ArrowDownRight className="w-5 h-5" />}
                </div>
                <div className="min-w-0">
                  <h3 style={{ color: '#1B4332' }} className="font-bold text-base leading-snug break-words">
                    {txType === 'income' ? 'Record Income' : 'Record Expense'}
                  </h3>
                </div>
              </div>
              <button
                onClick={() => {
                  setShowAddModal(false);
                }}
                className="text-[#33473D] hover:text-[#1B4332] text-2xl font-bold p-1 shrink-0 cursor-pointer"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleAddSubmit} className="p-3.5 space-y-2.5 overflow-y-auto">
              {/* Type Switcher */}
              <div>
                <label className="block text-xs font-bold text-[#18372D] uppercase mb-1 flex items-center justify-between">
                  <span>Transaction Type</span>
                  <span className={`text-[10px] font-black ${txType === 'income' ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {txType === 'income' ? '● (INFLOW / DEPOSIT)' : '● (OUTFLOW / DISBURSEMENT)'}
                  </span>
                </label>
                <div className="grid grid-cols-2 gap-2 bg-white p-1.5 rounded-xl border border-[#D5CFC1]">
                  <button
                    type="button"
                    onClick={() => handleTypeChange('income')}
                    className={`py-2 px-3 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${txType === 'income'
                      ? 'bg-emerald-600 text-white shadow-md'
                      : 'text-[#4A5F57] hover:text-[#1B4332]'
                      }`}
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    <span>Income</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTypeChange('expense')}
                    className={`py-2 px-3 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${txType === 'expense'
                      ? 'bg-rose-700 text-white shadow-md'
                      : 'text-[#4A5F57] hover:text-[#1B4332]'
                      }`}
                  >
                    <ArrowDownRight className="w-3.5 h-3.5" />
                    <span>Expenditure</span>
                  </button>
                </div>
              </div>

              {/* Amount and Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-bold text-[#18372D] uppercase mb-1">
                    {txType === 'income' ? 'Amount Received (PHP)' : 'Amount Spent (PHP)'}
                  </label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-2.5 text-[#4A5F57] font-mono text-sm">₱</span>
                    <input
                      type="number"
                      step="any"
                      min="1"
                      required
                      value={txAmount}
                      onChange={(e) => setTxAmount(e.target.value)}
                      className="w-full pl-8 pr-3.5 py-2 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] font-mono focus:outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#18372D] uppercase mb-1">
                    {txType === 'income' ? 'Date Received' : 'Date Paid'}
                  </label>
                  <input
                    type="date"
                    required
                    value={txDate}
                    onChange={(e) => setTxDate(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] focus:outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              {/* Category */}
              <div className="space-y-2">
                <div>
                  <label className="block text-xs font-bold text-[#18372D] uppercase mb-1">
                    {txType === 'income' ? 'Income Category' : 'Expense Category'}
                  </label>
                  <div className="flex items-center gap-2">
                    <select
                      value={txCategory}
                      onChange={(e) => {
                        const nextCat = e.target.value;
                        setTxCategory(nextCat);
                        if (nextCat !== 'Other Income' && nextCat !== 'Other Expense' && nextCat !== 'Other') {
                          setTxCustomCategory('');
                        }
                        if (txType === 'expense') {
                          if (nextCat === 'Rental Asset Purchase') {
                            setIsAssetPurchase(true);
                            setAssetType('rental');
                            setAssetCategory('Rental Assets');
                          } else if (nextCat === 'Equipment Purchase' || nextCat === 'Office Supplies') {
                            setIsAssetPurchase(true);
                            setAssetType('usable');
                            setAssetCategory(nextCat === 'Office Supplies' ? 'Office Supplies' : 'IGP Equipment');
                          }
                        }
                      }}
                      className="w-full px-3.5 py-2 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] focus:outline-none focus:border-emerald-600"
                    >
                      {availableCategories.map(cat => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                    </select>
                    <button type="button" onClick={() => setShowCategoryModal(true)} className="shrink-0 inline-flex items-center gap-1 rounded-xl border border-[#2D6A4F] bg-[#EAF6EE] px-3 py-2 text-sm font-bold text-[#1B4332] hover:bg-[#D6EFD9] cursor-pointer" aria-label="Add a custom transaction category" title="Add a custom category">
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      <span className="hidden sm:inline">Add category</span>
                    </button>
                  </div>
                </div>

                {isOtherTxCategory && (
                  <div>
                    <label htmlFor="tx-custom-category" className="block text-xs font-bold text-[#18372D] uppercase mb-1">
                      {txType === 'income' ? 'Specify What This Income Is For' : 'Specify What This Expense Is For'}
                    </label>
                    <input
                      id="tx-custom-category"
                      type="text"
                      required
                      maxLength={100}
                      value={txCustomCategory}
                      onChange={(e) => setTxCustomCategory(e.target.value)}
                      placeholder={txType === 'income' ? 'e.g., Bank Interest, Raffle Proceeds, Equipment Rental...' : 'e.g., Tarpaulin Printing, Barangay Permit, Transport Fare...'}
                      className="w-full px-3.5 py-2 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] focus:outline-none focus:border-emerald-600"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="transaction-activity" className="block text-xs font-bold text-[#18372D] uppercase mb-1">
                    Event / Activity (optional)
                  </label>
                  <select
                    id="transaction-activity"
                    value={txActivityId}
                    onChange={(e) => {
                      setTxActivityId(e.target.value);
                      if (e.target.value) setTxMeetingId('');
                      setTxActivityError('');
                    }}
                    className="w-full px-3.5 py-2 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] focus:outline-none focus:border-emerald-600"
                  >
                    <option value="">Not linked to an event</option>
                    {activities.filter(activity => txType !== 'expense' || isActivityOpenForExpenses(activity)).map(activity => (
                      <option key={activity.id} value={activity.id}>
                        {activity.title} — {activity.status} ({activity.scheduledDate})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="transaction-meeting" className="block text-xs font-bold text-[#18372D] uppercase mb-1">
                    Upcoming Meeting (optional)
                  </label>
                  <select
                    id="transaction-meeting"
                    value={txMeetingId}
                    onChange={(e) => {
                      setTxMeetingId(e.target.value);
                      if (e.target.value) setTxActivityId('');
                      setTxActivityError('');
                    }}
                    className="w-full px-3.5 py-2 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] focus:outline-none focus:border-emerald-600"
                  >
                    <option value="">Not linked to a meeting</option>
                    {meetings
                      .filter(m => txType !== 'expense' || !m.date || m.date >= new Date().toISOString().split('T')[0])
                      .map(meeting => (
                        <option key={meeting.id} value={meeting.id}>
                          {meeting.title} ({meeting.date})
                        </option>
                      ))}
                  </select>
                </div>
              </div>
              <p className="-mt-1 text-[11px] text-[#33473d]">
                {txType === 'expense'
                  ? 'Link an acquisition or expense to an open event/activity or upcoming meeting for full audit & custodial tracking.'
                  : 'Link this entry to an event or meeting to include it in activity-level financial reporting.'}
              </p>
              {txActivityError && <p role="alert" className="-mt-1 text-xs font-semibold text-rose-700">{txActivityError}</p>}

              {/* ASSET / INVENTORY PURCHASE LINK (Treasurer purchase -> Auditor custodial inspection) */}
              {txType === 'expense' && (
                <div className="space-y-2.5 rounded-xl border border-[#B8CDBE] bg-[#F2F8F4] p-3">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isAssetPurchase}
                      onChange={(e) => {
                        setIsAssetPurchase(e.target.checked);
                        setAssetError('');
                      }}
                      className="mt-0.5 h-4 w-4 accent-[#1B4332]"
                    />
                    <div>
                      <span className="block text-xs font-black uppercase text-[#1B4332]">
                        Record as Association Asset / Inventory Purchase
                      </span>
                      <span className="block text-[11px] text-[#33473d]">
                        Automatically adds this purchase to the Auditor&apos;s custodial inventory registry (no manual item creation needed).
                      </span>
                    </div>
                  </label>

                  {isAssetPurchase && (
                    <div className="space-y-2.5 pt-1 border-t border-[#D5CFC1]">
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => { setAssetPurchaseMode('new'); setAssetError(''); }}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold cursor-pointer ${assetPurchaseMode === 'new'
                            ? 'border-[#1B4332] bg-[#1B4332] text-white'
                            : 'border-[#B8CDBE] bg-white text-[#1B4332]'
                            }`}
                        >
                          New Asset Item
                        </button>
                        <button
                          type="button"
                          disabled={inventory.length === 0}
                          onClick={() => {
                            setAssetPurchaseMode('existing');
                            if (!assetExistingId && inventory[0]) setAssetExistingId(inventory[0].id);
                            setAssetError('');
                          }}
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${assetPurchaseMode === 'existing'
                            ? 'border-[#1B4332] bg-[#1B4332] text-white'
                            : 'border-[#B8CDBE] bg-white text-[#1B4332]'
                            }`}
                        >
                          Add to Existing ({inventory.length})
                        </button>
                      </div>

                      {assetPurchaseMode === 'existing' ? (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-bold uppercase text-[#18372D] mb-1">Existing Inventory Item</label>
                            <select
                              value={assetExistingId}
                              onChange={(e) => setAssetExistingId(e.target.value)}
                              className="w-full rounded-xl border border-[#8FA99A] bg-white px-3 py-2 text-xs font-semibold text-[#1B4332]"
                            >
                              <option value="">Select item to restock</option>
                              {inventory.map(item => (
                                <option key={item.id} value={item.id}>
                                  [{getInventoryAssetType(item) === 'rental' ? 'Rental' : 'Usable'}] {item.name} (Current: {item.quantity} {item.unit})
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold uppercase text-[#18372D] mb-1">Qty Purchased</label>
                            <input
                              type="number"
                              min={1}
                              step={1}
                              required={isAssetPurchase}
                              value={assetQuantity}
                              onChange={(e) => setAssetQuantity(e.target.value)}
                              className="w-full rounded-xl border border-[#8FA99A] bg-white px-3 py-2 font-mono text-xs font-bold text-[#1B4332]"
                            />
                          </div>
                        </div>
                      ) : (
                        <>
                          <div>
                            <span className="block text-[11px] font-bold uppercase text-[#18372D] mb-1">Asset Classification</span>
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setAssetType('rental');
                                  setAssetCategory('Rental Assets');
                                }}
                                className={`rounded-lg border px-2.5 py-2 text-left text-xs font-bold cursor-pointer ${assetType === 'rental'
                                  ? 'border-emerald-700 bg-emerald-700 text-white'
                                  : 'border-[#B8CDBE] bg-white text-[#1B4332]'
                                  }`}
                              >
                                <span className="block">Rental Asset</span>
                                <span className={`block text-[10px] font-normal ${assetType === 'rental' ? 'text-emerald-100' : 'text-[#4A5F57]'}`}>
                                  Chairs, tables, tents, sacks
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setAssetType('usable');
                                  if (assetCategory === 'Rental Assets') setAssetCategory('Office Supplies');
                                }}
                                className={`rounded-lg border px-2.5 py-2 text-left text-xs font-bold cursor-pointer ${assetType === 'usable'
                                  ? 'border-blue-700 bg-blue-700 text-white'
                                  : 'border-[#B8CDBE] bg-white text-[#1B4332]'
                                  }`}
                              >
                                <span className="block">Usable Asset / Supply</span>
                                <span className={`block text-[10px] font-normal ${assetType === 'usable' ? 'text-blue-100' : 'text-[#4A5F57]'}`}>
                                  Laptops, bondpaper, tools
                                </span>
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[11px] font-bold uppercase text-[#18372D] mb-1">Item Name</label>
                              <input
                                type="text"
                                required={isAssetPurchase && assetPurchaseMode === 'new'}
                                value={assetName}
                                onChange={(e) => setAssetName(e.target.value)}
                                placeholder={assetType === 'rental' ? 'e.g., Monobloc Chairs' : 'e.g., A4 Bond Paper / Association Laptop'}
                                className="w-full rounded-xl border border-[#8FA99A] bg-white px-3 py-2 text-xs text-[#1B4332]"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-bold uppercase text-[#18372D] mb-1">Category</label>
                              <select
                                value={assetType === 'rental' ? 'Rental Assets' : assetCategory}
                                disabled={assetType === 'rental'}
                                onChange={(e) => setAssetCategory(e.target.value as InventoryItem['category'])}
                                className="w-full rounded-xl border border-[#8FA99A] bg-white px-3 py-2 text-xs text-[#1B4332] disabled:bg-slate-100"
                              >
                                {assetType === 'rental' ? (
                                  <option value="Rental Assets">Rental Assets</option>
                                ) : (
                                  <>
                                    <option value="Office Supplies">Office Supplies</option>
                                    <option value="IGP Equipment">IGP Equipment</option>
                                    <option value="Farm Tools">Farm Tools</option>
                                    <option value="Other">Other</option>
                                  </>
                                )}
                              </select>
                            </div>
                          </div>

                          {assetType === 'usable' && assetCategory === 'Other' && (
                            <div>
                              <label className="block text-[11px] font-bold uppercase text-[#18372D] mb-1">Specify Asset Category</label>
                              <input
                                type="text"
                                required
                                maxLength={100}
                                value={assetCustomCategory}
                                onChange={(e) => setAssetCustomCategory(e.target.value)}
                                placeholder="e.g., Audio Equipment, Kitchen Utensils, Furniture..."
                                className="w-full rounded-xl border border-[#8FA99A] bg-white px-3 py-2 text-xs text-[#1B4332]"
                              />
                            </div>
                          )}

                          <div className="grid grid-cols-3 gap-2">
                            <div>
                              <label className="block text-[11px] font-bold uppercase text-[#18372D] mb-1">Quantity</label>
                              <input
                                type="number"
                                min={1}
                                step={1}
                                required={isAssetPurchase}
                                value={assetQuantity}
                                onChange={(e) => setAssetQuantity(e.target.value)}
                                className="w-full rounded-xl border border-[#8FA99A] bg-white px-3 py-2 font-mono text-xs font-bold text-[#1B4332]"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-bold uppercase text-[#18372D] mb-1">Unit</label>
                              <input
                                type="text"
                                required={isAssetPurchase}
                                value={assetUnit}
                                onChange={(e) => setAssetUnit(e.target.value)}
                                placeholder="pieces, reams, units"
                                className="w-full rounded-xl border border-[#8FA99A] bg-white px-3 py-2 text-xs text-[#1B4332]"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-bold uppercase text-[#18372D] mb-1">Location</label>
                              <input
                                type="text"
                                value={assetLocation}
                                onChange={(e) => setAssetLocation(e.target.value)}
                                placeholder="AFA Hall"
                                className="w-full rounded-xl border border-[#8FA99A] bg-white px-3 py-2 text-xs text-[#1B4332]"
                              />
                            </div>
                          </div>
                        </>
                      )}

                      {assetError && <p role="alert" className="text-xs font-bold text-rose-700">{assetError}</p>}
                    </div>
                  )}
                </div>
              )}

              {/* Fund Account Selection (Deposit Destination for Income, Budget Source for Expense) */}
              <div className="space-y-1.5 bg-[#EAF4EC] p-2.5 rounded-xl border border-[#D5CFC1]">
                <label className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-bold text-[#1B4332] uppercase">
                  <span className="flex items-center gap-1.5 min-w-0">
                    <Wallet className={`w-3.5 h-3.5 shrink-0 ${txType === 'income' ? 'text-emerald-700' : 'text-rose-700'}`} />
                    <span className={`break-words ${txType === 'income' ? 'text-emerald-800' : 'text-rose-800'}`}>
                      {txType === 'income'
                        ? 'Deposit Destination (Where the income goes)'
                        : 'Budget Source (Where the fund is taken from)'}
                    </span>
                  </span>
                  <span className={`text-[10px] font-semibold px-2 py-0.5 rounded shrink-0 ${txType === 'income'
                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                    : 'bg-rose-100 text-rose-800 border border-rose-300'
                    }`}>
                    {txType === 'income' ? 'Deposit Destination' : 'Source Account'}
                  </span>
                </label>
                <p className="text-[11px] text-[#33473d] hidden">
                  {txType === 'income'
                    ? 'Select the fund or bank account where this income will be deposited.'
                    : 'Select the fund or budget source for this expense to maintain an audit trail.'}
                </p>

                <div className="flex flex-col gap-2 pt-1">
                  <select
                    required
                    value={txFundSource}
                    onChange={(e) => {
                      setTxFundSource(e.target.value);
                      setTxFundSourceError('');
                    }}
                    className="w-full min-h-12 px-3.5 py-2 text-base bg-white border border-[#8FA99A] rounded-xl text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2D6A4F]"
                  >
                    <option value="" disabled>
                      {funds.length ? 'Select a registered fund source' : 'No registered fund sources yet'}
                    </option>
                    {funds.map(fund => (
                      <option key={fund.id} value={getFundSourceValue(fund)}>
                        {txType === 'income' ? 'Deposit to: ' : 'Expense from: '}
                        {fund.code} - {fund.name} (Balance: PHP {fund.currentBalance.toLocaleString()})
                      </option>
                    ))}
                  </select>

                  {txFundSourceError && <p role="alert" className="text-sm font-bold text-rose-800">{txFundSourceError}</p>}
                  {!funds.length && (
                    <p className="text-sm text-[#33473D]">
                      Register a fund source before recording income or expenses.
                    </p>
                  )}

                  {/* Fund Channel Selection: Cash on Hand, Savings Deposit (FCCT), or Collectibles */}
                  <div className="pt-1">
                    <label htmlFor="tx-fund-channel" className="block text-[11px] font-bold text-[#1B4332] uppercase mb-1">
                      Custody Channel (FCCT Savings / Cash on Hand / Collectibles)
                    </label>
                    <select
                      id="tx-fund-channel"
                      value={txFundChannel}
                      onChange={(e) => setTxFundChannel(e.target.value as FundChannel)}
                      className="w-full min-h-11 px-3.5 py-2 text-sm bg-white border border-[#8FA99A] rounded-xl text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2D6A4F]"
                    >
                      <option value="cash">
                        {txType === 'income'
                          ? 'Cash on Hand — Physical cash received'
                          : 'Cash on Hand — Paid from cash on hand'}
                      </option>
                      <option value="fcct">
                        {txType === 'income'
                          ? 'Savings Deposit (FCCT) — Deposited directly to FCCT passbook'
                          : 'Savings Deposit (FCCT) — Withdrawn from FCCT account'}
                      </option>
                      <option value="collectibles">
                        {txType === 'income'
                          ? 'Collectibles — Receivable / unpaid balance to collect later'
                          : 'Collectibles — Adjustment / offset against collectibles'}
                      </option>
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={() => onAddFund && setShowAddFundModal(true)}
                    disabled={!onAddFund}
                    title="Register a new fund source"
                    className="w-full min-h-12 py-2.5 bg-[#1B4332] hover:bg-[#123326] disabled:bg-slate-400 disabled:cursor-not-allowed rounded-xl text-base font-bold text-white border border-[#2D6A4F] flex items-center justify-center gap-2 transition-all cursor-pointer focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-[#2D6A4F]"
                  >
                    <Plus className="w-5 h-5" />
                    <span>Register New Budget Source</span>
                  </button>
                </div>
              </div>

              {/* Purpose of Funds */}
              <div>
                <label className="block text-xs font-bold text-[#18372D] uppercase mb-1">
                  {txType === 'income'
                    ? 'Purpose of funds / official note'
                    : 'Purpose of funds / cash advance purpose'}
                </label>
                <textarea
                  rows={2}
                  required={txType === 'expense'}
                  value={txPurpose}
                  onChange={(e) => setTxPurpose(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] focus:outline-none focus:border-emerald-600 font-sans"
                />
                <p className="mt-1 text-[11px] text-[#33473d]">
                  {txType === 'expense'
                    ? 'Cash advances must be liquidated within 20 calendar days from release. Attach receipts and supporting documents before the deadline.'
                    : 'Describe the purpose of the funds received or deposited for clear audit trail and accountability.'}
                </p>
              </div>

              {/* Description */}
              <div>
                <label className="block text-xs font-bold text-[#18372D] uppercase mb-1">
                  {txType === 'income'
                    ? 'Official Receipt / Collection Note'
                    : 'Voucher / Expense Receipt Note'}
                </label>
                <textarea
                  rows={3}
                  required
                  value={txDesc}
                  onChange={(e) => setTxDesc(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] focus:outline-none focus:border-emerald-600 font-sans"
                />
              </div>

              {/* DIGITAL RECEIPT PHOTO CAPTURE (PHONE CAMERA / UPLOAD) & OR NUMBER — EXPENSES ONLY */}
              {txType === 'expense' && (
                <div className="rounded-xl border border-[#8FA99A] bg-white p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="block text-xs font-black uppercase text-[#1B4332] flex items-center gap-1.5">
                        <Camera className="w-4 h-4 text-emerald-700" />
                        <span>Official Receipt (OR) Photo &amp; Reference (20-Day Audit Countdown)</span>
                      </span>
                      <span className="block text-[11px] text-[#4A5F57]">
                        Attach the physical receipt photo now using your phone camera, or upload it within <strong>20 calendar days</strong> (Due by <strong>{computeLiquidationDeadline(txDate)}</strong>).
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-bold uppercase text-[#18372D] mb-1">
                        Official Receipt (OR) / Invoice No.
                      </label>
                      <input
                        type="text"
                        value={txReceiptNumber}
                        onChange={(e) => setTxReceiptNumber(e.target.value)}
                        placeholder="e.g., OR-2026-0412 or SI-8831"
                        className="w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#D5CFC1] rounded-xl font-mono text-[#1B4332]"
                      />
                    </div>
                    <div className="flex items-end gap-2">
                      <label className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#1B4332] hover:bg-[#123326] text-white text-xs font-extrabold cursor-pointer">
                        <Camera className="w-3.5 h-3.5" />
                        <span>{txReceiptBusy ? 'Processing...' : 'Use Phone Camera'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          disabled={txReceiptBusy}
                          onChange={(e) => {
                            void handleUploadReceiptFiles(e.target.files, 'create');
                            e.target.value = '';
                          }}
                          className="hidden"
                        />
                      </label>
                      <label className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#EAF6EE] hover:bg-[#D6EFD9] text-[#1B4332] border border-[#2D6A4F] text-xs font-extrabold cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        <span>Upload Photo(s)</span>
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          disabled={txReceiptBusy}
                          onChange={(e) => {
                            void handleUploadReceiptFiles(e.target.files, 'create');
                            e.target.value = '';
                          }}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>

                  {txReceiptError && <p role="alert" className="text-xs font-bold text-rose-700">{txReceiptError}</p>}

                  {txReceiptUrls.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {txReceiptUrls.map((url, idx) => (
                        <div key={`new-rec-${idx}`} className="relative w-16 h-16 rounded-xl overflow-hidden border border-[#1B4332]/30 bg-[#FAF8F5]">
                          <img src={url} alt={`Receipt ${idx + 1}`} className="w-full h-full object-cover" />
                          <button
                            type="button"
                            onClick={() => setTxReceiptUrls(prev => prev.filter((_, i) => i !== idx))}
                            className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-rose-700 text-white text-xs font-black flex items-center justify-center cursor-pointer"
                            aria-label="Remove receipt photo"
                          >
                            &times;
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="pt-0.5 flex gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddModal(false);
                  }}
                  style={{ color: '#1B4332' }}
                  className="flex-1 py-2.5 text-sm font-bold bg-white hover:bg-[#F5F8F4] border-2 border-[#B8CDBE] hover:border-[#1B4332] rounded-xl transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  style={{ color: '#ffffff' }}
                  className={`flex-1 py-2.5 text-sm font-bold rounded-xl shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer ${txType === 'income'
                    ? 'bg-[#1B4332] hover:bg-[#123326]'
                    : 'bg-[#8D2300] hover:bg-[#6B1B00]'
                    }`}
                >
                  {txType === 'income' ? <ArrowUpRight className="w-4 h-4" style={{ color: '#ffffff' }} /> : <ArrowDownRight className="w-4 h-4" style={{ color: '#ffffff' }} />}
                  <span>
                    {txType === 'income' ? 'Record Income (Deposit)' : 'Record Expense (Disburse)'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ADD CUSTOM CATEGORY MODAL */}
      {showCategoryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#10261D]/70 p-4" role="dialog" aria-modal="true" aria-labelledby="add-category-title">
          <form onSubmit={handleAddCategory} className="w-full max-w-md rounded-2xl border-[#B8CDBE] bg-white p-5 shadow-2xl">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h3 id="add-category-title" className="text-lg font-black text-[#1B4332]">Add transaction category</h3>
                <p className="mt-1 text-sm text-[#4B6259]">This category is saved for the assigned finance officer on this device.</p>
              </div>
              <button type="button" onClick={() => setShowCategoryModal(false)} className="rounded-lg px-2 py-1 text-2xl leading-none text-[#4B6259] hover:bg-[#EAF6EE]" aria-label="Close add category dialog">×</button>
            </div>
            <label htmlFor="new-transaction-category" className="mb-1 block text-sm font-bold text-[#18372D]">Category name</label>
            <input id="new-transaction-category" type="text" required maxLength={80} autoFocus value={newCategoryName} onChange={(e) => setNewCategoryName(e.target.value)} className="w-full rounded-xl border-[#B8CDBE] bg-white px-3 py-2.5 text-[#18372D] focus:outline-none focus:ring-2 focus:ring-[#2D6A4F]" />
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setShowCategoryModal(false)} className="rounded-xl border-[#B8CDBE] px-4 py-2 text-sm font-bold text-[#1B4332] hover:bg-[#F5F8F4]">Cancel</button>
              <button type="submit" className="rounded-xl bg-[#1B4332] px-4 py-2 text-sm font-bold text-white hover:bg-[#123326]">Save category</button>
            </div>
          </form>
        </div>
      )}

      {/* ADD ORGANIZATION FUND MODAL */}
      {showAddFundModal && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="bg-[#F7F4EF] border border-[#D5CFC1] w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl shadow-2xl">
            <div className="bg-[#1B4332] px-5 py-4 border-b border-[#2D6A4F] flex justify-between items-center">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-white/15 border border-white/25 rounded-xl text-[#FFF0C2]">
                  <Wallet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-white text-base">Add Budget Source</h3>
                </div>
              </div>
              <button
                onClick={() => setShowAddFundModal(false)}
                className="text-white/80 hover:text-white text-xl font-bold p-1 cursor-pointer"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleAddFundSubmit} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#18372D] uppercase mb-1">
                  Fund Account Name <span className="text-rose-700">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={fundFormName}
                  onChange={(e) => setFundFormName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] focus:outline-none focus:border-emerald-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="fund-source-category" className="block text-xs font-bold text-[#18372D] uppercase mb-1">
                    Source Category <span className="text-rose-700">*</span>
                  </label>
                  <select
                    id="fund-source-category"
                    required
                    value={fundFormCategory}
                    onChange={(e) => {
                      setFundFormCategory(e.target.value);
                      if (e.target.value !== 'Other') setFundFormCustomCategory('');
                    }}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] focus:outline-none focus:border-emerald-600"
                  >
                    <option>Grant</option>
                    <option>Government Program</option>
                    <option>Donation / Sponsorship</option>
                    <option>Association Funds</option>
                    <option>Cooperative / Bank</option>
                    <option>Member Contribution</option>
                    <option>Other</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="fund-source-origin" className="block text-xs font-bold text-[#18372D] uppercase mb-1">
                    Where is it from? <span className="text-rose-700">*</span>
                  </label>
                  <input
                    id="fund-source-origin"
                    type="text"
                    required
                    maxLength={120}
                    value={fundFormSource}
                    onChange={(e) => setFundFormSource(e.target.value)}
                    placeholder="e.g. Department of Labor and Employment"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] focus:outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              {fundFormCategory === 'Other' && (
                <div>
                  <label htmlFor="fund-source-custom-category" className="block text-xs font-bold text-[#18372D] uppercase mb-1">
                    Specify Source Category <span className="text-rose-700">*</span>
                  </label>
                  <input
                    id="fund-source-custom-category"
                    type="text"
                    required
                    maxLength={80}
                    value={fundFormCustomCategory}
                    onChange={(e) => setFundFormCustomCategory(e.target.value)}
                    placeholder="e.g., NGO Partnership, Revolving Livelihood Loan, Private Endowment..."
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] focus:outline-none focus:border-emerald-600"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#18372D] uppercase mb-1">
                    Fund Code / Tag
                  </label>
                  <input
                    type="text"
                    value={fundFormCode}
                    onChange={(e) => setFundFormCode(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] uppercase font-mono focus:outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#18372D] uppercase mb-1">
                    Custodian
                  </label>
                  <input
                    type="text"
                    required
                    value={fundFormCustodian}
                    onChange={(e) => setFundFormCustodian(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] focus:outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              <div className="space-y-3 bg-[#EAF4EC]/70 border border-[#B8CDBE] rounded-xl p-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                  <div>
                    <label className="block text-xs font-bold text-[#18372D] uppercase mb-1">
                      Initial Fund (PHP)
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      disabled={
                        fundFormInitialFcct.trim() !== '' ||
                        fundFormInitialCash.trim() !== '' ||
                        fundFormInitialCollectibles.trim() !== ''
                      }
                      value={
                        fundFormInitialFcct.trim() !== '' ||
                          fundFormInitialCash.trim() !== '' ||
                          fundFormInitialCollectibles.trim() !== ''
                          ? String(
                            Math.round(
                              ((parseFloat(fundFormInitialFcct) || 0) +
                                (parseFloat(fundFormInitialCash) || 0) +
                                (parseFloat(fundFormInitialCollectibles) || 0)) *
                              100
                            ) / 100
                          )
                          : fundFormInitialFund
                      }
                      onChange={(e) => setFundFormInitialFund(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm bg-white disabled:bg-[#F7F4EF] border border-[#D5CFC1] rounded-xl text-[#1B4332] font-mono focus:outline-none focus:border-emerald-600"
                    />
                  </div>
                  <p className="text-[11px] text-[#33473D] leading-snug">
                    Optionally split the starting balance below. If left blank, the full initial fund starts in <strong>Cash on Hand</strong>.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1 border-t border-[#B8CDBE]/70">
                  <div>
                    <label className="block text-[10px] font-bold text-sky-900 uppercase mb-1">
                      Savings Deposit (FCCT)
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      placeholder="0.00"
                      value={fundFormInitialFcct}
                      onChange={(e) => setFundFormInitialFcct(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white border border-sky-200 rounded-lg text-[#1B4332] font-mono focus:outline-none focus:border-sky-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-emerald-900 uppercase mb-1">
                      Cash on Hand
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      placeholder="0.00"
                      value={fundFormInitialCash}
                      onChange={(e) => setFundFormInitialCash(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white border border-emerald-200 rounded-lg text-[#1B4332] font-mono focus:outline-none focus:border-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-amber-900 uppercase mb-1">
                      Collectibles
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      placeholder="0.00"
                      value={fundFormInitialCollectibles}
                      onChange={(e) => setFundFormInitialCollectibles(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white border border-amber-200 rounded-lg text-[#1B4332] font-mono focus:outline-none focus:border-amber-600"
                    />
                  </div>
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#18372D] uppercase mb-1">
                  Description & Purpose
                </label>
                <textarea
                  rows={2}
                  value={fundFormDescription}
                  onChange={(e) => setFundFormDescription(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] focus:outline-none focus:border-emerald-600 font-sans"
                />
              </div>

              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowAddFundModal(false)}
                  className="flex-1 py-2.5 text-sm font-bold bg-white hover:bg-[#F5F8F4] text-[#1B4332] border-2 border-[#B8CDBE] hover:border-[#1B4332] rounded-xl transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  style={{ color: '#ffffff' }}
                  className="flex-1 py-2.5 text-sm font-bold text-white bg-[#1B4332] hover:bg-[#123326] rounded-xl shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle className="w-4 h-4" style={{ color: '#ffffff' }} />
                  <span>Save Fund</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* ATTACH / UPDATE OFFICIAL RECEIPT & LIQUIDATION MODAL (20-Day Rule) */}
      {liquidatingTx && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4 animate-fade-in">
          <div className="bg-[#F7F4EF] border border-[#D5CFC1] w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl shadow-2xl">
            <div className="bg-[#1B4332] px-5 py-4 border-b border-[#2D6A4F] flex justify-between items-center">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-white/15 border border-white/25 rounded-xl text-[#FFF0C2]">
                  <Camera className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-white text-base">Submit Official Receipt &amp; Liquidate</h3>
                  <p className="text-xs text-white/80 font-mono">
                    {liquidatingTx.description} • Logged {liquidatingTx.date}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLiquidatingTx(null)}
                className="text-white/80 hover:text-white text-xl font-bold p-1 cursor-pointer"
                aria-label="Close receipt upload modal"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleLiquidateSubmit} className="p-5 space-y-4">
              {(() => {
                const cd = getLiquidationCountdown(liquidatingTx);
                const approvedBudget = Number(liquidatingTx.approvedAmount ?? liquidatingTx.amount) || 0;
                const parsedActual = Number(liqActualAmount);
                const actualAmt = Number.isFinite(parsedActual) && parsedActual > 0 ? parsedActual : approvedBudget;
                const variance = Math.round((approvedBudget - actualAmt) * 100) / 100;
                return (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="rounded-xl border border-[#D5CFC1] bg-white p-3">
                      <p className="text-[10px] font-bold uppercase text-[#4A5F57]">Approved / Logged Amount</p>
                      <p className="text-base font-black text-[#1B4332] font-mono">
                        PHP {approvedBudget.toLocaleString()}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#D5CFC1] bg-white p-3">
                      <p className="text-[10px] font-bold uppercase text-[#4A5F57]">20-Day Liquidation Status</p>
                      <p className={`text-xs font-black mt-0.5 ${cd.isOverdue ? 'text-rose-800' : cd.isWarning ? 'text-amber-800' : 'text-emerald-800'
                        }`}>
                        {cd.label}
                      </p>
                      <p className="text-[10px] text-[#4A5F57] font-mono">Deadline: {cd.deadline}</p>
                    </div>
                    <div className={`rounded-xl border p-3 ${variance > 0
                      ? 'border-emerald-200 bg-emerald-50'
                      : variance < 0
                        ? 'border-amber-200 bg-amber-50'
                        : 'border-[#D5CFC1] bg-white'
                      }`}>
                      <p className="text-[10px] font-bold uppercase text-[#4A5F57]">Budget Variance</p>
                      <p className={`text-sm font-black font-mono ${variance > 0 ? 'text-emerald-800' : variance < 0 ? 'text-amber-900' : 'text-[#1B4332]'
                        }`}>
                        {variance > 0
                          ? `+PHP ${variance.toLocaleString()} returned`
                          : variance < 0
                            ? `-PHP ${Math.abs(variance).toLocaleString()} over`
                            : 'PHP 0 (Exact)'}
                      </p>
                    </div>
                  </div>
                );
              })()}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#18372D] uppercase mb-1">
                    Official Receipt / Invoice No.
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={liqReceiptNumber}
                    onChange={(e) => setLiqReceiptNumber(e.target.value)}
                    placeholder="e.g., OR-2026-00412"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] font-mono focus:outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#18372D] uppercase mb-1">
                    Actual Receipt Amount (PHP) <span className="text-rose-700">*</span>
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={liqActualAmount}
                    onChange={(e) => setLiqActualAmount(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] font-mono font-bold focus:outline-none focus:border-emerald-600"
                  />
                  <p className="text-[10px] text-[#4A5F57] mt-1">
                    If less than the approved budget, unspent change is returned to {liquidatingTx.fundSource}.
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#18372D] uppercase mb-1.5">
                  Official Receipt Photo(s) <span className="text-rose-700">*</span>
                </label>
                <div className="flex flex-wrap gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1B4332] text-white text-xs font-bold cursor-pointer hover:bg-[#143326] transition-colors">
                    <Camera className="w-4 h-4" />
                    <span>{liqBusy ? 'Processing...' : 'Use Phone Camera'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      disabled={liqBusy}
                      onChange={(e) => {
                        void handleUploadReceiptFiles(e.target.files, 'liquidate');
                        e.currentTarget.value = '';
                      }}
                      className="hidden"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#1B4332] text-[#1B4332] text-xs font-bold cursor-pointer hover:bg-[#EAF4EE] transition-colors">
                    <Upload className="w-4 h-4" />
                    <span>Upload Image File(s)</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={liqBusy}
                      onChange={(e) => {
                        void handleUploadReceiptFiles(e.target.files, 'liquidate');
                        e.currentTarget.value = '';
                      }}
                      className="hidden"
                    />
                  </label>
                </div>

                {liqReceiptUrls.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2.5">
                    {liqReceiptUrls.map((url, idx) => (
                      <div
                        key={`liq-receipt-${idx}`}
                        className="relative group w-20 h-20 rounded-xl overflow-hidden border border-emerald-300 bg-white shadow-xs"
                      >
                        <img
                          src={url}
                          alt={`Receipt page ${idx + 1}`}
                          onClick={() => setPreviewReceiptUrl(url)}
                          className="w-full h-full object-cover cursor-zoom-in"
                        />
                        <button
                          type="button"
                          onClick={() => setLiqReceiptUrls(prev => prev.filter((_, i) => i !== idx))}
                          className="absolute top-1 right-1 bg-rose-700 text-white rounded-full p-0.5 shadow hover:bg-rose-800 cursor-pointer"
                          title="Remove receipt image"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {liqError && (
                <p role="alert" className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-bold text-rose-800">
                  {liqError}
                </p>
              )}

              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => setLiquidatingTx(null)}
                  className="flex-1 py-2.5 text-sm font-bold bg-white hover:bg-[#F5F8F4] text-[#1B4332] border-2 border-[#B8CDBE] rounded-xl transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={liqBusy}
                  style={{ color: '#ffffff' }}
                  className="flex-1 py-2.5 text-sm font-bold text-white bg-[#1B4332] hover:bg-[#123326] rounded-xl shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle className="w-4 h-4" style={{ color: '#ffffff' }} />
                  <span>Submit Receipt for Auditor Review</span>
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

      {/* FUND BREAKDOWN & CHANNEL TRANSFER MODAL (FCCT Savings / Cash on Hand / Collectibles) */}
      {editingFundBreakdown && (() => {
        const liveBreakdown = getFundChannelBreakdown(editingFundBreakdown, transactions);
        const reconcileSum = Math.round(
          ((parseFloat(reconcileFcct) || 0) +
            (parseFloat(reconcileCash) || 0) +
            (parseFloat(reconcileCollectibles) || 0)) *
          100
        ) / 100;
        const expectedBalance = Math.round((Number(editingFundBreakdown.currentBalance) || 0) * 100) / 100;
        const reconcileDiff = Math.round((expectedBalance - reconcileSum) * 100) / 100;
        const formatPhp = (v: number) =>
          `PHP ${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4 animate-fade-in">
            <div className="bg-[#F7F4EF] border border-[#D5CFC1] w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-2xl shadow-2xl">
              <div className="p-5 border-b border-[#D5CFC1] flex justify-between items-start gap-3">
                <div>
                  <h3 className="text-lg font-bold text-[#1B4332] flex items-center gap-2">
                    <ArrowLeftRight className="w-5 h-5 text-emerald-700" />
                    <span>Fund Custody Breakdown</span>
                  </h3>
                  <p className="text-xs text-[#4A5F57] mt-0.5">
                    {editingFundBreakdown.code} — {editingFundBreakdown.name} • Live Balance:{' '}
                    <strong className="font-mono text-[#1B4332]">{formatPhp(expectedBalance)}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingFundBreakdown(null)}
                  className="text-slate-500 hover:text-[#1B4332] p-1 cursor-pointer"
                  aria-label="Close fund breakdown modal"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Current Live Channel Snapshot */}
              <div className="px-5 pt-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="bg-sky-50 border border-sky-200 rounded-xl p-2.5">
                    <span className="text-[10px] font-bold uppercase text-sky-800 block">Savings Deposit (FCCT)</span>
                    <span className="font-mono font-black text-sm text-sky-950 tabular-nums">{formatPhp(liveBreakdown.fcct)}</span>
                  </div>
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-2.5">
                    <span className="text-[10px] font-bold uppercase text-emerald-800 block">Cash on Hand</span>
                    <span className="font-mono font-black text-sm text-emerald-950 tabular-nums">{formatPhp(liveBreakdown.cash)}</span>
                  </div>
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-2.5">
                    <span className="text-[10px] font-bold uppercase text-amber-800 block">Collectibles</span>
                    <span className="font-mono font-black text-sm text-amber-950 tabular-nums">{formatPhp(liveBreakdown.collectibles)}</span>
                  </div>
                </div>

                {/* Mode Tabs */}
                <div className="grid grid-cols-2 gap-2 mt-4 bg-[#EAF4EC] p-1 rounded-xl border border-[#B8CDBE]">
                  <button
                    type="button"
                    onClick={() => {
                      setBreakdownModalTab('transfer');
                      setTransferError('');
                    }}
                    className={`py-2 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer ${breakdownModalTab === 'transfer'
                      ? 'bg-[#1B4332] text-white shadow-sm'
                      : 'text-[#1B4332] hover:bg-white/60'
                      }`}
                  >
                    Transfer Between Channels
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBreakdownModalTab('reconcile');
                      setReconcileError('');
                    }}
                    className={`py-2 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer ${breakdownModalTab === 'reconcile'
                      ? 'bg-[#1B4332] text-white shadow-sm'
                      : 'text-[#1B4332] hover:bg-white/60'
                      }`}
                  >
                    Set Exact Breakdown
                  </button>
                </div>
              </div>

              {breakdownModalTab === 'transfer' ? (
                <form onSubmit={handleFundTransferSubmit} className="p-5 space-y-4">
                  <p className="text-xs text-[#33473D]">
                    Move money between custody channels inside this fund (for example, depositing Cash on Hand into FCCT Savings, withdrawing from FCCT, or recording a collected receivable). Total fund balance remains unchanged and income/expense totals are not inflated.
                  </p>

                  {/* Quick Presets */}
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setTransferFromChannel('cash');
                        setTransferToChannel('fcct');
                        setTransferError('');
                      }}
                      className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-white border border-[#B8CDBE] text-[#1B4332] hover:bg-[#EAF4EC] cursor-pointer"
                    >
                      Deposit Cash → FCCT
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTransferFromChannel('fcct');
                        setTransferToChannel('cash');
                        setTransferError('');
                      }}
                      className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-white border border-[#B8CDBE] text-[#1B4332] hover:bg-[#EAF4EC] cursor-pointer"
                    >
                      Withdraw FCCT → Cash
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTransferFromChannel('collectibles');
                        setTransferToChannel('cash');
                        setTransferError('');
                      }}
                      className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-white border border-[#B8CDBE] text-[#1B4332] hover:bg-[#EAF4EC] cursor-pointer"
                    >
                      Collect Receivable → Cash
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-[#18372D] uppercase mb-1">From Channel</label>
                      <select
                        value={transferFromChannel}
                        onChange={(e) => {
                          const nextFrom = e.target.value as FundChannel;
                          setTransferFromChannel(nextFrom);
                          if (nextFrom === transferToChannel) {
                            setTransferToChannel(nextFrom === 'fcct' ? 'cash' : 'fcct');
                          }
                          setTransferError('');
                        }}
                        className="w-full px-3 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] focus:outline-none focus:border-emerald-600"
                      >
                        <option value="cash">Cash on Hand</option>
                        <option value="fcct">Savings Deposit (FCCT)</option>
                        <option value="collectibles">Collectibles</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#18372D] uppercase mb-1">To Channel</label>
                      <select
                        value={transferToChannel}
                        onChange={(e) => {
                          setTransferToChannel(e.target.value as FundChannel);
                          setTransferError('');
                        }}
                        className="w-full px-3 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] focus:outline-none focus:border-emerald-600"
                      >
                        <option value="fcct">Savings Deposit (FCCT)</option>
                        <option value="cash">Cash on Hand</option>
                        <option value="collectibles">Collectibles</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#18372D] uppercase mb-1">
                      Amount to Transfer (PHP) <span className="text-rose-700">*</span>
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0.01"
                      required
                      value={transferAmount}
                      onChange={(e) => {
                        setTransferAmount(e.target.value);
                        setTransferError('');
                      }}
                      placeholder="0.00"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] font-mono focus:outline-none focus:border-emerald-600"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#18372D] uppercase mb-1">
                      Passbook Ref / Note (Optional)
                    </label>
                    <input
                      type="text"
                      maxLength={200}
                      value={transferNote}
                      onChange={(e) => setTransferNote(e.target.value)}
                      placeholder="e.g. FCCT deposit slip #1042, collected member receivable"
                      className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D5CFC1] rounded-xl text-[#1B4332] focus:outline-none focus:border-emerald-600"
                    />
                  </div>

                  {transferError && <p role="alert" className="text-xs font-bold text-rose-700">{transferError}</p>}

                  <div className="pt-2 flex gap-3">
                    <button
                      type="button"
                      onClick={() => setEditingFundBreakdown(null)}
                      className="flex-1 py-2.5 text-sm font-bold bg-white hover:bg-[#F5F8F4] text-[#1B4332] border-2 border-[#B8CDBE] rounded-xl transition-all cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      style={{ color: '#ffffff' }}
                      className="flex-1 py-2.5 text-sm font-bold text-white bg-[#1B4332] hover:bg-[#123326] rounded-xl shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <ArrowLeftRight className="w-4 h-4" />
                      <span>Record Transfer</span>
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleFundReconcileSubmit} className="p-5 space-y-4">
                  <p className="text-xs text-[#33473D]">
                    Enter the exact custody figures from the FCCT passbook, physical cash count, and collectibles list. Their total must equal the fund's live balance ({formatPhp(expectedBalance)}).
                  </p>

                  <div className="space-y-3">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-bold text-sky-900 uppercase">Savings Deposit (FCCT) (PHP)</label>
                        {Math.abs(reconcileDiff) >= 0.01 && (
                          <button
                            type="button"
                            onClick={() => {
                              const next = Math.round(((parseFloat(reconcileFcct) || 0) + reconcileDiff) * 100) / 100;
                              setReconcileFcct(String(next));
                              setReconcileError('');
                            }}
                            className="text-[10px] font-bold text-sky-800 hover:underline cursor-pointer"
                          >
                            Apply remainder ({reconcileDiff >= 0 ? '+' : ''}{reconcileDiff.toFixed(2)})
                          </button>
                        )}
                      </div>
                      <input
                        type="number"
                        step="any"
                        value={reconcileFcct}
                        onChange={(e) => {
                          setReconcileFcct(e.target.value);
                          setReconcileError('');
                        }}
                        className="w-full px-3.5 py-2.5 text-sm bg-white border border-sky-200 rounded-xl text-[#1B4332] font-mono focus:outline-none focus:border-sky-600"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-bold text-emerald-900 uppercase">Cash on Hand (PHP)</label>
                        {Math.abs(reconcileDiff) >= 0.01 && (
                          <button
                            type="button"
                            onClick={() => {
                              const next = Math.round(((parseFloat(reconcileCash) || 0) + reconcileDiff) * 100) / 100;
                              setReconcileCash(String(next));
                              setReconcileError('');
                            }}
                            className="text-[10px] font-bold text-emerald-800 hover:underline cursor-pointer"
                          >
                            Apply remainder ({reconcileDiff >= 0 ? '+' : ''}{reconcileDiff.toFixed(2)})
                          </button>
                        )}
                      </div>
                      <input
                        type="number"
                        step="any"
                        value={reconcileCash}
                        onChange={(e) => {
                          setReconcileCash(e.target.value);
                          setReconcileError('');
                        }}
                        className="w-full px-3.5 py-2.5 text-sm bg-white border border-emerald-200 rounded-xl text-[#1B4332] font-mono focus:outline-none focus:border-emerald-600"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-bold text-amber-900 uppercase">Collectibles (PHP)</label>
                        {Math.abs(reconcileDiff) >= 0.01 && (
                          <button
                            type="button"
                            onClick={() => {
                              const next = Math.round(((parseFloat(reconcileCollectibles) || 0) + reconcileDiff) * 100) / 100;
                              setReconcileCollectibles(String(next));
                              setReconcileError('');
                            }}
                            className="text-[10px] font-bold text-amber-800 hover:underline cursor-pointer"
                          >
                            Apply remainder ({reconcileDiff >= 0 ? '+' : ''}{reconcileDiff.toFixed(2)})
                          </button>
                        )}
                      </div>
                      <input
                        type="number"
                        step="any"
                        value={reconcileCollectibles}
                        onChange={(e) => {
                          setReconcileCollectibles(e.target.value);
                          setReconcileError('');
                        }}
                        className="w-full px-3.5 py-2.5 text-sm bg-white border border-amber-200 rounded-xl text-[#1B4332] font-mono focus:outline-none focus:border-amber-600"
                      />
                    </div>
                  </div>

                  {/* Live Balance Match Indicator */}
                  <div className={`p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${Math.abs(reconcileDiff) <= 0.01
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                    : 'bg-amber-50 border-amber-300 text-amber-950'
                    }`}>
                    <span>
                      Breakdown Sum: <strong className="font-mono">{formatPhp(reconcileSum)}</strong>
                    </span>
                    <span className="font-bold">
                      {Math.abs(reconcileDiff) <= 0.01
                        ? 'Matches Live Balance'
                        : `Difference: ${reconcileDiff >= 0 ? '+' : ''}${formatPhp(reconcileDiff)}`}
                    </span>
                  </div>

                  {reconcileError && <p role="alert" className="text-xs font-bold text-rose-700">{reconcileError}</p>}

                  <div className="pt-2 flex gap-3">
                    <button
                      type="button"
                      onClick={() => setEditingFundBreakdown(null)}
                      className="flex-1 py-2.5 text-sm font-bold bg-white hover:bg-[#F5F8F4] text-[#1B4332] border-2 border-[#B8CDBE] rounded-xl transition-all cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      style={{ color: '#ffffff' }}
                      className="flex-1 py-2.5 text-sm font-bold text-white bg-[#1B4332] hover:bg-[#123326] rounded-xl shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <CheckCircle className="w-4 h-4" />
                      <span>Save Breakdown</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        );
      })()}

      {/* THE ASSOCIATION'S OFFICIAL FINANCIAL STATEMENT — segregated exportable,
          separate from the Treasurer's other report exports. */}
      {showFinancialStatement && (
        <div className="fixed inset-0 z-[90] overflow-y-auto bg-slate-950/80 backdrop-blur-sm p-4 print-modal-shell">
          <div className="mx-auto max-w-5xl rounded-2xl bg-white p-4 shadow-2xl print-modal-shell">
            <div className="mb-3 flex flex-wrap justify-end gap-2 no-print">
              <button
                type="button"
                onClick={() => {
                  const year = new Date().getFullYear();
                  const el = document.querySelector<HTMLElement>('.financial-statement-root');
                  downloadElementAsPdf(el, `AFA-Financial-Statement-${year}`, {
                    orientation: 'portrait',
                    title: `AFA Financial Statement (${year})`,
                  });
                }}
                className="rounded-xl bg-[#1B4332] hover:bg-[#143326] px-4 py-2 text-sm font-bold text-white cursor-pointer"
              >
                Export PDF
              </button>
              <button
                type="button"
                onClick={() => {
                  const year = new Date().getFullYear();
                  const el = document.querySelector<HTMLElement>('.financial-statement-root');
                  printElementAsDocument(el, `AFA-Financial-Statement-${year}`);
                }}
                className="rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-2 text-sm font-bold text-white cursor-pointer"
              >
                Print
              </button>
              <button type="button" onClick={() => setShowFinancialStatement(false)} className="rounded-xl border border-[#D5CFC1] px-4 py-2 text-sm font-bold text-[#1B4332] cursor-pointer">Close</button>
            </div>
            <FinancialStatement
              transactions={transactions}
              activities={activities}
              funds={funds}
              livestockIgp={livestockIgp}
              inventory={inventory}
              users={users}
              year={new Date().getFullYear()}
            />
          </div>
        </div>
      )}
      <ArchiveRecordModal
        isOpen={Boolean(fundToArchive)}
        entityLabel="Organization Fund"
        recordTitle={fundToArchive ? `${fundToArchive.code} — ${fundToArchive.name}` : ''}
        recordSubtitle={fundToArchive ? `Balance: PHP ${fundToArchive.currentBalance.toLocaleString()}` : undefined}
        impactNote="Archiving hides this fund from active dropdowns while keeping all linked ledger transactions intact. You can restore it anytime."
        onClose={() => setFundToArchive(null)}
        onConfirm={(reason) => {
          if (fundToArchive) onToggleArchiveFund?.(fundToArchive.id, true, reason);
          setFundToArchive(null);
        }}
      />

      <PermanentDeleteModal
        isOpen={Boolean(fundToDelete)}
        entityLabel="Organization Fund"
        recordTitle={fundToDelete ? `${fundToDelete.code} — ${fundToDelete.name}` : ''}
        archivedDate={fundToDelete?.archivedDate}
        archivedBy={fundToDelete?.archivedBy}
        archiveReason={fundToDelete?.archiveReason}
        cascadeWarning="Only archived zero-balance funds with no active transactions can be permanently removed."
        onClose={() => setFundToDelete(null)}
        onConfirm={(reason) => {
          if (fundToDelete) onDeleteFund?.(fundToDelete.id, reason);
          setFundToDelete(null);
        }}
      />

      <ArchiveRecordModal
        isOpen={Boolean(txToArchive)}
        entityLabel="Financial Transaction"
        recordTitle={txToArchive ? `${txToArchive.description} (PHP ${txToArchive.amount.toLocaleString()})` : ''}
        recordSubtitle={txToArchive ? `${txToArchive.date} • ${txToArchive.category} • ${txToArchive.auditedStatus}` : undefined}
        impactNote="Audited or President-approved transactions are archive-only for audit compliance. You can restore this transaction anytime from the President's Archive Vault."
        onClose={() => setTxToArchive(null)}
        onConfirm={(reason) => {
          if (txToArchive) onToggleArchiveTransaction?.(txToArchive.id, true, reason);
          setTxToArchive(null);
        }}
      />
    </div>
  );
}
