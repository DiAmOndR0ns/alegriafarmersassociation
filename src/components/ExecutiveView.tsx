import React, { useEffect, useMemo, useState } from 'react';
import { getSecureItem, setSecureItem } from '../utils/secureStorage';
import { Member, Meeting, Resolution, FinancialTransaction, SystemLog, OfficerRole, User, AssociationActivity, AssociationAchievement, Announcement, Product, InventoryItem, LivestockIgpState, OrganizationFund, PasswordResetResult, DelegationRequest, DelegationScope, MembershipPayment } from '../types';
import { getDerivedMemberStatus } from '../utils/membership';
import {
  FinancialApprovalGroup,
  formatApprovalDateRange,
  getAuditedPendingPresidentTransactions,
  groupAuditedTransactionsForApproval
} from '../utils/financialAudit';
import {
  ShieldCheck, Users, Coins, BookOpen, FileCheck, Activity, Check, X,
  KeyRound, Trash2, Clock, Smartphone, AlertTriangle, Printer, Calendar,
  Sprout, MapPin, Search, Lock, Download, ShieldAlert, Shield, Upload, Database, RefreshCw, Archive, ArchiveRestore
} from 'lucide-react';
import { buildAuditChain } from '../utils/audit';
import { getActiveDelegationScopes } from '../utils/delegation';
import { getInitialFund } from '../utils/fundBalance';
import { generateInitialPassword } from '../utils/passwordPolicy';
import PrintMinutesModal from './PrintMinutesModal';
import DelegationAccessPanel from './DelegationAccessPanel';
import ArchiveRecordModal from './ArchiveRecordModal';
import ArchiveVaultModal, { countArchivedRecords } from './ArchiveVaultModal';
import {
  Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis, LabelList
} from 'recharts';
import { ChevronDown } from 'lucide-react';

interface ExecutiveViewProps {
  members: Member[];
  meetings: Meeting[];
  resolutions: Resolution[];
  onApproveResolution?: (id: string) => void;
  transactions: FinancialTransaction[];
  logs: SystemLog[];
  currentRole: OfficerRole;
  currentUserId?: string;
  onUpdateLogs?: (newLogs: SystemLog[]) => void;
  users?: User[];
  onAddOfficer?: (officerData: { name: string; username: string; password: string; role: OfficerRole }) => boolean | Promise<boolean>;
  onToggleArchiveUser?: (id: string, archive: boolean, reason?: string) => void;
  onDeleteUser?: (id: string, reason?: string) => void;
  onUpdateUserRole?: (id: string, newRole: OfficerRole | 'Member') => Promise<void>;
  announcements?: Announcement[];
  products?: Product[];
  achievements?: AssociationAchievement[];
  inventory?: InventoryItem[];
  onToggleArchiveMember?: (id: string, archive: boolean, reason?: string) => void;
  onDeleteMember?: (id: string, reason?: string) => void;
  onToggleArchiveMeeting?: (id: string, archive: boolean, reason?: string) => void;
  onDeleteMeeting?: (id: string, reason?: string) => void;
  onToggleArchiveResolution?: (id: string, archive: boolean, reason?: string) => void;
  onDeleteResolution?: (id: string, reason?: string) => void;
  onToggleArchiveTransaction?: (id: string, archive: boolean, reason?: string) => void;
  onDeleteTransaction?: (id: string, reason?: string) => void;
  onToggleArchiveFund?: (id: string, archive: boolean, reason?: string) => void;
  onDeleteFund?: (id: string, reason?: string) => void;
  onToggleArchiveAnnouncement?: (id: string, archive: boolean, reason?: string) => void;
  onDeleteAnnouncement?: (id: string, reason?: string) => void;
  onToggleArchiveActivity?: (id: string, archive: boolean, reason?: string) => void;
  onDeleteActivity?: (id: string, reason?: string) => void;
  onToggleArchiveAchievement?: (id: string, archive: boolean, reason?: string) => void;
  onDeleteAchievement?: (id: string, reason?: string) => void;
  onToggleArchiveProduct?: (id: string, archive: boolean, reason?: string) => void;
  onDeleteProduct?: (id: string, reason?: string) => void;
  onToggleArchiveInventory?: (id: string, archive: boolean, reason?: string) => void;
  onDeleteInventory?: (id: string, reason?: string) => void;
  onToggleArchiveIgpExpense?: (id: string, archive: boolean, reason?: string) => void;
  onDeleteIgpExpense?: (id: string, reason?: string) => void;
  onToggleArchiveIgpSale?: (id: string, archive: boolean, reason?: string) => void;
  onDeleteIgpSale?: (id: string, reason?: string) => void;
  onToggleArchiveIgpHandler?: (id: string, archive: boolean, reason?: string) => void;
  onDeleteIgpHandler?: (id: string, reason?: string) => void;
  onResetPassword?: (id: string, newPass: string, currentPassword?: string) => PasswordResetResult | void | Promise<PasswordResetResult | void>;
  /**
   * Clears an account's authenticator. The officer must re-enrol at their next
   * sign-in; the old secret is destroyed, never recovered or displayed here.
   */
  onResetMfa?: (userId: string, currentPassword: string) => Promise<{ success: boolean; message?: string }>;
  onPresidentTurnover?: (
    newPresidentId: string,
    electionDate: string,
    turnoverNotes: string,
    outgoingNewRole: 'Member' | 'Vice_President' | 'Secretary' | 'Assistant_Secretary' | 'Board_Member' | 'Treasurer' | 'Assistant_Treasurer' | 'Auditor' | 'PIO' | 'None'
  ) => void;
  onOpenReportModal?: () => void;
  onDownloadBackup?: () => void;
  onRestoreBackup?: (backupData: any) => Promise<boolean | void> | boolean | void;
  onVerifyAdminPassword?: (password: string, totpCode?: string) => Promise<'verified' | 'mfa-required' | 'invalid'>;
  activities?: AssociationActivity[];
  livestockIgp?: LivestockIgpState;
  funds?: OrganizationFund[];
  // President approval workflow: Secretary Minutes of Meeting (Secretary drafts → President approves)
  onApproveMeetingMinutes?: (id: string, remarks?: string) => void;
  onReturnMeetingMinutes?: (id: string, remarks: string) => void;
  // President approval workflow: audited financial records (Auditor → President)
  onPresidentApproveTransaction?: (id: string, remarks?: string) => void;
  onPresidentApproveTransactionsBatch?: (ids: string[], remarks?: string, groupLabel?: string) => void;
  onPresidentReturnTransaction?: (id: string, remarks: string) => void;
  onUpdateUser?: (updatedUser: User) => void;
  delegationRequests?: DelegationRequest[];
  isOnline?: boolean;
  isRefreshingDelegations?: boolean;
  onRefreshDelegations?: () => Promise<void>;
  onRequestDelegation?: (request: {
    reason: string;
    scopes: DelegationScope[];
    effectiveStart: string;
    effectiveEnd: string;
  }) => Promise<boolean>;
  onReviewDelegation?: (requestId: string, decision: 'approve' | 'decline', remarks?: string) => Promise<boolean>;
  onRevokeDelegation?: (requestId: string, remarks?: string) => Promise<boolean>;
  /** Dues receipts: "active members" counts only members who settled the year's dues. */
  membershipPayments?: MembershipPayment[];
  membershipYear?: number;
}

export default function ExecutiveView({
  members,
  meetings,
  resolutions,
  onApproveResolution,
  transactions,
  logs,
  currentRole,
  currentUserId,
  onUpdateLogs,
  users = [],
  onAddOfficer,
  onToggleArchiveUser,
  onDeleteUser,
  onUpdateUserRole,
  announcements = [],
  products = [],
  achievements = [],
  inventory = [],
  onToggleArchiveMember,
  onDeleteMember,
  onToggleArchiveMeeting,
  onDeleteMeeting,
  onToggleArchiveResolution,
  onDeleteResolution,
  onToggleArchiveTransaction,
  onDeleteTransaction,
  onToggleArchiveFund,
  onDeleteFund,
  onToggleArchiveAnnouncement,
  onDeleteAnnouncement,
  onToggleArchiveActivity,
  onDeleteActivity,
  onToggleArchiveAchievement,
  onDeleteAchievement,
  onToggleArchiveProduct,
  onDeleteProduct,
  onToggleArchiveInventory,
  onDeleteInventory,
  onToggleArchiveIgpExpense,
  onDeleteIgpExpense,
  onToggleArchiveIgpSale,
  onDeleteIgpSale,
  onToggleArchiveIgpHandler,
  onDeleteIgpHandler,
  onResetPassword,
  onResetMfa,
  onPresidentTurnover,
  onOpenReportModal,
  onDownloadBackup,
  onRestoreBackup,
  onVerifyAdminPassword,
  activities = [],
  livestockIgp,
  funds = [],
  onApproveMeetingMinutes,
  onReturnMeetingMinutes,
  onPresidentApproveTransaction,
  onPresidentApproveTransactionsBatch,
  onPresidentReturnTransaction,
  onUpdateUser,
  delegationRequests = [],
  isOnline = true,
  isRefreshingDelegations = false,
  onRefreshDelegations,
  onRequestDelegation,
  onReviewDelegation,
  onRevokeDelegation,
  membershipPayments = [],
  membershipYear
}: ExecutiveViewProps) {
  // Backup loading / restoration state
  const backupFileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [pendingBackup, setPendingBackup] = useState<any | null>(null);
  const [isRestoringBackup, setIsRestoringBackup] = useState<boolean>(false);
  const [backupRestoreError, setBackupRestoreError] = useState<string>('');
  const [showAdminTasksModal, setShowAdminTasksModal] = useState(false);
  const [isVerifyingAdminPassword, setIsVerifyingAdminPassword] = useState(false);
  const [requiresAdminTotp, setRequiresAdminTotp] = useState(false);
  const [adminPasswordInput, setAdminPasswordInput] = useState('');
  const [adminTotpCode, setAdminTotpCode] = useState('');
  const ADMIN_DESK_IDLE_LOCK_MS = 15 * 60 * 1000;
  const [isAdminUnlocked, setIsAdminUnlocked] = useState(false);
  const [adminUnlockExpiresAt, setAdminUnlockExpiresAt] = useState<number | null>(null);
  const [adminLockRemainingMin, setAdminLockRemainingMin] = useState<number>(15);
  const lastAdminActivityTouchRef = React.useRef<number>(0);
  const adminTasksTriggerRef = React.useRef<HTMLButtonElement>(null);
  const adminTasksCloseRef = React.useRef<HTMLButtonElement>(null);
  const adminPasswordInputRef = React.useRef<HTMLInputElement>(null);
  const adminTasksWasOpenRef = React.useRef(false);
  const [fundSourcesOpen, setFundSourcesOpen] = useState(false);
  const [livestockOpen, setLivestockOpen] = useState(false);
  const [showFundBalanceModal, setShowFundBalanceModal] = useState(false);
  const [adminUserSearch, setAdminUserSearch] = useState('');
  const [adminUserAccountFilter, setAdminUserAccountFilter] = useState<'all' | 'officers' | 'members' | 'reset_requested'>('all');


  useEffect(() => {
    if (showAdminTasksModal) {
      adminTasksWasOpenRef.current = true;
      (isAdminUnlocked ? adminTasksCloseRef : adminPasswordInputRef).current?.focus();
    } else if (adminTasksWasOpenRef.current) {
      adminTasksTriggerRef.current?.focus();
      adminTasksWasOpenRef.current = false;
    }
  }, [showAdminTasksModal, isAdminUnlocked]);

  const handleBackupFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = event.target?.result as string;
        const parsed = JSON.parse(text);
        const data = parsed?.data || parsed;
        if (!data || typeof data !== 'object') {
          throw new Error('File does not appear to be an AFA system backup JSON.');
        }
        setBackupRestoreError('');
        setPendingBackup(parsed);
      } catch (err: any) {
        setBackupRestoreError(err?.message || 'Failed to parse JSON backup file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleConfirmRestore = async () => {
    if (!pendingBackup || !onRestoreBackup) return;
    setIsRestoringBackup(true);
    try {
      await onRestoreBackup(pendingBackup);
      setPendingBackup(null);
    } catch (err: any) {
      setBackupRestoreError(err?.message || 'Failed to restore backup.');
    } finally {
      setIsRestoringBackup(false);
    }
  };

  const lockAdminDesk = () => {
    setIsAdminUnlocked(false);
    setAdminUnlockExpiresAt(null);
    setRequiresAdminTotp(false);
    setAdminPasswordInput('');
    setAdminTotpCode('');
    setAdminGateError('');
    setShowAddOfficerForm(false);
  };

  const touchAdminUnlock = () => {
    if (!isAdminUnlocked) return;
    const now = Date.now();
    if (adminUnlockExpiresAt && now >= adminUnlockExpiresAt) {
      lockAdminDesk();
      return;
    }
    // Throttle state updates to at most once every 15 seconds while sliding the 15-minute window
    if (now - lastAdminActivityTouchRef.current >= 15000) {
      lastAdminActivityTouchRef.current = now;
      setAdminUnlockExpiresAt(now + ADMIN_DESK_IDLE_LOCK_MS);
      setAdminLockRemainingMin(15);
    }
  };

  // Automatically re-lock when the signed-in user or role changes (e.g. logout/switch).
  useEffect(() => {
    lockAdminDesk();
  }, [currentUserId, currentRole]);

  // Enforce the 15-minute inactivity auto-lock and keep the countdown label updated.
  useEffect(() => {
    if (!isAdminUnlocked || !adminUnlockExpiresAt) return;
    const remainingMs = adminUnlockExpiresAt - Date.now();
    if (remainingMs <= 0) {
      lockAdminDesk();
      return;
    }
    setAdminLockRemainingMin(Math.max(1, Math.ceil(remainingMs / 60000)));
    const lockTimer = window.setTimeout(() => {
      lockAdminDesk();
    }, remainingMs);
    const tickInterval = window.setInterval(() => {
      const left = adminUnlockExpiresAt - Date.now();
      if (left <= 0) {
        lockAdminDesk();
      } else {
        setAdminLockRemainingMin(Math.max(1, Math.ceil(left / 60000)));
      }
    }, 30000);
    return () => {
      window.clearTimeout(lockTimer);
      window.clearInterval(tickInterval);
    };
  }, [isAdminUnlocked, adminUnlockExpiresAt]);

  const closeAdminTasks = () => {
    setShowAdminTasksModal(false);
    setRequiresAdminTotp(false);
    setAdminPasswordInput('');
    setAdminTotpCode('');
    setAdminGateError('');
    setBackupRestoreError('');
    setPendingBackup(null);
    setAdminUserSearch('');
    setAdminUserAccountFilter('all');
  };

  const handleAdminPasswordSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!onVerifyAdminPassword || !adminPasswordInput) return;
    setIsVerifyingAdminPassword(true);
    setAdminGateError('');
    try {
      const result = await onVerifyAdminPassword(adminPasswordInput, adminTotpCode || undefined);
      if (result === 'mfa-required') {
        setRequiresAdminTotp(true);
        setAdminGateError('Enter the current code from your authenticator app.');
      } else if (result === 'verified') {
        const now = Date.now();
        lastAdminActivityTouchRef.current = now;
        setIsAdminUnlocked(true);
        setAdminUnlockExpiresAt(now + ADMIN_DESK_IDLE_LOCK_MS);
        setAdminLockRemainingMin(15);
        setAdminPasswordInput('');
        setAdminTotpCode('');
        setRequiresAdminTotp(false);
        setAdminGateError('');
      } else {
        setAdminGateError('Password or authentication code is incorrect.');
      }
    } catch (error) {
      setAdminGateError(error instanceof Error ? error.message : 'Unable to verify your password. Please try again.');
    } finally {
      setIsVerifyingAdminPassword(false);
    }
  };

  const [showMeetingsModal, setShowMeetingsModal] = useState<boolean>(false);
  const [selectedMeetingForPrint, setSelectedMeetingForPrint] = useState<Meeting | null>(null);

  // President approval workflow for Secretary Minutes of Meeting
  const [minutesApprovalTarget, setMinutesApprovalTarget] = useState<Meeting | null>(null);
  const [minutesApprovalRemarks, setMinutesApprovalRemarks] = useState<string>('');

  // President approval workflow for audited financial records (Auditor → President)
  const [financialApprovalTarget, setFinancialApprovalTarget] = useState<FinancialTransaction | null>(null);
  const [financialApprovalRemarks, setFinancialApprovalRemarks] = useState<string>('');
  const [showFinancialApprovalsModal, setShowFinancialApprovalsModal] = useState<boolean>(false);
  const [expandedApprovalGroups, setExpandedApprovalGroups] = useState<Record<string, boolean>>({});
  const [batchApprovalTarget, setBatchApprovalTarget] = useState<{
    title: string;
    subtitle: string;
    groupLabel: string;
    transactions: FinancialTransaction[];
    totalIncome: number;
    totalExpense: number;
    dateRange: string;
    auditors: string[];
  } | null>(null);
  const [batchApprovalRemarks, setBatchApprovalRemarks] = useState<string>('');

  // Credentials edit state
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState<string>('');
  // Step-up re-authentication: the officer must confirm their own password before a privileged reset.
  const [stepUpUserId, setStepUpUserId] = useState<string | null>(null);
  const [stepUpPassword, setStepUpPassword] = useState<string>('');
  const [stepUpError, setStepUpError] = useState<string>('');
  const [stepUpBusy, setStepUpBusy] = useState<boolean>(false);
  const currentOfficerUsername = users.find(u => u.id === currentUserId)?.username || '';
  const [lastResetCredential, setLastResetCredential] = useState<{ userId: string; password: string } | null>(null);
  const [copiedResetPassword, setCopiedResetPassword] = useState<boolean>(false);
  // Two-factor reset (officer console action)
  const [mfaResetTarget, setMfaResetTarget] = useState<string | null>(null);
  const [mfaResetPassword, setMfaResetPassword] = useState<string>('');
  const [mfaResetError, setMfaResetError] = useState<string>('');
  const [mfaResetBusy, setMfaResetBusy] = useState<boolean>(false);
  const [mfaResetDone, setMfaResetDone] = useState<string | null>(null);

  // Officer Governance & Archive Vault modal state
  const [userToArchive, setUserToArchive] = useState<User | null>(null);
  const [showArchiveVault, setShowArchiveVault] = useState<boolean>(false);
  const [editingRoleOfficerId, setEditingRoleOfficerId] = useState<string | null>(null);
  const [selectedNewRole, setSelectedNewRole] = useState<OfficerRole | 'Member'>('Secretary');

  const archivedVaultCount = useMemo(
    () =>
      countArchivedRecords({
        members,
        users,
        meetings,
        resolutions,
        funds,
        transactions,
        announcements,
        activities,
        achievements,
        products,
        inventory,
        livestockIgp,
      }),
    [members, users, meetings, resolutions, funds, transactions, announcements, activities, achievements, products, inventory, livestockIgp]
  );

  // Administrative actions remain locked until this signed-in officer reauthenticates.
  const [adminGateError, setAdminGateError] = useState<string>('');

  // Add New Officer Form State (Admin / President)
  const [showAddOfficerForm, setShowAddOfficerForm] = useState<boolean>(false);
  const [newOfficerName, setNewOfficerName] = useState<string>('');
  const [newOfficerUsername, setNewOfficerUsername] = useState<string>('');
  const [newOfficerPassword, setNewOfficerPassword] = useState<string>('');
  const [newOfficerRole, setNewOfficerRole] = useState<OfficerRole>('Vice_President');

  // Member Portal -> Appoint as Officer state
  const [appointingMemberId, setAppointingMemberId] = useState<string | null>(null);
  const [appointRole, setAppointRole] = useState<OfficerRole>('Secretary');

  // Authority rules:
  // Only the President (system admin) may appoint members into officer roles.
  const canAppointOfficers = currentRole === 'President';
  const activeDelegationScopes = getActiveDelegationScopes(delegationRequests, currentUserId || '');
  const hasDelegatedPasswordChange = currentRole === 'Vice_President' && activeDelegationScopes.has('password_change');

  // Roles the server enforces MFA for; only these may self-reset their authenticator.
  const MFA_ENFORCED_ROLE_SET = new Set<string>([
    'President', 'Vice_President', 'Treasurer', 'Assistant_Treasurer', 'Secretary', 'Auditor'
  ]);

  // The President may reset another officer's or member's password; the Vice President may do so ONLY when delegated ('password_change').
  const canResetPasswords = currentRole === 'President' || hasDelegatedPasswordChange;

  const isRoleSeatUnavailable = (role: OfficerRole, exceptUserId?: string) =>
    role !== 'Board_Member' &&
    users.some(user => !user.isArchived && user.id !== exceptUserId && user.role === role);

  const handleAppointMember = async (memberId: string) => {
    if (!canAppointOfficers) return;
    if (onUpdateUserRole) {
      await onUpdateUserRole(memberId, appointRole);
    }
    setAppointingMemberId(null);
  };

  const handleCreateOfficerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onAddOfficer) return;
    const ok = await onAddOfficer({
      name: newOfficerName,
      username: newOfficerUsername,
      password: newOfficerPassword,
      role: newOfficerRole
    });
    if (ok) {
      setNewOfficerName('');
      setNewOfficerUsername('');
      setNewOfficerPassword('');
      setNewOfficerRole('Vice_President');
      setShowAddOfficerForm(false);
    }
  };

  // Search query for logs/roster
  const [logSearch, setLogSearch] = useState<string>('');

  // Presidential Turnover Form State
  const [turnoverNewPresId, setTurnoverNewPresId] = useState<string>('');
  const [turnoverDate, setTurnoverDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [turnoverOutgoingRole, setTurnoverOutgoingRole] = useState<'Member' | 'Vice_President' | 'Secretary' | 'Assistant_Secretary' | 'Board_Member' | 'Treasurer' | 'Assistant_Treasurer' | 'Auditor' | 'PIO' | 'None'>('Member');
  const [turnoverNotes, setTurnoverNotes] = useState<string>(
    '1. Formal turnover of the AFA general registry and resolutions book.\n2. Turned over bank accounts and the PHP balance.'
  );
  const [showTurnoverConfirm, setShowTurnoverConfirm] = useState<boolean>(false);
  const [turnoverConfirmationWord, setTurnoverConfirmationWord] = useState<string>('');
  const [turnoverError, setTurnoverError] = useState<string>('');

  const selectedNewPresName = users.find(u => u.id === turnoverNewPresId)?.name || '';

  const handleVerifyTurnover = () => {
    if (!turnoverNewPresId) {
      setTurnoverError('Please select a new President to receive the turnover.');
      return;
    }
    setTurnoverError('');
    setTurnoverConfirmationWord('');
    setShowTurnoverConfirm(true);
  };

  const handleExecuteTurnover = () => {
    if (turnoverConfirmationWord.toUpperCase() !== 'TURNOVER') return;
    if (onPresidentTurnover) {
      onPresidentTurnover(turnoverNewPresId, turnoverDate, turnoverNotes, turnoverOutgoingRole);
    }
    setShowTurnoverConfirm(false);
    setTurnoverNewPresId('');
  };

  // Meetings whose Secretary minutes are awaiting President approval.
  const pendingMinutesMeetings = meetings.filter(m => m.minutesApprovalStatus === 'Pending Approval');

  // Audited financial records awaiting the President's final approval (Auditor → President),
  // compiled by Type + Category so high-volume entries (e.g., Membership Dues) can be approved together.
  const auditedPendingTx = useMemo(
    () => getAuditedPendingPresidentTransactions(transactions),
    [transactions]
  );
  const auditedPendingGroups = useMemo(
    () => groupAuditedTransactionsForApproval(auditedPendingTx),
    [auditedPendingTx]
  );
  const pendingApprovalTotals = useMemo(() => {
    let totalIncome = 0;
    let totalExpense = 0;
    for (const tx of auditedPendingTx) {
      if (tx.type === 'income') totalIncome += Number(tx.amount) || 0;
      else totalExpense += Number(tx.amount) || 0;
    }
    return {
      totalIncome: Math.round(totalIncome * 100) / 100,
      totalExpense: Math.round(totalExpense * 100) / 100
    };
  }, [auditedPendingTx]);

  const canApproveFinancialRecords = Boolean(
    onPresidentApproveTransactionsBatch || onPresidentApproveTransaction
  );

  const toggleApprovalGroupExpanded = (groupKey: string) => {
    setExpandedApprovalGroups(prev => ({ ...prev, [groupKey]: !prev[groupKey] }));
  };

  const openGroupBatchApproval = (group: FinancialApprovalGroup) => {
    setBatchApprovalTarget({
      title: `${group.category} (${group.type === 'income' ? 'Income' : 'Expense'})`,
      subtitle: `${group.count} audited ${group.count === 1 ? 'record' : 'records'} compiled for approval`,
      groupLabel: group.category,
      transactions: group.transactions,
      totalIncome: group.type === 'income' ? group.totalAmount : 0,
      totalExpense: group.type === 'expense' ? group.totalAmount : 0,
      dateRange: formatApprovalDateRange(group.earliestDate, group.latestDate),
      auditors: group.auditors
    });
    setBatchApprovalRemarks('');
  };

  const openApproveAllBatch = () => {
    if (auditedPendingTx.length === 0) return;
    const dates = auditedPendingTx
      .map(tx => String(tx.date || '').slice(0, 10))
      .filter(Boolean)
      .sort();
    const auditors = Array.from(
      new Set(auditedPendingTx.map(tx => (tx.auditedBy || '').trim()).filter(Boolean))
    );
    setBatchApprovalTarget({
      title: 'All Audited Financial Records',
      subtitle: `${auditedPendingTx.length} audited ${auditedPendingTx.length === 1 ? 'record' : 'records'} across ${auditedPendingGroups.length} ${auditedPendingGroups.length === 1 ? 'group' : 'groups'}`,
      groupLabel: 'compiled financial',
      transactions: auditedPendingTx,
      totalIncome: pendingApprovalTotals.totalIncome,
      totalExpense: pendingApprovalTotals.totalExpense,
      dateRange: formatApprovalDateRange(dates[0] || '', dates[dates.length - 1] || ''),
      auditors
    });
    setBatchApprovalRemarks('');
  };

  const handleConfirmBatchApproval = () => {
    if (!batchApprovalTarget) return;
    const ids = batchApprovalTarget.transactions.map(tx => tx.id);
    const trimmedRemarks = batchApprovalRemarks.trim() || undefined;
    if (onPresidentApproveTransactionsBatch) {
      onPresidentApproveTransactionsBatch(ids, trimmedRemarks, batchApprovalTarget.groupLabel);
    } else if (onPresidentApproveTransaction) {
      ids.forEach(id => onPresidentApproveTransaction(id, trimmedRemarks));
    }
    setBatchApprovalTarget(null);
    setBatchApprovalRemarks('');
  };

  const activeOfficerUsers = useMemo(
    () =>
      users.filter(
        u =>
          !u.isArchived &&
          ['President', 'Vice_President', 'Secretary', 'Assistant_Secretary', 'Board_Member', 'Treasurer', 'Assistant_Treasurer', 'Auditor', 'PIO'].includes(u.role)
      ),
    [users]
  );
  const activeMemberUsers = useMemo(
    () =>
      users
        .filter(u => !u.isArchived && u.role === 'Member')
        .sort((a, b) => Number(Boolean(b.resetRequested)) - Number(Boolean(a.resetRequested)) || a.name.localeCompare(b.name)),
    [users]
  );
  const resetRequestedUserCount = useMemo(
    () => activeOfficerUsers.filter(u => u.resetRequested).length + activeMemberUsers.filter(u => u.resetRequested).length,
    [activeOfficerUsers, activeMemberUsers]
  );
  const matchesAdminUserQuery = (u: User, query: string) => {
    if (!query) return true;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      (u.name || '').toLowerCase().includes(q) ||
      (u.username || '').toLowerCase().includes(q) ||
      (u.role || '').toLowerCase().replace(/_/g, ' ').includes(q) ||
      (u.memberIdNumber || '').toLowerCase().includes(q) ||
      (u.farmLocation || '').toLowerCase().includes(q)
    );
  };
  const filteredAdminOfficers = useMemo(
    () =>
      activeOfficerUsers.filter(u => {
        if (adminUserAccountFilter === 'members') return false;
        if (adminUserAccountFilter === 'reset_requested' && !u.resetRequested) return false;
        return matchesAdminUserQuery(u, adminUserSearch);
      }),
    [activeOfficerUsers, adminUserAccountFilter, adminUserSearch]
  );
  const filteredAdminMembers = useMemo(
    () =>
      activeMemberUsers.filter(u => {
        if (adminUserAccountFilter === 'officers') return false;
        if (adminUserAccountFilter === 'reset_requested' && !u.resetRequested) return false;
        return matchesAdminUserQuery(u, adminUserSearch);
      }),
    [activeMemberUsers, adminUserAccountFilter, adminUserSearch]
  );

  const activeMembersList = members.filter(m => !m.isArchived);
  const totalMembers = activeMembersList.length;
  // "Active" means dues are settled for the current membership year.
  const activeMembers = activeMembersList.filter(m =>
    getDerivedMemberStatus(m, membershipPayments, membershipYear ?? new Date().getFullYear()) === 'Active'
  ).length;
  const pendingResolutions = resolutions.filter(r => r.status === 'Pending Approval');
  const currentBalance = transactions.reduce(
    (balance, transaction) => balance + (transaction.type === 'income' ? transaction.amount : -transaction.amount),
    0
  );

  const activeOfficerUser = (currentUserId ? users.find(u => u.id === currentUserId) : null)
    || (currentRole === 'President' ? users.find(u => u.role === 'President' || u.role?.toLowerCase() === 'president') : null)
    || (currentRole === 'Vice_President' ? users.find(u => u.role === 'Vice_President' || u.role?.toLowerCase() === 'vice_president') : null);
  const activeOfficerName = activeOfficerUser?.name
    || (currentRole === 'President' ? 'President' : 'Vice President');

  // Digital Trail (Audit Logs) Year Ending and Filtering
  const [selectedLogYear, setSelectedLogYear] = useState<string>('All');
  const [closedLogYears, setClosedLogYears] = useState<number[]>([2024]);
  useEffect(() => {
    let active = true;
    void getSecureItem<number[]>('bafa_closed_log_years').then((saved) => {
      if (active && Array.isArray(saved)) setClosedLogYears(saved);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  const [showSealConfirm, setShowSealConfirm] = useState<boolean>(false);
  const [sealYearInput, setSealYearInput] = useState<string>('');

  // Available years dynamically computed
  const availableYears = Array.from(
    new Set([
      2024, 2025, 2026,
      ...logs.map(log => new Date(log.timestamp).getFullYear())
    ])
  ).sort((a, b) => b - a);

  // Filter logs based on year and simple search
  const filteredLogs = logs.filter(log => {
    if (selectedLogYear !== 'All') {
      const logYear = new Date(log.timestamp).getFullYear().toString();
      if (logYear !== selectedLogYear) return false;
    }
    const searchLower = logSearch.toLowerCase();
    return (
      log.user.toLowerCase().includes(searchLower) ||
      log.action.toLowerCase().includes(searchLower) ||
      log.details.toLowerCase().includes(searchLower) ||
      log.role.toLowerCase().includes(searchLower)
    );
  });

  const handleSealLogYear = (yearToSeal: number) => {
    if (closedLogYears.includes(yearToSeal)) return;

    const updatedClosed = [...closedLogYears, yearToSeal];
    setClosedLogYears(updatedClosed);
    void setSecureItem('bafa_closed_log_years', updatedClosed).catch(() => undefined);

    const newLog: SystemLog = {
      id: `log-seal-${Date.now()}`,
      timestamp: new Date().toISOString(),
      user: activeOfficerName,
      role: currentRole,
      action: 'Sealed Digital Trail',
      details: `OFFICIAL YEAR-END SEALING: Officially sealed and cryptographically locked the general digital system audit trail for the year ${yearToSeal} by ${activeOfficerName}. No retroactive modifications permitted.`,
      syncStatus: 'synced',
      hash: '',
      previousHash: ''
    };

    if (onUpdateLogs) {
      const updatedLogs = buildAuditChain([newLog, ...logs]);
      onUpdateLogs(updatedLogs);
    }
  };

  const handleResetPasswordSubmit = (e: React.FormEvent, userId: string) => {
    e.preventDefault();
    if (!newPassword.trim()) return;
    // Do not reset yet: require the officer to re-enter their own password first.
    setStepUpUserId(userId);
    setStepUpPassword('');
    setStepUpError('');
  };

  const handleStepUpConfirm = async (e: React.FormEvent, userId: string) => {
    e.preventDefault();
    if (stepUpBusy) return;
    if (!stepUpPassword.trim()) {
      setStepUpError('Please enter your password to confirm.');
      return;
    }
    const trimmedNewPassword = newPassword.trim();
    if (onResetPassword) {
      setStepUpBusy(true);
      setStepUpError('');
      try {
        const outcome = await onResetPassword(userId, trimmedNewPassword, stepUpPassword);
        // Show the server's own reason for the rejection. The generic hint is only
        // a fallback for a caller that reports failure without a message.
        if (outcome && outcome.success === false) {
          setStepUpError(outcome.message || 'The password reset was rejected. Verify your password and try again.');
          return;
        }
      } finally {
        setStepUpBusy(false);
      }
    }
    setLastResetCredential({ userId, password: trimmedNewPassword });
    setCopiedResetPassword(false);
    setStepUpUserId(null);
    setStepUpPassword('');
    setStepUpError('');
    setEditingUserId(null);
    setNewPassword('');
  };

  const analyticsYear = new Date().getFullYear();
  const monthlyAnalytics = Array.from({ length: 12 }, (_, monthIndex) => ({
    month: new Date(analyticsYear, monthIndex, 1).toLocaleString('en-US', { month: 'short' }),
    income: 0,
    expenses: 0
  }));
  transactions.forEach(transaction => {
    if (!transaction.date?.startsWith(String(analyticsYear))) return;
    const monthIndex = Number(transaction.date.slice(5, 7)) - 1;
    if (monthIndex < 0 || monthIndex > 11) return;
    monthlyAnalytics[monthIndex][transaction.type === 'income' ? 'income' : 'expenses'] += Number(transaction.amount) || 0;
  });
  (livestockIgp?.sales || []).forEach(sale => {
    if (!sale.date?.startsWith(String(analyticsYear))) return;
    const monthIndex = Number(sale.date.slice(5, 7)) - 1;
    if (monthIndex >= 0 && monthIndex < 12) monthlyAnalytics[monthIndex].income += Number(sale.revenue) || 0;
  });
  (livestockIgp?.expenses || []).forEach(expense => {
    if (!expense.date?.startsWith(String(analyticsYear))) return;
    const monthIndex = Number(expense.date.slice(5, 7)) - 1;
    if (monthIndex >= 0 && monthIndex < 12) monthlyAnalytics[monthIndex].expenses += Number(expense.amount) || 0;
  });
  const analyticsIncome = monthlyAnalytics.reduce((total, month) => total + month.income, 0);
  const analyticsExpenses = monthlyAnalytics.reduce((total, month) => total + month.expenses, 0);

  const activityExpenseTotals = new Map<string, { name: string; expenses: number }>();
  transactions.filter(transaction =>
    transaction.type === 'expense' &&
    transaction.activityId &&
    transaction.date?.startsWith(String(analyticsYear))
  ).forEach(transaction => {
    const activity = activities.find(item => item.id === transaction.activityId);
    const entry = activityExpenseTotals.get(transaction.activityId!) || {
      name: activity?.title || 'Activity no longer listed',
      expenses: 0
    };
    entry.expenses += Number(transaction.amount) || 0;
    activityExpenseTotals.set(transaction.activityId!, entry);
  });
  const eventExpenseData = Array.from(activityExpenseTotals.values())
    .sort((left, right) => right.expenses - left.expenses)
    .slice(0, 8);

  const livestockExpenseTotals = new Map<string, number>();
  (livestockIgp?.expenses || []).filter(expense => expense.date?.startsWith(String(analyticsYear))).forEach(expense => {
    const label = `${expense.produce || 'Livestock'} · ${expense.category}`;
    livestockExpenseTotals.set(label, (livestockExpenseTotals.get(label) || 0) + (Number(expense.amount) || 0));
  });
  const livestockExpenseData = Array.from(livestockExpenseTotals, ([name, expenses]) => ({ name, expenses }))
    .sort((left, right) => right.expenses - left.expenses)
    .slice(0, 10);

  const fundSourceTotals = new Map<string, {
    name: string;
    balance?: number;
    allocated?: number;
    income: number;
    expenses: number;
    registered: boolean;
  }>();
  funds.forEach(fund => {
    fundSourceTotals.set(fund.id, {
      name: `${fund.code} · ${fund.name}`,
      balance: Number(fund.currentBalance) || 0,
      allocated: getInitialFund(fund),
      income: 0,
      expenses: 0,
      registered: true
    });
  });
  transactions.filter(transaction => transaction.fundSource?.trim()).forEach(transaction => {
    const source = transaction.fundSource!.trim();
    const normalizedSource = source.toLowerCase();
    const fund = funds.find(item =>
      [item.code, item.name]
        .map(value => value.trim().toLowerCase())
        .filter(Boolean)
        .some(value => normalizedSource.includes(value) || value.includes(normalizedSource))
    );
    const key = fund?.id || `source:${normalizedSource}`;
    const entry = fundSourceTotals.get(key) || {
      name: source,
      income: 0,
      expenses: 0,
      registered: false
    };
    entry[transaction.type === 'income' ? 'income' : 'expenses'] += Number(transaction.amount) || 0;
    fundSourceTotals.set(key, entry);
  });
  const fundSourceAnalytics = Array.from(fundSourceTotals.values())
    .sort((left, right) => {
      if (left.registered !== right.registered) return left.registered ? -1 : 1;
      return left.name.localeCompare(right.name);
    });
  const totalRegisteredFundBalance = funds.reduce((total, fund) => total + (Number(fund.currentBalance) || 0), 0);

  return (
    <div id="executive-view-container" className="flex flex-col space-y-5 text-[#2D3A22]">

      {/* EXECUTIVE HEADER */}
      <div className="bg-[#1B4332] text-[#F4EFE6] p-4 sm:p-5 rounded-3xl border border-[#143326] flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 shadow-md w-full max-w-full overflow-hidden">
        <div className="text-left min-w-0 w-full sm:w-auto">
          <h2 className="text-lg sm:text-2xl font-black font-display text-white flex flex-wrap items-center gap-2 leading-tight">
            <ShieldCheck className="w-6 h-6 text-[#D8F3DC] shrink-0" />
            <span className="break-words">
              {currentRole === 'President'
                ? 'President Dashboard'
                : 'Vice President Dashboard'}
            </span>
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto min-w-0">
          {onOpenReportModal && (
            <button
              id="executive-report-btn"
              type="button"
              onClick={onOpenReportModal}
              className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-black bg-[#2D6A4F] hover:bg-[#40916C] text-white border border-[#52B788] rounded-2xl shadow-sm transition-all cursor-pointer uppercase tracking-wider min-w-0"
            >
              <Printer className="w-4 h-4 text-[#D8F3DC] shrink-0" />
              <span className="truncate">Export Executive Report</span>
            </button>
          )}
          {currentRole === 'President' && (
            <button
              id="executive-archive-vault-btn"
              type="button"
              onClick={() => setShowArchiveVault(true)}
              className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-black bg-amber-700 hover:bg-amber-800 text-white border border-amber-400/60 rounded-2xl shadow-sm transition-all cursor-pointer uppercase tracking-wider min-w-0"
              title="Open centralized Archive Vault to restore or permanently delete archived records"
            >
              <Archive className="w-4 h-4 text-amber-200 shrink-0" />
              <span className="truncate">Archive Vault</span>
              {archivedVaultCount > 0 && (
                <span className="ml-0.5 inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full bg-amber-200 text-amber-950 text-[10px] font-black leading-none shrink-0">
                  {archivedVaultCount}
                </span>
              )}
            </button>
          )}
          <button
            ref={adminTasksTriggerRef}
            id="executive-admin-tasks-btn"
            type="button"
            onClick={() => {
              const now = Date.now();
              if (isAdminUnlocked && adminUnlockExpiresAt && now < adminUnlockExpiresAt) {
                lastAdminActivityTouchRef.current = now;
                setAdminUnlockExpiresAt(now + ADMIN_DESK_IDLE_LOCK_MS);
                setAdminLockRemainingMin(15);
              } else if (isAdminUnlocked) {
                lockAdminDesk();
              }
              setRequiresAdminTotp(false);
              setAdminPasswordInput('');
              setAdminTotpCode('');
              setAdminGateError('');
              setShowAdminTasksModal(true);
            }}
            title={
              isAdminUnlocked
                ? `Admin Desk unlocked (auto-locks in ${adminLockRemainingMin}m of inactivity)`
                : 'Open Admin Tasks'
            }
            className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-black bg-[#1B4332] hover:bg-[#2D6A4F] text-white border border-[#52B788] rounded-2xl shadow-sm transition-all cursor-pointer uppercase tracking-wider min-w-0"
          >
            <ShieldAlert className="w-4 h-4 text-[#D8F3DC] shrink-0" />
            <span className="truncate">Admin Tasks</span>
            {isAdminUnlocked && (
              <span
                className="w-2 h-2 rounded-full bg-emerald-400 shrink-0"
                title={`Unlocked • Auto-locks in ${adminLockRemainingMin}m`}
                aria-label="Admin Desk unlocked"
              />
            )}
            {currentRole === 'President' && delegationRequests.some(r => r.status === 'Pending') && (
              <span className="ml-0.5 inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full bg-amber-400 text-[#1B4332] text-[10px] font-black leading-none shrink-0">
                {delegationRequests.filter(r => r.status === 'Pending').length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* OVERVIEW SCOREBOARD */}
      {(() => {
        // Shared card style: same height/padding/layout for every box
        const card =
          "bg-white border border-[#E9E4D9] p-4 rounded-2xl shadow-sm text-left h-32 flex flex-col justify-between min-w-0";
        const clickable =
          " cursor-pointer transition-all group select-none hover:bg-[#FAF9F5]";
        const label =
          "text-[11px] font-bold uppercase tracking-wider leading-tight line-clamp-2";
        const value = "text-2xl font-black font-display truncate";

        return (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {/* Total Members */}
            <div className={card}>
              <div className="flex justify-between items-start gap-2 text-[#5D6B54]">
                <span className={label}>Total Members</span>
                <Users className="w-5 h-5 shrink-0 text-[#1B4332]" />
              </div>
              <div className={`${value} text-[#1B4332]`}>{totalMembers}</div>
            </div>

            {/* Association Funds */}
            {(() => {
              const fundNumber = totalRegisteredFundBalance.toLocaleString('en-US');
              const compactFundNumber = new Intl.NumberFormat('en-US', {
                notation: 'compact',
                maximumFractionDigits: 1
              }).format(totalRegisteredFundBalance);

              return (
                <button
                  type="button"
                  onClick={() => setShowFundBalanceModal(true)}
                  className={`${card}${clickable} w-full hover:border-[#1B4332] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]`}
                  title={`View exact fund balance: PHP ${fundNumber}`}
                  aria-label={`Fund balances: PHP ${compactFundNumber}. View exact amount.`}
                >
                  <div className="flex justify-between items-start gap-2 text-[#5D6B54]">
                    <span className="text-[10px] font-bold uppercase tracking-wider leading-tight line-clamp-2">
                      Fund Balances
                    </span>
                    <Coins className="w-5 h-5 shrink-0 text-[#E65100]" />
                  </div>
                  <div className="flex items-baseline gap-1 whitespace-nowrap text-[#1B4332]">
                    <span className="text-xs font-bold text-[#5D6B54]">PHP</span>
                    <span className="text-2xl font-black font-display tracking-tight tabular-nums">
                      {compactFundNumber}
                    </span>
                  </div>
                </button>
              );
            })()}

            {/* Assemblies */}
            <div
              onClick={() => setShowMeetingsModal(true)}
              className={`${card}${clickable} hover:border-[#1B4332]`}
            >
              <div className="flex justify-between items-start gap-2 text-[#5D6B54]">
                <span className={`${label} group-hover:text-[#1B4332]`}>General Assembly</span>
                <BookOpen className="w-5 h-5 shrink-0 text-[#0D47A1] group-hover:scale-110 transition-transform" />
              </div>
              <div className={`${value} text-[#1B4332] flex items-baseline gap-2`}>
                <span>{meetings.length}</span>
                <span className="text-[10px] font-bold text-[#0D47A1] hover:underline">View / Print</span>
              </div>
            </div>

            {/* Resolutions */}
            <div className={card}>
              <div className="flex justify-between items-start gap-2 text-[#5D6B54]">
                <span className={label}>Resolutions</span>
                <FileCheck className="w-5 h-5 shrink-0 text-[#E65100]" />
              </div>
              <div className={`${value} text-[#E65100]`}>{pendingResolutions.length}</div>
            </div>

            {/* Minutes for Approval (Secretary drafts → President approves) */}
            <div
              onClick={() => setShowMeetingsModal(true)}
              className={`${card}${clickable} hover:border-[#1B4332]`}
            >
              <div className="flex justify-between items-start gap-2 text-[#5D6B54]">
                <span className={`${label} group-hover:text-[#1B4332]`}>Minutes for Approval</span>
                <BookOpen className="w-5 h-5 shrink-0 text-purple-700 group-hover:scale-110 transition-transform" />
              </div>
              <div className={`${value} text-purple-700`}>{pendingMinutesMeetings.length}</div>
            </div>

            {/* Financial Approvals (Auditor → President) */}
            <div
              onClick={() => setShowFinancialApprovalsModal(true)}
              className={`${card}${clickable} hover:border-emerald-700`}
            >
              <div className="flex justify-between items-start gap-2 text-[#5D6B54]">
                <span className={`${label} group-hover:text-emerald-700`}>Financial Approvals</span>
                <Coins className="w-5 h-5 shrink-0 text-emerald-700 group-hover:scale-110 transition-transform" />
              </div>
              <div className={`${value} text-emerald-700 flex items-baseline gap-2`}>
                <span>{auditedPendingTx.length}</span>
                {auditedPendingGroups.length > 0 && (
                  <span className="text-[10px] font-bold text-[#5D6B54] truncate">
                    {auditedPendingGroups.length} {auditedPendingGroups.length === 1 ? 'group' : 'groups'}
                  </span>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      <section className="space-y-4 text-left" aria-labelledby="executive-analytics-title">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h3 id="executive-analytics-title" className="text-lg font-black text-[#1B4332]">Financial Analytics</h3>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-white border border-[#E9E4D9] p-4 rounded-2xl shadow-sm">
            <span className="text-[11px] font-bold text-[#5D6B54] uppercase tracking-wider">Income to date</span>
            <div className="mt-1 text-xl font-black font-mono text-emerald-700">PHP {analyticsIncome.toLocaleString('en-US')}</div>
          </div>
          <div className="bg-white border border-[#E9E4D9] p-4 rounded-2xl shadow-sm">
            <span className="text-[11px] font-bold text-[#5D6B54] uppercase tracking-wider">Expenses to date</span>
            <div className="mt-1 text-xl font-black font-mono text-rose-700">PHP {analyticsExpenses.toLocaleString('en-US')}</div>
          </div>
          <div className="bg-white border border-[#E9E4D9] p-4 rounded-2xl shadow-sm">
            <span className="text-[11px] font-bold text-[#5D6B54] uppercase tracking-wider">Net cash flow</span>
            <div className={`mt-1 text-xl font-black font-mono ${analyticsIncome - analyticsExpenses >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
              PHP {(analyticsIncome - analyticsExpenses).toLocaleString('en-US')}
            </div>
          </div>
        </div>

        <div className="bg-white border border-[#E9E4D9] rounded-2xl p-4 sm:p-5 shadow-sm">
          <h4 className="text-sm font-extrabold text-[#1B4332] mb-4">Monthly income and expenses</h4>
          <div className="h-[280px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyAnalytics} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E9E4D9" vertical={false} />
                <XAxis dataKey="month" tick={{ fill: '#5D6B54', fontSize: 11 }} />
                <YAxis tick={{ fill: '#5D6B54', fontSize: 10 }} tickFormatter={(value: number) => `₱${value >= 1000 ? `${(value / 1000).toFixed(0)}k` : value}`} />
                <Tooltip formatter={(value) => `PHP ${Number(value).toLocaleString('en-US')}`} />
                <Legend />
                <Bar dataKey="income" name="Income (Association + IGP)" fill="#2D6A4F" radius={[4, 4, 0, 0]} />
                <Bar dataKey="expenses" name="Expenses (Association + IGP)" fill="#D95D39" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {(() => {
          const compact = (v: number) =>
            new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(v);
          const peso = (v: number) => `PHP ${Number(v).toLocaleString('en-US')}`;
          const truncate = (s: string, max = 22) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
          const rowHeight = 36;
          const chartHeight = (n: number) => Math.max(180, n * rowHeight + 40);

          // Y-axis label: truncated text, full name on hover
          const CategoryTick = ({ x, y, payload }: any) => (
            <g transform={`translate(${x},${y})`}>
              <title>{payload.value}</title>
              <text
                x={0}
                y={0}
                dy={10}
                textAnchor="end"
                transform="rotate(-35)"
                fill="#5D6B54"
                fontSize={10}
              >
                {truncate(String(payload.value), 16)}
              </text>
            </g>
          );

          return (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {/* Expenses linked to events */}
              <div className="min-w-0 bg-white border border-[#E9E4D9] rounded-2xl p-4 sm:p-5 shadow-sm">
                <h4 className="text-sm font-extrabold text-[#1B4332] mb-3">Expenses linked to events</h4>
                {eventExpenseData.length ? (
                  <div className="w-full" style={{ height: chartHeight(eventExpenseData.length) }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={eventExpenseData}
                        layout="vertical"
                        margin={{ top: 4, right: 56, left: 4, bottom: 4 }}
                        barCategoryGap="25%"
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#E9E4D9" horizontal={false} />
                        <XAxis
                          type="number"
                          domain={[0, 'dataMax']}
                          tick={{ fill: '#5D6B54', fontSize: 10 }}
                          tickFormatter={(v: number) => `₱${compact(v)}`}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          type="category"
                          dataKey="name"
                          width={130}
                          tick={<CategoryTick />}
                          interval={0}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          cursor={{ fill: '#FAF9F5' }}
                          formatter={(v) => [peso(Number(v)), 'Event expenses']}
                          contentStyle={{ borderRadius: 12, border: '1px solid #E9E4D9', fontSize: 12 }}
                        />
                        <Bar dataKey="expenses" name="Event expenses" fill="#D97706" radius={[0, 4, 4, 0]} barSize={18}>
                          <LabelList
                            dataKey="expenses"
                            position="right"
                            formatter={(v: unknown) => `₱${compact(Number(v) || 0)}`}
                            style={{ fill: '#1B4332', fontSize: 10, fontWeight: 700 }}
                          />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <p className="py-12 text-center text-xs font-semibold text-[#85947E]">
                    No event-linked expenses recorded for {analyticsYear}.
                  </p>
                )}
              </div>

              {/* Livestock expenses */}
              {(() => {
                const PREVIEW_COUNT = 2;
                const sorted = [...livestockExpenseData].sort((a, b) => b.expenses - a.expenses);
                const total = sorted.reduce((sum, d) => sum + d.expenses, 0);
                const max = sorted[0]?.expenses || 1;
                const fmt = (v: number) => Number(v).toLocaleString('en-US');

                const preview = sorted.slice(0, PREVIEW_COUNT);
                const rest = sorted.slice(PREVIEW_COUNT);

                const renderRow = (item: (typeof sorted)[number]) => {
                  const share = total ? (item.expenses / total) * 100 : 0;
                  return (
                    <li key={item.name} title={`${item.name}: PHP ${fmt(item.expenses)}`}>
                      <div className="flex items-baseline justify-between gap-3 mb-1">
                        <span className="text-xs font-bold text-[#1B4332] truncate">{item.name}</span>
                        <span className="text-xs font-bold text-[#5D6B54] tabular-nums shrink-0">
                          PHP {fmt(item.expenses)}
                          <span className="ml-1 text-[10px] font-semibold text-[#85947E]">
                            {share.toFixed(1)}%
                          </span>
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-[#F1EDE3] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#8B5CF6]"
                          style={{ width: `${(item.expenses / max) * 100}%` }}
                        />
                      </div>
                    </li>
                  );
                };

                return (
                  <div className="min-w-0 bg-white border border-[#E9E4D9] rounded-2xl shadow-sm overflow-hidden">
                    <button
                      type="button"
                      onClick={() => rest.length && setLivestockOpen(o => !o)}
                      aria-expanded={livestockOpen}
                      aria-controls="livestock-expenses-panel"
                      disabled={!rest.length}
                      className="w-full flex items-start justify-between gap-3 p-4 sm:p-5 text-left hover:bg-[#FAF8F5] transition-colors disabled:cursor-default disabled:hover:bg-transparent"
                    >
                      <div className="min-w-0">
                        <h4 className="text-sm font-extrabold text-[#1B4332]">Livestock expenses</h4>
                        <p className="text-[11px] font-semibold text-[#85947E]">
                          {analyticsYear} · {sorted.length} {sorted.length === 1 ? 'category' : 'categories'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-[#5D6B54]">Total</div>
                          <div className="text-lg font-black font-display text-[#1B4332] tabular-nums">
                            PHP {fmt(total)}
                          </div>
                        </div>
                        {rest.length > 0 && (
                          <ChevronDown
                            size={16}
                            className={`text-[#1B4332] transition-transform duration-300 ${livestockOpen ? 'rotate-180' : ''}`}
                          />
                        )}
                      </div>
                    </button>

                    <div id="livestock-expenses-panel" className="px-4 sm:px-5 pb-4 sm:pb-5">
                      {sorted.length ? (
                        <>
                          <ul className="space-y-3">{preview.map(renderRow)}</ul>

                          {rest.length > 0 && (
                            <div
                              className={`grid transition-[grid-template-rows] duration-300 ease-in-out ${livestockOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
                                }`}
                            >
                              <div className="overflow-hidden">
                                <ul className="space-y-3 pt-3 max-h-[320px] overflow-y-auto pr-1">
                                  {rest.map(renderRow)}
                                </ul>
                              </div>
                            </div>
                          )}

                          {rest.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setLivestockOpen(o => !o)}
                              className="mt-3 text-[11px] font-bold text-[#5D6B54] hover:text-[#1B4332] transition-colors"
                            >
                              {livestockOpen ? 'Show less' : `Show ${rest.length} more`}
                            </button>
                          )}
                        </>
                      ) : (
                        <p className="py-12 text-center text-xs font-semibold text-[#85947E]">
                          No livestock expenses recorded for {analyticsYear}.
                        </p>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
          );
        })()}

        {/* Registered fund sources */}
        {(() => {
          const PREVIEW_COUNT = 2;
          const preview = fundSourceAnalytics.slice(0, PREVIEW_COUNT);
          const rest = fundSourceAnalytics.slice(PREVIEW_COUNT);

          const renderSource = (source: (typeof fundSourceAnalytics)[number]) => (
            <div key={source.name} className="rounded-xl border border-[#E9E4D9] bg-[#FAF8F5] p-3.5 space-y-2">
              <h5 className="text-xs font-extrabold text-[#1B4332] break-words">{source.name}</h5>
              {source.registered ? (
                <>
                  <div className="text-lg font-black font-mono text-[#1B4332]">
                    PHP {(source.balance || 0).toLocaleString('en-US')}
                  </div>
                  <p className="text-[10px] text-[#5D6B54]">
                    Current registered balance · Allocated PHP {(source.allocated || 0).toLocaleString('en-US')}
                  </p>
                </>
              ) : (
                <div className="text-sm font-black font-mono text-[#5D6B54]">
                  Recorded net flow: PHP {(source.income - source.expenses).toLocaleString('en-US')}
                </div>
              )}
              <div className="grid grid-cols-2 gap-2 text-[10px] font-bold">
                <span className="text-emerald-700">Income PHP {source.income.toLocaleString('en-US')}</span>
                <span className="text-rose-700">Expenses PHP {source.expenses.toLocaleString('en-US')}</span>
              </div>
            </div>
          );

          const gridClass = 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3';

          return (
            <div className="bg-white border border-[#E9E4D9] rounded-2xl shadow-sm overflow-hidden">
              <button
                type="button"
                onClick={() => rest.length && setFundSourcesOpen(o => !o)}
                aria-expanded={fundSourcesOpen}
                aria-controls="fund-sources-panel"
                disabled={!rest.length}
                className="w-full flex flex-wrap items-center justify-between gap-2 p-4 sm:p-5 text-left hover:bg-[#FAF8F5] transition-colors disabled:cursor-default disabled:hover:bg-transparent"
              >
                <h4 className="text-sm font-extrabold text-[#1B4332]">Registered fund sources</h4>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-black text-[#1B4332] bg-[#EAF4EC] px-3 py-1 rounded-full">
                    {funds.length} registered · {fundSourceAnalytics.length} sources tracked
                  </span>
                  {rest.length > 0 && (
                    <ChevronDown
                      size={16}
                      className={`text-[#1B4332] transition-transform duration-300 ${fundSourcesOpen ? 'rotate-180' : ''}`}
                    />
                  )}
                </div>
              </button>

              <div id="fund-sources-panel" className="px-4 sm:px-5 pb-4 sm:pb-5">
                {fundSourceAnalytics.length ? (
                  <>
                    <div className={gridClass}>{preview.map(renderSource)}</div>

                    {rest.length > 0 && (
                      <div
                        className={`grid transition-[grid-template-rows] duration-300 ease-in-out ${fundSourcesOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
                          }`}
                      >
                        <div className="overflow-hidden">
                          <div className={`${gridClass} pt-3`}>{rest.map(renderSource)}</div>
                        </div>
                      </div>
                    )}

                    {rest.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setFundSourcesOpen(o => !o)}
                        className="mt-3 text-[11px] font-bold text-[#5D6B54] hover:text-[#1B4332] transition-colors"
                      >
                        {fundSourcesOpen ? 'Show less' : `Show ${rest.length} more`}
                      </button>
                    )}
                  </>
                ) : (
                  <p className="py-8 text-center text-xs font-semibold text-[#85947E]">
                    No registered fund sources or attributed transactions yet.
                  </p>
                )}
              </div>
            </div>
          );
        })()}
      </section>

      {showAdminTasksModal && (
        <div
          className="fixed inset-0 z-[60] bg-[#0B1F17]/80 backdrop-blur-sm p-3 sm:p-5 flex items-center justify-center"
          onClick={closeAdminTasks}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="admin-tasks-modal-title"
            className="w-full max-w-6xl max-h-[94vh] bg-[#F7F4EF] rounded-3xl shadow-2xl overflow-hidden flex flex-col"
            onClick={(event) => {
              event.stopPropagation();
              touchAdminUnlock();
            }}
            onKeyDown={() => touchAdminUnlock()}
          >
            <div className="shrink-0 bg-[#1B4332] text-white p-4 sm:px-6 sm:py-4 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 id="admin-tasks-modal-title" className="text-base sm:text-lg font-black flex items-center gap-2">
                  <ShieldAlert className="w-5 h-5 text-[#D8F3DC] shrink-0" />
                  <span>Admin Tasks</span>
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {isAdminUnlocked && currentRole === 'President' && onDownloadBackup && (
                  <button
                    id="executive-download-backup-btn"
                    type="button"
                    onClick={onDownloadBackup}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-black bg-[#2D6A4F] hover:bg-[#40916C] text-white border border-[#52B788] rounded-xl transition-all cursor-pointer"
                    title="Download formatted JSON system backup"
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    <span>Export Backup</span>
                  </button>
                )}
                {isAdminUnlocked && currentRole === 'President' && onRestoreBackup && (
                  <>
                    <input
                      type="file"
                      ref={backupFileInputRef}
                      accept=".json,application/json"
                      className="hidden"
                      onChange={handleBackupFileSelect}
                    />
                    <button
                      id="executive-restore-backup-btn"
                      type="button"
                      onClick={() => backupFileInputRef.current?.click()}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-black bg-amber-700 hover:bg-amber-800 text-white border border-amber-500 rounded-xl transition-all cursor-pointer"
                      title="Load and restore an exported JSON backup into database"
                    >
                      <Upload className="w-4 h-4 shrink-0" />
                      <span>Load Backup</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={closeAdminTasks}
                  aria-label="Close admin tasks"
                  className="min-w-10 min-h-10 inline-flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              {backupRestoreError && (
                <p role="alert" className="w-full text-xs font-bold text-amber-100">{backupRestoreError}</p>
              )}
            </div>
            <div className="overflow-y-auto p-3 sm:p-5">
              <div className="order-2 grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-start">
                {/* OFFICER ROSTER & ROLE GOVERNANCE DESK */}
                <div id="officer-governance-card" className="self-start lg:col-span-12 bg-white border border-[#E9E4D9] rounded-3xl p-5 shadow-sm space-y-4 text-left">
                  <div className="border-b border-[#F0EBE1] pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-extrabold font-display text-[#1B4332] flex items-center gap-2">
                        <ShieldAlert className="w-5.5 h-5.5 text-[#1B4332]" />
                        <span>Admin Desk</span>
                      </h3>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
                      {isAdminUnlocked ? (
                        <>
                          <span
                            className="px-2.5 py-1 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-full text-[11px] font-bold"
                            title="Closing this dialog keeps the Admin Desk unlocked until you lock it or 15 minutes of inactivity pass"
                          >
                            Auto-locks in {adminLockRemainingMin}m
                          </span>
                          <button
                            type="button"
                            onClick={lockAdminDesk}
                            className="px-3 py-1 bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 rounded-full text-xs font-bold transition-all cursor-pointer flex items-center gap-1"
                          >
                            <Lock className="w-3.5 h-3.5 text-amber-700" />
                            <span>Lock Admin Desk</span>
                          </button>
                        </>
                      ) : null}

                      {isAdminUnlocked && canAppointOfficers && onAddOfficer && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextOpen = !showAddOfficerForm;
                            setShowAddOfficerForm(nextOpen);
                            if (nextOpen && !newOfficerPassword) {
                              setNewOfficerPassword(generateInitialPassword(newOfficerUsername || 'officer', newOfficerRole));
                            }
                          }}
                          className="px-3.5 py-1.5 bg-[#1B4332] hover:bg-[#2D6A4F] text-white rounded-full text-xs font-extrabold transition-all cursor-pointer shadow-xs"
                        >
                          {showAddOfficerForm ? 'Cancel' : '+ Add Officer Account'}
                        </button>
                      )}
                    </div>
                  </div>

                  {!isAdminUnlocked ? (
                    <div className="p-6 bg-[#FAF8F5] border-2 border-dashed border-[#D5CFC1] rounded-2xl flex flex-col items-center text-center space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center border border-amber-300 shadow-inner">
                        <Lock className="w-6 h-6" />
                      </div>
                      <div className="max-w-md space-y-1">
                        <h4 className="font-extrabold text-[#1B4332] text-sm">Dedicated Admin Security Gate</h4>
                        <p className="text-xs text-[#5D6B54]">
                          Re-enter your signed-in account password to open backup, delegated President access, and officer administration tools.
                        </p>
                      </div>
                      <form onSubmit={handleAdminPasswordSubmit} className="flex flex-col gap-2 w-full max-w-sm pt-2">
                        <input
                          type="text"
                          name="username"
                          autoComplete="username"
                          value={currentOfficerUsername}
                          readOnly
                          tabIndex={-1}
                          aria-hidden="true"
                          className="sr-only"
                        />
                        <input
                          ref={adminPasswordInputRef}
                          type="password"
                          autoComplete="current-password"
                          placeholder="Enter your account password"
                          value={adminPasswordInput}
                          onChange={(e) => setAdminPasswordInput(e.target.value)}
                          className="w-full px-3 py-2 text-xs bg-white border border-[#D5CFC1] rounded-xl font-mono text-[#1B4332] focus:outline-none focus:border-[#1B4332]"
                          required
                        />
                        {requiresAdminTotp && (
                          <input
                            type="text"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            placeholder="6-digit authenticator code"
                            value={adminTotpCode}
                            onChange={(e) => setAdminTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            className="w-full px-3 py-2 text-xs bg-white border border-[#D5CFC1] rounded-xl font-mono text-[#1B4332] focus:outline-none focus:border-[#1B4332]"
                            required
                            minLength={6}
                            maxLength={6}
                          />
                        )}
                        <button
                          type="submit"
                          disabled={isVerifyingAdminPassword || !onVerifyAdminPassword}
                          className="w-full px-4 py-2 bg-[#1B4332] hover:bg-[#2D6A4F] disabled:opacity-60 text-white text-xs font-bold rounded-xl whitespace-nowrap cursor-pointer transition-all"
                        >
                          {isVerifyingAdminPassword ? 'Verifying…' : requiresAdminTotp ? 'Verify & Open Admin Tasks' : 'Verify Password'}
                        </button>
                      </form>
                      {adminGateError && <p role="alert" className="text-xs font-bold text-rose-600">{adminGateError}</p>}
                    </div>
                  ) : (
                    <>
                      {isAdminUnlocked && currentRole === 'President' && (
                        (() => {
                          const presUser = (currentUserId ? users.find(u => u.id === currentUserId) : null)
                            || users.find(u => u.role === 'President')
                            || users.find(u => u.role?.toLowerCase() === 'president');
                          const isMfaEnrolled = Boolean(presUser?.mfaEnabled || presUser?.totpSecret);
                          return (
                              <div className="bg-[#FAF8F5] border border-[#D5CFC1] rounded-2xl p-4 flex flex-col justify-between gap-3 text-xs">
                                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                                  <div className="space-y-0.5">
                                    <span className="font-extrabold text-[#1B4332] flex items-center gap-1.5">
                                      <ShieldCheck className="w-4 h-4 text-emerald-700" />
                                      President Two-Factor Authentication (TOTP MFA) — Enforced
                                    </span>
                                    <p className="text-[11px] text-[#5D6B54]">
                                      2FA is permanently enforced on the President account. An authenticator app (Google Authenticator, Microsoft Authenticator, etc.) is required at every login.
                                    </p>
                                  </div>
                                  <span className="px-3 py-1.5 rounded-xl font-bold text-xs border border-emerald-300 bg-emerald-50 text-emerald-800 shrink-0">
                                    ✓ Enforced &amp; Active
                                  </span>
                                </div>
                                {isMfaEnrolled ? (
                                  <div className="p-3 bg-white border border-[#D5CFC1] rounded-xl text-[11px] space-y-1.5">
                                    <span className="text-[10px] font-bold uppercase text-[#4A5F57] block">Authenticator Status (TOTP):</span>
                                    <p className="text-[11px] text-emerald-800 font-semibold">
                                      An authenticator app is enrolled and active on this account. For security, the TOTP secret key is stored server-side and never displayed after enrollment.
                                    </p>
                                  </div>
                                ) : (
                                  <div className="p-3 bg-white border border-[#D5CFC1] rounded-xl text-[11px] space-y-1.5">
                                    <span className="text-[10px] font-bold uppercase text-[#4A5F57] block">Authenticator Status (TOTP):</span>
                                    <p className="text-[11px] text-amber-700 font-semibold">
                                      No authenticator enrolled yet. Sign in online once to complete 2FA enrollment — a unique secret will be generated then.
                                    </p>
                                  </div>
                                )}
                              </div>
                            );
                          })()
                        )}

                      {isAdminUnlocked && onRequestDelegation && onReviewDelegation && onRevokeDelegation && onRefreshDelegations && (
                        <DelegationAccessPanel
                          currentRole={currentRole}
                          currentUserId={currentUserId}
                          users={users}
                          requests={delegationRequests}
                          isOnline={isOnline}
                          isRefreshing={isRefreshingDelegations}
                          onRefresh={onRefreshDelegations}
                          onRequest={onRequestDelegation}
                          onReview={onReviewDelegation}
                          onRevoke={onRevokeDelegation}
                        />
                      )}

                      {canAppointOfficers && showAddOfficerForm && (
                        <form onSubmit={handleCreateOfficerSubmit} className="bg-[#FAF8F5] border-2 border-[#1B4332]/20 rounded-2xl p-4 space-y-3 animate-fade-in">
                          <div className="flex items-center justify-between">
                            <h4 className="text-xs font-extrabold text-[#1B4332] uppercase tracking-wider">
                              Create New Officer Account
                            </h4>
                            <button
                              ref={adminTasksCloseRef}
                              type="button"
                              onClick={() => setNewOfficerPassword(generateInitialPassword(newOfficerUsername || 'officer', newOfficerRole))}
                              className="text-[11px] font-bold text-[#2D6A4F] hover:underline cursor-pointer"
                            >
                              Generate Strong Password
                            </button>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                            <div>
                              <label className="block text-[10px] font-extrabold text-[#4F5E46] uppercase mb-1">Full Name</label>
                              <input
                                type="text"
                                required
                                placeholder="e.g. Juan Dela Cruz"
                                value={newOfficerName}
                                onChange={(e) => setNewOfficerName(e.target.value)}
                                className="w-full px-3 py-2 text-xs bg-white border border-[#D5CFC1] rounded-xl font-bold text-[#1B4332] focus:outline-none focus:border-[#1B4332]"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-extrabold text-[#4F5E46] uppercase mb-1">Governance Role</label>
                              <select
                                value={newOfficerRole}
                                onChange={(e) => setNewOfficerRole(e.target.value as OfficerRole)}
                                className="w-full px-3 py-2 text-xs bg-white border border-[#D5CFC1] rounded-xl font-bold text-[#1B4332] focus:outline-none focus:border-[#1B4332]"
                              >
                                <option value="Vice_President" disabled={isRoleSeatUnavailable('Vice_President')}>Vice President{isRoleSeatUnavailable('Vice_President') ? ' (Filled)' : ''}</option>
                                <option value="Secretary" disabled={isRoleSeatUnavailable('Secretary')}>Secretary{isRoleSeatUnavailable('Secretary') ? ' (Filled)' : ''}</option>
                                <option value="Assistant_Secretary" disabled={isRoleSeatUnavailable('Assistant_Secretary')}>Assistant Secretary{isRoleSeatUnavailable('Assistant_Secretary') ? ' (Filled)' : ''}</option>
                                <option value="Board_Member">Board Member</option>
                                <option value="Treasurer" disabled={isRoleSeatUnavailable('Treasurer')}>Treasurer{isRoleSeatUnavailable('Treasurer') ? ' (Filled)' : ''}</option>
                                <option value="Assistant_Treasurer" disabled={isRoleSeatUnavailable('Assistant_Treasurer')}>Assistant Treasurer{isRoleSeatUnavailable('Assistant_Treasurer') ? ' (Filled)' : ''}</option>
                                <option value="Auditor" disabled={isRoleSeatUnavailable('Auditor')}>Auditor{isRoleSeatUnavailable('Auditor') ? ' (Filled)' : ''}</option>
                                <option value="PIO" disabled={isRoleSeatUnavailable('PIO')}>PIO{isRoleSeatUnavailable('PIO') ? ' (Filled)' : ''}</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[10px] font-extrabold text-[#4F5E46] uppercase mb-1">Username</label>
                              <input
                                type="text"
                                required
                                placeholder="e.g. secretary"
                                value={newOfficerUsername}
                                onChange={(e) => setNewOfficerUsername(e.target.value)}
                                className="w-full px-3 py-2 text-xs bg-white border border-[#D5CFC1] rounded-xl font-mono font-bold text-[#1B4332] focus:outline-none focus:border-[#1B4332]"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-extrabold text-[#4F5E46] uppercase mb-1">Initial Password</label>
                              <input
                                type="text"
                                required
                                placeholder="12+ chars, upper/lower/num/symbol"
                                value={newOfficerPassword}
                                onChange={(e) => setNewOfficerPassword(e.target.value)}
                                className="w-full px-3 py-2 text-xs bg-white border border-[#D5CFC1] rounded-xl font-mono font-bold text-[#1B4332] focus:outline-none focus:border-[#1B4332]"
                              />
                            </div>
                          </div>
                          <div className="flex justify-end gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setShowAddOfficerForm(false)}
                              className="px-4 py-1.5 bg-white border border-[#D5CFC1] text-[#5D6B54] text-xs font-bold rounded-xl cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              className="px-4 py-1.5 bg-[#1B4332] hover:bg-[#2D6A4F] text-white text-xs font-extrabold rounded-xl cursor-pointer shadow-xs"
                            >
                              Save & Provision Officer
                            </button>
                          </div>
                        </form>
                      )}

                      {/* User Accounts Search & Filter Toolbar */}
                      <div className="bg-[#FAF8F5] border border-[#E9E4D9] rounded-2xl p-3 space-y-2.5">
                        <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                          <div className="relative flex-1">
                            <Search className="w-4 h-4 text-[#5D6B54] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                            <input
                              type="text"
                              value={adminUserSearch}
                              onChange={(e) => setAdminUserSearch(e.target.value)}
                              placeholder="Search users by name, @username, role, Member ID, or Sitio..."
                              aria-label="Filter user accounts"
                              className="w-full pl-9 pr-8 py-2 text-xs bg-white border border-[#D5CFC1] rounded-xl font-semibold text-[#1B4332] placeholder:text-[#7B8B74] focus:outline-none focus:border-[#1B4332]"
                            />
                            {adminUserSearch && (
                              <button
                                type="button"
                                onClick={() => setAdminUserSearch('')}
                                aria-label="Clear user search"
                                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#5D6B54] hover:text-[#1B4332] cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter users by account type">
                            {([
                              { key: 'all' as const, label: `All (${activeOfficerUsers.length + activeMemberUsers.length})` },
                              { key: 'officers' as const, label: `Officers (${activeOfficerUsers.length})` },
                              { key: 'members' as const, label: `Members (${activeMemberUsers.length})` },
                              { key: 'reset_requested' as const, label: `Reset Requests (${resetRequestedUserCount})` }
                            ]).map((tab) => {
                              const isActive = adminUserAccountFilter === tab.key;
                              const isAlert = tab.key === 'reset_requested' && resetRequestedUserCount > 0 && !isActive;
                              return (
                                <button
                                  key={tab.key}
                                  type="button"
                                  aria-pressed={isActive}
                                  onClick={() => setAdminUserAccountFilter(tab.key)}
                                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border transition-all cursor-pointer whitespace-nowrap ${
                                    isActive
                                      ? 'bg-[#1B4332] text-white border-[#1B4332] shadow-xs'
                                      : isAlert
                                        ? 'bg-[#FFF3E0] text-[#B45309] border-[#FFB300] hover:bg-[#FFE8C2]'
                                        : 'bg-white text-[#4F5E46] border-[#D5CFC1] hover:bg-[#EAF4EC]'
                                  }`}
                                >
                                  {tab.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        {(adminUserSearch.trim() !== '' || adminUserAccountFilter !== 'all') && (
                          <div className="flex items-center justify-between text-[11px] text-[#5D6B54] px-0.5">
                            <span>
                              Showing <strong className="text-[#1B4332]">{filteredAdminOfficers.length + filteredAdminMembers.length}</strong> matching account{(filteredAdminOfficers.length + filteredAdminMembers.length) === 1 ? '' : 's'}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setAdminUserSearch('');
                                setAdminUserAccountFilter('all');
                              }}
                              className="font-bold text-[#1B4332] hover:underline cursor-pointer"
                            >
                              Clear filters
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Officers Roster List */}
                      {adminUserAccountFilter !== 'members' && (
                      <div className="space-y-3">
                        <h4 className="text-xs font-extrabold text-[#4F5E46] uppercase tracking-wider">
                          Association Officers ({filteredAdminOfficers.length}{filteredAdminOfficers.length !== activeOfficerUsers.length ? ` of ${activeOfficerUsers.length}` : ''})
                        </h4>

                        {filteredAdminOfficers.length === 0 ? (
                          <div className="p-4 rounded-2xl border border-dashed border-[#D5CFC1] bg-[#FAF8F5] text-center text-xs text-[#5D6B54] font-semibold">
                            No officer accounts match the current filter.
                          </div>
                        ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                          {filteredAdminOfficers.map((officer) => {
                            const isEditingRole = editingRoleOfficerId === officer.id;
                            const isEditingPass = editingUserId === officer.id;
                            // Whether THIS officer row is the President (protected account)
                            const isTargetPresident = officer.role === 'President';

                            // Authority rules:
                            //  - The President and Vice President may reset another officer's password.
                            //  - Nobody may reset the President's own password from this desk.
                            //  - The President, or a Vice President with active 'password_change' delegation, may reset another officer's password.
                            //  - Nobody may reset or change the President's password from a Vice President session.
                            //  - Only the President may reassign roles or delete officers.
                            const canResetThisOfficer = canResetPasswords && !isTargetPresident;
                            const canChangePresidentOwnPassword = isTargetPresident && currentRole === 'President';
                            const canManageThisOfficer = canAppointOfficers && !isTargetPresident;

                            return (
                              <div
                                key={officer.id}
                                className="p-4 rounded-2xl border border-[#E9E4D9] bg-[#FAF8F5] text-left transition-all space-y-3 flex flex-col justify-between"
                              >
                                <div className="space-y-2">
                                  <div className="flex justify-between items-start gap-2">
                                    <div>
                                      <span className="inline-block text-[10px] font-extrabold font-mono uppercase tracking-wider px-2 py-0.5 rounded-md bg-[#1B4332] text-white">
                                        {officer.role.replace('_', ' ')}
                                      </span>
                                      <h4 className="font-extrabold text-sm text-[#1B4332] mt-1.5">{officer.name}</h4>
                                      <p className="text-[11px] text-[#5D6B54] font-mono">@{officer.username}</p>
                                    </div>
                                    {isTargetPresident && (
                                      <div className="flex items-center gap-1.5">
                                        <span className="text-[9px] bg-amber-100 text-amber-900 border border-amber-300 px-2 py-0.5 rounded-full font-bold">
                                          Chief Executive
                                        </span>
                                        <span className="text-[9px] font-bold px-2 py-0.5 rounded-full border bg-emerald-50 text-emerald-800 border-emerald-300" title="2FA is required for President sign-in">
                                          ✓ 2FA Enforced
                                        </span>
                                      </div>
                                    )}
                                  </div>

                                  {/* Inline Role Changer */}
                                  {isEditingRole && canManageThisOfficer && (
                                    <div className="bg-white p-2.5 rounded-xl border border-[#D5CFC1] space-y-2 animate-fade-in">
                                      <label className="block text-[10px] font-bold text-[#4F5E46] uppercase">Select New Governance Role:</label>
                                      <select
                                        value={selectedNewRole}
                                        onChange={(e) => setSelectedNewRole(e.target.value as any)}
                                        className="w-full text-xs font-bold p-1.5 rounded-lg border border-slate-300 bg-slate-50 text-slate-800"
                                      >
                                        <option value="Vice_President" disabled={isRoleSeatUnavailable('Vice_President', officer.id)}>Vice President{isRoleSeatUnavailable('Vice_President', officer.id) ? ' (Filled)' : ''}</option>
                                        <option value="Secretary" disabled={isRoleSeatUnavailable('Secretary', officer.id)}>Secretary{isRoleSeatUnavailable('Secretary', officer.id) ? ' (Filled)' : ''}</option>
                                        <option value="Assistant_Secretary" disabled={isRoleSeatUnavailable('Assistant_Secretary', officer.id)}>Assistant Secretary{isRoleSeatUnavailable('Assistant_Secretary', officer.id) ? ' (Filled)' : ''}</option>
                                        <option value="Board_Member">Board Member</option>
                                        <option value="Treasurer" disabled={isRoleSeatUnavailable('Treasurer', officer.id)}>Treasurer{isRoleSeatUnavailable('Treasurer', officer.id) ? ' (Filled)' : ''}</option>
                                        <option value="Assistant_Treasurer" disabled={isRoleSeatUnavailable('Assistant_Treasurer', officer.id)}>Assistant Treasurer{isRoleSeatUnavailable('Assistant_Treasurer', officer.id) ? ' (Filled)' : ''}</option>
                                        <option value="Auditor" disabled={isRoleSeatUnavailable('Auditor', officer.id)}>Auditor{isRoleSeatUnavailable('Auditor', officer.id) ? ' (Filled)' : ''}</option>
                                        <option value="PIO" disabled={isRoleSeatUnavailable('PIO', officer.id)}>PIO{isRoleSeatUnavailable('PIO', officer.id) ? ' (Filled)' : ''}</option>
                                        <option value="Member">Demote to Member</option>
                                      </select>
                                      <div className="flex gap-2">
                                        <button
                                          type="button"
                                          onClick={() => setEditingRoleOfficerId(null)}
                                          className="flex-1 py-1 text-[10px] font-bold bg-slate-100 text-slate-600 rounded-lg hover:bg-slate-200 cursor-pointer"
                                        >
                                          Cancel
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            if (onUpdateUserRole) {
                                              onUpdateUserRole(officer.id, selectedNewRole);
                                            }
                                            setEditingRoleOfficerId(null);
                                          }}
                                          className="flex-1 py-1 text-[10px] font-bold bg-[#1B4332] text-white rounded-lg hover:bg-[#2D6A4F] cursor-pointer"
                                        >
                                          Save Role
                                        </button>
                                      </div>
                                    </div>
                                  )}

                                  {/* Inline Password Reset Form */}
                                  {isEditingPass && (canResetThisOfficer || canChangePresidentOwnPassword) && stepUpUserId !== officer.id && (
                                    <form onSubmit={(e) => handleResetPasswordSubmit(e, officer.id)} className="bg-white p-2.5 rounded-xl border border-[#E9E4D9] space-y-2 animate-fade-in">
                                      <label className="block text-[10px] font-extrabold text-[#4F5E46] uppercase">New Officer Password:</label>
                                      <input
                                        type="text"
                                        required
                                        placeholder="e.g. afa2026"
                                        value={newPassword}
                                        onChange={(e) => setNewPassword(e.target.value)}
                                        className="w-full px-2 py-1 text-xs bg-[#FAF8F5] border border-[#D5CFC1] rounded-lg font-mono font-bold text-[#1B4332] focus:outline-none"
                                      />
                                      <div className="flex gap-2">
                                        <button
                                          type="button"
                                          onClick={() => setEditingUserId(null)}
                                          className="flex-1 py-1 bg-white border border-[#D5CFC1] text-[#85947E] text-[10px] font-bold rounded-lg cursor-pointer text-center"
                                        >
                                          Cancel
                                        </button>
                                        <button
                                          type="submit"
                                          className="flex-1 py-1 bg-[#1B4332] text-white text-[10px] font-extrabold rounded-lg cursor-pointer text-center"
                                        >
                                          Save Pass
                                        </button>
                                      </div>
                                    </form>
                                  )}

                                  {/* Step-up confirmation: re-enter the officer's own password before applying the reset */}
                                  {isEditingPass && (canResetThisOfficer || canChangePresidentOwnPassword) && stepUpUserId === officer.id && (
                                      <form onSubmit={(e) => handleStepUpConfirm(e, officer.id)} className="bg-[#FFF7ED] p-2.5 rounded-xl border border-[#F0C08A] space-y-2 animate-fade-in">
                                        <p className="text-[10px] font-extrabold text-[#8A4B08] uppercase flex items-center gap-1">
                                          <ShieldAlert className="w-3.5 h-3.5" />
                                          Confirm your own password to authorize this reset
                                        </p>
                                        <input
                                          type="text"
                                          name="username"
                                          autoComplete="username"
                                          value={currentOfficerUsername}
                                          readOnly
                                          tabIndex={-1}
                                          aria-hidden="true"
                                          className="sr-only"
                                        />
                                        <input
                                          type="password"
                                          required
                                          autoComplete="current-password"
                                          placeholder="Your password"
                                          value={stepUpPassword}
                                          onChange={(e) => setStepUpPassword(e.target.value)}
                                          disabled={stepUpBusy}
                                          className="w-full px-2 py-1 text-xs bg-white border border-[#F0C08A] rounded-lg font-mono font-bold text-[#1B4332] focus:outline-none disabled:opacity-60"
                                        />
                                        {stepUpError && <p role="alert" className="text-[10px] font-bold text-[#B42318]">{stepUpError}</p>}
                                        <div className="flex gap-2">
                                          <button
                                            type="button"
                                            disabled={stepUpBusy}
                                            onClick={() => { setStepUpUserId(null); setStepUpPassword(''); setStepUpError(''); }}
                                            className="flex-1 py-1 bg-white border border-[#F0C08A] text-[#8A4B08] text-[10px] font-bold rounded-lg cursor-pointer text-center disabled:opacity-60"
                                          >
                                            Back
                                          </button>
                                          <button
                                            type="submit"
                                            disabled={stepUpBusy}
                                            className="flex-1 py-1 bg-[#B42318] text-white text-[10px] font-extrabold rounded-lg cursor-pointer text-center disabled:opacity-60"
                                          >
                                            {stepUpBusy ? 'Resetting…' : 'Confirm Reset'}
                                          </button>
                                        </div>
                                      </form>
                                    )}

                                  {/* Two-factor reset: confirms the acting officer's password, then
                          destroys the target's authenticator so it re-enrols at next sign-in. */}
                                  {mfaResetTarget === officer.id && (
                                    <form
                                      onSubmit={async (e) => {
                                        e.preventDefault();
                                        if (!onResetMfa || mfaResetBusy) return;
                                        setMfaResetBusy(true);
                                        setMfaResetError('');
                                        const result = await onResetMfa(officer.id, mfaResetPassword);
                                        setMfaResetBusy(false);
                                        if (!result.success) {
                                          setMfaResetError(result.message || 'The two-factor reset was rejected.');
                                          return;
                                        }
                                        setMfaResetTarget(null);
                                        setMfaResetPassword('');
                                        setMfaResetDone(officer.id);
                                      }}
                                      className="bg-[#FFF7ED] p-2.5 rounded-xl border border-[#F0C08A] space-y-2 animate-fade-in"
                                    >
                                      <p className="text-[10px] font-extrabold text-[#8A4B08] uppercase flex items-center gap-1">
                                        <ShieldAlert className="w-3.5 h-3.5" />
                                        Reset {officer.name}&apos;s authenticator
                                      </p>
                                      <p className="text-[10px] text-[#8A4B08] leading-relaxed">
                                        The current authenticator key is destroyed. This officer gets a fresh key when they open the sign-in screen,
                                        so confirm their identity before continuing.
                                      </p>
                                      <input
                                        type="text"
                                        name="username"
                                        autoComplete="username"
                                        value={currentOfficerUsername}
                                        readOnly
                                        tabIndex={-1}
                                        aria-hidden="true"
                                        className="sr-only"
                                      />
                                      <input
                                        type="password"
                                        required
                                        autoComplete="current-password"
                                        placeholder="Your password"
                                        value={mfaResetPassword}
                                        onChange={(e) => setMfaResetPassword(e.target.value)}
                                        className="w-full px-2 py-1 text-xs bg-white border border-[#F0C08A] rounded-lg font-mono font-bold text-[#1B4332] focus:outline-none"
                                      />
                                      {mfaResetError && <p role="alert" className="text-[10px] font-bold text-[#B42318]">{mfaResetError}</p>}
                                      <div className="flex gap-2">
                                        <button
                                          type="button"
                                          onClick={() => { setMfaResetTarget(null); setMfaResetPassword(''); setMfaResetError(''); }}
                                          className="flex-1 py-1 bg-white border border-[#F0C08A] text-[#8A4B08] text-[10px] font-bold rounded-lg cursor-pointer text-center"
                                        >
                                          Back
                                        </button>
                                        <button
                                          type="submit"
                                          disabled={mfaResetBusy}
                                          className="flex-1 py-1 bg-[#B42318] text-white text-[10px] font-extrabold rounded-lg cursor-pointer text-center disabled:opacity-60"
                                        >
                                          {mfaResetBusy ? 'Resetting…' : 'Reset 2FA'}
                                        </button>
                                      </div>
                                    </form>
                                  )}

                                  {mfaResetDone === officer.id && (
                                    <div className="bg-emerald-50 border border-emerald-300 p-2.5 rounded-xl text-[10px] font-bold text-emerald-900 flex items-start justify-between gap-2 animate-fade-in">
                                      <span className="flex items-center gap-1">
                                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                                        Authenticator reset. {officer.name} must enrol a new authenticator at next sign-in.
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => setMfaResetDone(null)}
                                        className="text-[10px] font-bold text-slate-500 hover:text-slate-800 cursor-pointer shrink-0"
                                      >
                                        Dismiss
                                      </button>
                                    </div>
                                  )}

                                  {lastResetCredential?.userId === officer.id && (
                                    <div className="bg-emerald-50 border border-emerald-300 p-2.5 rounded-xl space-y-2 animate-fade-in">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-[10px] font-extrabold text-emerald-900 uppercase flex items-center gap-1">
                                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                                          New Officer Password Active
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => setLastResetCredential(null)}
                                          className="text-[10px] font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                                        >
                                          Dismiss
                                        </button>
                                      </div>
                                      <div className="bg-white border border-emerald-200 px-2.5 py-1.5 rounded-lg font-mono text-xs font-black text-[#1B4332] select-all break-all">
                                        {lastResetCredential.password}
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          void navigator.clipboard.writeText(lastResetCredential.password);
                                          setCopiedResetPassword(true);
                                        }}
                                        className="w-full py-1.5 bg-[#1B4332] hover:bg-[#2D6A4F] text-white text-[10px] font-extrabold rounded-lg cursor-pointer text-center transition-all"
                                      >
                                        {copiedResetPassword ? '✓ Copied to Clipboard!' : 'Copy New Password'}
                                      </button>
                                    </div>
                                  )}
                                </div>

                                {/* Action Buttons for Officer */}
                                <div className="pt-2 border-t border-[#E9E4D9] flex flex-wrap items-center gap-1.5 justify-between">
                                  <div className="flex items-center gap-1">
                                    {canResetThisOfficer ? (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setLastResetCredential(null);
                                          setEditingUserId(officer.id);
                                          setNewPassword(generateInitialPassword(officer.username, officer.role));
                                        }}
                                        className="px-2 py-1 text-[10px] font-bold bg-white border border-[#D5CFC1] text-[#1B4332] rounded-lg hover:bg-[#F2EFE9] flex items-center gap-1 cursor-pointer"
                                        title="Reset password"
                                      >
                                        <KeyRound className="w-3 h-3 text-[#E65100]" />
                                        <span>Reset</span>
                                      </button>
                                      ) : canChangePresidentOwnPassword ? (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setLastResetCredential(null);
                                            setEditingUserId(officer.id);
                                            setNewPassword(generateInitialPassword(officer.username, officer.role));
                                          }}
                                          className="px-2 py-1 text-[10px] font-bold bg-amber-50 border border-amber-300 text-amber-900 rounded-lg hover:bg-amber-100 flex items-center gap-1 cursor-pointer"
                                          title="Change President password with step-up verification"
                                        >
                                          <KeyRound className="w-3 h-3 text-[#E65100]" />
                                          <span>Change Pass</span>
                                        </button>
                                      ) : null}

                                    {onResetMfa && !isTargetPresident && (canResetThisOfficer || (currentUserId === officer.id && MFA_ENFORCED_ROLE_SET.has(officer.role))) && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setMfaResetDone(null);
                                          setMfaResetPassword('');
                                          setMfaResetError('');
                                          setMfaResetTarget(officer.id);
                                        }}
                                        className="px-2 py-1 text-[10px] font-bold bg-white border border-[#D5CFC1] text-[#1B4332] rounded-lg hover:bg-[#F2EFE9] flex items-center gap-1 cursor-pointer"
                                        title="Reset two-factor authentication (lost or replaced phone)"
                                      >
                                        <ShieldAlert className="w-3 h-3 text-[#B42318]" />
                                        <span>Reset 2FA</span>
                                      </button>
                                    )}

                                    {canManageThisOfficer && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingRoleOfficerId(officer.id);
                                          setSelectedNewRole(officer.role as any);
                                        }}
                                        className="px-2 py-1 text-[10px] font-bold bg-white border border-[#D5CFC1] text-[#1B4332] rounded-lg hover:bg-[#F2EFE9] flex items-center gap-1 cursor-pointer"
                                        title="Modify or reassign role"
                                      >
                                        <Shield className="w-3 h-3 text-emerald-700" />
                                        <span>Role</span>
                                      </button>
                                    )}
                                  </div>

                                  {canManageThisOfficer ? (
                                    officer.isArchived ? (
                                      <button
                                        type="button"
                                        onClick={() => onToggleArchiveUser?.(officer.id, false)}
                                        className="px-2.5 py-1 text-[10px] font-bold bg-emerald-50 border border-emerald-300 text-emerald-800 hover:bg-emerald-100 rounded-lg flex items-center gap-1 transition-all cursor-pointer shadow-xs"
                                        title="Restore archived officer account"
                                      >
                                        <ArchiveRestore className="w-3 h-3 text-emerald-700" />
                                        <span>Restore</span>
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setUserToArchive(officer)}
                                        className="px-2.5 py-1 text-[10px] font-bold bg-amber-50 border border-amber-300 text-amber-900 hover:bg-amber-100 rounded-lg flex items-center gap-1 transition-all cursor-pointer shadow-xs"
                                        title="Archive officer account (pauses sign-in; permanently delete via Archive Vault)"
                                      >
                                        <Archive className="w-3 h-3 text-amber-800" />
                                        <span>Archive Officer</span>
                                      </button>
                                    )
                                  ) : (
                                    <span className="text-[10px] text-slate-400 font-medium italic">
                                      {isTargetPresident ? 'Chief Executive' : 'Assigned Officer'}
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        )}
                      </div>
                      )}

                      {/* Member Portal Accounts Desk */}
                      {adminUserAccountFilter !== 'officers' && (
                      <div className="pt-3 border-t border-[#F0EBE1] space-y-2">
                        <h4 className="text-xs font-extrabold text-[#4F5E46] uppercase tracking-wider">
                          Farmer Member Portal Accounts ({filteredAdminMembers.length}{filteredAdminMembers.length !== activeMemberUsers.length ? ` of ${activeMemberUsers.length}` : ''})
                        </h4>

                        {filteredAdminMembers.length === 0 ? (
                          <div className="p-4 rounded-2xl border border-dashed border-[#D5CFC1] bg-[#FAF8F5] text-center text-xs text-[#5D6B54] font-semibold">
                            No member portal accounts match the current filter.
                          </div>
                        ) : (
                        <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                          {filteredAdminMembers.map((user) => {
                            const isEditing = editingUserId === user.id;
                            const isAppointing = appointingMemberId === user.id;
                            const canAppointThisMember = canAppointOfficers && user.isApproved;
                            return (
                              <div
                                key={user.id}
                                className={`p-3 rounded-2xl border text-left transition-all text-xs space-y-2 ${user.resetRequested
                                    ? 'bg-[#FFF3E0] border-[#FFE082] ring-1 ring-[#FFB300]'
                                    : 'bg-[#FAF8F5] border-[#E9E4D9]'
                                  }`}
                              >
                                <div className="flex justify-between items-start gap-3">
                                  <div>
                                    <div className="font-extrabold text-[#1B4332] flex items-center gap-1.5 flex-wrap">
                                      <span>{user.name}</span>
                                      {user.resetRequested && (
                                        <span className="text-[8px] bg-[#E65100] text-white px-2 py-0.5 rounded-full font-black uppercase tracking-widest animate-pulse">
                                          PASSWORD RESET REQUESTED
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[10px] text-[#5D6B54] font-medium mt-0.5">
                                      Member Login • Username: <strong className="font-mono text-[#1B4332]">@{user.username}</strong>
                                    </p>
                                  </div>

                                  <div className="flex items-center gap-1 shrink-0">
                                    {canAppointThisMember && (
                                      <button
                                        onClick={() => {
                                          setAppointingMemberId(isAppointing ? null : user.id);
                                          setAppointRole('Secretary');
                                        }}
                                        className="px-2.5 py-1.5 rounded-xl text-[10px] font-extrabold transition-all cursor-pointer flex items-center justify-center gap-1 border bg-[#1B4332] text-white border-[#1B4332] hover:bg-[#2D6A4F]"
                                        title="Appoint this member as an association officer"
                                      >
                                        <ShieldCheck className="w-3.5 h-3.5" />
                                        <span>Appoint</span>
                                      </button>
                                    )}

                                    {canResetPasswords && (
                                      <button
                                        onClick={() => {
                                          setLastResetCredential(null);
                                          setEditingUserId(user.id);
                                          setNewPassword(generateInitialPassword(user.username, user.role));
                                        }}
                                        className={`px-2.5 py-1.5 rounded-xl text-[10px] font-extrabold transition-all cursor-pointer flex items-center justify-center gap-1 border ${user.resetRequested
                                            ? 'bg-[#E65100] text-white border-[#E65100]'
                                            : 'bg-white text-[#1B4332] border-[#D5CFC1] hover:bg-white'
                                          }`}
                                        title="Reset password"
                                      >
                                        <KeyRound className="w-3.5 h-3.5" />
                                        <span>Reset</span>
                                      </button>
                                    )}

                                    {canAppointOfficers && onToggleArchiveUser && (
                                      user.isArchived ? (
                                        <button
                                          type="button"
                                          onClick={() => onToggleArchiveUser(user.id, false)}
                                          className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-300 hover:bg-emerald-100 rounded-lg transition-all cursor-pointer"
                                          title="Restore archived user account"
                                        >
                                          <ArchiveRestore className="w-3 h-3" />
                                          <span>Restore</span>
                                        </button>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => setUserToArchive(user)}
                                          className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-bold bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-100 rounded-lg transition-all cursor-pointer"
                                          title="Archive user account (pauses sign-in)"
                                        >
                                          <Archive className="w-3 h-3" />
                                          <span>Archive</span>
                                        </button>
                                      )
                                    )}
                                  </div>
                                </div>

                                {/* Inline Appoint-as-Officer panel (President / system admin only) */}
                                {canAppointThisMember && isAppointing && (
                                  <div className="bg-white p-3 rounded-xl border border-[#1B4332]/30 space-y-2.5 animate-fade-in">
                                    <label className="block text-[10px] font-extrabold text-[#4F5E46] uppercase">
                                      Appoint {user.name} as Officer:
                                    </label>
                                    <select
                                      value={appointRole}
                                      onChange={(e) => setAppointRole(e.target.value as OfficerRole)}
                                      className="w-full text-xs font-bold p-1.5 rounded-lg border border-slate-300 bg-slate-50 text-slate-800"
                                    >
                                      <option value="Vice_President" disabled={isRoleSeatUnavailable('Vice_President', user.id)}>Vice President{isRoleSeatUnavailable('Vice_President', user.id) ? ' (Filled)' : ''}</option>
                                      <option value="Secretary" disabled={isRoleSeatUnavailable('Secretary', user.id)}>Secretary{isRoleSeatUnavailable('Secretary', user.id) ? ' (Filled)' : ''}</option>
                                      <option value="Assistant_Secretary" disabled={isRoleSeatUnavailable('Assistant_Secretary', user.id)}>Assistant Secretary{isRoleSeatUnavailable('Assistant_Secretary', user.id) ? ' (Filled)' : ''}</option>
                                      <option value="Board_Member">Board Member</option>
                                      <option value="Treasurer" disabled={isRoleSeatUnavailable('Treasurer', user.id)}>Treasurer{isRoleSeatUnavailable('Treasurer', user.id) ? ' (Filled)' : ''}</option>
                                      <option value="Assistant_Treasurer" disabled={isRoleSeatUnavailable('Assistant_Treasurer', user.id)}>Assistant Treasurer{isRoleSeatUnavailable('Assistant_Treasurer', user.id) ? ' (Filled)' : ''}</option>
                                      <option value="Auditor" disabled={isRoleSeatUnavailable('Auditor', user.id)}>Auditor{isRoleSeatUnavailable('Auditor', user.id) ? ' (Filled)' : ''}</option>
                                      <option value="PIO" disabled={isRoleSeatUnavailable('PIO', user.id)}>PIO{isRoleSeatUnavailable('PIO', user.id) ? ' (Filled)' : ''}</option>
                                    </select>
                                    <div className="flex gap-2">
                                      <button
                                        type="button"
                                        onClick={() => setAppointingMemberId(null)}
                                        className="flex-1 py-1.5 bg-white border border-[#D5CFC1] text-[#85947E] text-[10px] font-bold rounded-lg cursor-pointer text-center"
                                      >
                                        Cancel
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => { void handleAppointMember(user.id); }}
                                        className="flex-1 py-1.5 bg-[#1B4332] text-white text-[10px] font-extrabold rounded-lg cursor-pointer text-center"
                                      >
                                        Confirm Appointment
                                      </button>
                                    </div>
                                  </div>
                                )}

                                {/* Inline password edit form */}
                                {isEditing && canResetPasswords && stepUpUserId !== user.id && (
                                  <form onSubmit={(e) => handleResetPasswordSubmit(e, user.id)} className="bg-white p-3 rounded-xl border border-[#E9E4D9] space-y-2.5">
                                    <div className="space-y-1">
                                      <label className="block text-[10px] font-extrabold text-[#4F5E46] uppercase">New Password:</label>
                                      <input
                                        type="text"
                                        required
                                        placeholder="e.g. afa2026"
                                        value={newPassword}
                                        onChange={(e) => setNewPassword(e.target.value)}
                                        className="w-full px-2 py-1.5 text-xs bg-[#FAF8F5] border border-[#D5CFC1] rounded-lg font-mono font-bold text-[#1B4332] focus:outline-none focus:border-[#1B4332]"
                                      />
                                    </div>
                                    <div className="flex gap-2">
                                      <button
                                        type="button"
                                        onClick={() => setEditingUserId(null)}
                                        className="flex-1 py-1.5 bg-white border border-[#D5CFC1] text-[#85947E] text-[10px] font-bold rounded-lg cursor-pointer text-center"
                                      >
                                        Cancel
                                      </button>
                                      <button
                                        type="submit"
                                        className="flex-1 py-1.5 bg-[#1B4332] text-white text-[10px] font-extrabold rounded-lg cursor-pointer text-center"
                                      >
                                        Save Password
                                      </button>
                                    </div>
                                  </form>
                                )}

                                {/* Step-up confirmation: re-enter the officer's own password before applying the reset */}
                                {isEditing && canResetPasswords && stepUpUserId === user.id && (
                                    <form onSubmit={(e) => handleStepUpConfirm(e, user.id)} className="bg-[#FFF7ED] p-3 rounded-xl border border-[#F0C08A] space-y-2.5">
                                      <p className="text-[10px] font-extrabold text-[#8A4B08] uppercase flex items-center gap-1">
                                        <ShieldAlert className="w-3.5 h-3.5" />
                                        Confirm your own password to authorize this reset
                                      </p>
                                      <input
                                        type="text"
                                        name="username"
                                        autoComplete="username"
                                        value={currentOfficerUsername}
                                        readOnly
                                        tabIndex={-1}
                                        aria-hidden="true"
                                        className="sr-only"
                                      />
                                      <input
                                        type="password"
                                        required
                                        autoComplete="current-password"
                                        placeholder="Your password"
                                        value={stepUpPassword}
                                        onChange={(e) => setStepUpPassword(e.target.value)}
                                        disabled={stepUpBusy}
                                        className="w-full px-2 py-1.5 text-xs bg-white border border-[#F0C08A] rounded-lg font-mono font-bold text-[#1B4332] focus:outline-none disabled:opacity-60"
                                      />
                                      {stepUpError && <p role="alert" className="text-[10px] font-bold text-[#B42318]">{stepUpError}</p>}
                                      <div className="flex gap-2">
                                        <button
                                          type="button"
                                          disabled={stepUpBusy}
                                          onClick={() => { setStepUpUserId(null); setStepUpPassword(''); setStepUpError(''); }}
                                          className="flex-1 py-1.5 bg-white border border-[#F0C08A] text-[#8A4B08] text-[10px] font-bold rounded-lg cursor-pointer text-center disabled:opacity-60"
                                        >
                                          Back
                                        </button>
                                        <button
                                          type="submit"
                                          disabled={stepUpBusy}
                                          className="flex-1 py-1.5 bg-[#B42318] text-white text-[10px] font-extrabold rounded-lg cursor-pointer text-center disabled:opacity-60"
                                        >
                                          {stepUpBusy ? 'Resetting…' : 'Confirm Reset'}
                                        </button>
                                      </div>
                                    </form>
                                  )}

                                {lastResetCredential?.userId === user.id && (
                                  <div className="bg-emerald-50 border border-emerald-300 p-3 rounded-xl space-y-2 animate-fade-in">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-[10px] font-extrabold text-emerald-900 uppercase flex items-center gap-1">
                                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                                        New Member Password Active
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => setLastResetCredential(null)}
                                        className="text-[10px] font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                                      >
                                        Dismiss
                                      </button>
                                    </div>
                                    <div className="bg-white border border-emerald-200 px-2.5 py-1.5 rounded-lg font-mono text-xs font-black text-[#1B4332] select-all break-all">
                                      {lastResetCredential.password}
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        void navigator.clipboard.writeText(lastResetCredential.password);
                                        setCopiedResetPassword(true);
                                      }}
                                      className="w-full py-1.5 bg-[#1B4332] hover:bg-[#2D6A4F] text-white text-[10px] font-extrabold rounded-lg cursor-pointer text-center transition-all"
                                    >
                                      {copiedResetPassword ? '✓ Copied to Clipboard!' : 'Copy New Password'}
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                        )}
                      </div>
                      )}
                    </>
                  )}
                </div>

              </div>

              {/* SYSTEM AUDIT TRAIL follows the Presidential Turnover Desk */}
              <section className="order-4 bg-white border border-[#E9E4D9] rounded-2xl p-4 shadow-sm space-y-2.5">
                <div className="flex items-center justify-between text-left">
                  <h3 className="text-sm font-extrabold font-display text-[#1B4332] flex items-center gap-2">
                    <Activity className="w-4 h-4 text-[#1B4332]" />
                    <span>System Audit Trail</span>
                  </h3>
                  <span className="text-[10px] font-black text-[#1B4332] bg-[#EAF4EC] px-2 py-0.5 rounded-full">{filteredLogs.length}</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-left">
                  <div className="relative">
                    <Search className="absolute left-2.5 top-2 w-3.5 h-3.5 text-[#85947E]" />
                    <input
                      type="text"
                      placeholder="Search logs..."
                      value={logSearch}
                      onChange={(e) => setLogSearch(e.target.value)}
                      className="w-full pl-8 pr-2 py-1.5 text-[11px] bg-[#FAF8F5] border border-[#D5CFC1] rounded-lg text-[#2D3A22] focus:outline-none focus:border-[#1B4332] font-sans"
                    />
                  </div>
                  <div>
                    <select
                      value={selectedLogYear}
                      onChange={(e) => setSelectedLogYear(e.target.value)}
                      className="w-full px-2 py-1.5 text-[11px] bg-[#FAF8F5] border border-[#D5CFC1] rounded-lg text-[#2D3A22] focus:outline-none focus:border-[#1B4332] font-sans font-bold cursor-pointer"
                    >
                      <option value="All">All Years</option>
                      {availableYears.map(yr => (
                        <option key={yr} value={yr}>{yr} {closedLogYears.includes(yr) ? '🔒' : '🔓'}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {selectedLogYear !== 'All' && (
                  <div className="text-left animate-fade-in">
                    {closedLogYears.includes(parseInt(selectedLogYear)) ? (
                      <div className="bg-[#EFEBE9] border border-[#D7CCC8] px-2.5 py-2 rounded-lg flex items-center justify-between text-left gap-2">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#5D4037]">
                          <Lock className="w-3.5 h-3.5 text-[#5D4037] shrink-0" />
                          <span>{selectedLogYear} is sealed.</span>
                        </div>
                        <span className="bg-[#5D4037] text-white text-[8px] tracking-wider px-1.5 py-0.5 rounded-full font-bold shrink-0 uppercase">SEALED</span>
                      </div>
                    ) : (
                      <div className="bg-[#FFF3E0] border border-[#FFE082] px-2.5 py-2 rounded-lg flex items-center justify-between text-left gap-2">
                        <div className="text-[11px] font-semibold text-[#E65100]">
                          {selectedLogYear} is still active.
                        </div>
                        {currentRole === 'President' && (
                          <button
                            type="button"
                            onClick={() => {
                              setSealYearInput('');
                              setShowSealConfirm(true);
                            }}
                            className="px-2 py-1 bg-[#BF360C] hover:bg-[#8D2300] text-white text-[10px] font-black rounded-lg transition-colors cursor-pointer flex items-center gap-1 shrink-0"
                          >
                            <Lock className="w-3 h-3" />
                            <span>SEAL</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Horizontal log rows */}
                <div className="flex flex-col gap-1.5 max-h-[360px] overflow-y-auto pr-1">
                  {filteredLogs.length > 0 ? (
                    filteredLogs.map((log) => (
                      <div
                        key={log.id}
                        title={log.details}
                        className="bg-[#FAF8F5] border border-[#E9E4D9] rounded-lg px-2.5 py-1.5 text-left transition-all hover:border-[#85947E] flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-0.5"
                      >
                        {/* Timestamp */}
                        <span className="flex items-center gap-1 font-mono text-[9px] text-[#85947E] font-semibold shrink-0 sm:w-[135px]">
                          <Clock className="w-2.5 h-2.5 shrink-0" />
                          {new Date(log.timestamp).toLocaleDateString()}{' '}
                          {new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>

                        {/* Role badge */}
                        <span className="bg-[#EAF4EC] text-[#1B4332] text-[9px] px-1.5 py-0.5 rounded-full uppercase tracking-wider font-extrabold shrink-0 sm:w-[84px] sm:text-center truncate">
                          {log.role.replace('_', ' ')}
                        </span>

                        {/* User • action */}
                        <span className="text-[11px] font-extrabold text-[#2D3A22] truncate min-w-0 sm:w-[190px] sm:shrink-0">
                          {log.user} • <span className="text-[#2E7D32]">{log.action}</span>
                        </span>

                        {/* Details */}
                        <p className="text-[#5D6B54] text-[10px] font-sans leading-snug break-words w-full sm:w-auto sm:flex-1 sm:min-w-0 line-clamp-2 sm:line-clamp-1">
                          {log.details}
                        </p>
                      </div>
                    ))
                  ) : (
                    <div className="text-center py-4 text-[#85947E] text-[11px]">
                      No logs found.
                    </div>
                  )}
                </div>
              </section>
            </div>
          </div>
        </div>
      )}

      {/* EXACT FUND BALANCE MODAL */}
      {showFundBalanceModal && (
        <div
          className="fixed inset-0 bg-[#1B4332]/40 backdrop-blur-sm flex items-center justify-center p-4 z-[60] animate-fade-in no-print text-left"
          onClick={() => setShowFundBalanceModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="fund-balance-modal-title"
            className="bg-white border-[#E9E4D9] w-full max-w-md rounded-3xl shadow-2xl overflow-hidden"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="bg-[#1B4332] text-[#F4EFE6] px-6 py-4 flex justify-between items-center">
              <div className="flex items-center gap-2">
                <Coins className="w-5 h-5 text-[#D8F3DC]" />
                <h3 id="fund-balance-modal-title" className="font-extrabold text-white text-sm">Fund Balances</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowFundBalanceModal(false)}
                aria-label="Close fund balance details"
                className="text-[#B7E4C7] hover:text-white p-1 bg-[#2D6A4F] hover:bg-[#40916C] rounded-xl transition-all cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 text-center">
              <p className="text-[10px] font-black uppercase tracking-wider text-[#5D6B54]">Total registered fund balance</p>
              <p className="mt-2 text-2xl sm:text-3xl font-black font-mono text-[#1B4332] tabular-nums break-all">
                PHP {totalRegisteredFundBalance.toLocaleString('en-US')}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* SECTION: RESOLUTIONS REVIEW & ASSEMBLY RECORDS */}
      <div className="order-1 grid grid-cols-1 gap-4 lg:gap-5 items-start">

        {/* RESOLUTIONS WAITLIST */}
        <div className="self-start bg-white border border-[#E9E4D9] rounded-2xl p-4 shadow-sm space-y-2.5">
          <div className=" flex items-center justify-between text-left">
            <h3 className="text-sm font-extrabold font-display text-[#1B4332] flex items-center gap-2">
              <FileCheck className="w-4 h-4 text-[#1B4332]" />
              <span>Resolutions for Signing</span>
            </h3>
            <span className="text-[10px] font-black text-white bg-[#E65100] px-2 py-0.5 rounded-full">{pendingResolutions.length}</span>
          </div>

          {pendingResolutions.length > 0 ? (
            <div className="space-y-2 max-h-[320px] overflow-y-auto pr-1">
              {pendingResolutions.map(res => (
                <div key={res.id} className="bg-[#FAF8F5] border border-[#E9E4D9] px-3 py-2.5 rounded-xl text-left flex items-center justify-between gap-3 hover:border-[#85947E] transition-all">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[10px] font-mono font-bold text-[#E65100]">{res.resolutionNumber}</span>
                      <span className="text-[10px] text-[#85947E]">{res.dateAgreed}</span>
                    </div>
                    <h4 className="text-xs font-extrabold text-[#1B4332] truncate">{res.title}</h4>
                    <p className="text-[10px] text-[#5D6B54] truncate">
                      {res.voteInFavor} For / {res.voteAgainst} Against / {res.voteAbstain} Abstain
                    </p>
                  </div>
                  <button
                    onClick={() => onApproveResolution(res.id)}
                    className="px-3 py-1.5 bg-[#1B4332] hover:bg-[#143326] text-white text-[11px] font-extrabold rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1 shrink-0"
                  >
                    <Check className="w-3 h-3" />
                    <span>Sign</span>
                  </button>
                  {onApproveResolution && (
                    <button
                      onClick={() => onApproveResolution(res.id)}
                      className="px-3 py-1.5 bg-[#1B4332] hover:bg-[#143326] text-white text-[11px] font-extrabold rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1 shrink-0"
                    >
                      <Check className="w-3 h-3" />
                      <span>Sign</span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="bg-[#FAF8F5]/50 border border-dashed border-[#D5CFC1] px-4 py-4 rounded-xl text-center text-[#85947E] text-xs">
              No resolutions awaiting signature.
            </div>
          )}
        </div>

      </div>

      {/* SECTION: ELECTION & PRESIDENTIAL TURNOVER DESK */}
      {currentRole === 'President' && (
        <div id="presidential-turnover-desk" className="order-3 bg-[#FAF8F5] border-2 border-[#BF360C]/30 rounded-3xl p-5 shadow-sm space-y-3 text-left">
          <div className="border-b border-[#E9E4D9] pb-3">
            <h3 className="text-base font-extrabold font-display text-[#BF360C] flex items-center gap-2">
              <ShieldCheck className="w-5.5 h-5.5 text-[#BF360C]" />
              <span>Election & Presidential Turnover Desk</span>
            </h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Turnover Info Form */}
            <div className="space-y-4">
              <div className="space-y-1">
                <label className="block text-xs font-extrabold text-[#4F5E46] uppercase">Select New President:</label>
                <select
                  value={turnoverNewPresId}
                  onChange={(e) => setTurnoverNewPresId(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border-2 border-[#D5CFC1] rounded-xl text-xs font-bold text-[#1B4332] focus:outline-none focus:border-[#1B4332]"
                >
                  <option value="">-- Select an Officer --</option>
                  {users
                    .filter(u => u.isApproved && u.role !== 'President' && u.role !== 'Member')
                    .map(u => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.role.replace('_', ' ')})
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="block text-xs font-extrabold text-[#4F5E46] uppercase">Election Date:</label>
                  <input
                    type="date"
                    value={turnoverDate}
                    onChange={(e) => setTurnoverDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border-2 border-[#D5CFC1] rounded-xl text-xs font-bold text-[#1B4332] focus:outline-none focus:border-[#1B4332]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-extrabold text-[#4F5E46] uppercase">New Role:</label>
                  <select
                    value={turnoverOutgoingRole}
                    onChange={(e) => setTurnoverOutgoingRole(e.target.value as any)}
                    className="w-full px-3.5 py-2.5 bg-white border-2 border-[#D5CFC1] rounded-xl text-xs font-bold text-[#1B4332] focus:outline-none focus:border-[#1B4332]"
                  >
                    <option value="Vice_President">Vice President</option>
                    <option value="Member">Member (Regular Member)</option>
                    <option value="Secretary">Secretary</option>
                    <option value="Assistant_Secretary">Assistant Secretary</option>
                    <option value="Board_Member">Board Member</option>
                    <option value="Treasurer">Treasurer</option>
                    <option value="Assistant_Treasurer">Assistant Treasurer</option>
                    <option value="Auditor">Auditor</option>
                    <option value="PIO">PIO</option>
                    <option value="None">Step Down / Member</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-extrabold text-[#4F5E46] uppercase">Turnover Notes & Inventory Memo:</label>
                <textarea
                  rows={4}
                  value={turnoverNotes}
                  onChange={(e) => setTurnoverNotes(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border-2 border-[#D5CFC1] rounded-xl text-xs text-slate-700 font-medium focus:outline-none focus:border-[#1B4332]"
                />
              </div>

              {turnoverError && (
                <div className="bg-[#FFEBEE] border border-[#FFCDD2] text-[#C62828] text-xs px-4 py-2.5 rounded-xl font-bold flex items-center gap-1.5 animate-pulse">
                  <AlertTriangle className="w-4 h-4 text-[#C62828] shrink-0" />
                  <span>{turnoverError}</span>
                </div>
              )}

              <button
                type="button"
                onClick={handleVerifyTurnover}
                className="w-full py-3 bg-[#BF360C] hover:bg-[#8D2300] text-white font-black text-xs sm:text-sm rounded-xl shadow-md flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <ShieldCheck className="w-5 h-5" />
                <span>FORMALLY TURN OVER OFFICE</span>
              </button>
            </div>

            {/* Turnover Education / Checklist Box */}
            <div className="bg-[#FFF3E0] border border-[#FFE082] rounded-3xl p-5 space-y-3">
              <div className="space-y-3">
                <h4 className="text-xs font-black text-[#8A3700] uppercase tracking-wider flex items-center gap-1.5 font-display">
                  <AlertTriangle className="w-4.5 h-4.5" />
                  <span>IMPORTANT REMINDER (Turnover Checklist)</span>
                </h4>

                <p className="text-[11px] text-slate-700 leading-relaxed font-semibold">
                  The turnover of the President's office is a formal process. In accordance with AFA rules, ensure the following are completed before proceeding:
                </p>

                <ul className="text-[11px] text-slate-600 space-y-2 pl-4 list-disc font-medium">
                  <li><strong className="text-[#1B4332]">Records:</strong> All meeting minutes, resolutions, and farmer rosters have been transferred.</li>
                  <li><strong className="text-[#1B4332]">Association Funds:</strong> The Auditor has verified the fund balance (PHP {currentBalance.toLocaleString()}) and the bank passbook has been handed over.</li>
                  <li><strong className="text-[#1B4332]">System Access:</strong> After this action, your username will no longer access the President's Suite, and the incoming President will take over management.</li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM TURNOVER MODAL */}
      {showTurnoverConfirm && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 z-[70] animate-fade-in no-print text-left">
          <div className="bg-white border-2 border-[#BF360C] w-full max-w-md rounded-3xl shadow-2xl overflow-hidden flex flex-col">
            <div className="bg-[#BF360C] text-white px-6 py-4 flex items-center gap-2">
              <AlertTriangle className="w-6 h-6 text-white shrink-0" />
              <div>
                <h3 className="font-extrabold text-sm uppercase tracking-wide text-white">Finalize Presidential Turnover</h3>
                <p className="text-[10px] text-orange-200">This action is final and cannot be undone!</p>
              </div>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-xs text-slate-700 leading-relaxed font-semibold">
                Are you sure you want to transfer the AFA Presidency to <strong className="text-[#BF360C] text-sm font-display">{selectedNewPresName}</strong> effective {turnoverDate}?
              </p>

              <div className="bg-[#FAF8F5] p-3.5 rounded-xl border border-[#D5CFC1] text-[10px] text-slate-600 space-y-1.5 font-medium">
                <div>Outgoing Role: <strong className="text-slate-800">{turnoverOutgoingRole === 'None' ? 'None (Step Down)' : turnoverOutgoingRole.replace('_', ' ')}</strong></div>
                <div>Turnover Date: <strong className="text-slate-800 font-mono">{turnoverDate}</strong></div>
                <div>Notes: <span className="italic">&ldquo;{turnoverNotes || 'No additional notes.'}&rdquo;</span></div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[10px] font-black text-[#BF360C] uppercase tracking-wider">Type &ldquo;TURNOVER&rdquo; to confirm:</label>
                <input
                  type="text"
                  value={turnoverConfirmationWord}
                  onChange={(e) => setTurnoverConfirmationWord(e.target.value)}
                  placeholder="Type TURNOVER here..."
                  className="w-full px-3.5 py-2.5 bg-[#FAF8F5] border-2 border-[#BF360C]/30 rounded-xl text-xs font-mono font-black text-[#BF360C] focus:outline-none focus:border-[#BF360C] uppercase text-center"
                />
              </div>

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowTurnoverConfirm(false)}
                  className="flex-1 py-2.5 bg-white border border-[#D5CFC1] hover:bg-[#FAF8F5] text-slate-700 text-xs font-bold rounded-xl cursor-pointer text-center font-display"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={turnoverConfirmationWord.toUpperCase() !== 'TURNOVER'}
                  onClick={handleExecuteTurnover}
                  className="flex-1 py-2.5 bg-[#BF360C] hover:bg-[#8D2300] disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-extrabold rounded-xl cursor-pointer text-center shadow-md flex items-center justify-center gap-1.5 font-display"
                >
                  <Check className="w-4 h-4" />
                  <span>Confirm Turnover</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PAST ASSEMBLIES LIST MODAL */}
      {showMeetingsModal && (
        <div className="fixed inset-0 bg-[#1B4332]/40 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fade-in no-print text-left">
          <div className="bg-white border border-[#E9E4D9] w-full max-w-2xl rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="bg-[#1B4332] text-[#F4EFE6] px-6 py-4 flex justify-between items-center">
              <div className="flex items-center gap-2">
                <BookOpen className="w-5.5 h-5.5 text-[#D8F3DC]" />
                <div>
                  <h3 className="font-extrabold text-white text-sm">Assemblies and Meetings</h3>
                </div>
              </div>
              <button
                onClick={() => setShowMeetingsModal(false)}
                className="text-[#B7E4C7] hover:text-white text-lg font-bold p-1 bg-[#2D6A4F] hover:bg-[#40916C] rounded-xl transition-all"
              >
                <X className="w-5.5 h-5.5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              {meetings.length > 0 ? (
                meetings.map((meeting) => (
                  <div key={meeting.id} className="bg-[#FAF8F5] border border-[#E9E4D9] rounded-2xl p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 hover:border-[#85947E] transition-all">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-extrabold text-[#1B4332] text-sm">{meeting.title}</h4>
                        {meeting.minutesApprovalStatus === 'Approved' ? (
                          <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wide px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">
                            <Check className="w-2.5 h-2.5" /> Approved
                          </span>
                        ) : meeting.minutesApprovalStatus === 'Returned' ? (
                          <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wide px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-300">
                            <X className="w-2.5 h-2.5" /> Returned
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wide px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300">
                            <Clock className="w-2.5 h-2.5" /> Pending
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[#5D6B54] mt-1 font-medium">
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-[#85947E]" />
                          {meeting.date}
                        </span>
                        <span className="flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-[#85947E]" />
                          {meeting.location}
                        </span>
                        <span className="text-[#2E7D32] font-black">
                          {meeting.attendanceCount} Present
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col items-stretch sm:items-end gap-2">
                      <button
                        onClick={() => setSelectedMeetingForPrint(meeting)}
                        className="flex items-center justify-center gap-1.5 px-4 py-2 bg-[#1B4332] hover:bg-[#143326] text-white text-xs font-extrabold rounded-xl transition-all cursor-pointer shadow-sm"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Print Minutes</span>
                      </button>
                      {(meeting.minutesApprovalStatus ?? 'Pending Approval') === 'Pending Approval' && onApproveMeetingMinutes && (
                        <div className="flex gap-2">
                          <button
                            onClick={() => { setMinutesApprovalTarget(meeting); setMinutesApprovalRemarks(''); }}
                            className="flex-1 flex items-center justify-center gap-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold rounded-lg transition-all cursor-pointer shadow-sm"
                          >
                            <Check className="w-3 h-3" />
                            <span>Approve</span>
                          </button>
                          {onReturnMeetingMinutes && (
                            <button
                              onClick={() => { setMinutesApprovalTarget(meeting); setMinutesApprovalRemarks(''); }}
                              className="flex-1 flex items-center justify-center gap-1 px-3 py-1.5 bg-white hover:bg-rose-50 text-rose-700 text-[11px] font-bold rounded-lg transition-all cursor-pointer border border-rose-200"
                            >
                              <X className="w-3 h-3" />
                              <span>Return</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              ) : (
                <div className="text-center py-10 text-[#85947E] text-xs">
                  No assemblies recorded yet.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MINUTES OF MEETING APPROVAL MODAL (Secretary → President) */}
      {minutesApprovalTarget && (
        <div className="fixed inset-0 bg-[#1B4332]/40 backdrop-blur-sm flex items-center justify-center p-4 z-[60] animate-fade-in no-print text-left">
          <div className="bg-white border border-[#E9E4D9] w-full max-w-md rounded-3xl shadow-2xl overflow-hidden flex flex-col">
            <div className="bg-[#1B4332] text-[#F4EFE6] px-6 py-4 flex justify-between items-center">
              <div className="flex items-center gap-2">
                <FileCheck className="w-5 h-5 text-[#D8F3DC]" />
                <h3 className="font-extrabold text-white text-sm">Review Minutes of Meeting</h3>
              </div>
              <button
                onClick={() => setMinutesApprovalTarget(null)}
                className="text-[#B7E4C7] hover:text-white text-lg font-bold p-1 bg-[#2D6A4F] hover:bg-[#40916C] rounded-xl transition-all cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="bg-[#FAF8F5] border border-[#E9E4D9] rounded-2xl p-4 space-y-1">
                <p className="text-xs font-black text-[#1B4332]">{minutesApprovalTarget.title}</p>
                <p className="text-[11px] text-[#5D6B54] font-medium">{minutesApprovalTarget.date} • {minutesApprovalTarget.location}</p>
                <p className="text-[11px] text-[#5D6B54] font-medium whitespace-pre-line leading-relaxed max-h-28 overflow-y-auto">{minutesApprovalTarget.minutes}</p>
              </div>
              <div>
                <label className="block text-[10px] font-black text-[#5D6B54] uppercase tracking-wider mb-1">Remarks (optional)</label>
                <textarea
                  value={minutesApprovalRemarks}
                  onChange={(e) => setMinutesApprovalRemarks(e.target.value)}
                  rows={3}
                  placeholder="Add remarks or reason for return..."
                  className="w-full px-3.5 py-2.5 bg-[#FAF8F5] border border-[#D5CFC1] rounded-xl text-xs font-medium text-[#1B4332] focus:outline-none focus:border-[#2D6A4F]"
                />
              </div>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => {
                    if (minutesApprovalTarget && onReturnMeetingMinutes) {
                      onReturnMeetingMinutes(minutesApprovalTarget.id, minutesApprovalRemarks.trim() || 'Returned for revision.');
                    }
                    setMinutesApprovalTarget(null);
                    setMinutesApprovalRemarks('');
                  }}
                  className="flex-1 py-2.5 bg-white border border-rose-200 hover:bg-rose-50 text-rose-700 text-xs font-bold rounded-xl cursor-pointer text-center"
                >
                  Return to Secretary
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (minutesApprovalTarget && onApproveMeetingMinutes) {
                      onApproveMeetingMinutes(minutesApprovalTarget.id, minutesApprovalRemarks.trim() || undefined);
                    }
                    setMinutesApprovalTarget(null);
                    setMinutesApprovalRemarks('');
                  }}
                  className="flex-1 py-2.5 bg-[#1B4332] hover:bg-[#143326] text-white text-xs font-extrabold rounded-xl cursor-pointer text-center"
                >
                  Approve Minutes
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* AUDITED FINANCIAL RECORDS LIST MODAL (Auditor → President — Compiled by Type + Category) */}
      {showFinancialApprovalsModal && (
        <div className="fixed inset-0 bg-[#1B4332]/40 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fade-in no-print text-left">
          <div className="bg-white border border-[#E9E4D9] w-full max-w-3xl max-h-[85vh] rounded-3xl shadow-2xl overflow-hidden flex flex-col">
            <div className="bg-[#1B4332] text-[#F4EFE6] px-6 py-4 flex justify-between items-center gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Coins className="w-5 h-5 text-[#D8F3DC] shrink-0" />
                <div className="min-w-0">
                  <h3 className="font-extrabold text-white text-sm truncate">Audited Financial Records for Approval</h3>
                  {auditedPendingTx.length > 0 && (
                    <p className="text-[11px] text-[#B7E4C7] font-medium">
                      Compiled into {auditedPendingGroups.length} {auditedPendingGroups.length === 1 ? 'group' : 'groups'} ({auditedPendingTx.length} audited {auditedPendingTx.length === 1 ? 'record' : 'records'})
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowFinancialApprovalsModal(false)}
                aria-label="Close financial approvals modal"
                className="text-[#B7E4C7] hover:text-white text-lg font-bold p-1 bg-[#2D6A4F] hover:bg-[#40916C] rounded-xl transition-all cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {auditedPendingTx.length > 0 && (
              <div className="px-6 py-3.5 bg-[#FAF8F5] border-b border-[#E9E4D9] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-4">
                  <div>
                    <span className="block text-[10px] font-black uppercase tracking-wider text-[#5D6B54]">Pending Income</span>
                    <span className="text-sm font-black font-mono text-emerald-700">
                      + PHP {pendingApprovalTotals.totalIncome.toLocaleString()}
                    </span>
                  </div>
                  <div className="h-7 w-px bg-[#E9E4D9] hidden sm:block" />
                  <div>
                    <span className="block text-[10px] font-black uppercase tracking-wider text-[#5D6B54]">Pending Expenses</span>
                    <span className="text-sm font-black font-mono text-rose-600">
                      - PHP {pendingApprovalTotals.totalExpense.toLocaleString()}
                    </span>
                  </div>
                </div>
                {canApproveFinancialRecords && auditedPendingTx.length > 1 && (
                  <button
                    type="button"
                    onClick={openApproveAllBatch}
                    className="flex items-center justify-center gap-1.5 px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold rounded-xl transition-all cursor-pointer shadow-sm shrink-0"
                  >
                    <Check className="w-4 h-4" />
                    <span>Approve All ({auditedPendingTx.length})</span>
                  </button>
                )}
              </div>
            )}

            <div className="p-6 space-y-3 overflow-y-auto">
              {auditedPendingGroups.length > 0 ? (
                auditedPendingGroups.map((group) => {
                  const isExpanded = Boolean(expandedApprovalGroups[group.key]);
                  const dateRangeLabel = formatApprovalDateRange(group.earliestDate, group.latestDate);
                  return (
                    <div
                      key={group.key}
                      className="bg-[#FAF8F5] border border-[#E9E4D9] rounded-2xl overflow-hidden hover:border-[#85947E] transition-all"
                    >
                      <div className="p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                        <div className="space-y-1.5 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`text-base font-black font-mono ${group.type === 'income' ? 'text-emerald-700' : 'text-rose-600'}`}>
                              {group.type === 'income' ? '+' : '-'} PHP {group.totalAmount.toLocaleString()}
                            </span>
                            <span className={`text-[9px] font-black uppercase tracking-wide px-2 py-0.5 rounded-full border ${
                              group.type === 'income'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-rose-50 text-rose-800 border-rose-200'
                            }`}>
                              {group.type === 'income' ? 'Income' : 'Expense'}
                            </span>
                            <span className="text-[9px] font-black uppercase tracking-wide px-2 py-0.5 rounded-full bg-amber-50 text-amber-900 border border-amber-200">
                              {group.count} {group.count === 1 ? 'record' : 'records'}
                            </span>
                            <span className="text-[9px] font-black uppercase tracking-wide px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 border border-sky-300">
                              Audited
                            </span>
                          </div>
                          <p className="text-sm font-extrabold text-[#1B4332]">{group.category}</p>
                          <p className="text-[11px] text-[#5D6B54] font-medium">
                            {dateRangeLabel}
                            {group.fundSources.length > 0 ? ` • ${group.fundSources.join(', ')}` : ''}
                            {group.auditors.length > 0 ? ` • Audited by ${group.auditors.join(', ')}` : ''}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
                          <button
                            type="button"
                            onClick={() => toggleApprovalGroupExpanded(group.key)}
                            aria-expanded={isExpanded}
                            className="flex-1 sm:flex-initial flex items-center justify-center gap-1 px-3 py-2 bg-white hover:bg-[#F4EFE6] text-[#1B4332] border border-[#D5CFC1] text-xs font-bold rounded-xl transition-all cursor-pointer"
                          >
                            <span>{isExpanded ? 'Hide Details' : 'View Details'}</span>
                            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                          </button>
                          {canApproveFinancialRecords && (
                            <button
                              type="button"
                              onClick={() => openGroupBatchApproval(group)}
                              className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-4 py-2 bg-[#1B4332] hover:bg-[#143326] text-white text-xs font-extrabold rounded-xl transition-all cursor-pointer shadow-sm"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>{group.count === 1 ? 'Approve' : `Approve Group (${group.count})`}</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="border-t border-[#E9E4D9] bg-white px-4 py-3 space-y-2">
                          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-[#5D6B54] px-1">
                            <span>Individual Records in This Group ({group.count})</span>
                            <span>Inspect or return individually if needed</span>
                          </div>
                          <div className="divide-y divide-[#EFEBE2] max-h-64 overflow-y-auto pr-1">
                            {group.transactions.map((tx) => (
                              <div key={tx.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className={`text-xs font-black font-mono ${tx.type === 'income' ? 'text-emerald-700' : 'text-rose-600'}`}>
                                      {tx.type === 'income' ? '+' : '-'} PHP {tx.amount.toLocaleString()}
                                    </span>
                                    <span className="text-[11px] font-bold text-[#1B4332] truncate">{tx.description}</span>
                                  </div>
                                  <p className="text-[10px] text-[#5D6B54] font-medium">
                                    {tx.date} • Recorded by {tx.recordedBy}
                                    {tx.auditedBy ? ` • Audited by ${tx.auditedBy}` : ''}
                                  </p>
                                  {tx.auditNotes && (
                                    <p className="text-[10px] text-[#5D6B54] italic">Audit notes: {tx.auditNotes}</p>
                                  )}
                                </div>
                                {(onPresidentApproveTransaction || onPresidentReturnTransaction) && (
                                  <button
                                    type="button"
                                    onClick={() => { setFinancialApprovalTarget(tx); setFinancialApprovalRemarks(''); }}
                                    className="flex items-center justify-center gap-1 px-3 py-1.5 bg-[#FAF8F5] hover:bg-[#EFEBE2] text-[#1B4332] border border-[#D5CFC1] text-[11px] font-bold rounded-lg transition-all cursor-pointer shrink-0 self-start sm:self-center"
                                  >
                                    <FileCheck className="w-3 h-3" />
                                    <span>Review / Return</span>
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              ) : (
                <p className="text-center text-xs text-[#5D6B54] font-medium py-8">
                  No audited financial records are awaiting approval.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* COMPILED BATCH APPROVAL CONFIRMATION MODAL (Auditor → President) */}
      {batchApprovalTarget && (
        <div className="fixed inset-0 bg-[#1B4332]/40 backdrop-blur-sm flex items-center justify-center p-4 z-[60] animate-fade-in no-print text-left">
          <div className="bg-white border border-[#E9E4D9] w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="bg-[#1B4332] text-[#F4EFE6] px-6 py-4 flex justify-between items-center">
              <div className="flex items-center gap-2">
                <FileCheck className="w-5 h-5 text-[#D8F3DC]" />
                <h3 className="font-extrabold text-white text-sm">Approve Compiled Financial Records</h3>
              </div>
              <button
                type="button"
                onClick={() => setBatchApprovalTarget(null)}
                aria-label="Close batch approval confirmation"
                className="text-[#B7E4C7] hover:text-white text-lg font-bold p-1 bg-[#2D6A4F] hover:bg-[#40916C] rounded-xl transition-all cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4 overflow-y-auto">
              <div className="bg-[#FAF8F5] border border-[#E9E4D9] rounded-2xl p-4 space-y-1.5">
                <p className="text-sm font-black text-[#1B4332]">{batchApprovalTarget.title}</p>
                <p className="text-xs font-semibold text-[#5D6B54]">{batchApprovalTarget.subtitle}</p>
                <div className="flex flex-wrap gap-3 pt-1">
                  {batchApprovalTarget.totalIncome > 0 && (
                    <span className="text-sm font-black font-mono text-emerald-700">
                      Income: + PHP {batchApprovalTarget.totalIncome.toLocaleString()}
                    </span>
                  )}
                  {batchApprovalTarget.totalExpense > 0 && (
                    <span className="text-sm font-black font-mono text-rose-600">
                      Expense: - PHP {batchApprovalTarget.totalExpense.toLocaleString()}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#5D6B54] font-medium">
                  {batchApprovalTarget.dateRange}
                  {batchApprovalTarget.auditors.length > 0 ? ` • Audited by ${batchApprovalTarget.auditors.join(', ')}` : ''}
                </p>
              </div>

              <div className="border border-[#E9E4D9] rounded-2xl overflow-hidden">
                <div className="bg-[#FAF8F5] px-3.5 py-2 border-b border-[#E9E4D9] text-[10px] font-black uppercase tracking-wider text-[#5D6B54]">
                  Records Included ({batchApprovalTarget.transactions.length})
                </div>
                <div className="divide-y divide-[#EFEBE2] max-h-40 overflow-y-auto px-3.5">
                  {batchApprovalTarget.transactions.map((tx) => (
                    <div key={tx.id} className="py-2 flex items-center justify-between gap-2 text-[11px]">
                      <div className="min-w-0">
                        <p className="font-bold text-[#1B4332] truncate">{tx.description}</p>
                        <p className="text-[10px] text-[#5D6B54]">{tx.date} • {tx.category}</p>
                      </div>
                      <span className={`font-black font-mono shrink-0 ${tx.type === 'income' ? 'text-emerald-700' : 'text-rose-600'}`}>
                        {tx.type === 'income' ? '+' : '-'} PHP {tx.amount.toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black text-[#5D6B54] uppercase tracking-wider mb-1">
                  Remarks (optional — applied to all {batchApprovalTarget.transactions.length} records)
                </label>
                <textarea
                  value={batchApprovalRemarks}
                  onChange={(e) => setBatchApprovalRemarks(e.target.value)}
                  rows={2}
                  placeholder="Add remarks for this compiled approval..."
                  className="w-full px-3.5 py-2.5 bg-[#FAF8F5] border border-[#D5CFC1] rounded-xl text-xs font-medium text-[#1B4332] focus:outline-none focus:border-[#2D6A4F]"
                />
              </div>

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setBatchApprovalTarget(null);
                    setBatchApprovalRemarks('');
                  }}
                  className="flex-1 py-2.5 bg-white border border-[#D5CFC1] hover:bg-[#FAF8F5] text-[#1B4332] text-xs font-bold rounded-xl cursor-pointer text-center"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmBatchApproval}
                  className="flex-1 py-2.5 bg-[#1B4332] hover:bg-[#143326] text-white text-xs font-extrabold rounded-xl cursor-pointer text-center"
                >
                  Approve {batchApprovalTarget.transactions.length} {batchApprovalTarget.transactions.length === 1 ? 'Record' : 'Records'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* FINANCIAL RECORD APPROVAL MODAL (Auditor → President) */}
      {financialApprovalTarget && (
        <div className="fixed inset-0 bg-[#1B4332]/40 backdrop-blur-sm flex items-center justify-center p-4 z-[60] animate-fade-in no-print text-left">
          <div className="bg-white border-[#E9E4D9] w-full max-w-md rounded-3xl shadow-2xl overflow-hidden flex flex-col">
            <div className="bg-[#1B4332] text-[#F4EFE6] px-6 py-4 flex justify-between items-center">
              <div className="flex items-center gap-2">
                <FileCheck className="w-5 h-5 text-[#D8F3DC]" />
                <h3 className="font-extrabold text-white text-sm">Review Audited Financial Record</h3>
              </div>
              <button
                onClick={() => setFinancialApprovalTarget(null)}
                className="text-[#B7E4C7] hover:text-white text-lg font-bold p-1 bg-[#2D6A4F] hover:bg-[#40916C] rounded-xl transition-all cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="bg-[#FAF8F5] border border-[#E9E4D9] rounded-2xl p-4 space-y-1">
                <p className={`text-sm font-black font-mono ${financialApprovalTarget.type === 'income' ? 'text-emerald-700' : 'text-rose-600'}`}>
                  {financialApprovalTarget.type === 'income' ? 'Income' : 'Expense'}: PHP {financialApprovalTarget.amount.toLocaleString()}
                </p>
                <p className="text-xs font-black text-[#1B4332]">{financialApprovalTarget.category}</p>
                <p className="text-[11px] text-[#5D6B54] font-medium">{financialApprovalTarget.description}</p>
                {financialApprovalTarget.fundSource && (
                  <p className="text-[11px] text-[#5D6B54] font-medium">Fund: {financialApprovalTarget.fundSource}</p>
                )}
                <p className="text-[11px] text-[#5D6B54] font-medium">
                  {financialApprovalTarget.date} • Recorded by {financialApprovalTarget.recordedBy}
                </p>
                {financialApprovalTarget.auditNotes && (
                  <p className="text-[11px] text-[#5D6B54] font-medium italic">Audit notes: {financialApprovalTarget.auditNotes}</p>
                )}
              </div>
              <div>
                <label className="block text-[10px] font-black text-[#5D6B54] uppercase tracking-wider mb-1">Remarks (optional)</label>
                <textarea
                  value={financialApprovalRemarks}
                  onChange={(e) => setFinancialApprovalRemarks(e.target.value)}
                  rows={3}
                  placeholder="Add remarks or reason for return..."
                  className="w-full px-3.5 py-2.5 bg-[#FAF8F5] border border-[#D5CFC1] rounded-xl text-xs font-medium text-[#1B4332] focus:outline-none focus:border-[#2D6A4F]"
                />
              </div>
              <div className="flex gap-3">
                {onPresidentReturnTransaction && (
                  <button
                    type="button"
                    onClick={() => {
                      onPresidentReturnTransaction(financialApprovalTarget.id, financialApprovalRemarks.trim() || 'Returned for revision.');
                      setFinancialApprovalTarget(null);
                      setFinancialApprovalRemarks('');
                    }}
                    className="flex-1 py-2.5 bg-white border border-rose-200 hover:bg-rose-50 text-rose-700 text-xs font-bold rounded-xl cursor-pointer text-center"
                  >
                    Return for Revision
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (onPresidentApproveTransaction) {
                      onPresidentApproveTransaction(financialApprovalTarget.id, financialApprovalRemarks.trim() || undefined);
                    }
                    setFinancialApprovalTarget(null);
                    setFinancialApprovalRemarks('');
                  }}
                  className="flex-1 py-2.5 bg-[#1B4332] hover:bg-[#143326] text-white text-xs font-extrabold rounded-xl cursor-pointer text-center"
                >
                  Approve Record
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM SEAL LOG YEAR MODAL */}
      {showSealConfirm && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 z-[70] animate-fade-in no-print text-left">
          <div className="bg-white border-2 border-[#BF360C] w-full max-w-md rounded-3xl shadow-2xl overflow-hidden flex flex-col">
            <div className="bg-[#BF360C] text-white px-6 py-4 flex items-center gap-2">
              <Lock className="w-6 h-6 text-white shrink-0" />
              <div>
                <h3 className="font-extrabold text-sm uppercase tracking-wide text-white">Seal Digital Trail ({selectedLogYear})</h3>
                <p className="text-[10px] text-orange-200">This action is final and cannot be undone!</p>
              </div>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-xs text-slate-700 leading-relaxed font-semibold">
                Are you sure you want to seal and lock the general digital audit trail for <strong className="text-[#BF360C] text-sm font-display">{selectedLogYear}</strong>?
                Once sealed, no additional system log entries, retroactive transactions, or updates will be permitted for {selectedLogYear}.
              </p>

              <div className="space-y-1.5">
                <label className="block text-[10px] font-black text-[#BF360C] uppercase tracking-wider">Type &ldquo;SEAL&rdquo; to confirm:</label>
                <input
                  type="text"
                  value={sealYearInput}
                  onChange={(e) => setSealYearInput(e.target.value)}
                  placeholder="Type SEAL here..."
                  className="w-full px-3.5 py-2.5 bg-[#FAF8F5] border-2 border-[#BF360C]/30 rounded-xl text-xs font-mono font-black text-[#BF360C] focus:outline-none focus:border-[#BF360C] uppercase text-center"
                />
              </div>

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowSealConfirm(false);
                    setSealYearInput('');
                  }}
                  className="flex-1 py-2.5 bg-white border border-[#D5CFC1] hover:bg-[#FAF8F5] text-slate-700 text-xs font-bold rounded-xl cursor-pointer text-center font-display"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={sealYearInput.toUpperCase() !== 'SEAL'}
                  onClick={() => {
                    handleSealLogYear(parseInt(selectedLogYear));
                    setShowSealConfirm(false);
                    setSealYearInput('');
                  }}
                  className="flex-1 py-2.5 bg-[#BF360C] hover:bg-[#8D2300] disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-extrabold rounded-xl cursor-pointer text-center shadow-md flex items-center justify-center gap-1.5 font-display"
                >
                  <Check className="w-4 h-4" />
                  <span>Seal Now</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ARCHIVE USER / OFFICER ACCOUNT MODAL (Stage 1 — Permanent delete happens in Archive Vault) */}
      <ArchiveRecordModal
        isOpen={Boolean(userToArchive)}
        entityLabel="User Account"
        recordTitle={userToArchive ? `${userToArchive.name} (@${userToArchive.username})` : ''}
        recordSubtitle={userToArchive ? `Role: ${userToArchive.role.replace(/_/g, ' ')}` : undefined}
        impactNote="Archiving immediately pauses sign-in and revokes active sessions for this account while preserving audit history. You can restore or permanently delete it anytime from the Archive Vault."
        onClose={() => setUserToArchive(null)}
        onConfirm={(reason) => {
          if (userToArchive) onToggleArchiveUser?.(userToArchive.id, true, reason);
          setUserToArchive(null);
        }}
      />

      {/* PRESIDENT CENTRALIZED ARCHIVE VAULT */}
      <ArchiveVaultModal
        isOpen={showArchiveVault}
        onClose={() => setShowArchiveVault(false)}
        members={members}
        users={users}
        meetings={meetings}
        resolutions={resolutions}
        funds={funds}
        transactions={transactions}
        announcements={announcements}
        activities={activities}
        achievements={achievements}
        products={products}
        inventory={inventory}
        livestockIgp={livestockIgp}
        onRestore={(entity, id) => {
          switch (entity) {
            case 'member': onToggleArchiveMember?.(id, false); break;
            case 'user': onToggleArchiveUser?.(id, false); break;
            case 'meeting': onToggleArchiveMeeting?.(id, false); break;
            case 'resolution': onToggleArchiveResolution?.(id, false); break;
            case 'fund': onToggleArchiveFund?.(id, false); break;
            case 'transaction': onToggleArchiveTransaction?.(id, false); break;
            case 'announcement': onToggleArchiveAnnouncement?.(id, false); break;
            case 'activity': onToggleArchiveActivity?.(id, false); break;
            case 'achievement': onToggleArchiveAchievement?.(id, false); break;
            case 'product': onToggleArchiveProduct?.(id, false); break;
            case 'inventory': onToggleArchiveInventory?.(id, false); break;
            case 'igp_expense': onToggleArchiveIgpExpense?.(id, false); break;
            case 'igp_sale': onToggleArchiveIgpSale?.(id, false); break;
            case 'igp_handler': onToggleArchiveIgpHandler?.(id, false); break;
          }
        }}
        onPermanentDelete={(entity, id, reason) => {
          switch (entity) {
            case 'member': onDeleteMember?.(id, reason); break;
            case 'user': onDeleteUser?.(id, reason); break;
            case 'meeting': onDeleteMeeting?.(id, reason); break;
            case 'resolution': onDeleteResolution?.(id, reason); break;
            case 'fund': onDeleteFund?.(id, reason); break;
            case 'transaction': onDeleteTransaction?.(id, reason); break;
            case 'announcement': onDeleteAnnouncement?.(id, reason); break;
            case 'activity': onDeleteActivity?.(id, reason); break;
            case 'achievement': onDeleteAchievement?.(id, reason); break;
            case 'product': onDeleteProduct?.(id, reason); break;
            case 'inventory': onDeleteInventory?.(id, reason); break;
            case 'igp_expense': onDeleteIgpExpense?.(id, reason); break;
            case 'igp_sale': onDeleteIgpSale?.(id, reason); break;
            case 'igp_handler': onDeleteIgpHandler?.(id, reason); break;
          }
        }}
      />

      {/* LOAD & RESTORE BACKUP MODAL */}
      {pendingBackup && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 z-[70] animate-fade-in">
          <div className="bg-white border-2 border-amber-600 w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden p-6 text-left space-y-4">
            <div className="flex items-center gap-3 border-b border-amber-100 pb-3">
              <div className="w-12 h-12 rounded-2xl bg-amber-100 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0">
                <Database className="w-6 h-6" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="font-extrabold text-slate-900 text-base">Load & Restore System Backup</h3>
                <p className="text-xs text-amber-700 font-bold uppercase tracking-wider">Database Ingestion & State Recovery</p>
              </div>
              <button
                type="button"
                onClick={() => setPendingBackup(null)}
                className="p-1.5 hover:bg-slate-100 rounded-xl text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 space-y-1">
                <div className="font-bold text-amber-900 flex justify-between">
                  <span>Export Date:</span>
                  <span className="font-mono">{pendingBackup.exportDate ? new Date(pendingBackup.exportDate).toLocaleString() : 'Not specified'}</span>
                </div>
                <div className="font-bold text-amber-900 flex justify-between">
                  <span>Exported By:</span>
                  <span>{pendingBackup.exportedBy || 'AFA Administrator'}</span>
                </div>
                <div className="font-bold text-amber-900 flex justify-between">
                  <span>Association:</span>
                  <span className="truncate">{pendingBackup.association || 'Alegria Farmers Association'}</span>
                </div>
              </div>

              <div>
                <h4 className="font-extrabold text-slate-800 text-xs uppercase tracking-wider mb-2">Detected Records to Restore:</h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <div className="bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-center">
                    <div className="text-lg font-black text-[#1B4332]">{pendingBackup.data?.members?.length || pendingBackup.members?.length || 0}</div>
                    <div className="text-[10px] font-bold text-slate-500 uppercase">Members</div>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-center">
                    <div className="text-lg font-black text-emerald-700">{pendingBackup.data?.transactions?.length || pendingBackup.transactions?.length || pendingBackup.data?.financialTransactions?.length || 0}</div>
                    <div className="text-[10px] font-bold text-slate-500 uppercase">Transactions</div>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-center">
                    <div className="text-lg font-black text-blue-700">{pendingBackup.data?.meetings?.length || pendingBackup.meetings?.length || 0}</div>
                    <div className="text-[10px] font-bold text-slate-500 uppercase">Meetings</div>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-center">
                    <div className="text-lg font-black text-indigo-700">{pendingBackup.data?.resolutions?.length || pendingBackup.resolutions?.length || 0}</div>
                    <div className="text-[10px] font-bold text-slate-500 uppercase">Resolutions</div>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-center">
                    <div className="text-lg font-black text-amber-700">{pendingBackup.data?.products?.length || pendingBackup.products?.length || 0}</div>
                    <div className="text-[10px] font-bold text-slate-500 uppercase">Products</div>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-center">
                    <div className="text-lg font-black text-purple-700">{pendingBackup.data?.activities?.length || pendingBackup.activities?.length || 0}</div>
                    <div className="text-[10px] font-bold text-slate-500 uppercase">Activities</div>
                  </div>
                </div>
              </div>

              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl text-emerald-950 text-[11px] space-y-1">
                <div className="font-extrabold flex items-center gap-1.5 text-emerald-900">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Automatic Database Synchronization</span>
                </div>
                <p>
                  Confirming this restore will update your local session and immediately synchronize and persist all rows directly to your connected PostgreSQL database (<code>afa_db</code>).
                </p>
              </div>

              {backupRestoreError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs font-bold">
                  {backupRestoreError}
                </div>
              )}
            </div>

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setPendingBackup(null)}
                disabled={isRestoringBackup}
                className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl cursor-pointer text-center"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmRestore}
                disabled={isRestoringBackup}
                className="flex-1 py-2.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold rounded-xl cursor-pointer text-center shadow-md flex items-center justify-center gap-2"
              >
                {isRestoringBackup ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Restoring & Syncing...</span>
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4" />
                    <span>Confirm & Restore Backup</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PRINT MINUTES DIALOG */}
      <PrintMinutesModal
        meeting={selectedMeetingForPrint}
        onClose={() => setSelectedMeetingForPrint(null)}
        users={users}
      />
    </div>
  );
}
