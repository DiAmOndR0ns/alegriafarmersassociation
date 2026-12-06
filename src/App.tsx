import React, { useState, useEffect, useRef, Suspense, lazy } from 'react';
import {
  OfficerRole, Member, PendingMember, Meeting, Resolution,
  FinancialTransaction, Announcement, SyncQueueItem, SystemLog, User, LivestockIgpState,
  IgpExpense, IgpSale, IgpProjectHandler, EggHarvestLog, LivestockMortalityLog, Product, PublicProduct, AssociationActivity, AssociationAchievement, OrganizationFund, DatabaseStatus, InventoryItem,
  PasswordResetResult, DelegationRequest, DelegationScope,
  MembershipPayment, MembershipPaymentMethod, MembershipYearSnapshot
} from './types';
import type { PublicSummary } from './components/GuestPortal';
import {
  INITIAL_MEMBERS, INITIAL_MEETINGS, INITIAL_RESOLUTIONS,
  INITIAL_TRANSACTIONS, INITIAL_ANNOUNCEMENTS, INITIAL_LOGS, INITIAL_LIVESTOCK_IGP,
  INITIAL_ACTIVITIES, INITIAL_FUNDS
} from './initialData';
import OfflineIndicator from './components/OfflineIndicator';
import DashboardSkeleton from './components/DashboardSkeleton';

const SecretaryView = lazy(() => import('./components/SecretaryView'));
const TreasurerView = lazy(() => import('./components/TreasurerView'));
const AuditorView = lazy(() => import('./components/AuditorView'));
const PioView = lazy(() => import('./components/PioView'));
const ExecutiveView = lazy(() => import('./components/ExecutiveView'));
const BoardMemberView = lazy(() => import('./components/BoardMemberView'));
const AnnouncementDashboard = lazy(() => import('./components/AnnouncementDashboard'));
const LivestockMonitor = lazy(() => import('./components/LivestockMonitor'));
const SyncQueuePanel = lazy(() => import('./components/SyncQueuePanel'));
const AuthScreen = lazy(() => import('./components/AuthScreen'));
const MemberDashboard = lazy(() => import('./components/MemberDashboard'));
const GuestPortal = lazy(() => import('./components/GuestPortal'));
const About = lazy(() => import('./components/About'));
const PrivacyPolicy = lazy(() => import('./components/PrivacyPolicy'));
const OfficerReportModal = lazy(() => import('./components/OfficerReportModal'));
const PresidentReport = lazy(() => import('./components/PresidentReport'));
const ProductManagementModal = lazy(() => import('./components/ProductManagementModal'));
const ApprovedTransactionsModal = lazy(() => import('./components/ApprovedTransactionsModal'));
import { buildReportData } from './components/PresidentReport';
import PasswordChangePrompt from './components/PasswordChangePrompt';
import ConfirmationModal from './components/ConfirmationModal';
import { useDatabaseStatus } from './hooks/useDatabaseStatus';
import { buildAuditChain, hashPassword, verifyPassword, sanitizeUserForStorage } from './utils/audit';
import { isActivityOpenForExpenses } from './utils/activityExpenses';
import {
  computeBudgetVariance,
  computeLiquidationDeadline,
  computeReceiptFingerprint,
  deriveAuditStage,
  getLocalIsoDate,
  getTransactionReceiptUrls,
  isTransactionReadyForBatchAudit
} from './utils/financialAudit';
import type { FinancialAuditChecklist } from './types';
import { generateInitialPassword, getPasswordExpiryStatus, hashPassword as hashPolicyPassword, isLegacyPasswordHash, validatePasswordPolicy } from './utils/passwordPolicy';

import { clearSecureItems, getSecureItem, migrateSecureItems, removeSecureItem, setSecureItem } from './utils/secureStorage';
import { runNightlyBackupCheck } from './utils/backupSystem';
import { computeFundBalances, getInitialFund } from './utils/fundBalance';
import { deriveIgpLivestockInventory } from './utils/igpInventory';
import { getAvailableInventoryQuantity, getRentalStockStatus } from './utils/inventory';
import { getActiveDelegationScopes } from './utils/delegation';
import { downloadBlobFile } from './utils/htmlEscape';
import {
  ANNUAL_MEMBERSHIP_FEE,
  ANNUAL_SINKING_FUND,
  DEFAULT_MEMBERSHIP_DUES,
  MONTHLY_SINKING_FUND,
  PENDING_MEMBER_ID_LABEL,
  UNPAID_DUES_REASON,
  assignNextMemberId,
  buildMembershipYearSnapshot,
  canCloseMembershipYear,
  getPaidThroughYear,
  hasAssignedMemberId,
  hasPaymentForYear
} from './utils/membership';
import {
  Building, ShieldCheck, Megaphone, Users, Coins,
  Layers, CheckCircle, AlertTriangle, HelpCircle, ArrowRight, LogOut, Briefcase, FileText, ShoppingBag,
  ChevronLeft, ChevronRight, Database, Loader2
} from 'lucide-react';

export function mergeSyncRecordsById<T extends { id: string }>(
  remoteRecords: T[],
  localRecords: T[],
  deletedIds: string[] = []
): T[] {
  const records = new Map(remoteRecords.map(record => [record.id, record]));
  localRecords.forEach(record => records.set(record.id, record));
  deletedIds.forEach(id => records.delete(id));
  return Array.from(records.values());
}

interface StoredDeletedIds {
  users?: string[];
  members?: string[];
  pendingMembers?: string[];
  meetings?: string[];
  resolutions?: string[];
  financialTransactions?: string[];
  transactions?: string[];
  announcements?: string[];
  products?: string[];
  activities?: string[];
  achievements?: string[];
  funds?: string[];
  inventory?: string[];
  membershipPayments?: string[];
}

export function filterOutConfirmedPendingMembers(
  pendingList: PendingMember[],
  confirmedMembers: Member[]
): PendingMember[] {
  if (!Array.isArray(pendingList) || pendingList.length === 0) return [];
  if (!Array.isArray(confirmedMembers) || confirmedMembers.length === 0) return pendingList;
  const confirmedIds = new Set(
    confirmedMembers.map(m => String(m?.id || '').trim()).filter(Boolean)
  );
  const confirmedNames = new Set(
    confirmedMembers.map(m => String(m?.name || '').trim().toLowerCase()).filter(Boolean)
  );
  return pendingList.filter(pm => {
    if (!pm) return false;
    const pmId = String(pm.id || '').trim();
    const pmName = String(pm.name || '').trim().toLowerCase();
    return !(
      (pmId && confirmedIds.has(pmId)) ||
      (pmName && confirmedNames.has(pmName))
    );
  });
}

/** Entities a push may carry, keyed by the override field that supplies them. */
const SYNC_ENTITY_KEYS = [
  ['users', 'users'],
  ['members', 'members'],
  ['pendingMembers', 'pendingMembers'],
  ['meetings', 'meetings'],
  ['resolutions', 'resolutions'],
  ['announcements', 'announcements'],
  ['products', 'products'],
  ['activities', 'activities'],
  ['achievements', 'achievements'],
] as const;

export function buildSyncPayload(params: {
  overrides?: Record<string, any>;
  options?: { scope?: 'eggHarvests' | 'mortalityLogs' | 'roleUpdate' | 'presidentApproval' | 'auditorReview' };
  snapshot: { livestockIgp: any; transactions: unknown; funds: unknown } & Record<string, any>;
  deletedIds: StoredDeletedIds | Record<string, unknown>;
  canWriteFinancials: boolean;
  canWriteInventory?: boolean;
  role?: string;
}): Record<string, unknown> {
  const {
    overrides,
    options,
    snapshot,
    deletedIds,
    canWriteFinancials,
    canWriteInventory = canWriteFinancials,
    role
  } = params;
  const scope = options?.scope;

  if (scope === 'eggHarvests') {
    return {
      eggHarvests: overrides?.eggHarvests || snapshot.livestockIgp.eggHarvests || [],
      ...(overrides?.systemLogs !== undefined ? { systemLogs: overrides.systemLogs } : {})
    };
  }
  if (scope === 'mortalityLogs') {
    return {
      mortalityLogs: overrides?.mortalityLogs || snapshot.livestockIgp.mortalityLogs || [],
      ...(overrides?.systemLogs !== undefined ? { systemLogs: overrides.systemLogs } : {})
    };
  }
  if (scope === 'roleUpdate') {
    return {
      roleUpdate: overrides?.roleUpdate,
      ...(overrides?.systemLogs !== undefined ? { systemLogs: overrides.systemLogs } : {})
    };
  }
  if (scope === 'presidentApproval') {
    // Send ONLY the sign-off. A full snapshot here would carry `funds` and the
    // server would strip them, wiping the ledger on every approval.
    return {
      financialTransactions: overrides?.financialTransactions || [],
      presidentApprovalOnly: true,
      ...(overrides?.systemLogs !== undefined ? { systemLogs: overrides.systemLogs } : {})
    };
  }
  if (scope === 'auditorReview') {
    // Same reasoning for the Auditor step: send only the reviewed record.
    return {
      financialTransactions: overrides?.financialTransactions || [],
      auditorReviewOnly: true,
      ...(overrides?.systemLogs !== undefined ? { systemLogs: overrides.systemLogs } : {})
    };
  }

  const normalizedRole = role ? role.trim().toLowerCase().replace(/\s+/g, '_') : undefined;
  const canWriteMembers = !normalizedRole || ['president', 'secretary', 'assistant_secretary', 'treasurer', 'assistant_treasurer'].includes(normalizedRole);
  const canWriteMeetings = !normalizedRole || ['president', 'secretary', 'assistant_secretary', 'vice_president'].includes(normalizedRole);
  const canWriteResolutions = !normalizedRole || ['president', 'secretary', 'assistant_secretary', 'vice_president', 'board_member'].includes(normalizedRole);
  const canDeleteResolutions = !normalizedRole || ['president', 'secretary', 'assistant_secretary'].includes(normalizedRole);

  const isEntityWritableForRole = (payloadKey: string): boolean => {
    if (payloadKey === 'members' || payloadKey === 'pendingMembers') return canWriteMembers;
    if (payloadKey === 'meetings') return canWriteMeetings;
    if (payloadKey === 'resolutions') return canWriteResolutions;
    return true;
  };

  const sanitizeDeletedIdsForRole = (rawDeleted: StoredDeletedIds | Record<string, unknown>) => {
    if (!rawDeleted || typeof rawDeleted !== 'object') return {};
    const copy: Record<string, unknown> = { ...(rawDeleted as Record<string, unknown>) };
    if (!canWriteFinancials) {
      delete copy.financialTransactions;
      delete copy.transactions;
      delete copy.funds;
      delete copy.organizationFunds;
      delete copy.membershipPayments;
      delete copy.membership_payments;
    }
    if (!canWriteInventory) {
      delete copy.inventory;
    }
    if (!canWriteMembers) {
      delete copy.members;
      delete copy.pendingMembers;
      delete copy.pending_members;
    }
    if (!canWriteMeetings) {
      delete copy.meetings;
    }
    if (!canDeleteResolutions) {
      delete copy.resolutions;
    }
    return copy;
  };
  const safeDeletedIds = sanitizeDeletedIdsForRole(deletedIds);

  const hasOverride = overrides !== undefined && Object.keys(overrides).length > 0;

  if (hasOverride) {
    const payload: Record<string, unknown> = {};
    for (const [overrideKey, payloadKey] of SYNC_ENTITY_KEYS) {
      if (overrides![overrideKey] !== undefined && isEntityWritableForRole(payloadKey)) {
        payload[payloadKey] = overrides![overrideKey];
      }
    }
    if (canWriteInventory && overrides!.inventory !== undefined) {
      payload.inventory = overrides!.inventory;
    }
    if (canWriteFinancials && overrides!.financialTransactions !== undefined) {
      payload.financialTransactions = overrides!.financialTransactions;
    }
    if (canWriteFinancials && overrides!.membershipPayments !== undefined) {
      payload.membershipPayments = overrides!.membershipPayments;
    }
    if (canWriteFinancials && overrides!.membershipYearSnapshots !== undefined) {
      payload.membershipYearSnapshots = overrides!.membershipYearSnapshots;
    }
    if (canWriteFinancials && overrides!.funds !== undefined) payload.funds = overrides!.funds;
    const isProducesOnlyIgpOverride =
      overrides!.livestockIgp !== undefined &&
      typeof overrides!.livestockIgp === 'object' &&
      overrides!.livestockIgp !== null &&
      Object.keys(overrides!.livestockIgp).length === 1 &&
      Array.isArray((overrides!.livestockIgp as { produces?: unknown }).produces);
    if ((canWriteFinancials || isProducesOnlyIgpOverride) && overrides!.livestockIgp !== undefined) {
      payload.livestockIgp = overrides!.livestockIgp;
    }
    if (overrides!.systemLogs !== undefined) payload.systemLogs = overrides!.systemLogs;
    payload.deletedIds = safeDeletedIds;
    return payload;
  }

  const snapshotPayload: Record<string, unknown> = {};
  for (const [key] of SYNC_ENTITY_KEYS) {
    if (isEntityWritableForRole(key)) {
      snapshotPayload[key] = snapshot[key];
    }
  }
  snapshotPayload.systemLogs = snapshot.logs;
  if (canWriteInventory) {
    snapshotPayload.inventory = snapshot.inventory;
  }
  if (canWriteFinancials) {
    snapshotPayload.financialTransactions = snapshot.transactions;
    snapshotPayload.funds = snapshot.funds;
    snapshotPayload.livestockIgp = snapshot.livestockIgp;
    snapshotPayload.membershipPayments = snapshot.membershipPayments;
    snapshotPayload.membershipYearSnapshots = snapshot.membershipYearSnapshots;
  }
  snapshotPayload.deletedIds = safeDeletedIds;
  return snapshotPayload;
}

export default function App() {
  // Auth & Accounts State
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const authEpochRef = useRef<number>(0);
  const sessionRefreshAbortRef = useRef<AbortController | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [guestMode, setGuestMode] = useState<boolean>(true);
  const [staticPage, setStaticPage] = useState<'about' | 'privacy' | null>(() => {
    if (typeof window === 'undefined') return null;
    const path = window.location.pathname;
    if (path === '/privacy' || path === '/privacy/') return 'privacy';
    if (path === '/about' || path === '/about/') return 'about';
    return null;
  });
  const [cachedPublicSummary, setCachedPublicSummary] = useState<PublicSummary | null>(null);
  const [cachedPublicAchievements, setCachedPublicAchievements] = useState<AssociationAchievement[] | null>(null);
  const [cachedPublicProducts, setCachedPublicProducts] = useState<PublicProduct[] | null>(null);
  const [dismissedPasswordWarningFor, setDismissedPasswordWarningFor] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      const path = window.location.pathname;
      if (path === '/privacy' || path === '/privacy/') setStaticPage('privacy');
      else if (path === '/about' || path === '/about/') setStaticPage('about');
      else setStaticPage(null);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const openStaticPage = (page: 'about' | 'privacy') => {
    setStaticPage(page);
    if (typeof window !== 'undefined' && typeof window.history?.pushState === 'function') {
      window.history.pushState({ view: page }, '', `/${page}`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const closeStaticPage = () => {
    setStaticPage(null);
    if (typeof window !== 'undefined' && typeof window.history?.pushState === 'function') {
      window.history.pushState({ view: 'portal' }, '', '/');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handlePublicDataLoaded = (payload: {
    summary?: PublicSummary;
    achievements?: AssociationAchievement[];
    products?: PublicProduct[];
  }) => {
    if (payload.summary) setCachedPublicSummary(payload.summary);
    if (payload.achievements) setCachedPublicAchievements(payload.achievements);
    if (payload.products) setCachedPublicProducts(payload.products);
  };

  // Connection and Sync State
  const [isOnline, setIsOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [syncQueue, setSyncQueue] = useState<SyncQueueItem[]>([]);
  const { dbStatus, setDbStatus, checkDatabaseConnection } = useDatabaseStatus();

  // Officer Role State
  const [currentRole, setCurrentRole] = useState<OfficerRole>('President');
  const [officerTab, setOfficerTab] = useState<'tasks' | 'livestock' | 'announcements' | 'member-view' | 'products'>('tasks');
  const [showReportModal, setShowReportModal] = useState<boolean>(false);
  const [showPresidentReport, setShowPresidentReport] = useState<boolean>(false);
  const [showProductModal, setShowProductModal] = useState<boolean>(false);
  const [showApprovedLedgerModal, setShowApprovedLedgerModal] = useState<boolean>(false);
  const [showClearCacheConfirmModal, setShowClearCacheConfirmModal] = useState<boolean>(false);

  // Core App Data States (hydrated from localStorage or initials)
  const [members, setMembers] = useState<Member[]>([]);
  const [pendingMembers, setPendingMembers] = useState<PendingMember[]>([]);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [resolutions, setResolutions] = useState<Resolution[]>([]);
  const [transactions, setTransactions] = useState<FinancialTransaction[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [livestockIgp, setLivestockIgp] = useState<LivestockIgpState>(INITIAL_LIVESTOCK_IGP);
  const [products, setProducts] = useState<Product[]>([]);
  const [activities, setActivities] = useState<AssociationActivity[]>([]);
  const [achievements, setAchievements] = useState<AssociationAchievement[]>([]);
  const [funds, setFunds] = useState<OrganizationFund[]>([]);
  // Association inventory registry — custodial duty of the Auditor (no Property Custodian officer exists)
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [logs, setLogs] = useState<SystemLog[]>([]);
  // Annual membership dues ledger + the frozen rosters of closed membership years.
  const [membershipPayments, setMembershipPayments] = useState<MembershipPayment[]>([]);
  const [membershipYearSnapshots, setMembershipYearSnapshots] = useState<MembershipYearSnapshot[]>([]);
  const [duesAmount, setDuesAmount] = useState<number>(DEFAULT_MEMBERSHIP_DUES);
  const [delegationRequests, setDelegationRequests] = useState<DelegationRequest[]>([]);
  const [isRefreshingDelegations, setIsRefreshingDelegations] = useState(false);
  const activeDelegationScopes = getActiveDelegationScopes(delegationRequests, currentUser?.id || '');
  const hasDelegatedPasswordChange = currentRole === 'Vice_President' && activeDelegationScopes.has('password_change');
  const hasDelegatedRecordApproval = currentRole === 'Vice_President' && activeDelegationScopes.has('record_approval');
  const hasDelegatedContentPosting = currentRole === 'Vice_President' && activeDelegationScopes.has('announcements_activities');
  const canManageIgpProjects =
    currentRole === 'Treasurer' ||
    currentRole === 'Assistant_Treasurer';
  const [isHydrating, setIsHydrating] = useState(true);
  const [isLoadingPostLogin, setIsLoadingPostLogin] = useState(false);
  const [hasPendingCloudSync, setHasPendingCloudSync] = useState(false);

  // Ref to prevent overlapping push requests and track synchronization status
  const isSyncingRef = useRef<boolean>(false);
  const hasPendingCloudSyncRef = useRef<boolean>(false);
  // Monotonic counter incremented on every local mutation/push so slow background
  // pulls that started before an edit can never overwrite fresher local state.
  const localMutationEpochRef = useRef<number>(0);
  const pendingScopedRetriesRef = useRef<Array<{
    overrides: Record<string, any> | undefined;
    options: { silent?: boolean; source?: string; scope?: 'eggHarvests' | 'mortalityLogs' | 'roleUpdate' | 'presidentApproval' | 'auditorReview' } | undefined;
  }>>([]);
  const syncQueueRef = useRef<SyncQueueItem[]>([]);
  const deletedIdsRef = useRef<StoredDeletedIds>({});
  const pendingSyncsRef = useRef<Array<{
    run: () => Promise<boolean>;
    resolve: (synced: boolean) => void;
    isFullSync?: boolean;
    waiters?: Array<(synced: boolean) => void>;
  }>>([]);
  const lastFocusSyncAtRef = useRef<number>(0);

  const updatePendingCloudSync = (pending: boolean) => {
    hasPendingCloudSyncRef.current = pending;
    setHasPendingCloudSync(pending);
  };
  const appDataRef = useRef({
    users: [] as User[],
    members: [] as Member[],
    pendingMembers: [] as PendingMember[],
    meetings: [] as Meeting[],
    resolutions: [] as Resolution[],
    transactions: [] as FinancialTransaction[],
    announcements: [] as Announcement[],
    products: [] as Product[],
    activities: [] as AssociationActivity[],
    achievements: [] as AssociationAchievement[],
    livestockIgp: INITIAL_LIVESTOCK_IGP,
    funds: [] as OrganizationFund[],
    inventory: [] as InventoryItem[],
    membershipPayments: [] as MembershipPayment[],
    membershipYearSnapshots: [] as MembershipYearSnapshot[],
    logs: [] as SystemLog[]
  });

  // Keep appDataRef up-to-date synchronously with current states
  useEffect(() => {
    appDataRef.current = {
      users,
      members,
      pendingMembers,
      meetings,
      resolutions,
      transactions,
      announcements,
      products,
      activities,
      achievements,
      livestockIgp,
      funds,
      inventory,
      membershipPayments,
      membershipYearSnapshots,
      logs
    };
  }, [users, members, pendingMembers, meetings, resolutions, transactions, announcements, products, activities, achievements, livestockIgp, funds, inventory, membershipPayments, membershipYearSnapshots, logs]);

  // Feedback State (Toasts)
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'warning' | 'info' | 'error' } | null>(null);

  const jumpToDashboardSection = (sectionId: string) => {
    const target = document.getElementById(sectionId);
    if (!target) return;

    const topOffset = window.innerWidth >= 1024 ? 130 : 90;
    const y = target.getBoundingClientRect().top + window.scrollY - topOffset;
    window.scrollTo({ top: y, behavior: 'smooth' });
  };

  // Load and migrate encrypted browser data on mount.
  useEffect(() => {
    let cancelled = false;
    const loadLocalData = async () => {
      try {
        const storageKeys = ['bafa_members', 'bafa_pending_members', 'bafa_meetings', 'bafa_resolutions', 'bafa_transactions', 'bafa_announcements', 'bafa_afa_igp', 'bafa_products', 'bafa_activities', 'bafa_achievements', 'bafa_funds', 'bafa_inventory', 'bafa_delegation_requests', 'bafa_membership_payments', 'bafa_membership_year_snapshots', 'bafa_membership_dues_amount', 'bafa_sync_queue', 'bafa_deleted_ids', 'bafa_pending_cloud_sync', 'bafa_logs', 'bafa_users', 'bafa_current_user', 'bafa_read_announcements', 'bafa_closed_log_years', 'bafa_treasurer_categories'];
        clearSecureItems(['bafa_hog_raising', 'bafa_deleted_archive']);
        await migrateSecureItems(storageKeys).catch((migErr) => {
          console.warn('[Local Storage] Partial migration warning (continuing boot):', migErr);
        });
        if (cancelled) return;
        const readSecureSafe = async <T,>(key: string): Promise<T | null> => {
          try {
            return await getSecureItem<T>(key);
          } catch (readErr) {
            console.warn(`[Local Storage] Clearing unreadable encrypted item "${key}" so cloud sync can repopulate it:`, readErr);
            removeSecureItem(key);
            return null;
          }
        };
        const [storedMembers, storedPendingMembers, storedMeetings, storedResolutions, storedTransactions, storedAnnouncements, storedLivestockIgp, storedProducts, storedActivities, storedAchievements, storedFunds, storedInventory, storedQueue, storedLogs, storedUsers, storedPendingCloudSync, storedDeletedIds, storedDelegationRequests, storedMembershipPayments, storedMembershipYearSnapshots, storedDuesAmount] = await Promise.all([
          readSecureSafe<Member[]>('bafa_members'),
          readSecureSafe<PendingMember[]>('bafa_pending_members'),
          readSecureSafe<Meeting[]>('bafa_meetings'),
          readSecureSafe<Resolution[]>('bafa_resolutions'),
          readSecureSafe<FinancialTransaction[]>('bafa_transactions'),
          readSecureSafe<Announcement[]>('bafa_announcements'),
          readSecureSafe<LivestockIgpState>('bafa_afa_igp'),
          readSecureSafe<Product[]>('bafa_products'),
          readSecureSafe<AssociationActivity[]>('bafa_activities'),
          readSecureSafe<AssociationAchievement[]>('bafa_achievements'),
          readSecureSafe<OrganizationFund[]>('bafa_funds'),
          readSecureSafe<InventoryItem[]>('bafa_inventory'),
          readSecureSafe<SyncQueueItem[]>('bafa_sync_queue'),
          readSecureSafe<SystemLog[]>('bafa_logs'),
          readSecureSafe<User[]>('bafa_users'),
          readSecureSafe<boolean>('bafa_pending_cloud_sync'),
          readSecureSafe<StoredDeletedIds>('bafa_deleted_ids'),
          readSecureSafe<DelegationRequest[]>('bafa_delegation_requests'),
          readSecureSafe<MembershipPayment[]>('bafa_membership_payments'),
          readSecureSafe<MembershipYearSnapshot[]>('bafa_membership_year_snapshots'),
          readSecureSafe<number>('bafa_membership_dues_amount')
        ]);
        deletedIdsRef.current = storedDeletedIds || {};
        const hasStoredDeletions = Object.values(deletedIdsRef.current).some(ids => Array.isArray(ids) && ids.length > 0);
        updatePendingCloudSync(Boolean(storedPendingCloudSync) || Boolean(storedQueue?.length) || hasStoredDeletions);

        // Detect and clear legacy dummy seed data from previous versions (e.g. Roberto Cañete / m-001)
        const storedMembersText = JSON.stringify(storedMembers || []);
        const hasOldSeedMembers = storedMembersText.includes('m-001') || storedMembersText.includes('Roberto M. Cañete') || storedMembersText.includes('Juanito') || storedMembersText.includes('user-m1');
        if (hasOldSeedMembers) {
          console.log('[Auto-Cleanup]: Detected legacy dummy seed data in local cache. Cleaning storage for real data...');
          clearSecureItems(['bafa_members', 'bafa_meetings', 'bafa_resolutions', 'bafa_transactions', 'bafa_announcements', 'bafa_products', 'bafa_activities', 'bafa_achievements', 'bafa_funds', 'bafa_afa_igp']);
          setMembers([]);
          setMeetings([]);
          setResolutions([]);
          setTransactions([]);
          setAnnouncements([]);
          setProducts([]);
          setActivities([]);
          setAchievements([]);
          setFunds([]);
          setLivestockIgp(INITIAL_LIVESTOCK_IGP);
        } else {
          setMembers(storedMembers || INITIAL_MEMBERS);
          setMeetings(storedMeetings || INITIAL_MEETINGS);
          setResolutions(storedResolutions || INITIAL_RESOLUTIONS);
          setTransactions(storedTransactions || INITIAL_TRANSACTIONS);
          setAnnouncements(storedAnnouncements || INITIAL_ANNOUNCEMENTS);
          setLivestockIgp(storedLivestockIgp || INITIAL_LIVESTOCK_IGP);
          const legacySeedProductIds = new Set(['prod-chairs-rental', 'prod-sacks-rental', 'prod-coffee', 'prod-corn', 'prod-coconut']);
          const localProducts = Array.isArray(storedProducts)
            ? storedProducts.filter(product => !legacySeedProductIds.has(product.id))
            : [];
          setProducts(localProducts);
          if (localProducts.length !== (storedProducts?.length || 0)) {
            updateStorage('bafa_products', localProducts);
          }
          setActivities(storedActivities || INITIAL_ACTIVITIES);
          setAchievements(storedAchievements || []);
          setFunds(storedFunds || INITIAL_FUNDS);
          setInventory(storedInventory || []);
        }
        setDelegationRequests(Array.isArray(storedDelegationRequests) ? storedDelegationRequests : []);
        const initialConfirmedMembers = hasOldSeedMembers ? [] : (storedMembers || INITIAL_MEMBERS);
        const deduplicatedStoredPending = filterOutConfirmedPendingMembers(
          Array.isArray(storedPendingMembers) ? storedPendingMembers : [],
          initialConfirmedMembers
        );
        setPendingMembers(deduplicatedStoredPending);
        if (Array.isArray(storedPendingMembers) && deduplicatedStoredPending.length !== storedPendingMembers.length) {
          void updateStorage('bafa_pending_members', deduplicatedStoredPending);
        }
        setMembershipPayments(Array.isArray(storedMembershipPayments) ? storedMembershipPayments : []);
        setMembershipYearSnapshots(Array.isArray(storedMembershipYearSnapshots) ? storedMembershipYearSnapshots : []);
        const storedDues = Number(storedDuesAmount);
        // Migrate legacy default of PHP 100 to the updated PHP 145 annual collection (PHP 25 membership + PHP 120 sinking fund).
        const resolvedDues = Number.isFinite(storedDues) && storedDues > 0 && storedDues !== 100
          ? storedDues
          : DEFAULT_MEMBERSHIP_DUES;
        setDuesAmount(resolvedDues);
        if (storedDues === 100) {
          void updateStorage('bafa_membership_dues_amount', DEFAULT_MEMBERSHIP_DUES);
        }

        syncQueueRef.current = storedQueue || [];
        setSyncQueue(syncQueueRef.current);

        const parsedUsers = storedUsers || [];
        // Filter out any dummy members from users and strip any plain-text passwords
        const sanitizedUsers = (Array.isArray(parsedUsers) ? parsedUsers : [])
          .filter((u: any) => u.role !== 'Member' || !u.id.startsWith('user-m'))
          .map((u: any) => {
            const copy = { ...u };
            const isPresident = copy.role?.toLowerCase() === 'president';
            if (isPresident) {
              copy.mfaEnabled = true;
            }
            const hadLegacyPlaintext = Boolean(copy.password);
            if (copy.password) {
              copy.passwordHash = copy.passwordHash?.startsWith('$2') ? copy.passwordHash : hashPolicyPassword(copy.password);
              copy.passwordChangedAt = copy.passwordChangedAt || new Date(0).toISOString();
              copy.passwordHistory = copy.passwordHistory || [];
              copy.mustChangePassword = true;
              delete copy.password;
            }
            if (hadLegacyPlaintext || !copy.passwordHash?.startsWith('$2')) copy.mustChangePassword = true;
            if (!copy.passwordHistory) copy.passwordHistory = [];
            return copy;
          });
        setUsers(sanitizedUsers);
        void setSecureItem('bafa_users', sanitizedUsers);

        if (import.meta.env.DEV) {
          void fetch('/api/dev/local-officers')
            .then(async (devRes) => {
              if (!devRes.ok || cancelled) return;
              const devData = await devRes.json();
              if (devData?.success && Array.isArray(devData.officers) && devData.officers.length > 0) {
                setUsers((prevUsers) => {
                  const merged = [...prevUsers];
                  for (const devOfficer of devData.officers) {
                    const existingIdx = merged.findIndex(
                      (u: any) =>
                        u.id === devOfficer.id ||
                        String(u.username || '').toLowerCase() === String(devOfficer.username || '').toLowerCase()
                    );
                    if (existingIdx === -1) {
                      const hasRoleAlready = devOfficer.role !== 'Board_Member' &&
                        merged.some((u: any) => u.role === devOfficer.role);
                      if (!hasRoleAlready) {
                        merged.push(devOfficer);
                      }
                    } else if (String(merged[existingIdx].id || '').startsWith('local-officer-')) {
                      const prev = merged[existingIdx];
                      merged[existingIdx] = {
                        ...devOfficer,
                        ...prev,
                        passwordHash: devOfficer.passwordHash,
                        totpSecret: devOfficer.totpSecret ?? prev.totpSecret,
                        mfaEnabled: devOfficer.mfaEnabled
                      };
                    }
                  }
                  void setSecureItem('bafa_users', merged);
                  return merged;
                });
              }
            })
            .catch(() => {
              // Ignore when offline or outside local dev server.
            });
        }
        const finalLocalUsers = sanitizedUsers;

        const storedCurr = await readSecureSafe<User>('bafa_current_user');
        if (storedCurr?.password) {
          const safeCurrentUser = { ...storedCurr };
          delete safeCurrentUser.password;
          await setSecureItem('bafa_current_user', safeCurrentUser);
        }
        if (storedCurr && !cancelled) {
          const matchedStoredUser = finalLocalUsers.find((u: User) => u.id === storedCurr.id);
          const safeUser: User = {
            ...matchedStoredUser,
            ...storedCurr,
            avatarUrl: storedCurr.avatarUrl ?? matchedStoredUser?.avatarUrl
          };
          delete safeUser.password;
          delete safeUser.passwordHash;
          delete safeUser.passwordHistory;
          if (safeUser.role?.toLowerCase() === 'president') {
            safeUser.mfaEnabled = true;
          }
          setCurrentUser(safeUser);
          if (safeUser.role !== 'Member') setCurrentRole(safeUser.role as OfficerRole);
          setGuestMode(false);
        }

        const rawLogs = storedLogs || INITIAL_LOGS;
        const needsChaining = rawLogs.some((l: any) => !l.hash || !l.previousHash);
        const activeLogs = needsChaining ? buildAuditChain(rawLogs) : rawLogs;
        if (needsChaining) {
          updateStorage('bafa_logs', activeLogs);
        }
        appDataRef.current.logs = activeLogs;
        setLogs(activeLogs);

        // Unblock initial UI rendering immediately once local state is hydrated,
        // then verify the server session and database status asynchronously.
        if (!cancelled) {
          setIsHydrating(false);
        }

        // Check authenticated session in parallel without blocking initial UI paint
        const hydrationAuthEpoch = authEpochRef.current;
        try {
          const sessionRes = await fetch('/api/auth/session', {
            credentials: 'same-origin',
            cache: 'no-store'
          });
          if (sessionRes.ok) {
            const result = await sessionRes.json();
            if (cancelled || authEpochRef.current !== hydrationAuthEpoch) {
              // User explicitly logged in or logged out while hydration was in flight.
            } else if (result?.authenticated && result.user) {
              const safeUser = { ...result.user } as User;
              delete safeUser.password;
              delete safeUser.passwordHash;
              delete safeUser.passwordHistory;
              setCurrentUser(safeUser);
              if (safeUser.role !== 'Member') setCurrentRole(safeUser.role as OfficerRole);
              setGuestMode(false);
              setUsers(previous => [safeUser, ...previous.filter(user => user.id !== safeUser.id)]);
              if (typeof result.hasPresident === 'boolean') {
                setDbStatus(prev => ({ ...prev, hasPresident: result.hasPresident }));
              }
            } else if (!result?.authenticated && (import.meta.env.PROD || result?.configured)) {
              // No server session: the visitor is not signed in. Stay on the guest
              // portal (guestMode defaults to true) instead of forcing the login
              // form. `dbStatus.hasPresident` is only populated after a live status
              // check, so never leave a stale `false` standing here, or the login
              // screen offers "First-Time Setup" even though a President exists.
              setCurrentUser(null);
              void removeSecureItem('bafa_current_user');
              setDbStatus(prev => (typeof result.hasPresident === 'boolean'
                ? { ...prev, hasPresident: result.hasPresident }
                : (prev.hasPresident ? prev : { ...prev, hasPresident: undefined })));
            }
          }
        } catch {
          // Offline or session endpoint unreachable
        }

        // Initial database status check
        checkDatabaseConnection();
        void runNightlyBackupCheck();

        // Attempt pulling fresh data from PostgreSQL Cloud Database if online
        const bootPullEpoch = localMutationEpochRef.current;
        fetch('/api/sync/pull')
          .then(async res => {
            const text = await res.text();
            try {
              return JSON.parse(text);
            } catch {
              return { offlineMode: true, success: false };
            }
          })
          .then(res => {
            if (cancelled) return;
            if (res?.success && res.data) {
              // If the user made any local edit or started a push while this slow
              // cold-start boot pull was in flight, do NOT overwrite live state with
              // the stale pre-edit snapshot from Postgres.
              if (
                localMutationEpochRef.current !== bootPullEpoch ||
                isSyncingRef.current ||
                pendingSyncsRef.current.length > 0 ||
                pendingScopedRetriesRef.current.length > 0
              ) {
                console.log('[Cloud DB] Skipping stale boot pull because local changes occurred while pull was in flight.');
                setDbStatus(prev => ({
                  ...prev,
                  connected: true,
                  configured: true,
                  checking: false,
                }));
                return;
              }
              // Pending deletes are derived from the encrypted sync queue.
              let bootDeletedIds: StoredDeletedIds = {};
              try {
                bootDeletedIds = getStoredDeletedIds(storedQueue || []);
              } catch { }

              const hasPendingLocalChanges = Boolean(storedPendingCloudSync) || Boolean(storedQueue?.length) || hasStoredDeletions;
              const hasQueuedEntity = (...entities: string[]) => storedQueue?.some(item =>
                entities.includes(String(item.entityType).toLowerCase())
              ) || false;
              const delUsers = new Set(bootDeletedIds.users || []);
              const delMembers = new Set(bootDeletedIds.members || []);
              const delPendingMembers = new Set(bootDeletedIds.pendingMembers || []);
              const delMeetings = new Set(bootDeletedIds.meetings || []);
              const delResolutions = new Set(bootDeletedIds.resolutions || []);
              const delTx = new Set([...(bootDeletedIds.financialTransactions || []), ...(bootDeletedIds.transactions || [])]);
              const delAnnouncements = new Set(bootDeletedIds.announcements || []);
              const delProducts = new Set(bootDeletedIds.products || []);
              const delActivities = new Set(bootDeletedIds.activities || []);
              const delAchievements = new Set(bootDeletedIds.achievements || []);
              const delFunds = new Set(bootDeletedIds.funds || []);
              const delInventory = new Set(bootDeletedIds.inventory || []);

              const cleanMembers = Array.isArray(res.data.members) ? res.data.members.filter((m: any) => !delMembers.has(m.id)) : [];
              const cleanPendingMembers = Array.isArray(res.data.pendingMembers)
                ? res.data.pendingMembers.filter((pm: any) => !delPendingMembers.has(pm.id))
                : [];
              const cleanMeetings = Array.isArray(res.data.meetings) ? res.data.meetings.filter((m: any) => !delMeetings.has(m.id)) : [];
              const cleanResolutions = Array.isArray(res.data.resolutions) ? res.data.resolutions.filter((r: any) => !delResolutions.has(r.id)) : [];
              const cleanTx = Array.isArray(res.data.financialTransactions) ? res.data.financialTransactions.filter((t: any) => !delTx.has(t.id)) : [];
              const cleanAnnouncements = Array.isArray(res.data.announcements) ? res.data.announcements.filter((a: any) => !delAnnouncements.has(a.id)) : [];
              const cleanProducts = Array.isArray(res.data.products) ? res.data.products.filter((p: any) => !delProducts.has(p.id)) : [];
              const cleanActivities = Array.isArray(res.data.activities) ? res.data.activities.filter((a: any) => !delActivities.has(a.id)) : [];
              const localMembers = hasOldSeedMembers ? [] : storedMembers || [];
              const legacySeedProductIds = new Set(['prod-chairs-rental', 'prod-sacks-rental', 'prod-coffee', 'prod-corn', 'prod-coconut']);
              const localProducts = Array.isArray(storedProducts)
                ? storedProducts.filter(product => !legacySeedProductIds.has(product.id))
                : [];
              const syncedMembers = storedPendingCloudSync || hasQueuedEntity('member') || delMembers.size > 0
                ? mergeSyncRecordsById(cleanMembers, localMembers, bootDeletedIds.members) : cleanMembers;
              const rawSyncedPendingMembers = hasQueuedEntity('pending_member', 'pendingmember', 'pending_members') || delPendingMembers.size > 0
                ? mergeSyncRecordsById(cleanPendingMembers, Array.isArray(storedPendingMembers) ? storedPendingMembers : [], bootDeletedIds.pendingMembers)
                : cleanPendingMembers;
              const syncedPendingMembers = filterOutConfirmedPendingMembers(rawSyncedPendingMembers, syncedMembers);
              const syncedMeetings = storedPendingCloudSync || hasQueuedEntity('meeting') || delMeetings.size > 0
                ? mergeSyncRecordsById(cleanMeetings, storedMeetings || [], bootDeletedIds.meetings) : cleanMeetings;
              const syncedResolutions = storedPendingCloudSync || hasQueuedEntity('resolution') || delResolutions.size > 0
                ? mergeSyncRecordsById(cleanResolutions, storedResolutions || [], bootDeletedIds.resolutions) : cleanResolutions;
              const syncedTransactions = storedPendingCloudSync || hasQueuedEntity('transaction') || delTx.size > 0
                ? mergeSyncRecordsById(cleanTx, storedTransactions || [], bootDeletedIds.financialTransactions) : cleanTx;
              const syncedAnnouncements = storedPendingCloudSync || hasQueuedEntity('announcement') || delAnnouncements.size > 0
                ? mergeSyncRecordsById(cleanAnnouncements, storedAnnouncements || [], bootDeletedIds.announcements) : cleanAnnouncements;
              const syncedProducts = storedPendingCloudSync || hasQueuedEntity('product') || delProducts.size > 0
                ? mergeSyncRecordsById(cleanProducts, localProducts, bootDeletedIds.products) : cleanProducts;
              const syncedActivities = storedPendingCloudSync || hasQueuedEntity('activity') || delActivities.size > 0
                ? mergeSyncRecordsById(cleanActivities, storedActivities || [], bootDeletedIds.activities) : cleanActivities;
              const achievementSource = Array.isArray(res.data.achievements) ? res.data.achievements : [];
              const cleanAchievements = achievementSource.filter((achievement: AssociationAchievement) => !delAchievements.has(achievement.id));
              const cleanFunds = Array.isArray(res.data.funds) ? res.data.funds.filter((f: any) => !delFunds.has(f.id)) : [];
              const cleanInventory = Array.isArray(res.data.inventory) ? res.data.inventory.filter((i: any) => !delInventory.has(i.id)) : [];
              const syncedAchievements = storedPendingCloudSync || hasQueuedEntity('achievement') || delAchievements.size > 0
                ? mergeSyncRecordsById(cleanAchievements, storedAchievements || [], bootDeletedIds.achievements)
                : cleanAchievements;
              const syncedFunds = storedPendingCloudSync || hasQueuedEntity('fund') || delFunds.size > 0
                ? mergeSyncRecordsById(cleanFunds, storedFunds || [], bootDeletedIds.funds) : cleanFunds;
              const syncedInventory = storedPendingCloudSync || hasQueuedEntity('inventory') || delInventory.size > 0
                ? mergeSyncRecordsById(cleanInventory, storedInventory || [], bootDeletedIds.inventory) : cleanInventory;
              const delMembershipPayments = new Set(bootDeletedIds.membershipPayments || []);
              const cleanMembershipPayments = Array.isArray(res.data.membershipPayments)
                ? res.data.membershipPayments.filter((p: any) => !delMembershipPayments.has(p.id))
                : [];
              const syncedMembershipPayments = storedPendingCloudSync || hasQueuedEntity('membership_payment', 'membership_payments') || delMembershipPayments.size > 0
                ? mergeSyncRecordsById(cleanMembershipPayments, storedMembershipPayments || [], bootDeletedIds.membershipPayments)
                : cleanMembershipPayments;
              const syncedMembershipYearSnapshots: MembershipYearSnapshot[] = Array.isArray(res.data.membershipYearSnapshots)
                ? res.data.membershipYearSnapshots as MembershipYearSnapshot[]
                : (storedMembershipYearSnapshots || []);
              const hasPendingLivestockChanges = storedPendingCloudSync || hasQueuedEntity('livestock_expense', 'livestock_sale', 'livestock_harvest', 'egg_harvest', 'livestock_mortality', 'igp_project_handler');
              const syncedLivestockIgp = hasPendingLivestockChanges && storedLivestockIgp
                ? storedLivestockIgp
                : res.data.livestockIgp || storedLivestockIgp || INITIAL_LIVESTOCK_IGP;

              if (Array.isArray(res.data.members) || hasPendingLocalChanges) { setMembers(syncedMembers); updateStorage('bafa_members', syncedMembers); }
              if (Array.isArray(res.data.pendingMembers) || hasPendingLocalChanges) { setPendingMembers(syncedPendingMembers); updateStorage('bafa_pending_members', syncedPendingMembers); }
              if (Array.isArray(res.data.meetings) || hasPendingLocalChanges) { setMeetings(syncedMeetings); updateStorage('bafa_meetings', syncedMeetings); }
              if (Array.isArray(res.data.resolutions) || hasPendingLocalChanges) { setResolutions(syncedResolutions); updateStorage('bafa_resolutions', syncedResolutions); }
              if (Array.isArray(res.data.financialTransactions) || hasPendingLocalChanges) { setTransactions(syncedTransactions); updateStorage('bafa_transactions', syncedTransactions); }
              if (Array.isArray(res.data.announcements) || hasPendingLocalChanges) { setAnnouncements(syncedAnnouncements); updateStorage('bafa_announcements', syncedAnnouncements); }
              if (Array.isArray(res.data.products) || hasPendingLocalChanges) { setProducts(syncedProducts); updateStorage('bafa_products', syncedProducts); }
              if (Array.isArray(res.data.activities) || hasPendingLocalChanges) { setActivities(syncedActivities); updateStorage('bafa_activities', syncedActivities); }
              if (Array.isArray(res.data.delegationRequests)) {
                const syncedDelegations = res.data.delegationRequests as DelegationRequest[];
                setDelegationRequests(syncedDelegations);
                updateStorage('bafa_delegation_requests', syncedDelegations);
              }
              if (Array.isArray(res.data.achievements) || hasPendingLocalChanges) { setAchievements(syncedAchievements); updateStorage('bafa_achievements', syncedAchievements); }
              if (Array.isArray(res.data.funds) || hasPendingLocalChanges) { setFunds(syncedFunds); updateStorage('bafa_funds', syncedFunds); }
              if (Array.isArray(res.data.inventory) || hasPendingLocalChanges) { setInventory(syncedInventory); updateStorage('bafa_inventory', syncedInventory); }
              if (Array.isArray(res.data.membershipPayments) || hasPendingLocalChanges) { setMembershipPayments(syncedMembershipPayments); updateStorage('bafa_membership_payments', syncedMembershipPayments); }
              if (Array.isArray(res.data.membershipYearSnapshots)) { setMembershipYearSnapshots(syncedMembershipYearSnapshots); updateStorage('bafa_membership_year_snapshots', syncedMembershipYearSnapshots); }
              if (res.data.livestockIgp || hasPendingLocalChanges) { setLivestockIgp(syncedLivestockIgp); updateStorage('bafa_afa_igp', syncedLivestockIgp); }
              const cleanUsers = Array.isArray(res.data.users) ? res.data.users
                .filter((u: any) => !delUsers.has(u.id))
                .map((user: User) => {
                  // The database row is the source of truth for credentials. Older rows store a
                  // plaintext `password`; promote it into the hash column exactly once instead of
                  // letting it be dropped during storage sanitization.
                  const isPresident = user.role?.toLowerCase() === 'president';
                  const upgraded = {
                    ...user,
                    mfaEnabled: isPresident ? true : Boolean(user.mfaEnabled),
                    passwordHistory: Array.isArray(user.passwordHistory) ? user.passwordHistory : []
                  };
                  if (upgraded.password) {
                    if (!upgraded.passwordHash?.startsWith('$2')) {
                      upgraded.passwordHash = hashPolicyPassword(upgraded.password);
                      upgraded.passwordChangedAt = upgraded.passwordChangedAt || new Date(0).toISOString();
                    }
                    delete upgraded.password;
                  }
                  upgraded.mustChangePassword = false;
                  return upgraded;
                }) : [];
              const syncedUsers = storedPendingCloudSync || hasQueuedEntity('user', 'officer', 'member') || delUsers.size > 0
                ? mergeSyncRecordsById(cleanUsers, sanitizedUsers, bootDeletedIds.users)
                : cleanUsers;
              if (Array.isArray(res.data.users) || hasPendingLocalChanges) {
                setUsers(syncedUsers);
                updateStorage('bafa_users', syncedUsers);
              }
              console.log('[Cloud DB] Successfully loaded fresh data from PostgreSQL Cloud DB');
              setDbStatus(prev => ({
                ...prev,
                connected: true,
                configured: true,
                checking: false,
              }));

              const remoteLogs = Array.isArray(res.data.logs)
                ? res.data.logs
                : Array.isArray(res.data.systemLogs)
                  ? res.data.systemLogs
                  : [];
              const mergedBootLogs = remoteLogs.length > 0
                ? buildAuditChain(mergeSyncRecordsById(remoteLogs, activeLogs))
                : activeLogs;
              if (remoteLogs.length > 0 || hasPendingLocalChanges) {
                setLogs(mergedBootLogs);
                updateStorage('bafa_logs', mergedBootLogs);
              }

              // Keep appDataRef synchronized immediately so any subsequent sync has the merged state
              appDataRef.current = {
                users: syncedUsers,
                members: syncedMembers,
                pendingMembers: syncedPendingMembers,
                meetings: syncedMeetings,
                resolutions: syncedResolutions,
                transactions: syncedTransactions,
                announcements: syncedAnnouncements,
                products: syncedProducts,
                activities: syncedActivities,
                achievements: syncedAchievements,
                livestockIgp: syncedLivestockIgp,
                funds: syncedFunds,
                inventory: syncedInventory,
                membershipPayments: syncedMembershipPayments,
                membershipYearSnapshots: syncedMembershipYearSnapshots,
                logs: mergedBootLogs
              };

              if (hasPendingLocalChanges && storedCurr) {
                console.log('[Auto-Sync]: Found locally pending changes. Merged them with cloud records and queued a full sync.');
                void pushAllDataToCloud(undefined, { silent: true, source: 'Boot Sync' });
              }
            } else if (res?.offlineMode) {
              console.log('[Cloud DB] Running in offline / local-first storage mode.');
            }
          })
          .catch(err => console.log('[Cloud DB Offline / Unreachable]: using local state', err));
      } catch (e) {
        console.error('Error reading encrypted local storage: ', e);
        // Fallback
        setMembers(INITIAL_MEMBERS);
        setMeetings(INITIAL_MEETINGS);
        setResolutions(INITIAL_RESOLUTIONS);
        setTransactions(INITIAL_TRANSACTIONS);
        setAnnouncements(INITIAL_ANNOUNCEMENTS);
        setLivestockIgp(INITIAL_LIVESTOCK_IGP);
        setAchievements([]);
        setFunds(INITIAL_FUNDS);
        setInventory([]);
        syncQueueRef.current = [];
        setSyncQueue([]);
        setLogs(INITIAL_LOGS);
        setUsers([]);
        if (!cancelled) {
          setIsHydrating(false);
        }
      }
    };
    void loadLocalData();
    return () => { cancelled = true; };
  }, []);

  // Save changes helper with automatic security sanitization
  const updateStorage = async (key: string, data: any) => {
    try {
      if (key === 'bafa_users' && Array.isArray(data)) {
        const sanitized = data.map((u: any) => {
          const copy = { ...u };
          if (copy.password) {
            copy.passwordHash = copy.passwordHash?.startsWith('$2') ? copy.passwordHash : hashPolicyPassword(copy.password);
            copy.passwordChangedAt = copy.passwordChangedAt || new Date(0).toISOString();
            copy.passwordHistory = copy.passwordHistory || [];
            copy.mustChangePassword = true;
            delete copy.password;
          }
          const { password: _password, passwordHash: _passwordHash, passwordHistory: _passwordHistory, ...safeUser } = copy;
          return safeUser;
        });
        await setSecureItem(key, sanitized);
        return;
      }
      if (key === 'bafa_current_user' && data && typeof data === 'object') {
        const writeEpoch = authEpochRef.current;
        const { password: _password, passwordHash: _passwordHash, passwordHistory: _passwordHistory, ...copy } = data;
        await setSecureItem(key, copy);
        if (authEpochRef.current !== writeEpoch) {
          removeSecureItem('bafa_current_user');
        }
        return;
      }
      await setSecureItem(key, data);
    } catch (error) {
      console.error(`Unable to encrypt local storage item ${key}:`, error);
      if (error instanceof DOMException && error.name === 'QuotaExceededError') {
        showToastMessage('Local browser storage is full. Please use a smaller image or clear the cache.', 'warning');
      }
    }
  };

  const showToastMessage = (message: string, type: 'success' | 'warning' | 'info' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4500);
  };

  const refreshDatabaseConfiguration = async (): Promise<boolean | null> => {
    if (dbStatus.configured) return true;
    if (!navigator.onLine) return null;

    try {
      const response = await fetch('/api/db/status');
      if (!response.ok) return null;
      const status = await response.json();
      const configured = Boolean(status.configured);
      setDbStatus(previous => ({
        ...previous,
        configured,
        connected: Boolean(status.connected),
        // `hasPresident` is only known from a live database query; an offline or
        // degraded response must not overwrite it, or the login screen starts
        // offering "First-Time Setup" again.
        hasPresident: typeof status.hasPresident === 'boolean' ? status.hasPresident : previous.hasPresident,
        storageMode: status.storageMode,
        provider: status.provider,
        message: status.message,
        error: status.error,
        timestamp: status.timestamp || new Date().toISOString(),
        checking: false
      }));
      return configured;
    } catch (error) {
      console.warn('[Database Status] Unable to confirm database configuration.', error);
      return null;
    }
  };

  const handleSessionExpired = () => {
    authEpochRef.current += 1;
    sessionRefreshAbortRef.current?.abort();
    sessionRefreshAbortRef.current = null;
    setCurrentUser(null);
    removeSecureItem('bafa_current_user');
    setGuestMode(false);
    void fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store'
    }).catch(() => undefined);
    showToastMessage('Your session expired. Please sign in again. Your saved local changes are preserved.', 'warning');
  };

  const getOfficerName = (role: OfficerRole) => {
    if (currentUser && currentUser.role === role) return currentUser.name;
    const matchedUser = users.find(u => u.role === role);
    if (matchedUser) return matchedUser.name;
    return `AFA ${role.replace('_', ' ')}`;
  };

  // Deletion persistence tracking for PostgreSQL / Supabase
  const getStoredDeletedIds = (queue: SyncQueueItem[] = syncQueueRef.current): StoredDeletedIds => {
    const result: StoredDeletedIds = {};
    (Object.keys(deletedIdsRef.current) as Array<keyof StoredDeletedIds>).forEach(key => {
      const ids = deletedIdsRef.current[key];
      if (Array.isArray(ids)) result[key] = [...ids];
    });
    for (const item of queue) {
      if (item.action !== 'delete' || !item.payload?.id) continue;
      const id = item.payload.id;
      const entity = (item.entityType || '').toLowerCase();
      const keyByEntity: Record<string, keyof StoredDeletedIds> = {
        member: 'members', pending_member: 'pendingMembers', pendingmember: 'pendingMembers',
        user: 'users', officer: 'users', meeting: 'meetings',
        resolution: 'resolutions', transaction: 'financialTransactions',
        financialtransaction: 'financialTransactions', announcement: 'announcements',
        product: 'products', activity: 'activities', achievement: 'achievements', fund: 'funds', inventory: 'inventory'
      };
      const key = keyByEntity[entity];
      if (key) result[key] = Array.from(new Set([...(result[key] || []), id]));
    }
    if (result.financialTransactions) result.transactions = result.financialTransactions;
    return result;
  };

  const storeDeletedId = (entity: keyof StoredDeletedIds, id: string): StoredDeletedIds => {
    const current = getStoredDeletedIds();
    current[entity] = Array.from(new Set([...(current[entity] || []), id]));
    if (entity === 'financialTransactions') {
      current.transactions = Array.from(new Set([...(current.transactions || []), id]));
    } else if (entity === 'transactions') {
      current.financialTransactions = Array.from(new Set([...(current.financialTransactions || []), id]));
    }
    deletedIdsRef.current = current;
    void updateStorage('bafa_deleted_ids', current);
    localMutationEpochRef.current += 1;
    updatePendingCloudSync(true);
    return current;
  };

  const clearStoredDeletedIds = (syncedIds: StoredDeletedIds) => {
    const remaining: StoredDeletedIds = {};
    (Object.keys(deletedIdsRef.current) as Array<keyof StoredDeletedIds>).forEach(key => {
      const current = deletedIdsRef.current[key] || [];
      const synced = new Set(syncedIds[key] || []);
      const unsynced = current.filter(id => !synced.has(id));
      if (unsynced.length > 0) remaining[key] = unsynced;
    });
    deletedIdsRef.current = remaining;
    void updateStorage('bafa_deleted_ids', remaining);
  };

  const hasPendingDeletions = (): boolean => {
    const ids = getStoredDeletedIds();
    return Object.values(ids).some(arr => Array.isArray(arr) && arr.length > 0);
  };

  /**
   * Immediately and permanently removes an item from PostgreSQL Cloud Database,
   * falling back to offline deletion tracking if network is unavailable.
   */
  const deleteFromDatabase = async (
    entity: string,
    idOrIds: string | string[],
    options?: { confirmPermanent?: boolean; reason?: string }
  ): Promise<boolean> => {
    const ids = Array.isArray(idOrIds) ? idOrIds.filter(Boolean) : [idOrIds].filter(Boolean);
    if (ids.length === 0) return true;

    // Track locally in bafa_deleted_ids so the delete is guaranteed even if offline
    const entityKeyMap: Record<string, keyof StoredDeletedIds> = {
      user: 'users',
      users: 'users',
      officer: 'users',
      officers: 'users',
      member: 'members',
      members: 'members',
      pending_member: 'pendingMembers',
      pending_members: 'pendingMembers',
      pendingMembers: 'pendingMembers',
      meeting: 'meetings',
      meetings: 'meetings',
      resolution: 'resolutions',
      resolutions: 'resolutions',
      transaction: 'financialTransactions',
      transactions: 'financialTransactions',
      financialTransaction: 'financialTransactions',
      financialTransactions: 'financialTransactions',
      announcement: 'announcements',
      announcements: 'announcements',
      product: 'products',
      products: 'products',
      activity: 'activities',
      activities: 'activities',
      fund: 'funds',
      funds: 'funds',
      organizationFund: 'funds',
      organizationFunds: 'funds',
      organization_fund: 'funds',
      organization_funds: 'funds',
      inventory: 'inventory',
      achievement: 'achievements',
      achievements: 'achievements',
    };
    const mappedKey = entityKeyMap[entity] as keyof StoredDeletedIds | undefined;
    if (mappedKey) {
      ids.forEach(id => storeDeletedId(mappedKey, id));
    }

    if (!navigator.onLine) {
      console.log(`[Offline Delete Queue]: Queued ${entity} (${ids.join(', ')}) for deletion on connection`);
      return false;
    }

    try {
      let isSuccess = false;
      const res = await fetch('/api/db/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          entity,
          ids,
          ...(options?.confirmPermanent ? { confirmPermanent: true } : {}),
          ...(options?.reason ? { reason: options.reason } : {}),
        })
      }).catch(() => null);

      if (res && res.ok) {
        try {
          const data = await res.json();
          if (data?.success) {
            console.log(`[Cloud DB Delete]: Successfully removed ${entity} (${ids.join(', ')}) directly from database`);
            isSuccess = true;
          }
        } catch { }
      } else if (res && (res.status === 400 || res.status === 403 || res.status === 409)) {
        let errMessage = 'Permanent deletion was blocked by server policy.';
        try {
          const errData = await res.json();
          if (errData?.message) errMessage = errData.message;
        } catch { }
        showToastMessage(errMessage, 'error');
        return false;
      }

      // If /api/db/delete failed with 404/network error, fallback to /api/sync/push
      if (!isSuccess && mappedKey) {
        console.log(`[Cloud DB Delete Fallback]: Dispatching deletion to /api/sync/push for ${entity}...`);
        const pushRes = await fetch('/api/sync/push', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            deleteItem: { entity, id: ids[0] },
            deletedIds: { [mappedKey]: ids }
          })
        }).catch(() => null);

        if (pushRes && pushRes.ok) {
          try {
            const pushData = await pushRes.json();
            if (pushData?.success) {
              console.log(`[Cloud DB Delete Fallback]: Successfully processed deletion via /api/sync/push for ${entity}`);
              isSuccess = true;
            }
          } catch { }
        }
      }

      return isSuccess;
    } catch (err: any) {
      console.warn(`[Cloud DB Delete Network Error]: Stored in pending deletion queue.`, err?.message || err);
      return false;
    }
  };

  const logAction = (action: string, details: string, syncStatus: 'synced' | 'pending' = 'synced', overrideLogs?: SystemLog[]) => {
    const rawNewLog: SystemLog = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      user: getOfficerName(currentRole),
      role: currentRole,
      action,
      details,
      syncStatus,
      hash: '',
      previousHash: ''
    };
    const baseLogs = overrideLogs || (appDataRef.current.logs.length > 0 ? appDataRef.current.logs : logs);
    const updatedLogs = buildAuditChain([rawNewLog, ...baseLogs]);
    appDataRef.current.logs = updatedLogs;
    setLogs(updatedLogs);
    updateStorage('bafa_logs', updatedLogs);
    return updatedLogs[0];
  };

  // Sync Queue handler
  const addToSyncQueue = (
    action: 'create' | 'update' | 'delete',
    entityType: 'user' | 'officer' | 'member' | 'meeting' | 'resolution' | 'transaction' | 'announcement' | 'livestock_expense' | 'livestock_sale' | 'livestock_harvest' | 'product' | 'activity' | string,
    payload: any
  ) => {
    const queueItem: SyncQueueItem = {
      id: `queue-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      timestamp: new Date().toISOString(),
      action,
      entityType,
      payload
    };
    const updatedQueue = [...syncQueueRef.current, queueItem];
    syncQueueRef.current = updatedQueue;
    setSyncQueue(updatedQueue);
    updateStorage('bafa_sync_queue', updatedQueue);
    localMutationEpochRef.current += 1;
    updatePendingCloudSync(true);

    // Also record a pending log
    logAction(
      `Queued Offline: ${action.toUpperCase()} ${entityType}`,
      `Saved offline change for ${action} ${entityType}. Auto-syncs to database on connection.`,
      'pending'
    );
    showToastMessage('Saved offline! Will automatically sync to database without needing to press any button.', 'warning');
  };

  // Central Cloud Synchronization Engine:
  // Pushes all current records and contributions to PostgreSQL/Supabase,
  // and upon successful persistence, immediately clears all locally stored pending queues.
  const pushAllDataToCloud = async (
    overrides?: {
      users?: User[];
      members?: Member[];
      pendingMembers?: PendingMember[];
      meetings?: Meeting[];
      resolutions?: Resolution[];
      financialTransactions?: FinancialTransaction[];
      announcements?: Announcement[];
      products?: Product[];
      activities?: AssociationActivity[];
      achievements?: AssociationAchievement[];
      livestockIgp?: LivestockIgpState;
      eggHarvests?: EggHarvestLog[];
      mortalityLogs?: LivestockMortalityLog[];
      funds?: OrganizationFund[];
      inventory?: InventoryItem[];
      membershipPayments?: MembershipPayment[];
      membershipYearSnapshots?: MembershipYearSnapshot[];
      systemLogs?: SystemLog[];
      deletedIds?: StoredDeletedIds;
      roleUpdate?: { userId: string; role: OfficerRole | 'Member' };
      presidentApprovalOnly?: boolean;
    },
    options?: { silent?: boolean; source?: string; scope?: 'eggHarvests' | 'mortalityLogs' | 'roleUpdate' | 'presidentApproval' | 'auditorReview' }
  ): Promise<boolean> => {
    const scopedWrite = options?.scope === 'eggHarvests' || options?.scope === 'mortalityLogs' || options?.scope === 'roleUpdate' || options?.scope === 'presidentApproval' || options?.scope === 'auditorReview';
    // A push that carries an explicit entity override is a PARTIAL write and must
    // stay that way. Filling the untouched entities from the app snapshot made a
    // Secretary's member save ship `financialTransactions`/`funds`/`livestockIgp`
    // too, and `/api/sync/push` rejects a non-Treasurer for those fields with a
    // 403 that discards the whole request - the member was never stored. See
    // `buildSyncPayload`, which owns that decision.
    const partialWrite = !scopedWrite && overrides !== undefined && Object.keys(overrides).length > 0;
    // PRECONDITION: `overrides` must never be captured loosely. Every push that
    // piggybacks an action ("Auto-Sync while pushing", the sync-queue flush) runs
    // AFTER this function returned, so a retry re-reads the caller's `overrides`
    // closure and would repeat a stale write (e.g. re-insert a deleted member).
    const tracksFullSnapshot = !scopedWrite;
    // Snapshot of the override taken at dispatch time; isTransient re-reads the
    // caller's variable, so only trust it when it still matches this snapshot.
    const overridesAtDispatch = overrides;
    const isTransient = () => overrides !== overridesAtDispatch;
    // Mirrors the server guard in `src/api/push.ts`: only these roles own the
    // ledger, so only they may put financial entities in a payload.
    const senderRole = String(currentUser?.role || '').trim().toLowerCase().replace(/\s+/g, '_');
    const canWriteFinancials = senderRole === 'treasurer' || senderRole === 'assistant_treasurer';
    const canWriteInventory = canWriteFinancials || senderRole === 'auditor' || senderRole === 'president';
    const markFullSyncPending = async () => {
      if (!tracksFullSnapshot) return;
      updatePendingCloudSync(true);
      await updateStorage('bafa_pending_cloud_sync', true);
    };
    const queueScopedRetryIfNeeded = () => {
      if (!scopedWrite) return;
      pendingScopedRetriesRef.current.push({ overrides, options });
    };

    if (overrides !== undefined || scopedWrite) {
      localMutationEpochRef.current += 1;
    }

    if (!currentUser) {
      return false;
    }
    if (!navigator.onLine) {
      await markFullSyncPending();
      queueScopedRetryIfNeeded();
      return false;
    }
    // Acquire the sync mutex synchronously BEFORE any `await` so two pushes fired
    // in the same event tick (e.g., rapid sequential actions) NEVER overlap on the
    // server and deadlock on shared tables such as `system_logs`.
    if (isSyncingRef.current) {
      await markFullSyncPending();
      const isFullSync = overrides === undefined && !scopedWrite;
      if (isFullSync) {
        const existingFullSync = pendingSyncsRef.current.find(item => item.isFullSync);
        if (existingFullSync) {
          return new Promise((resolve) => {
            existingFullSync.waiters = existingFullSync.waiters || [];
            existingFullSync.waiters.push(resolve);
          });
        }
      }
      console.log('[Auto-Sync]: Synchronization already in-flight; queueing this update.');
      return new Promise((resolve) => {
        pendingSyncsRef.current.push({
          run: () => pushAllDataToCloud(overrides, options),
          resolve,
          isFullSync,
          waiters: []
        });
      });
    }

    isSyncingRef.current = true;
    setIsSyncing(true);
    const queuedIdsAtStart = new Set(syncQueueRef.current.map(item => item.id));
    const currentLogsSnapshot = appDataRef.current.logs.length > 0 ? appDataRef.current.logs : logs;
    const pendingLogIdsAtStart = new Set(currentLogsSnapshot.filter(log => log.syncStatus === 'pending').map(log => log.id));

    try {
      if (await refreshDatabaseConfiguration() !== true) {
        await markFullSyncPending();
        queueScopedRetryIfNeeded();
        return false;
      }
      await markFullSyncPending();
      // A retried transient action (see `overridesAtDispatch`) already wrote its
      // entity through the full-sync path this retry waits on; re-sending the
      // captured override would clobber anything saved in the meantime.
      if (isTransient()) {
        console.log('[Auto-Sync]: Retried action already covered by the full sync; skipping the repeat write.');
        return true;
      }
      const currentDeletedIds = overrides?.deletedIds || getStoredDeletedIds();
      // `appDataRef` is only refreshed by a `useEffect`, i.e. after a render. A
      // push issued in the same tick as `setMembers(saveMembers(...))` sees the
      // PREVIOUS arrays there, so a full snapshot would omit the record that was
      // just created. When the caller supplies overrides, build the payload from
      // THOSE - they are the live values - and use the ref only as a fallback.
      const overrideHasEntries = overrides !== undefined
        && Object.keys(overrides).some(key => (overrides as Record<string, unknown>)[key] !== undefined);
      const canWriteSystemLogs = senderRole !== '' && senderRole !== 'member';
      const recentSystemLogs = (() => {
        const allLogs = appDataRef.current.logs || [];
        const pendingLogs = allLogs.filter(l => l.syncStatus === 'pending');
        const headLogs = allLogs.slice(0, 5);
        const seen = new Set<string>();
        const combined: SystemLog[] = [];
        for (const item of [...pendingLogs, ...headLogs]) {
          if (item?.id && !seen.has(item.id)) {
            seen.add(item.id);
            combined.push(item);
          }
        }
        return combined;
      })();
      const effectiveOverrides = overrideHasEntries && canWriteSystemLogs && overrides?.systemLogs === undefined
        ? { ...overrides, systemLogs: recentSystemLogs }
        : overrides;
      const snap = overrideHasEntries
        ? {
          ...appDataRef.current,
          users: effectiveOverrides?.users ?? appDataRef.current.users,
          members: effectiveOverrides?.members ?? appDataRef.current.members,
          pendingMembers: effectiveOverrides?.pendingMembers ?? appDataRef.current.pendingMembers,
          meetings: effectiveOverrides?.meetings ?? appDataRef.current.meetings,
          resolutions: effectiveOverrides?.resolutions ?? appDataRef.current.resolutions,
          transactions: effectiveOverrides?.financialTransactions ?? appDataRef.current.transactions,
          announcements: effectiveOverrides?.announcements ?? appDataRef.current.announcements,
          products: effectiveOverrides?.products ?? appDataRef.current.products,
          activities: effectiveOverrides?.activities ?? appDataRef.current.activities,
          achievements: effectiveOverrides?.achievements ?? appDataRef.current.achievements,
          livestockIgp: effectiveOverrides?.livestockIgp ?? appDataRef.current.livestockIgp,
          funds: effectiveOverrides?.funds ?? appDataRef.current.funds,
          inventory: effectiveOverrides?.inventory ?? appDataRef.current.inventory,
          membershipPayments: effectiveOverrides?.membershipPayments ?? appDataRef.current.membershipPayments,
          membershipYearSnapshots: effectiveOverrides?.membershipYearSnapshots ?? appDataRef.current.membershipYearSnapshots,
          logs: effectiveOverrides?.systemLogs ?? appDataRef.current.logs
        }
        : appDataRef.current;
      const payload = buildSyncPayload({
        overrides: effectiveOverrides,
        options,
        snapshot: snap,
        deletedIds: currentDeletedIds,
        canWriteFinancials,
        canWriteInventory,
        role: currentUser?.role
      });

      // Split oversized sync payloads (e.g. full snapshots carrying many base64 photos)
      // into sequential under-limit chunks so /api/sync/push never hits HTTP 413.
      const MAX_PUSH_BYTES = 2_500_000;
      const utf8ByteLength = (text: string) =>
        typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(text).length : text.length * 2;
      const buildPushChunks = (fullPayload: Record<string, unknown>): Record<string, unknown>[] => {
        const serialized = JSON.stringify(fullPayload);
        if (utf8ByteLength(serialized) <= MAX_PUSH_BYTES) return [fullPayload];

        const chunks: Record<string, unknown>[] = [];
        const baseFlags: Record<string, unknown> = {};
        for (const flagKey of ['presidentApprovalOnly', 'auditorReviewOnly', 'appendEggHarvests', 'appendMortalityLogs']) {
          if (flagKey in fullPayload) baseFlags[flagKey] = fullPayload[flagKey];
        }
        let currentChunk: Record<string, unknown> = { ...baseFlags };
        let currentSize = utf8ByteLength(JSON.stringify(currentChunk));

        const flushChunk = () => {
          if (Object.keys(currentChunk).length > Object.keys(baseFlags).length) {
            chunks.push(currentChunk);
            currentChunk = { ...baseFlags };
            currentSize = utf8ByteLength(JSON.stringify(currentChunk));
          }
        };

        for (const [key, value] of Object.entries(fullPayload)) {
          if (key in baseFlags || value === undefined) continue;
          const entryChunk = { ...baseFlags, [key]: value };
          const entrySize = utf8ByteLength(JSON.stringify(entryChunk));

          if (entrySize <= MAX_PUSH_BYTES) {
            if (currentSize + entrySize > MAX_PUSH_BYTES) {
              flushChunk();
            }
            currentChunk[key] = value;
            currentSize = utf8ByteLength(JSON.stringify(currentChunk));
          } else if (Array.isArray(value)) {
            flushChunk();
            let slice: unknown[] = [];
            for (const item of value) {
              const candidate = [...slice, item];
              const candidateSize = utf8ByteLength(JSON.stringify({ ...baseFlags, [key]: candidate }));
              if (slice.length > 0 && candidateSize > MAX_PUSH_BYTES) {
                chunks.push({ ...baseFlags, [key]: slice });
                slice = [item];
              } else {
                slice = candidate;
              }
            }
            if (slice.length > 0) {
              chunks.push({ ...baseFlags, [key]: slice });
            }
          } else {
            flushChunk();
            chunks.push(entryChunk);
          }
        }
        flushChunk();
        return chunks.length > 0 ? chunks : [fullPayload];
      };

      const pushChunks = buildPushChunks(payload);
      let res: Response | null = null;
      let result: any = null;
      for (const chunk of pushChunks) {
        res = await fetch('/api/sync/push', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(chunk)
        });
        if (res.status === 401) {
          handleSessionExpired();
          return false;
        }
        result = await res.json().catch(() => ({ success: false, message: `Sync failed (${res?.status || 'network'}).` }));
        if (!res.ok || !result?.success || result?.offlineMode) {
          break;
        }
      }
      if (res && res.ok && result?.success && !result?.offlineMode) {
        if (!tracksFullSnapshot) {
          // Scoped pushes (auditorReview / presidentApproval / eggHarvests / roleUpdate)
          // still represent a completed write. Recompute the pending flag from the
          // real sources instead of leaving it stuck at `true` forever.
          const stillPending = syncQueueRef.current.length > 0 || hasPendingDeletions() || pendingScopedRetriesRef.current.length > 0 || pendingSyncsRef.current.length > 0;
          updatePendingCloudSync(stillPending);
          await updateStorage('bafa_pending_cloud_sync', stillPending);
        } else if (partialWrite) {
          const remainingQueue = syncQueueRef.current.filter(item => !queuedIdsAtStart.has(item.id));
          syncQueueRef.current = remainingQueue;
          setSyncQueue(remainingQueue);
          void updateStorage('bafa_sync_queue', remainingQueue);
          clearStoredDeletedIds(currentDeletedIds);
          setLogs(prev => {
            const updated = prev.map(log =>
              pendingLogIdsAtStart.has(log.id) && log.syncStatus === 'pending'
                ? { ...log, syncStatus: 'synced' as const }
                : log
            );
            appDataRef.current.logs = updated;
            updateStorage('bafa_logs', updated);
            return updated;
          });
          const pending = remainingQueue.length > 0 || hasPendingDeletions() || pendingScopedRetriesRef.current.length > 0 || pendingSyncsRef.current.length > 0;
          updatePendingCloudSync(pending);
          await updateStorage('bafa_pending_cloud_sync', pending);
        } else {
          const remainingQueue = syncQueueRef.current.filter(item => !queuedIdsAtStart.has(item.id));
          syncQueueRef.current = remainingQueue;
          setSyncQueue(remainingQueue);
          void updateStorage('bafa_sync_queue', remainingQueue);
          clearStoredDeletedIds(currentDeletedIds);

          setLogs(prev => {
            const updated = prev.map(log =>
              pendingLogIdsAtStart.has(log.id) && log.syncStatus === 'pending'
                ? { ...log, syncStatus: 'synced' as const }
                : log
            );
            appDataRef.current.logs = updated;
            updateStorage('bafa_logs', updated);
            return updated;
          });
          const pending = remainingQueue.length > 0 || pendingScopedRetriesRef.current.length > 0 || pendingSyncsRef.current.length > 0;
          updatePendingCloudSync(pending);
          await updateStorage('bafa_pending_cloud_sync', pending);
        }

        // Refresh database row stats and status
        if (!options?.silent) {
          checkDatabaseConnection();
        }

        if (!options?.silent) {
          const prefix = options?.source ? `[${options.source}] ` : '';
          showToastMessage(`${prefix}Offline changes automatically synced to database!`, 'success');
        }
        return true;
      }
      if (res && !res.ok) {
        console.warn(`[Cloud DB Sync Rejected] ${res.status}: ${result?.message || 'Unable to sync state.'}`);
        // Retry transient server errors (5xx/429) for scoped writes instead of dropping them silently.
        if (res.status >= 500 || res.status === 429) {
          queueScopedRetryIfNeeded();
          showToastMessage('Temporary cloud sync error — your changes are saved locally and will retry automatically.', 'warning');
        } else {
          showToastMessage(result?.message || 'Changes could not be saved to the cloud database.', 'error');
        }
      }
      return false;
    } catch (err: any) {
      console.warn('[Cloud DB Sync Warning]:', err?.message || err);
      queueScopedRetryIfNeeded();
      showToastMessage('Cloud sync interrupted — your changes are saved locally and will retry automatically.', 'warning');
      return false;
    } finally {
      isSyncingRef.current = false;
      setIsSyncing(false);
      const nextSync = pendingSyncsRef.current.shift();
      if (nextSync) {
        const settleAll = (synced: boolean) => {
          nextSync.resolve(synced);
          nextSync.waiters?.forEach(waiter => waiter(synced));
        };
        void nextSync.run().then(settleAll).catch((error) => {
          console.error('[Auto-Sync]: Queued update failed unexpectedly.', error);
          settleAll(false);
        });
      }
    }
  };

  // Flush Queue / Synchronize
  const handleSynchronize = async () => {
    if (!isOnline || isSyncing) return;
    showToastMessage('Syncing all local contributions & records with PostgreSQL Cloud DB...', 'info');

    try {
      const success = await pushAllDataToCloud(undefined, { silent: false, source: 'Sync' });
      if (!success) {
        showToastMessage('Could not reach cloud database. Changes remain safely stored locally.', 'error');
      }
    } catch (err) {
      console.error('Sync error:', err);
      showToastMessage('Failed to reach PostgreSQL server. Changes stored locally.', 'error');
    }
  };

  // Enforce Zero Residual Storage by clearing local browser cache once cloud database is active
  const handleClearLocalCache = () => {
    if (!dbStatus.connected) {
      showToastMessage('Cannot purge local browser cache while database is disconnected! Connect to Supabase first to prevent data loss.', 'error');
      return;
    }
    setShowClearCacheConfirmModal(true);
  };

  const executeClearLocalCache = () => {
    setShowClearCacheConfirmModal(false);
    clearSecureItems(['bafa_members', 'bafa_meetings', 'bafa_resolutions', 'bafa_transactions', 'bafa_announcements', 'bafa_products', 'bafa_activities', 'bafa_achievements', 'bafa_funds', 'bafa_inventory', 'bafa_delegation_requests', 'bafa_hog_raising', 'bafa_logs', 'bafa_sync_queue', 'bafa_deleted_ids', 'bafa_pending_cloud_sync']);
    syncQueueRef.current = [];
    deletedIdsRef.current = {};
    pendingScopedRetriesRef.current = [];
    setSyncQueue([]);
    updatePendingCloudSync(false);
    showToastMessage('Local browser cache cleared! Operating in Zero-Residual Cloud Database mode.', 'success');
  };

  const handleClearQueue = () => {
    syncQueueRef.current = [];
    setSyncQueue([]);
    void updateStorage('bafa_sync_queue', []);
    showToastMessage('Pending queue cleared. Confidential data purged from local cache.', 'info');
  };

  const handleRemoveQueueItem = (id: string) => {
    const updated = syncQueueRef.current.filter(item => item.id !== id);
    syncQueueRef.current = updated;
    setSyncQueue(updated);
    void updateStorage('bafa_sync_queue', updated);
    showToastMessage('Removed pending change from queue.', 'warning');
  };

  // Network connectivity listener and auto-synchronization:
  // Automatically detects internet connection recovery or offline queue presence,
  // syncs all offline changes directly to the database without requiring officers to click any button.
  useEffect(() => {
    const flushPendingSyncWork = (source: string, silent = true) => {
      if (!navigator.onLine || isSyncingRef.current) return;
      if (pendingScopedRetriesRef.current.length > 0) {
        const nextScoped = pendingScopedRetriesRef.current.shift()!;
        void pushAllDataToCloud(nextScoped.overrides, { ...nextScoped.options, silent, source });
        return;
      }
      const hasWork =
        hasPendingCloudSyncRef.current ||
        syncQueueRef.current.length > 0 ||
        hasPendingDeletions() ||
        appDataRef.current.logs.some(l => l.syncStatus === 'pending');
      if (hasWork) {
        void pushAllDataToCloud(undefined, { silent, source });
      }
    };

    const handleOnline = () => {
      setIsOnline(true);
      checkDatabaseConnection();
      console.log('[Auto-Sync]: Connection online. Syncing all offline changes to database...');
      if (pendingScopedRetriesRef.current.length > 0) {
        flushPendingSyncWork('Auto-Sync (Reconnected)', false);
      } else {
        void pushAllDataToCloud(undefined, { silent: false, source: 'Auto-Sync (Reconnected)' });
      }
    };

    const handleOffline = () => {
      setIsOnline(false);
    };

    const handleWindowFocus = () => {
      const now = Date.now();
      if (now - lastFocusSyncAtRef.current < 3000) return;
      if (
        navigator.onLine &&
        !isSyncingRef.current &&
        (hasPendingCloudSyncRef.current ||
          syncQueueRef.current.length > 0 ||
          hasPendingDeletions() ||
          pendingScopedRetriesRef.current.length > 0)
      ) {
        lastFocusSyncAtRef.current = now;
        console.log('[Auto-Sync]: Window focused with pending items. Triggering auto-sync...');
        flushPendingSyncWork('Auto-Sync (Focus)', true);
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('focus', handleWindowFocus);

    // Fast reactive sync: If online and there are pending items or deletions, trigger auto-sync after ultra-fast debounce.
    // Reads the ref (not the closed-over state) so it stays correct without re-running this effect.
    let reactiveTimer: any = null;
    if (isOnline && (syncQueueRef.current.length > 0 || hasPendingDeletions() || pendingScopedRetriesRef.current.length > 0)) {
      reactiveTimer = setTimeout(() => {
        if (isSyncingRef.current) return;
        console.log('[Auto-Sync Reactive]: Detected pending queue while online. Automatically syncing to database...');
        flushPendingSyncWork('Auto-Sync (Reactive)', true);
      }, 150);
    }

    // Periodic auto-sync heartbeat: ensures officers never have to push a button.
    // Retries any failed online pushes (including scoped writes) and offline queues.
    const intervalId = setInterval(() => {
      if (!currentUser || !navigator.onLine || isSyncingRef.current) return;
      flushPendingSyncWork('Auto-Sync (Heartbeat)', true);
    }, 15000);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', handleWindowFocus);
      if (reactiveTimer) clearTimeout(reactiveTimer);
      clearInterval(intervalId);
    };
    // Intentionally keyed on identity/connectivity only. Including `hasPendingCloudSync`
    // or `syncQueue.length` here rebuilt the interval on every flag flip, which
    // re-armed the reactive timer and kept the UI in a permanent "Synchronizing" state.
  }, [isOnline, currentUser?.id]);

  // Keep the server session alive while the user is active. The server refreshes
  // the signed cookie only when the current session is still valid.
  useEffect(() => {
    if (!currentUser || !isOnline || !(import.meta.env.PROD || dbStatus.configured)) return;

    let cancelled = false;

    const refreshSession = async () => {
      const requestEpoch = authEpochRef.current;
      sessionRefreshAbortRef.current?.abort();
      const controller = new AbortController();
      sessionRefreshAbortRef.current = controller;

      try {
        const response = await fetch('/api/auth/session', {
          credentials: 'same-origin',
          cache: 'no-store',
          signal: controller.signal
        });
        if (cancelled || controller.signal.aborted || authEpochRef.current !== requestEpoch) {
          return;
        }
        if (response.status === 401) {
          handleSessionExpired();
          return;
        }
        if (!response.ok) {
          console.warn(`[Auth Session] Refresh failed with status ${response.status}.`);
          return;
        }

        const result = await response.json();
        if (cancelled || controller.signal.aborted || authEpochRef.current !== requestEpoch) {
          return;
        }
        if (!result?.authenticated || !result.user) {
          handleSessionExpired();
          return;
        }

        const authenticatedUser = result.user as User;
        setCurrentUser(authenticatedUser);
        if (authenticatedUser.role !== 'Member') setCurrentRole(authenticatedUser.role as OfficerRole);
        setUsers(previous => [authenticatedUser, ...previous.filter(user => user.id !== authenticatedUser.id)]);
        updateStorage('bafa_current_user', authenticatedUser);
      } catch (error: any) {
        if (error?.name === 'AbortError' || cancelled || authEpochRef.current !== requestEpoch) {
          return;
        }
        console.warn('[Auth Session] Could not refresh session while online.', error);
      } finally {
        if (sessionRefreshAbortRef.current === controller) {
          sessionRefreshAbortRef.current = null;
        }
      }
    };

    const intervalId = window.setInterval(() => {
      if (navigator.onLine) void refreshSession();
    }, 15 * 60 * 1000);
    const handleFocus = () => {
      if (navigator.onLine) void refreshSession();
    };
    window.addEventListener('focus', handleFocus);

    return () => {
      cancelled = true;
      sessionRefreshAbortRef.current?.abort();
      sessionRefreshAbortRef.current = null;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleFocus);
    };
  }, [currentUser?.id, isOnline, dbStatus.configured]);

  // SECRETARY ACTION HANDLERS
  const provisionServerAccount = async (account: {
    id: string;
    username: string;
    password: string;
    name: string;
    role: string;
  }) => {
    if (!import.meta.env.PROD && !dbStatus.configured) return { status: 'local' as const };
    if (!isOnline) return { status: 'unavailable' as const, message: 'The server is offline.' };

    try {
      const response = await fetch('/api/auth/accounts/provision', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(account)
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success) {
        const message = result?.message || 'Account provisioning was rejected.';
        return response.status >= 500
          ? { status: 'unavailable' as const, message }
          : { status: 'rejected' as const, message };
      }
      return { status: 'created' as const, user: result.user };
    } catch {
      return { status: 'unavailable' as const, message: 'The server could not be reached.' };
    }
  };

  const handleAddMember = async (
    memberData: Omit<Member, 'id' | 'joinedDate'>,
    loginCredentials?: { username: string; initialPassword?: string }
  ): Promise<{ saved: boolean; accountCreated: boolean }> => {
    if (loginCredentials?.username.trim() && loginCredentials.initialPassword) {
      const policyError = validatePasswordPolicy(loginCredentials.initialPassword, loginCredentials.username, 'Member');
      if (policyError) {
        showToastMessage(policyError, 'error');
        return { saved: false, accountCreated: false };
      }
    }
    const newId = `member-${Date.now()}`;
    const todayStr = new Date().toISOString().split('T')[0];
    const newPendingMember: PendingMember = {
      id: newId,
      name: memberData.name,
      username: loginCredentials?.username?.trim().toLowerCase() || undefined,
      rsbsaNumber: memberData.rsbsaNumber,
      isRsbsaRegistered: memberData.isRsbsaRegistered,
      farmLocation: memberData.farmLocation,
      primaryCrops: memberData.primaryCrops,
      contactNumber: memberData.contactNumber,
      joinedDate: todayStr,
      avatarUrl: memberData.avatarUrl,
      gender: memberData.gender,
      birthDate: memberData.birthDate,
      affiliations: memberData.affiliations,
      registrationStatus: 'Awaiting Treasurer Fee',
      approvedBySecretary: currentUser?.name || getOfficerName('Secretary'),
      approvedBySecretaryDate: todayStr
    };
    let updatedUsers = users;
    let accountCreated = false;
    let profileOnlyReason = '';

    // If login credentials provided by the Secretary, create authenticated User account
    if (loginCredentials && loginCredentials.username.trim()) {
      const cleanUsername = loginCredentials.username.trim().toLowerCase();
      const initialPassword = loginCredentials.initialPassword?.trim() || generateInitialPassword(cleanUsername, 'Member');
      const provision = await provisionServerAccount({
        id: newId,
        username: cleanUsername,
        password: initialPassword,
        name: newPendingMember.name,
        role: 'Member'
      });
      if (provision.status === 'rejected') {
        showToastMessage(provision.message, 'error');
        return { saved: false, accountCreated: false };
      }
      accountCreated = provision.status === 'created' || provision.status === 'local';
      if (provision.status === 'unavailable') {
        profileOnlyReason = provision.message;
      }
      if (accountCreated) {
        const memberCredentialHash = hashPolicyPassword(initialPassword);
        const credentialChangedAt = new Date().toISOString();
        const newMemberUser: User = {
          id: newId,
          username: cleanUsername,
          passwordHash: memberCredentialHash,
          passwordHistory: [],
          passwordChangedAt: credentialChangedAt,
          mustChangePassword: false,
          name: newPendingMember.name,
          role: 'Member',
          isApproved: true,
          memberIdNumber: undefined,
          rsbsaNumber: newPendingMember.rsbsaNumber,
          isRsbsaRegistered: newPendingMember.isRsbsaRegistered,
          farmLocation: newPendingMember.farmLocation,
          primaryCrops: newPendingMember.primaryCrops,
          contactNumber: newPendingMember.contactNumber,
          joinedDate: newPendingMember.joinedDate,
          status: 'Inactive',
          inactiveReason: UNPAID_DUES_REASON,
          affiliations: newPendingMember.affiliations
        };

        updatedUsers = [newMemberUser, ...users.filter(u => u.username.toLowerCase() !== cleanUsername && u.id !== newId)];
        logAction('Created Member Portal Login', `Secretary enrolled ${newPendingMember.name} in Pending Registrations and issued portal login: ${cleanUsername}`);
      }
    }

    const updatedPending = [newPendingMember, ...pendingMembers];
    setPendingMembers(updatedPending);
    updateStorage('bafa_pending_members', updatedPending);
    if (accountCreated) {
      setUsers(updatedUsers);
      updateStorage('bafa_users', updatedUsers);
    }

    if (isOnline) {
      logAction('Queued Pending Farmer Registration', `Secretary registered ${newPendingMember.name} (${newPendingMember.farmLocation}) in Pending Registrations awaiting Treasurer membership fee confirmation.`);
      showToastMessage(
        accountCreated
          ? `${newPendingMember.name} added to Pending Registrations & portal login created (${loginCredentials?.username}). Awaiting Treasurer fee confirmation for Member ID!`
          : loginCredentials
            ? `${newPendingMember.name} added to Pending Registrations without portal login.${profileOnlyReason ? ` ${profileOnlyReason}` : ''}`
            : `${newPendingMember.name} added to Pending Registrations! Awaiting Treasurer fee confirmation.`,
        loginCredentials && !accountCreated ? 'warning' : 'success'
      );
      pushAllDataToCloud({ pendingMembers: updatedPending, users: updatedUsers }, { silent: true });
    } else {
      addToSyncQueue('create', 'pending_member', newPendingMember);
      showToastMessage(
        `${newPendingMember.name} saved to Pending Registrations offline. Ready to sync when connected.`,
        'warning'
      );
    }
    return { saved: true, accountCreated };
  };

  const handleUpdateMember = (updatedMember: Member) => {
    const updatedMembers = members.map(m => m.id === updatedMember.id ? updatedMember : m);
    setMembers(updatedMembers);
    updateStorage('bafa_members', updatedMembers);

    // Also update linked user profile if exists
    const updatedUsers = users.map(u => {
      if (u.id === updatedMember.id || (updatedMember.memberIdNumber && u.memberIdNumber === updatedMember.memberIdNumber) || u.name.toLowerCase() === updatedMember.name.toLowerCase()) {
        return {
          ...u,
          name: updatedMember.name,
          memberIdNumber: updatedMember.memberIdNumber,
          rsbsaNumber: updatedMember.rsbsaNumber,
          isRsbsaRegistered: updatedMember.isRsbsaRegistered,
          farmLocation: updatedMember.farmLocation,
          primaryCrops: updatedMember.primaryCrops,
          contactNumber: updatedMember.contactNumber,
          status: updatedMember.status,
          affiliations: updatedMember.affiliations
        };
      }
      return u;
    });
    setUsers(updatedUsers);
    updateStorage('bafa_users', updatedUsers);

    if (isOnline) {
      logAction('Updated Farmer Record', `Secretary updated details & IDs for: ${updatedMember.name}`);
      showToastMessage(`Updated ${updatedMember.name}'s information and affiliations!`, 'success');
      pushAllDataToCloud({ members: updatedMembers, users: updatedUsers }, { silent: true, source: 'Member Updated' });
    } else {
      addToSyncQueue('update', 'member', updatedMember);
      showToastMessage(`Updated ${updatedMember.name} offline. Ready to sync when connected.`, 'warning');
    }
  };

  // Secretary sets or resets portal credentials for an enrolled member
  const handleManageMemberLogin = async (memberId: string, username: string, initialPassword: string): Promise<boolean> => {
    const member = members.find(m => m.id === memberId);
    if (!member) return false;
    const policyError = validatePasswordPolicy(initialPassword, username, 'Member');
    if (policyError) {
      showToastMessage(policyError, 'error');
      return false;
    }

    const cleanUsername = username.trim().toLowerCase();
    const cleanPassword = initialPassword.trim();

    const existingIndex = users.findIndex(u => u.id === memberId || u.memberIdNumber === member.memberIdNumber);
    const existingUser = existingIndex >= 0 ? users[existingIndex] : undefined;
    if (users.some(user => user.id !== existingUser?.id && user.username.toLowerCase() === cleanUsername)) {
      showToastMessage('That username is already in use.', 'error');
      return false;
    }
    const accountId = existingUser?.id || member.id;
    const provision = await provisionServerAccount({
      id: accountId,
      username: cleanUsername,
      password: cleanPassword,
      name: member.name,
      role: 'Member'
    });
    if (provision.status === 'rejected') {
      showToastMessage(provision.message, 'error');
      return false;
    }
    if (provision.status === 'unavailable') {
      showToastMessage('Portal credentials were not changed. Connect to the server and try again.', 'warning');
      return false;
    }

    let updatedUsers: User[];
    if (existingIndex >= 0) {
      updatedUsers = users.map((u, idx) => {
        if (idx === existingIndex) {
          const { password, ...rest } = u;
          return {
            ...rest,
            username: cleanUsername,
            passwordHash: hashPolicyPassword(cleanPassword),
            passwordHistory: [...(u.passwordHistory || []), ...(u.passwordHash ? [{ hash: u.passwordHash, changedAt: u.passwordChangedAt || new Date(0).toISOString() }] : [])].slice(-5),
            passwordChangedAt: new Date().toISOString(),
            mustChangePassword: false,
            name: member.name,
            isApproved: provision.status === 'created'
              ? Boolean(provision.user?.isApproved)
              : u.isApproved,
            resetRequested: false
          };
        }
        return u;
      });
    } else {
      const newMemberUser: User = {
        id: accountId,
        username: cleanUsername,
        passwordHash: hashPolicyPassword(cleanPassword),
        passwordHistory: [],
        passwordChangedAt: new Date().toISOString(),
        mustChangePassword: false,
        name: member.name,
        role: 'Member',
        isApproved: provision.status === 'created' ? Boolean(provision.user?.isApproved) : true,
        memberIdNumber: member.memberIdNumber,
        rsbsaNumber: member.rsbsaNumber,
        isRsbsaRegistered: member.isRsbsaRegistered,
        farmLocation: member.farmLocation,
        primaryCrops: member.primaryCrops,
        contactNumber: member.contactNumber,
        joinedDate: member.joinedDate,
        status: member.status
      };
      updatedUsers = [newMemberUser, ...users];
    }

    setUsers(updatedUsers);
    updateStorage('bafa_users', updatedUsers);
    logAction('Managed Member Login', `Secretary set portal login for ${member.name} (Username: ${cleanUsername})`);
    showToastMessage(`Portal login for ${member.name} set! Username: ${cleanUsername}`, 'success');
    if (isOnline) {
      pushAllDataToCloud({ users: updatedUsers }, { silent: true });
    }
    return true;
  };

  const handleUpdateMemberStatus = (id: string, status: 'Active' | 'Inactive') => {
    // Re-activating by hand is not enough: the dues ledger for the current year
    // is what puts a member on the list. Tell the officer instead of leaving a
    // flag that reads "Active" while the roster still shows them unpaid.
    if (status === 'Active' && !hasPaymentForYear(membershipPayments, id, new Date().getFullYear())) {
      showToastMessage(
        `Record the ${new Date().getFullYear()} membership dues first — paying is what lists a member again.`, 'warning'
      );
      return;
    }
    const updated = members.map(m => m.id === id ? { ...m, status } : m);
    setMembers(updated);
    updateStorage('bafa_members', updated);

    const targetMember = members.find(m => m.id === id);
    const mName = targetMember ? targetMember.name : 'Unknown';

    if (isOnline) {
      logAction('Updated Farmer Status', `Changed status of ${mName} to ${status}`);
      showToastMessage(`Updated status for ${mName} to ${status}.`);
      pushAllDataToCloud({ members: updated }, { silent: true });
    } else {
      addToSyncQueue('update', 'member', { id, status, name: mName });
    }
  };

  // ANNUAL MEMBERSHIP DUES
  // The book closes every 31 December. A member is listed again only after the
  // dues for the new year are recorded here — status is derived from the ledger,
  // never hand-toggled.
  const currentMembershipYear = new Date().getFullYear();

  const handleRecordMembershipPayment = (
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
  ) => {
    if (!isTreasurerAuthorized(currentUser?.role)) {
      showToastMessage('Only the Treasurer or Assistant Treasurer may record membership dues.', 'error');
      return false;
    }
    const existingMember = members.find(m => m.id === input.memberId);
    const pendingApplicant = !existingMember ? pendingMembers.find(pm => pm.id === input.memberId) : undefined;
    const member = existingMember || (pendingApplicant
      ? {
        id: pendingApplicant.id,
        name: pendingApplicant.name,
        memberIdNumber: undefined,
        rsbsaNumber: pendingApplicant.rsbsaNumber,
        isRsbsaRegistered: pendingApplicant.isRsbsaRegistered,
        farmLocation: pendingApplicant.farmLocation,
        primaryCrops: pendingApplicant.primaryCrops,
        contactNumber: pendingApplicant.contactNumber,
        status: 'Inactive' as const,
        joinedDate: pendingApplicant.joinedDate,
        avatarUrl: pendingApplicant.avatarUrl,
        gender: pendingApplicant.gender,
        birthDate: pendingApplicant.birthDate,
        affiliations: pendingApplicant.affiliations,
        inactiveReason: UNPAID_DUES_REASON
      }
      : undefined);
    if (!member) {
      showToastMessage('Select a registered or pending member before recording dues.', 'error');
      return false;
    }
    if (pendingApplicant && pendingApplicant.registrationStatus === 'Pending Secretary Approval') {
      showToastMessage(`${pendingApplicant.name} is still awaiting Secretary registration approval.`, 'warning');
      return false;
    }
    if (
      member.status === 'Inactive' &&
      member.inactiveReason &&
      member.inactiveReason !== UNPAID_DUES_REASON &&
      member.inactiveReason !== 'Pending Secretary Approval' &&
      member.inactiveReason !== 'Awaiting Treasurer Fee'
    ) {
      showToastMessage(`${member.name} was delisted (${member.inactiveReason}). Reinstate the member before recording dues.`, 'error');
      return false;
    }
    const year = Math.floor(Number(input.year));
    const amount = Number(input.amount);
    if (!Number.isFinite(year) || year < 2000 || year > 2100) {
      showToastMessage('Enter a valid membership year.', 'error');
      return false;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      showToastMessage('Enter the amount actually received.', 'error');
      return false;
    }
    if (hasPaymentForYear(membershipPayments, member.id, year)) {
      showToastMessage(`${member.name} already has a recorded payment for ${year}.`, 'warning');
      return false;
    }

    const now = new Date().toISOString();
    // Member IDs are only issued upon confirmation by the Treasurer.
    const issuedMemberId = hasAssignedMemberId(member.memberIdNumber)
      ? member.memberIdNumber!
      : assignNextMemberId(members, year);
    const wasJustIssuedId = !hasAssignedMemberId(member.memberIdNumber) || Boolean(pendingApplicant);

    const verified = options?.verifyImmediately !== false;
    const newPayment: MembershipPayment = {
      id: `mp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      memberId: member.id,
      memberName: member.name,
      memberIdNumber: issuedMemberId,
      year,
      amount,
      datePaid: input.datePaid,
      method: input.method,
      referenceNo: input.referenceNo?.trim() || undefined,
      status: verified ? 'Verified' : 'Pending',
      recordedBy: currentUser?.name || 'Treasurer',
      recordedAt: now,
      verifiedBy: verified ? (currentUser?.name || 'Treasurer') : undefined,
      verifiedDate: verified ? now.split('T')[0] : undefined,
      notes: input.notes?.trim() || undefined
    };
    const updatedPayments = [newPayment, ...membershipPayments];
    setMembershipPayments(updatedPayments);
    updateStorage('bafa_membership_payments', updatedPayments);

    // Paying dues promotes a PendingMember into the official `members` table with their
    // newly assigned Member ID, or reinstates an existing member dropped for unpaid dues.
    const confirmedMemberRecord: Member = {
      ...member,
      memberIdNumber: issuedMemberId,
      status: 'Active',
      membershipPaidThrough: getPaidThroughYear(updatedPayments, member.id),
      inactiveReason: undefined,
      registrationStatus: 'Approved'
    };
    const updatedMembers = existingMember
      ? members.map(m => m.id === member.id ? confirmedMemberRecord : m)
      : [confirmedMemberRecord, ...members];
    setMembers(updatedMembers);
    updateStorage('bafa_members', updatedMembers);

    let updatedPendingMembers = pendingMembers;
    if (pendingApplicant) {
      updatedPendingMembers = pendingMembers.filter(pm => pm.id !== pendingApplicant.id);
      setPendingMembers(updatedPendingMembers);
      updateStorage('bafa_pending_members', updatedPendingMembers);
    }

    // Mirror the dues and issued Member ID on the member's portal account so sign-in and the
    // dashboard agree with the roster.
    const linkedUserIds = new Set<string>();
    const updatedUsers = users.map(u => {
      const linked = u.id === member.id
        || (hasAssignedMemberId(member.memberIdNumber) && u.memberIdNumber === member.memberIdNumber)
        || (u.role === 'Member' && u.name.trim().toLowerCase() === member.name.trim().toLowerCase());
      if (!linked) return u;
      linkedUserIds.add(u.id);
      return {
        ...u,
        isApproved: true,
        memberIdNumber: issuedMemberId,
        status: 'Active' as const,
        membershipPaidThrough: getPaidThroughYear(updatedPayments, member.id),
        inactiveReason: undefined
      };
    });
    if (linkedUserIds.size > 0) {
      setUsers(updatedUsers);
      updateStorage('bafa_users', updatedUsers);
      if (currentUser && linkedUserIds.has(currentUser.id)) {
        const refreshedSelf = updatedUsers.find(u => u.id === currentUser.id);
        if (refreshedSelf) {
          setCurrentUser(refreshedSelf);
          updateStorage('bafa_current_user', refreshedSelf);
        }
      }
    }

    // Dues are income in the ledger, so the fund balance and the books agree.
    const duesFund = funds.find(f => f.code.toUpperCase() === 'DUES') || funds[0];
    const label = `Membership dues & sinking fund ${year} - ${issuedMemberId || member.name}${input.referenceNo?.trim() ? ` (OR ${input.referenceNo.trim()})` : ''}`;
    if (duesFund) {
      handleAddTransaction({
        type: 'income',
        category: 'Membership Dues',
        amount,
        date: input.datePaid,
        description: label,
        purpose: `Annual January collection for ${year} (PHP ${ANNUAL_MEMBERSHIP_FEE} Annual Membership + PHP ${ANNUAL_SINKING_FUND} Sinking Fund @ PHP ${MONTHLY_SINKING_FUND}/month)`,
        fundSource: `${duesFund.code} (${duesFund.name})`,
        fundChannel: /bank|fcct|transfer/i.test(input.method || '') ? 'fcct' : 'cash',
        recordedBy: currentUser?.name || 'Treasurer'
      });
    }

    if (isOnline) {
      logAction(
        'Recorded Membership Dues',
        `${member.name} paid PHP ${amount.toLocaleString()} for membership year ${year}.${wasJustIssuedId ? ` Confirmed into Official Members & issued Member ID ${issuedMemberId}.` : ''}`
      );
      const changedMemberUsers = updatedUsers.filter(u => linkedUserIds.has(u.id));
      pushAllDataToCloud(
        {
          membershipPayments: updatedPayments,
          members: updatedMembers,
          pendingMembers: updatedPendingMembers,
          ...(changedMemberUsers.length > 0 ? { users: changedMemberUsers } : {})
        },
        { silent: true, source: 'Membership Dues Recorded' }
      );
    } else {
      addToSyncQueue('create', 'membership_payment', newPayment);
    }
    showToastMessage(
      wasJustIssuedId
        ? `${member.name} confirmed for ${year} and issued Member ID ${issuedMemberId}.`
        : `${member.name} is now listed as a member for ${year}.`,
      'success'
    );
    return true;
  };

  const handleVoidMembershipPayment = (paymentId: string, reason: string) => {
    if (!isTreasurerAuthorized(currentUser?.role)) {
      showToastMessage('Only the Treasurer or Assistant Treasurer may void a dues receipt.', 'error');
      return;
    }
    const target = membershipPayments.find(p => p.id === paymentId);
    if (!target) return;
    const today = new Date().toISOString().split('T')[0];
    const updatedPayments = membershipPayments.map(p => p.id === paymentId
      ? { ...p, status: 'Voided' as const, voidedBy: currentUser?.name || 'Treasurer', voidedDate: today, voidReason: reason.trim() || 'Voided by officer' }
      : p);
    setMembershipPayments(updatedPayments);
    updateStorage('bafa_membership_payments', updatedPayments);

    // The member's standing follows the ledger, so re-derive it from the remaining receipts.
    const paidThrough = getPaidThroughYear(updatedPayments, target.memberId);
    const stillPaidForCurrentYear = Boolean(paidThrough && paidThrough >= currentMembershipYear);
    const updatedMembers = members.map(m => m.id === target.memberId ? {
      ...m,
      membershipPaidThrough: paidThrough,
      status: stillPaidForCurrentYear || (m.inactiveReason && m.inactiveReason !== UNPAID_DUES_REASON) ? m.status : 'Inactive' as const,
      inactiveReason: stillPaidForCurrentYear ? m.inactiveReason : UNPAID_DUES_REASON
    } : m);
    setMembers(updatedMembers);
    updateStorage('bafa_members', updatedMembers);

    if (isOnline) {
      logAction('Voided Membership Dues', `Voided the PHP ${target.amount.toLocaleString()} dues receipt of ${target.memberName} for ${target.year}: ${reason.trim() || 'No reason given'}`);
      pushAllDataToCloud({ membershipPayments: updatedPayments, members: updatedMembers }, { silent: true, source: 'Membership Dues Voided' });
    } else {
      addToSyncQueue('update', 'membership_payment', { id: paymentId, action: 'void', reason });
    }
    showToastMessage(`Dues receipt for ${target.memberName} (${target.year}) voided.`, 'warning');
  };

  const handleCloseMembershipYear = (year: number, remarks?: string) => {
    if (!isTreasurerAuthorized(currentUser?.role)) {
      showToastMessage('Only the Treasurer or Assistant Treasurer may close a membership year.', 'error');
      return;
    }
    if (!canCloseMembershipYear(membershipYearSnapshots, year)) {
      showToastMessage(`Membership year ${year} is already closed.`, 'warning');
      return;
    }
    const snapshot = buildMembershipYearSnapshot({
      year,
      members: members.filter(m => !m.isArchived),
      payments: membershipPayments,
      duesAmount,
      closedBy: currentUser?.name || 'Treasurer',
      remarks
    });
    const updatedSnapshots = [snapshot, ...membershipYearSnapshots];
    setMembershipYearSnapshots(updatedSnapshots);
    updateStorage('bafa_membership_year_snapshots', updatedSnapshots);

    // Members who did not settle are dropped from the active roster, with the
    // reason recorded so a later payment is recognised as a renewal.
    const unpaidIds = new Set(snapshot.unpaidMemberIds);
    const updatedMembers = members.map(m => unpaidIds.has(m.id)
      ? {
        ...m,
        status: 'Inactive' as const,
        membershipPaidThrough: getPaidThroughYear(membershipPayments, m.id),
        inactiveReason: m.inactiveReason && m.inactiveReason !== UNPAID_DUES_REASON ? m.inactiveReason : UNPAID_DUES_REASON
      }
      : m);
    setMembers(updatedMembers);
    updateStorage('bafa_members', updatedMembers);

    const updatedUsers = users.map(u => {
      const member = updatedMembers.find(m =>
        m.id === u.id
        || (m.memberIdNumber && u.memberIdNumber === m.memberIdNumber)
        || (u.role === 'Member' && m.name.trim().toLowerCase() === u.name.trim().toLowerCase())
      );
      if (!member || !unpaidIds.has(member.id)) return u;
      if (u.inactiveReason && u.inactiveReason !== UNPAID_DUES_REASON) return u;
      return { ...u, status: 'Inactive' as const, inactiveReason: UNPAID_DUES_REASON, membershipPaidThrough: member.membershipPaidThrough };
    });
    if (JSON.stringify(updatedUsers) !== JSON.stringify(users)) {
      setUsers(updatedUsers);
      updateStorage('bafa_users', updatedUsers);
    }

    if (isOnline) {
      logAction(
        'Finalized Jan 31 DOLE Official Roster',
        `Finalized January 31, ${year} Official Roster of Members for DOLE submission: ${snapshot.paidMembers} of ${snapshot.totalMembers} members paid before Jan 31 and included in the DOLE roster, PHP ${snapshot.totalCollected.toLocaleString()} collected. ${snapshot.unpaidMembers} unpaid member(s) excluded from the ${year} DOLE Official Roster.`
      );
      pushAllDataToCloud({ membershipYearSnapshots: updatedSnapshots, members: updatedMembers, users: updatedUsers }, { silent: true, source: 'Jan 31 DOLE Roster Finalized' });
    } else {
      addToSyncQueue('create', 'membership_year_snapshot', snapshot);
    }
    showToastMessage(`January 31, ${year} Official Roster for DOLE finalized — ${snapshot.paidMembers} included, ${snapshot.unpaidMembers} excluded (unpaid).`, 'success');
  };

  const handleUpdateDuesAmount = (amount: number) => {
    if (!isTreasurerAuthorized(currentUser?.role)) return;
    const next = Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) / 100 : DEFAULT_MEMBERSHIP_DUES;
    setDuesAmount(next);
    updateStorage('bafa_membership_dues_amount', next);
    logAction('Set Annual Dues', `Annual membership dues set to PHP ${next.toLocaleString()}.`);
  };

  const handleApproveMemberRegistration = async (memberId: string) => {
    const targetPending = pendingMembers.find(pm => pm.id === memberId);
    const targetMember = members.find(m => m.id === memberId);
    const targetUser = users.find(u =>
      u.id === memberId ||
      (targetPending && u.role === 'Member' && u.name.trim().toLowerCase() === targetPending.name.trim().toLowerCase()) ||
      (targetMember?.memberIdNumber && u.memberIdNumber === targetMember.memberIdNumber) ||
      (targetMember && u.role === 'Member' && u.name.trim().toLowerCase() === targetMember.name.trim().toLowerCase())
    );
    if (!targetPending && !targetMember && !targetUser) return;

    if (isOnline && (import.meta.env.PROD || dbStatus.configured)) {
      try {
        await fetch('/api/auth/accounts/approve', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ memberId: targetUser?.id || memberId })
        });
      } catch {
        // Proceed with local state update and sync queue
      }
    }

    const todayStr = new Date().toISOString().split('T')[0];
    const updatedPending = pendingMembers.map(pm =>
      pm.id === memberId
        ? {
          ...pm,
          registrationStatus: 'Awaiting Treasurer Fee' as const,
          approvedBySecretary: currentUser?.name || getOfficerName('Secretary'),
          approvedBySecretaryDate: todayStr
        }
        : pm
    );
    setPendingMembers(updatedPending);
    updateStorage('bafa_pending_members', updatedPending);

    const updatedUsers = users.map(u =>
      (u.id === memberId || u.id === targetUser?.id)
        ? {
          ...u,
          isApproved: true,
          inactiveReason: u.inactiveReason === 'Pending Secretary Approval' ? UNPAID_DUES_REASON : u.inactiveReason
        }
        : u
    );
    setUsers(updatedUsers);
    updateStorage('bafa_users', updatedUsers);

    const memberLabel = targetPending?.name || targetMember?.name || targetUser?.name || 'Member';
    logAction('Approved Member Registration', `Secretary approved registration for ${memberLabel} in Pending Registrations. Awaiting Treasurer membership fee confirmation to issue Member ID and move to Members table.`);
    showToastMessage(`Approved registration for ${memberLabel}! Sent to Treasurer for Membership Fee confirmation & Member ID issuance.`, 'success');
    if (isOnline) {
      const approvedUserRows = updatedUsers.filter(u => u.id === memberId || u.id === targetUser?.id);
      pushAllDataToCloud(
        {
          pendingMembers: updatedPending,
          ...(approvedUserRows.length > 0 ? { users: approvedUserRows } : {})
        },
        { silent: true, source: 'Member Registration Approved' }
      );
    }
  };

  const handleDeletePendingMember = async (id: string) => {
    const targetPending = pendingMembers.find(pm => pm.id === id);
    const mName = targetPending ? targetPending.name : 'Pending Applicant';

    const updatedPending = pendingMembers.filter(pm => pm.id !== id);
    setPendingMembers(updatedPending);
    updateStorage('bafa_pending_members', updatedPending);
    storeDeletedId('pendingMembers', id);

    const matchedUsers = users.filter(u =>
      u.id === id ||
      (targetPending?.name && u.role === 'Member' && u.name.trim().toLowerCase() === targetPending.name.trim().toLowerCase())
    );
    const matchedUserIds = matchedUsers.map(u => u.id);
    const updatedUsers = users.filter(u => !matchedUserIds.includes(u.id));
    if (matchedUserIds.length > 0) {
      setUsers(updatedUsers);
      updateStorage('bafa_users', updatedUsers);
      matchedUserIds.forEach(uid => storeDeletedId('users', uid));
    }

    void deleteFromDatabase('pending_member', id);
    matchedUserIds.forEach(uid => void deleteFromDatabase('user', uid));

    if (isOnline) {
      logAction('Removed Pending Registration', `Removed unconfirmed pending registration for: ${mName}`);
      showToastMessage(`Removed ${mName} from Pending Registrations.`, 'warning');
      pushAllDataToCloud(
        { pendingMembers: updatedPending, users: updatedUsers, deletedIds: getStoredDeletedIds() },
        { silent: true, source: 'Pending Member Deletion' }
      );
    } else {
      addToSyncQueue('delete', 'pending_member', { id, name: mName });
    }
  };

  const getArchiveActorLabel = () =>
    currentUser ? `${currentUser.role.replace(/_/g, ' ')} (${currentUser.name})` : 'Officer';

  const handleToggleArchiveMember = (id: string, archive: boolean, reason?: string) => {
    if (!currentUser || !['President', 'Secretary', 'Assistant_Secretary', 'Treasurer', 'Assistant_Treasurer'].includes(currentUser.role)) {
      showToastMessage('Only the President, Secretary, or Treasurer may archive or restore members.', 'error');
      return;
    }
    const targetMember = members.find(m => m.id === id);
    if (!targetMember) return;
    const today = new Date().toISOString().split('T')[0];
    const actorLabel = getArchiveActorLabel();
    const cleanReason = reason?.trim() || undefined;

    const updatedMembers = members.map(m =>
      m.id === id
        ? archive
          ? { ...m, isArchived: true, archivedDate: today, archivedBy: actorLabel, archiveReason: cleanReason }
          : { ...m, isArchived: false, archivedDate: undefined, archivedBy: undefined, archiveReason: undefined }
        : m
    );
    setMembers(updatedMembers);
    updateStorage('bafa_members', updatedMembers);

    // Pause or restore linked plain Member portal login without deleting officer accounts or payment history.
    const matchedPlainUsers = users.filter(u =>
      u.role === 'Member' && (
        u.id === id ||
        u.memberId === id ||
        (targetMember.memberIdNumber && u.memberIdNumber === targetMember.memberIdNumber)
      )
    );
    const matchedIds = new Set(matchedPlainUsers.map(u => u.id));
    const updatedUsers = matchedIds.size > 0
      ? users.map(u =>
        matchedIds.has(u.id)
          ? archive
            ? { ...u, isArchived: true, archivedDate: today, archivedBy: actorLabel, archiveReason: cleanReason || 'Linked member archived' }
            : { ...u, isArchived: false, archivedDate: undefined, archivedBy: undefined, archiveReason: undefined }
          : u
      )
      : users;
    if (matchedIds.size > 0) {
      setUsers(updatedUsers);
      updateStorage('bafa_users', updatedUsers);
    }
    appDataRef.current = { ...appDataRef.current, members: updatedMembers, users: updatedUsers };

    logAction(
      archive ? 'Archived Member Record' : 'Restored Member Record',
      `${archive ? 'Archived' : 'Restored'} member "${targetMember.name}"${cleanReason ? ` (Reason: ${cleanReason})` : ''}`
    );
    if (isOnline) {
      showToastMessage(
        archive
          ? `Archived ${targetMember.name}. Payment history is preserved and you can restore anytime.`
          : `Restored ${targetMember.name} to the active member roster.`,
        'info'
      );
      pushAllDataToCloud(
        { members: updatedMembers, ...(matchedIds.size > 0 ? { users: updatedUsers } : {}) },
        { silent: true, source: archive ? 'Member Archived' : 'Member Restored' }
      );
    } else {
      addToSyncQueue('update', 'member', updatedMembers.find(m => m.id === id));
      showToastMessage(`${archive ? 'Archived' : 'Restored'} ${targetMember.name} offline. Will sync on reconnection.`, 'info');
    }
  };

  const handleDeleteMember = async (id: string, reason?: string) => {
    if (!currentUser || currentUser.role !== 'President') {
      showToastMessage('Only the President may permanently delete archived members.', 'error');
      return;
    }
    const targetMember = members.find(m => m.id === id);
    if (!targetMember) return;
    if (!targetMember.isArchived) {
      showToastMessage('Archive this member first before permanent deletion.', 'error');
      return;
    }
    const mName = targetMember.name;
    const cleanReason = reason?.trim() || 'Confirmed permanent deletion';

    // Identify linked plain Member portal accounts (never officers)
    const matchedUsers = users.filter(u =>
      u.role === 'Member' && (
        u.id === id ||
        u.memberId === id ||
        (targetMember.memberIdNumber && u.memberIdNumber === targetMember.memberIdNumber)
      )
    );
    const matchedUserIds = matchedUsers.map(u => u.id);

    // Ensure linked member accounts are archived before deleting them
    if (isOnline) {
      const ok = await deleteFromDatabase('member', id, { confirmPermanent: true, reason: cleanReason });
      if (!ok) return;
      for (const uid of matchedUserIds) {
        await deleteFromDatabase('user', uid, { confirmPermanent: true, reason: cleanReason });
      }
    }

    const updated = members.filter(m => m.id !== id);
    setMembers(updated);
    updateStorage('bafa_members', updated);
    storeDeletedId('members', id);

    const updatedUsers = users.filter(u => !matchedUserIds.includes(u.id));
    if (matchedUserIds.length > 0) {
      setUsers(updatedUsers);
      updateStorage('bafa_users', updatedUsers);
      matchedUserIds.forEach(uid => storeDeletedId('users', uid));
    }
    appDataRef.current = { ...appDataRef.current, members: updated, users: updatedUsers };

    logAction('Permanently Deleted Member', `Permanently deleted archived member "${mName}" (Reason: ${cleanReason})`);
    if (isOnline) {
      showToastMessage(`Permanently deleted ${mName} from database.`, 'warning');
      pushAllDataToCloud(
        { members: updated, users: updatedUsers, deletedIds: getStoredDeletedIds() },
        { silent: true, source: 'Permanent Member Deletion' }
      );
    } else {
      addToSyncQueue('delete', 'member', { id, name: mName, reason: cleanReason });
      showToastMessage(`Queued permanent deletion of ${mName} offline.`, 'warning');
    }
  };

  const handleToggleArchiveMeeting = (id: string, archive: boolean, reason?: string) => {
    if (!currentUser || !['President', 'Secretary', 'Assistant_Secretary'].includes(currentUser.role)) {
      showToastMessage('Only the President or Secretary may archive or restore meetings.', 'error');
      return;
    }
    const targetMeeting = meetings.find(m => m.id === id);
    if (!targetMeeting) return;
    const today = new Date().toISOString().split('T')[0];
    const actorLabel = getArchiveActorLabel();
    const cleanReason = reason?.trim() || undefined;
    const updated = meetings.map(m =>
      m.id === id
        ? archive
          ? { ...m, isArchived: true, archivedDate: today, archivedBy: actorLabel, archiveReason: cleanReason }
          : { ...m, isArchived: false, archivedDate: undefined, archivedBy: undefined, archiveReason: undefined }
        : m
    );
    setMeetings(updated);
    appDataRef.current.meetings = updated;
    updateStorage('bafa_meetings', updated);
    logAction(
      archive ? 'Archived Assembly Minutes' : 'Restored Assembly Minutes',
      `${archive ? 'Archived' : 'Restored'} meeting "${targetMeeting.title}"${cleanReason ? ` (Reason: ${cleanReason})` : ''}`
    );
    if (isOnline) {
      showToastMessage(`${archive ? 'Archived' : 'Restored'} meeting "${targetMeeting.title}".`, 'info');
      pushAllDataToCloud({ meetings: updated }, { silent: true, source: archive ? 'Meeting Archived' : 'Meeting Restored' });
    } else {
      addToSyncQueue('update', 'meeting', updated.find(m => m.id === id));
    }
  };

  const handleDeleteMeeting = async (id: string, reason?: string) => {
    if (!currentUser || currentUser.role !== 'President') {
      showToastMessage('Only the President may permanently delete archived meetings.', 'error');
      return;
    }
    const targetMeeting = meetings.find(m => m.id === id);
    if (!targetMeeting) return;
    if (!targetMeeting.isArchived) {
      showToastMessage('Archive this meeting first before permanent deletion.', 'error');
      return;
    }
    const title = targetMeeting.title;
    const cleanReason = reason?.trim() || 'Confirmed permanent deletion';
    if (isOnline) {
      const ok = await deleteFromDatabase('meeting', id, { confirmPermanent: true, reason: cleanReason });
      if (!ok) return;
    }
    const updated = meetings.filter(m => m.id !== id);
    setMeetings(updated);
    appDataRef.current.meetings = updated;
    updateStorage('bafa_meetings', updated);
    storeDeletedId('meetings', id);

    logAction('Permanently Deleted Assembly Minutes', `Permanently deleted archived meeting "${title}" (Reason: ${cleanReason})`);
    if (isOnline) {
      showToastMessage(`Permanently deleted meeting "${title}".`, 'warning');
      pushAllDataToCloud({ meetings: updated }, { silent: true, source: 'Permanent Meeting Deletion' });
    } else {
      addToSyncQueue('delete', 'meeting', { id, title, reason: cleanReason });
    }
  };

  const handleToggleArchiveResolution = (id: string, archive: boolean, reason?: string) => {
    if (!currentUser || !['President', 'Secretary', 'Assistant_Secretary'].includes(currentUser.role)) {
      showToastMessage('Only the President or Secretary may archive or restore resolutions.', 'error');
      return;
    }
    const targetRes = resolutions.find(r => r.id === id);
    if (!targetRes) return;
    const today = new Date().toISOString().split('T')[0];
    const actorLabel = getArchiveActorLabel();
    const cleanReason = reason?.trim() || undefined;
    const updated = resolutions.map(r =>
      r.id === id
        ? archive
          ? { ...r, isArchived: true, archivedDate: today, archivedBy: actorLabel, archiveReason: cleanReason }
          : { ...r, isArchived: false, archivedDate: undefined, archivedBy: undefined, archiveReason: undefined }
        : r
    );
    setResolutions(updated);
    appDataRef.current.resolutions = updated;
    updateStorage('bafa_resolutions', updated);
    logAction(
      archive ? 'Archived Resolution' : 'Restored Resolution',
      `${archive ? 'Archived' : 'Restored'} resolution "${targetRes.resolutionNumber}: ${targetRes.title}"${cleanReason ? ` (Reason: ${cleanReason})` : ''}`
    );
    if (isOnline) {
      showToastMessage(`${archive ? 'Archived' : 'Restored'} resolution "${targetRes.resolutionNumber}".`, 'info');
      pushAllDataToCloud({ resolutions: updated }, { silent: true, source: archive ? 'Resolution Archived' : 'Resolution Restored' });
    } else {
      addToSyncQueue('update', 'resolution', updated.find(r => r.id === id));
    }
  };

  const handleDeleteResolution = async (id: string, reason?: string) => {
    if (!currentUser || currentUser.role !== 'President') {
      showToastMessage('Only the President may permanently delete archived resolutions.', 'error');
      return;
    }
    const targetRes = resolutions.find(r => r.id === id);
    if (!targetRes) return;
    if (!targetRes.isArchived) {
      showToastMessage('Archive this resolution first before permanent deletion.', 'error');
      return;
    }
    const title = `${targetRes.resolutionNumber}: ${targetRes.title}`;
    const cleanReason = reason?.trim() || 'Confirmed permanent deletion';
    if (isOnline) {
      const ok = await deleteFromDatabase('resolution', id, { confirmPermanent: true, reason: cleanReason });
      if (!ok) return;
    }
    const updated = resolutions.filter(r => r.id !== id);
    setResolutions(updated);
    appDataRef.current.resolutions = updated;
    updateStorage('bafa_resolutions', updated);
    storeDeletedId('resolutions', id);

    logAction('Permanently Deleted Resolution', `Permanently deleted archived resolution "${title}" (Reason: ${cleanReason})`);
    if (isOnline) {
      showToastMessage(`Permanently deleted resolution "${title}".`, 'warning');
      pushAllDataToCloud({ resolutions: updated }, { silent: true, source: 'Permanent Resolution Deletion' });
    } else {
      addToSyncQueue('delete', 'resolution', { id, title, reason: cleanReason });
    }
  };

  const handleToggleArchiveTransaction = (id: string, archive: boolean, reason?: string) => {
    if (currentUser?.role === 'Treasurer' || currentUser?.role === 'Assistant_Treasurer') {
      showToastMessage('Treasurers cannot archive or delete financial logs. Ask the President or Auditor to review.', 'error');
      return;
    }
    if (!currentUser || !['President', 'Auditor'].includes(currentUser.role)) {
      showToastMessage('Only the President or Auditor may archive or restore financial transactions.', 'error');
      return;
    }
    const targetTx = transactions.find(t => t.id === id);
    if (!targetTx) return;
    const today = new Date().toISOString().split('T')[0];
    const actorLabel = getArchiveActorLabel();
    const cleanReason = reason?.trim() || undefined;
    const updated = transactions.map(t =>
      t.id === id
        ? archive
          ? { ...t, isArchived: true, archivedDate: today, archivedBy: actorLabel, archiveReason: cleanReason }
          : { ...t, isArchived: false, archivedDate: undefined, archivedBy: undefined, archiveReason: undefined }
        : t
    );
    setTransactions(updated);
    appDataRef.current.transactions = updated;
    updateStorage('bafa_transactions', updated);
    logAction(
      archive ? 'Archived Financial Transaction' : 'Restored Financial Transaction',
      `${archive ? 'Archived' : 'Restored'} transaction "${targetTx.description}" (PHP ${targetTx.amount.toLocaleString()})${cleanReason ? ` — Reason: ${cleanReason}` : ''}`
    );
    if (isOnline) {
      showToastMessage(`${archive ? 'Archived' : 'Restored'} transaction "${targetTx.description}".`, 'info');
      pushAllDataToCloud({ financialTransactions: updated }, { silent: true, source: archive ? 'Transaction Archived' : 'Transaction Restored' });
    } else {
      addToSyncQueue('update', 'transaction', updated.find(t => t.id === id));
    }
  };

  const handleDeleteTransaction = async (id: string, reason?: string) => {
    if (!currentUser || currentUser.role !== 'President') {
      showToastMessage('Only the President may permanently delete archived draft transactions.', 'error');
      return;
    }
    const targetTx = transactions.find(t => t.id === id);
    if (!targetTx) return;
    if (!targetTx.isArchived) {
      showToastMessage('Archive this transaction first before permanent deletion.', 'error');
      return;
    }
    if (targetTx.auditedStatus === 'Audited' || targetTx.presidentApprovalStatus === 'Approved') {
      showToastMessage('Audited or President-approved financial transactions are archive-only and cannot be permanently deleted.', 'error');
      return;
    }
    const desc = `${targetTx.description} (PHP ${targetTx.amount.toLocaleString()})`;
    const cleanReason = reason?.trim() || 'Confirmed permanent deletion';
    if (isOnline) {
      const ok = await deleteFromDatabase('transaction', id, { confirmPermanent: true, reason: cleanReason });
      if (!ok) return;
    }
    const updated = transactions.filter(t => t.id !== id);
    setTransactions(updated);
    appDataRef.current.transactions = updated;
    updateStorage('bafa_transactions', updated);
    storeDeletedId('financialTransactions', id);

    logAction('Permanently Deleted Financial Transaction', `Permanently deleted archived draft transaction "${desc}" (Reason: ${cleanReason})`);
    if (isOnline) {
      showToastMessage(`Permanently deleted transaction "${desc}".`, 'warning');
      pushAllDataToCloud({ financialTransactions: updated }, { silent: true, source: 'Permanent Transaction Deletion' });
    } else {
      addToSyncQueue('delete', 'transaction', { id, desc, reason: cleanReason });
    }
  };

  const handleAddMeeting = (meetingData: Omit<Meeting, 'id'>) => {
    const newMeeting: Meeting = {
      ...meetingData,
      id: `meet-${Date.now()}`,
      // Secretary drafts minutes → they await President approval before becoming official.
      minutesApprovalStatus: meetingData.minutesApprovalStatus ?? 'Pending Approval'
    };
    const updated = [newMeeting, ...meetings];
    setMeetings(updated);
    updateStorage('bafa_meetings', updated);

    if (isOnline) {
      logAction('Logged Assembly Minutes', `Compiled minutes for assembly: "${newMeeting.title}" with ${newMeeting.attendanceCount} present.`);
      showToastMessage(`Minutes for "${newMeeting.title}" have been compiled successfully!`);
      pushAllDataToCloud({ meetings: updated }, { silent: true });
    } else {
      addToSyncQueue('create', 'meeting', newMeeting);
    }
  };

  const handleUpdateMeeting = (updatedMeeting: Meeting) => {
    const updated = meetings.map(m => m.id === updatedMeeting.id ? updatedMeeting : m);
    setMeetings(updated);
    updateStorage('bafa_meetings', updated);

    if (isOnline) {
      logAction('Updated Meeting Record', `Updated details/attendance for assembly: "${updatedMeeting.title}".`);
      showToastMessage(`Meeting "${updatedMeeting.title}" has been updated.`);
      pushAllDataToCloud({ meetings: updated }, { silent: true });
    } else {
      addToSyncQueue('update', 'meeting', updatedMeeting);
    }
  };

  const handleAddResolution = (resolutionData: Omit<Resolution, 'id' | 'status'>) => {
    const newResolution: Resolution = {
      ...resolutionData,
      id: `res-${Date.now()}`,
      status: 'Pending Approval'
    };
    const updated = [newResolution, ...resolutions];
    setResolutions(updated);
    updateStorage('bafa_resolutions', updated);

    if (isOnline) {
      logAction('Drafted Association Resolution', `Drafted Resolution ${newResolution.resolutionNumber}: "${newResolution.title}"`);
      showToastMessage(`Draft Resolution ${newResolution.resolutionNumber} registered. Awaiting signature.`);
      pushAllDataToCloud({ resolutions: updated }, { silent: true });
    } else {
      addToSyncQueue('create', 'resolution', newResolution);
    }
  };

  // TREASURER & AUDITOR HANDLERS
  // ADVISER RULE: Only the Treasurer or Assistant Treasurer may record income or expenses.
  const isTreasurerAuthorized = (role: string | undefined) =>
    role === 'Treasurer' || role === 'Assistant_Treasurer';
  const handleAddTransaction = (
    txData: Omit<FinancialTransaction, 'id' | 'auditedStatus'>,
    txOptions?: { skipCloudPush?: boolean }
  ): {
    transaction: FinancialTransaction;
    transactions: FinancialTransaction[];
    funds?: OrganizationFund[];
    inventory?: InventoryItem[];
    products?: Product[];
  } | undefined => {
    if (!isTreasurerAuthorized(currentUser?.role)) {
      showToastMessage('Only the Treasurer or Assistant Treasurer may record income or expenses.', 'error');
      return;
    }
    const registeredFund = funds.find(fund => txData.fundSource === `${fund.code} (${fund.name})`);
    if (!registeredFund) {
      showToastMessage('Select a registered fund source before recording income or expenses.', 'error');
      return;
    }
    if (txData.type === 'expense' && txData.activityId) {
      const activity = activities.find(item => item.id === txData.activityId);
      if (!activity || !isActivityOpenForExpenses(activity)) {
        showToastMessage('This activity is closed for new expenses. Only scheduled or in-progress activities can receive new expense entries.', 'error');
        return;
      }
    }
    const { assetPurchase, ...cleanTxData } = txData;
    const isExpense = cleanTxData.type === 'expense';
    const loggedDate = cleanTxData.date || getLocalIsoDate();
    const liquidationDeadline = isExpense
      ? cleanTxData.liquidationDeadline || computeLiquidationDeadline(loggedDate)
      : undefined;
    const receiptUrls = isExpense
      ? [
        cleanTxData.receiptImageUrl,
        ...(Array.isArray(cleanTxData.additionalReceiptUrls) ? cleanTxData.additionalReceiptUrls : [])
      ].filter((u): u is string => typeof u === 'string' && Boolean(u.trim()))
      : [];
    const approvedAmount = Number(cleanTxData.approvedAmount ?? cleanTxData.amount ?? 0);
    const variance =
      isExpense && cleanTxData.liquidatedAmount !== undefined
        ? computeBudgetVariance(approvedAmount, cleanTxData.liquidatedAmount)
        : null;
    const txId = `tx-${Date.now()}`;
    const receiptHash =
      isExpense && receiptUrls.length > 0
        ? computeReceiptFingerprint({
          receiptUrls,
          receiptNumber: cleanTxData.receiptNumber,
          liquidatedAmount: variance ? variance.liquidatedAmount : approvedAmount,
          transactionId: txId
        })
        : undefined;
    const newTx: FinancialTransaction = {
      ...cleanTxData,
      fundChannel: cleanTxData.fundChannel || 'cash',
      id: txId,
      ...(isExpense
        ? {
          auditId: `audit-${txId}`,
          approvedAmount,
          ...(variance
            ? {
              liquidatedAmount: variance.liquidatedAmount,
              varianceAmount: variance.varianceAmount,
              amount: variance.liquidatedAmount
            }
            : {}),
          liquidationOpenedDate: loggedDate,
          liquidationDeadline,
          ...(receiptUrls.length > 0
            ? {
              receiptImageUrl: receiptUrls[0],
              additionalReceiptUrls: receiptUrls.slice(1),
              receiptHash,
              receiptSubmittedBy:
                cleanTxData.receiptSubmittedBy ||
                (currentUser ? `${currentUser.role.replace('_', ' ')} (${currentUser.name})` : 'Treasurer'),
              receiptSubmittedDate: getLocalIsoDate(),
              auditStage: 'Receipts Submitted' as const
            }
            : {
              auditStage: 'Pending Receipts' as const
            })
        }
        : {}),
      auditedStatus: 'Unaudited'
    };
    const updated = [newTx, ...transactions];
    setTransactions(updated);
    appDataRef.current.transactions = updated;
    updateStorage('bafa_transactions', updated);

    // If this expense is an association asset purchase, automatically create or restock
    // the linked custodial inventory record (Treasurer purchases -> Auditor inspects).
    let updatedInventory: InventoryItem[] | undefined;
    let updatedProducts: Product[] | undefined;
    let assetSummary = '';
    if (newTx.type === 'expense' && assetPurchase && assetPurchase.quantity > 0) {
      const todayStr = newTx.date || new Date().toISOString().split('T')[0];
      const addedQty = Math.max(1, Math.floor(Number(assetPurchase.quantity) || 0));
      if (assetPurchase.mode === 'existing' && assetPurchase.existingInventoryId) {
        const target = inventory.find(item => item.id === assetPurchase.existingInventoryId);
        if (target) {
          const nextQty = Math.max(0, Math.floor(Number(target.quantity) || 0)) + addedQty;
          const updatedItem: InventoryItem = {
            ...target,
            quantity: nextQty,
            purchaseTransactionId: newTx.id,
            activityId: newTx.activityId ?? target.activityId,
            meetingId: newTx.meetingId ?? target.meetingId,
            lastUpdated: todayStr
          };
          updatedInventory = inventory.map(item => (item.id === target.id ? updatedItem : item));
          assetSummary = ` (+${addedQty} ${target.unit} added to "${target.name}")`;
          if (updatedItem.catalogProductId) {
            const linkedProduct = products.find(product => product.id === updatedItem.catalogProductId);
            if (linkedProduct) {
              updatedProducts = products.map(product => product.id === linkedProduct.id
                ? {
                  ...product,
                  quantityAvailable: `${getAvailableInventoryQuantity(updatedItem)} ${updatedItem.unit} available`,
                  stockStatus: getRentalStockStatus(updatedItem),
                  dateUpdated: todayStr
                }
                : product);
              setProducts(updatedProducts);
              updateStorage('bafa_products', updatedProducts);
            }
          }
        }
      }
      if (!updatedInventory) {
        const newAsset: InventoryItem = {
          id: `inv-${Date.now() + 1}`,
          name: assetPurchase.itemName.trim(),
          assetType: assetPurchase.assetType,
          category: assetPurchase.assetType === 'rental' ? 'Rental Assets' : (assetPurchase.category || 'Office Supplies'),
          quantity: addedQty,
          damagedQuantity: 0,
          lostQuantity: 0,
          usedQuantity: 0,
          unit: assetPurchase.unit.trim() || 'pieces',
          condition: 'Good',
          location: assetPurchase.location?.trim() || undefined,
          purchaseTransactionId: newTx.id,
          activityId: newTx.activityId,
          meetingId: newTx.meetingId,
          recordedBy: newTx.recordedBy || `Treasurer (${getOfficerName('Treasurer')})`,
          dateRecorded: todayStr,
          lastUpdated: todayStr
        };
        updatedInventory = [newAsset, ...inventory];
        assetSummary = ` (Added ${addedQty} ${newAsset.unit} of "${newAsset.name}" to ${newAsset.assetType === 'rental' ? 'Rental Assets' : 'Usable Assets'})`;
      }
      setInventory(updatedInventory);
      updateStorage('bafa_inventory', updatedInventory);
    }

    // Recompute the live balance from the initial fund plus the full ledger.
    // Deriving (rather than incrementing) means the balance can never drift from
    // the transactions that produced it, and overspending shows as negative.
    let updatedFunds: OrganizationFund[] | undefined;
    if (newTx.fundSource) {
      updatedFunds = computeFundBalances(funds, updated);
      setFunds(updatedFunds);
      appDataRef.current.funds = updatedFunds;
      updateStorage('bafa_funds', updatedFunds);
    }

    if (txOptions?.skipCloudPush) {
      if (!isOnline) {
        addToSyncQueue('create', 'transaction', newTx);
      }
      return {
        transaction: newTx,
        transactions: updated,
        ...(updatedFunds ? { funds: updatedFunds } : {}),
        ...(updatedInventory ? { inventory: updatedInventory } : {}),
        ...(updatedProducts ? { products: updatedProducts } : {})
      };
    }

    if (isOnline) {
      logAction('Recorded Transaction', `Logged PHP ${newTx.amount.toLocaleString()} ${newTx.type} under "${newTx.category}"${assetSummary}`);
      showToastMessage(
        assetSummary
          ? `Expense & linked inventory updated${assetSummary}. Syncing to database...`
          : `Contribution & ledger entry recorded. Syncing to database...`,
        'info'
      );
      pushAllDataToCloud(
        {
          financialTransactions: [newTx],
          ...(updatedFunds ? { funds: updatedFunds } : {}),
          ...(updatedInventory ? { inventory: updatedInventory } : {}),
          ...(updatedProducts ? { products: updatedProducts } : {})
        },
        { silent: false, source: assetSummary ? 'Asset Purchase Recorded' : 'Contribution Recorded' }
      );
    } else {
      addToSyncQueue('create', 'transaction', newTx);
    }
    return {
      transaction: newTx,
      transactions: updated,
      ...(updatedFunds ? { funds: updatedFunds } : {}),
      ...(updatedInventory ? { inventory: updatedInventory } : {}),
      ...(updatedProducts ? { products: updatedProducts } : {})
    };
  };

  const handleAddFund = (fundData: Omit<OrganizationFund, 'id' | 'lastUpdated'>) => {
    const newFund: OrganizationFund = {
      ...fundData,
      id: `fund-${Date.now()}`,
      lastUpdated: new Date().toISOString().split('T')[0]
    };
    // Derive the balance from the initial fund and any existing ledger entries
    // already tagged to this fund source, so the figure is accurate from day one.
    const updated = computeFundBalances([...funds, newFund], transactions);
    setFunds(updated);
    updateStorage('bafa_funds', updated);

    if (isOnline) {
      logAction('Added Fund Source', `Registered new fund account "${newFund.name}" (${newFund.code})`);
      showToastMessage(`Fund source "${newFund.name}" registered successfully.`, 'success');
      pushAllDataToCloud({ funds: updated }, { silent: false, source: 'Fund Source Added' });
    } else {
      addToSyncQueue('create', 'fund', newFund);
      showToastMessage(`Fund source "${newFund.name}" saved to offline storage.`, 'info');
    }
  };

  const handleUpdateFund = (updatedFund: OrganizationFund, auditDetail?: string) => {
    if (!isTreasurerAuthorized(currentUser?.role)) {
      showToastMessage('Only the Treasurer or Assistant Treasurer may update fund breakdowns or transfers.', 'error');
      return;
    }
    const stampedFund: OrganizationFund = {
      ...updatedFund,
      lastUpdated: new Date().toISOString().split('T')[0]
    };
    const updated = computeFundBalances(
      funds.map(f => (f.id === stampedFund.id ? stampedFund : f)),
      transactions
    );
    setFunds(updated);
    updateStorage('bafa_funds', updated);

    const details = auditDetail || `Updated Savings Deposit (FCCT), Cash on Hand, and Collectibles breakdown for "${stampedFund.name}" (${stampedFund.code}).`;
    if (isOnline) {
      logAction('Updated Fund Breakdown', details);
      showToastMessage(`Fund breakdown for "${stampedFund.name}" updated.`, 'success');
      pushAllDataToCloud({ funds: updated }, { silent: false, source: 'Fund Breakdown Updated' });
    } else {
      addToSyncQueue('update', 'fund', stampedFund);
      showToastMessage(`Fund breakdown for "${stampedFund.name}" saved to offline storage.`, 'info');
    }
  };

  const handleToggleArchiveFund = (id: string, archive: boolean, reason?: string) => {
    if (!currentUser || (!isTreasurerAuthorized(currentUser.role) && currentUser.role !== 'President')) {
      showToastMessage('Only the Treasurer or President may archive or restore fund sources.', 'error');
      return;
    }
    const target = funds.find(f => f.id === id);
    if (!target) return;
    const today = new Date().toISOString().split('T')[0];
    const actorLabel = getArchiveActorLabel();
    const cleanReason = reason?.trim() || undefined;
    const updated = funds.map(f =>
      f.id === id
        ? archive
          ? { ...f, isArchived: true, archivedDate: today, archivedBy: actorLabel, archiveReason: cleanReason }
          : { ...f, isArchived: false, archivedDate: undefined, archivedBy: undefined, archiveReason: undefined }
        : f
    );
    setFunds(updated);
    appDataRef.current.funds = updated;
    updateStorage('bafa_funds', updated);
    logAction(
      archive ? 'Archived Fund Source' : 'Restored Fund Source',
      `${archive ? 'Archived' : 'Restored'} fund source "${target.name}"${cleanReason ? ` (Reason: ${cleanReason})` : ''}`
    );
    if (isOnline) {
      showToastMessage(`${archive ? 'Archived' : 'Restored'} fund source "${target.name}".`, 'info');
      pushAllDataToCloud({ funds: updated }, { silent: true, source: archive ? 'Fund Archived' : 'Fund Restored' });
    } else {
      addToSyncQueue('update', 'fund', updated.find(f => f.id === id));
    }
  };

  const handleDeleteFund = async (id: string, reason?: string) => {
    if (!currentUser || currentUser.role !== 'President') {
      showToastMessage('Only the President may permanently delete archived fund sources.', 'error');
      return;
    }
    const target = funds.find(f => f.id === id);
    if (!target) return;
    if (!target.isArchived) {
      showToastMessage('Archive this fund source first before permanent deletion.', 'error');
      return;
    }
    if (Math.abs(Number(target.currentBalance || 0)) > 0.005) {
      showToastMessage('Funds with a non-zero balance cannot be permanently deleted.', 'error');
      return;
    }
    const cleanReason = reason?.trim() || 'Confirmed permanent deletion';
    if (isOnline) {
      const ok = await deleteFromDatabase('fund', id, { confirmPermanent: true, reason: cleanReason });
      if (!ok) return;
    }
    const updated = funds.filter(f => f.id !== id);
    setFunds(updated);
    appDataRef.current.funds = updated;
    updateStorage('bafa_funds', updated);
    storeDeletedId('funds', id);

    logAction('Permanently Deleted Fund Source', `Permanently deleted archived fund source "${target.name}" (Reason: ${cleanReason})`);
    if (isOnline) {
      showToastMessage(`Fund source "${target.name}" permanently removed.`, 'warning');
      pushAllDataToCloud(
        { funds: updated, deletedIds: getStoredDeletedIds() },
        { silent: false, source: 'Permanent Fund Deletion' }
      );
    } else {
      addToSyncQueue('delete', 'fund', { id, reason: cleanReason });
    }
  };

  const handleSubmitTransactionReceipt = (
    id: string,
    payload: {
      receiptNumber?: string;
      receiptImageUrl: string;
      additionalReceiptUrls?: string[];
      liquidatedAmount?: number;
      notes?: string;
    }
  ) => {
    const canSubmitReceipts =
      isTreasurerAuthorized(currentUser?.role) ||
      currentUser?.role === 'Auditor' ||
      currentUser?.role === 'President';
    if (!canSubmitReceipts) {
      showToastMessage('Only the Treasurer, Assistant Treasurer, Auditor, or President may attach official receipts.', 'error');
      return;
    }
    const target = transactions.find(t => t.id === id);
    if (!target) return;

    const allUrls = [
      payload.receiptImageUrl,
      ...(Array.isArray(payload.additionalReceiptUrls) ? payload.additionalReceiptUrls : [])
    ]
      .map(u => (typeof u === 'string' ? u.trim() : ''))
      .filter(Boolean);
    if (allUrls.length === 0) {
      showToastMessage('Attach or capture at least one receipt image.', 'error');
      return;
    }

    const baseApproved = Number(target.approvedAmount ?? target.amount ?? 0);
    const variance = computeBudgetVariance(baseApproved, payload.liquidatedAmount);
    const receiptHash = computeReceiptFingerprint({
      receiptUrls: allUrls,
      receiptNumber: payload.receiptNumber,
      liquidatedAmount: variance.liquidatedAmount,
      transactionId: id
    });
    const submittedBy = currentUser
      ? `${currentUser.role.replace('_', ' ')} (${currentUser.name})`
      : `Treasurer (${getOfficerName('Treasurer')})`;
    const submittedDate = getLocalIsoDate();

    const updated = transactions.map(t => {
      if (t.id !== id) return t;
      const nextStatus = t.auditedStatus === 'Flagged' ? ('Unaudited' as const) : t.auditedStatus;
      return {
        ...t,
        auditId: t.auditId || `audit-${t.id}`,
        approvedAmount: variance.approvedAmount,
        liquidatedAmount: variance.liquidatedAmount,
        varianceAmount: variance.varianceAmount,
        amount: variance.liquidatedAmount,
        receiptNumber: payload.receiptNumber?.trim() || t.receiptNumber,
        receiptImageUrl: allUrls[0],
        additionalReceiptUrls: allUrls.slice(1),
        receiptHash,
        receiptSubmittedBy: submittedBy,
        receiptSubmittedDate: submittedDate,
        liquidationOpenedDate: t.liquidationOpenedDate || t.date,
        liquidationDeadline: t.liquidationDeadline || computeLiquidationDeadline(t.date),
        auditedStatus: nextStatus,
        auditStage: nextStatus === 'Audited' ? ('Audited' as const) : ('Receipts Submitted' as const)
      };
    });

    setTransactions(updated);
    updateStorage('bafa_transactions', updated);

    let updatedFunds: OrganizationFund[] | undefined;
    if (target.fundSource) {
      updatedFunds = computeFundBalances(funds, updated);
      setFunds(updatedFunds);
      updateStorage('bafa_funds', updatedFunds);
    }

    const varianceSummary = variance.hasVariance
      ? ` (Approved: PHP ${variance.approvedAmount.toLocaleString()} → Actual: PHP ${variance.liquidatedAmount.toLocaleString()}, Variance: PHP ${variance.varianceAmount.toLocaleString()})`
      : '';

    if (isOnline) {
      logAction(
        'Submitted Official Receipt & Liquidation',
        `Attached ${allUrls.length} receipt photo(s) for "${target.description}"${payload.receiptNumber ? ` (OR #${payload.receiptNumber.trim()})` : ''}${varianceSummary}. SHA-256: ${receiptHash.slice(0, 16)}...`
      );
      showToastMessage('Official receipt photo(s) and liquidation saved! Ready for Auditor verification.', 'success');
      if (currentUser?.role === 'Auditor') {
        pushAllDataToCloud(
          { financialTransactions: updated.filter(t => t.id === id) },
          { silent: true, scope: 'auditorReview' }
        );
      } else {
        pushAllDataToCloud(
          {
            financialTransactions: updated,
            ...(updatedFunds ? { funds: updatedFunds } : {})
          },
          { silent: true, source: 'Receipt Liquidation Submitted' }
        );
      }
    } else {
      addToSyncQueue('update', 'transaction', updated.find(t => t.id === id));
      showToastMessage('Receipt saved offline. Will sync when online.', 'info');
    }
  };

  const handleAuditTransaction = (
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
  ) => {
    const targetTx = transactions.find(t => t.id === id);
    const updated = transactions.map(t => {
      if (t.id === id) {
        const mergedUrls = [
          auditDetails?.receiptImageUrl ?? t.receiptImageUrl,
          ...(auditDetails?.additionalReceiptUrls ?? t.additionalReceiptUrls ?? [])
        ]
          .map(u => (typeof u === 'string' ? u.trim() : ''))
          .filter(Boolean);
        const baseApproved = Number(t.approvedAmount ?? t.amount ?? 0);
        const rawLiquidated = auditDetails?.liquidatedAmount ?? t.liquidatedAmount;
        const variance =
          rawLiquidated !== undefined ? computeBudgetVariance(baseApproved, rawLiquidated) : null;
        const cleanOr = auditDetails?.receiptNumber?.trim() || t.receiptNumber;
        const receiptHash =
          mergedUrls.length > 0
            ? computeReceiptFingerprint({
              receiptUrls: mergedUrls,
              receiptNumber: cleanOr,
              liquidatedAmount: variance ? variance.liquidatedAmount : baseApproved,
              transactionId: t.id
            })
            : t.receiptHash;
        const todayStr = getLocalIsoDate();
        const nextTx: FinancialTransaction = {
          ...t,
          auditId: t.auditId || `audit-${t.id}`,
          auditorId: currentUser?.id || t.auditorId,
          auditedStatus: status,
          auditedBy: `Auditor (${getOfficerName('Auditor')})`,
          auditedDate: todayStr,
          auditNotes: notes,
          liquidationOpenedDate: t.liquidationOpenedDate || t.date,
          liquidationDeadline: t.liquidationDeadline || computeLiquidationDeadline(t.date),
          ...(cleanOr ? { receiptNumber: cleanOr } : {}),
          ...(mergedUrls.length > 0
            ? {
              receiptImageUrl: mergedUrls[0],
              additionalReceiptUrls: mergedUrls.slice(1),
              receiptHash,
              receiptSubmittedBy: t.receiptSubmittedBy || `Auditor (${getOfficerName('Auditor')})`,
              receiptSubmittedDate: t.receiptSubmittedDate || todayStr
            }
            : {}),
          ...(variance
            ? {
              approvedAmount: variance.approvedAmount,
              liquidatedAmount: variance.liquidatedAmount,
              varianceAmount: variance.varianceAmount
            }
            : {}),
          ...(auditDetails?.checklist ? { auditChecklist: auditDetails.checklist } : {})
        };
        nextTx.auditStage = deriveAuditStage(nextTx);
        return nextTx;
      }
      return t;
    });
    setTransactions(updated);
    updateStorage('bafa_transactions', updated);

    const auditedRow = updated.find(t => t.id === id);
    const txDescStr = targetTx ? `PHP ${targetTx.amount.toLocaleString()} (${targetTx.category})` : 'Transaction';
    const hashSuffix = auditedRow?.receiptHash ? ` [Receipt SHA-256: ${auditedRow.receiptHash.slice(0, 16)}...]` : '';

    if (isOnline) {
      logAction(
        status === 'Audited' ? 'Audited & Verified' : 'Flagged Audit Discrepancy',
        `${status === 'Audited' ? 'Verified' : 'Flagged'} ledger item: ${txDescStr}${auditedRow?.receiptNumber ? ` (OR #${auditedRow.receiptNumber})` : ''}. Comments: "${notes}"${hashSuffix}`
      );
      showToastMessage(`Audit submitted: marked as ${status}.`);
      // Send only the audited record. A full snapshot would carry `funds`, which the
      // server strips for non-Treasurer roles, wiping the ledger on every audit.
      pushAllDataToCloud(
        { financialTransactions: updated.filter(t => t.id === id) },
        { silent: true, scope: 'auditorReview' }
      );
    } else {
      addToSyncQueue('update', 'transaction', { id, status, notes, desc: txDescStr });
    }
  };

  const handleAuditTransactionsBatch = (
    ids: string[],
    notes: string,
    options?: {
      groupLabel?: string;
      checklist?: FinancialAuditChecklist;
    }
  ) => {
    const requestedIds = new Set(ids.filter(Boolean));
    if (requestedIds.size === 0) return;

    const targetTxs = transactions.filter(
      t => requestedIds.has(t.id) && isTransactionReadyForBatchAudit(t)
    );
    if (targetTxs.length === 0) return;

    if (targetTxs.length === 1) {
      const single = targetTxs[0];
      const urls = getTransactionReceiptUrls(single);
      handleAuditTransaction(
        single.id,
        'Audited',
        notes,
        single.type === 'expense'
          ? {
            receiptNumber: single.receiptNumber,
            receiptImageUrl: urls[0],
            additionalReceiptUrls: urls.slice(1),
            liquidatedAmount: single.liquidatedAmount ?? single.amount,
            checklist: options?.checklist
          }
          : undefined
      );
      return;
    }

    const auditedIdSet = new Set(targetTxs.map(t => t.id));
    const auditorLabel = `Auditor (${getOfficerName('Auditor')})`;
    const todayStr = getLocalIsoDate();

    const updated = transactions.map(t => {
      if (!auditedIdSet.has(t.id)) return t;
      const urls = getTransactionReceiptUrls(t);
      const baseApproved = Number(t.approvedAmount ?? t.amount ?? 0);
      const rawLiquidated = t.type === 'expense' ? (t.liquidatedAmount ?? t.amount) : undefined;
      const variance =
        rawLiquidated !== undefined ? computeBudgetVariance(baseApproved, rawLiquidated) : null;
      const receiptHash =
        urls.length > 0
          ? t.receiptHash || computeReceiptFingerprint({
            receiptUrls: urls,
            receiptNumber: t.receiptNumber,
            liquidatedAmount: variance ? variance.liquidatedAmount : baseApproved,
            transactionId: t.id
          })
          : t.receiptHash;

      const nextTx: FinancialTransaction = {
        ...t,
        auditId: t.auditId || `audit-${t.id}`,
        auditorId: currentUser?.id || t.auditorId,
        auditedStatus: 'Audited',
        auditedBy: auditorLabel,
        auditedDate: todayStr,
        auditNotes: notes,
        liquidationOpenedDate: t.liquidationOpenedDate || t.date,
        liquidationDeadline: t.liquidationDeadline || computeLiquidationDeadline(t.date),
        ...(urls.length > 0
          ? {
            receiptImageUrl: urls[0],
            additionalReceiptUrls: urls.slice(1),
            receiptHash,
            receiptSubmittedBy: t.receiptSubmittedBy || auditorLabel,
            receiptSubmittedDate: t.receiptSubmittedDate || todayStr
          }
          : {}),
        ...(variance
          ? {
            approvedAmount: variance.approvedAmount,
            liquidatedAmount: variance.liquidatedAmount,
            varianceAmount: variance.varianceAmount
          }
          : {}),
        ...(t.type === 'expense' && options?.checklist ? { auditChecklist: options.checklist } : {})
      };
      nextTx.auditStage = deriveAuditStage(nextTx);
      return nextTx;
    });

    setTransactions(updated);
    updateStorage('bafa_transactions', updated);

    const totalAmount = targetTxs.reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0);
    const labelStr = options?.groupLabel ? `${options.groupLabel} ` : '';

    if (isOnline) {
      logAction(
        'Audited & Verified (Compiled)',
        `Verified ${targetTxs.length} unaudited ${labelStr}records totaling PHP ${totalAmount.toLocaleString()}. Comments: "${notes}"`
      );
      showToastMessage(`Audit submitted: ${targetTxs.length} records marked as Audited.`, 'success');
      pushAllDataToCloud(
        { financialTransactions: updated.filter(t => auditedIdSet.has(t.id)) },
        { silent: true, scope: 'auditorReview' }
      );
    } else {
      for (const tx of targetTxs) {
        addToSyncQueue('update', 'transaction', {
          id: tx.id,
          status: 'Audited',
          notes,
          desc: `PHP ${tx.amount.toLocaleString()} (${tx.category})`
        });
      }
      showToastMessage(`${targetTxs.length} records audited offline and queued for sync.`, 'success');
    }
  };

  // AFA IGP HANDLERS
  const handleAddPigExpense = (expData: Omit<IgpExpense, 'id' | 'recordedBy'>) => {
    if (!funds.some(fund => expData.fundSource === `${fund.code} (${fund.name})`)) {
      showToastMessage('Select a registered budget source before recording this livestock expense.', 'error');
      return;
    }
    const officerLabel = currentUser ? `${currentUser.role.replace('_', ' ')} (${currentUser.name})` : `Treasurer (${getOfficerName('Treasurer')})`;
    const newExp: IgpExpense = {
      ...expData,
      id: `igp-exp-${Date.now()}`,
      recordedBy: officerLabel
    };
    const updatedExpenses = [newExp, ...livestockIgp.expenses];
    const updatedState: LivestockIgpState = {
      ...livestockIgp,
      expenses: updatedExpenses,
      livestockInventory: deriveIgpLivestockInventory(updatedExpenses, livestockIgp.sales || [], livestockIgp.produces?.[0], livestockIgp.mortalityLogs || [])
    };
    setLivestockIgp(updatedState);
    appDataRef.current.livestockIgp = updatedState;
    updateStorage('bafa_afa_igp', updatedState);

    const projectLabel = expData.produce || 'AFA IGP';
    const stageLabel = expData.stage && expData.stage !== 'General' ? ` • ${expData.stage}` : '';
    // Register linked general ledger entry and push both atomically in a single cloud transaction
    const txSync = handleAddTransaction({
      type: 'expense',
      category: `${projectLabel} Project`,
      amount: expData.amount,
      date: expData.date,
      description: `[${projectLabel} IGP${stageLabel}] ${expData.category}${expData.quantity ? ` (${expData.quantity})` : ''}: ${expData.description}`,
      fundSource: expData.fundSource,
      fundChannel: expData.fundChannel || 'cash',
      recordedBy: officerLabel
    }, { skipCloudPush: true });

    if (isOnline) {
      logAction('Recorded IGP Expense', `Logged PHP ${newExp.amount.toLocaleString()} expense for ${projectLabel} ("${newExp.category}"${stageLabel})`);
      showToastMessage(`${projectLabel} expense recorded and linked to general ledger.`);
      pushAllDataToCloud({
        livestockIgp: updatedState,
        ...(txSync ? { financialTransactions: [txSync.transaction] } : {}),
        ...(txSync?.funds ? { funds: txSync.funds } : {})
      }, { silent: false, source: 'IGP Expense' });
    } else {
      addToSyncQueue('create', 'livestock_expense', newExp);
    }
  };

  const handleAddHogSale = (saleData: Omit<IgpSale, 'id' | 'recordedBy'>) => {
    if (!funds.some(fund => saleData.fundSource === `${fund.code} (${fund.name})`)) {
      showToastMessage('Select a registered deposit destination before recording this livestock income.', 'error');
      return;
    }
    const officerLabel = currentUser ? `${currentUser.role.replace('_', ' ')} (${currentUser.name})` : `Treasurer (${getOfficerName('Treasurer')})`;
    const newSale: IgpSale = {
      ...saleData,
      id: `igp-sale-${Date.now()}`,
      recordedBy: officerLabel
    };
    const updatedSales = [newSale, ...livestockIgp.sales];
    const updatedState: LivestockIgpState = {
      ...livestockIgp,
      sales: updatedSales,
      livestockInventory: deriveIgpLivestockInventory(livestockIgp.expenses || [], updatedSales, livestockIgp.produces?.[0], livestockIgp.mortalityLogs || [])
    };
    setLivestockIgp(updatedState);
    appDataRef.current.livestockIgp = updatedState;
    updateStorage('bafa_afa_igp', updatedState);

    const projectLabel = saleData.produce || 'AFA IGP';
    const stageLabel = saleData.stage && saleData.stage !== 'General' ? ` (${saleData.stage})` : '';
    // Register linked general ledger entry and push both atomically in a single cloud transaction
    const txSync = handleAddTransaction({
      type: 'income',
      category: `${projectLabel} Project`,
      amount: saleData.revenue,
      date: saleData.date,
      description: `[${projectLabel} IGP] Revenue (${saleData.quantity} unit/head${stageLabel}): ${saleData.notes || `${projectLabel} sale/rental income.`}`,
      fundSource: saleData.fundSource,
      fundChannel: saleData.fundChannel || 'cash',
      recordedBy: officerLabel
    }, { skipCloudPush: true });

    if (isOnline) {
      logAction('Recorded IGP Revenue', `Recorded PHP ${newSale.revenue.toLocaleString()} revenue for ${projectLabel}${stageLabel}`);
      showToastMessage(`${projectLabel} revenue of PHP ${newSale.revenue.toLocaleString()} recorded and linked to general ledger.`);
      pushAllDataToCloud({
        livestockIgp: updatedState,
        ...(txSync ? { financialTransactions: [txSync.transaction] } : {}),
        ...(txSync?.funds ? { funds: txSync.funds } : {})
      }, { silent: false, source: 'IGP Revenue' });
    } else {
      addToSyncQueue('create', 'livestock_sale', newSale);
    }
  };

  const handleUpdatePigExpense = (updatedExp: IgpExpense) => {
    const updatedExpenses = (livestockIgp.expenses || []).map((e) => (e.id === updatedExp.id ? updatedExp : e));
    const updatedState: LivestockIgpState = {
      ...livestockIgp,
      expenses: updatedExpenses,
      livestockInventory: deriveIgpLivestockInventory(updatedExpenses, livestockIgp.sales || [], livestockIgp.produces?.[0], livestockIgp.mortalityLogs || [])
    };
    setLivestockIgp(updatedState);
    appDataRef.current.livestockIgp = updatedState;
    updateStorage('bafa_afa_igp', updatedState);

    if (isOnline) {
      logAction('Updated IGP Expense', `Updated ${updatedExp.produce || 'IGP'} expense for "${updatedExp.category}" (PHP ${updatedExp.amount.toLocaleString()})`);
      showToastMessage('IGP expense updated successfully.');
      pushAllDataToCloud({ livestockIgp: updatedState }, { silent: true, source: 'IGP Expense Update' });
    } else {
      addToSyncQueue('update', 'livestock_expense', updatedExp);
    }
  };

  const handleToggleArchivePigExpense = (expenseId: string, archive: boolean, reason?: string) => {
    if (!currentUser || (!isTreasurerAuthorized(currentUser.role) && currentUser.role !== 'President')) {
      showToastMessage('Only the Treasurer or President may archive or restore IGP expenses.', 'error');
      return;
    }
    const target = (livestockIgp.expenses || []).find((e) => e.id === expenseId);
    if (!target) return;
    const closedYears = livestockIgp.closedYears || [];
    const entryYear = Number(String(target.date || '').slice(0, 4));
    if (closedYears.includes(entryYear)) {
      showToastMessage(`Cannot modify IGP records for closed year ${entryYear}.`, 'error');
      return;
    }
    const today = new Date().toISOString().split('T')[0];
    const actorLabel = getArchiveActorLabel();
    const cleanReason = reason?.trim() || undefined;
    const updatedExpenses = (livestockIgp.expenses || []).map((e) =>
      e.id === expenseId
        ? archive
          ? { ...e, isArchived: true, archivedDate: today, archivedBy: actorLabel, archiveReason: cleanReason }
          : { ...e, isArchived: false, archivedDate: undefined, archivedBy: undefined, archiveReason: undefined }
        : e
    );
    const activeExpenses = updatedExpenses.filter((e) => !e.isArchived);
    const activeSales = (livestockIgp.sales || []).filter((s) => !s.isArchived);
    const updatedState: LivestockIgpState = {
      ...livestockIgp,
      expenses: updatedExpenses,
      livestockInventory: deriveIgpLivestockInventory(activeExpenses, activeSales, livestockIgp.produces?.[0], livestockIgp.mortalityLogs || [])
    };
    setLivestockIgp(updatedState);
    appDataRef.current.livestockIgp = updatedState;
    updateStorage('bafa_afa_igp', updatedState);
    logAction(
      archive ? 'Archived IGP Expense' : 'Restored IGP Expense',
      `${archive ? 'Archived' : 'Restored'} ${target.produce || 'IGP'} expense "${target.category}" (PHP ${target.amount.toLocaleString()})${cleanReason ? ` — Reason: ${cleanReason}` : ''}`
    );
    if (isOnline) {
      showToastMessage(`${archive ? 'Archived' : 'Restored'} IGP expense.`, 'info');
      pushAllDataToCloud({ livestockIgp: updatedState }, { silent: true, source: archive ? 'IGP Expense Archived' : 'IGP Expense Restored' });
    } else {
      addToSyncQueue('update', 'livestock_expense', updatedExpenses.find((e) => e.id === expenseId));
    }
  };

  const handleDeletePigExpense = async (expenseId: string, reason?: string) => {
    if (!currentUser || currentUser.role !== 'President') {
      showToastMessage('Only the President may permanently delete archived IGP expenses.', 'error');
      return;
    }
    const target = (livestockIgp.expenses || []).find((e) => e.id === expenseId);
    if (!target) return;
    if (!target.isArchived) {
      showToastMessage('Archive this IGP expense first before permanent deletion.', 'error');
      return;
    }
    const closedYears = livestockIgp.closedYears || [];
    const entryYear = Number(String(target.date || '').slice(0, 4));
    if (closedYears.includes(entryYear)) {
      showToastMessage(`Closed-year (${entryYear}) IGP records are archive-only and cannot be permanently deleted.`, 'error');
      return;
    }
    const cleanReason = reason?.trim() || 'Confirmed permanent deletion';
    if (isOnline) {
      const ok = await deleteFromDatabase('igp_expense', expenseId, { confirmPermanent: true, reason: cleanReason });
      if (!ok) return;
    }
    const updatedExpenses = (livestockIgp.expenses || []).filter((e) => e.id !== expenseId);
    const updatedState: LivestockIgpState = {
      ...livestockIgp,
      expenses: updatedExpenses,
      livestockInventory: deriveIgpLivestockInventory(
        updatedExpenses.filter((e) => !e.isArchived),
        (livestockIgp.sales || []).filter((s) => !s.isArchived),
        livestockIgp.produces?.[0],
        livestockIgp.mortalityLogs || []
      )
    };
    setLivestockIgp(updatedState);
    appDataRef.current.livestockIgp = updatedState;
    updateStorage('bafa_afa_igp', updatedState);

    logAction('Permanently Deleted IGP Expense', `Permanently deleted archived ${target.produce || 'IGP'} expense "${target.category}" (PHP ${target.amount.toLocaleString()}) — Reason: ${cleanReason}`);
    if (isOnline) {
      showToastMessage('Archived IGP expense permanently deleted.', 'warning');
      pushAllDataToCloud({ livestockIgp: updatedState }, { silent: true, source: 'Permanent IGP Expense Deletion' });
    } else {
      addToSyncQueue('delete', 'livestock_expense', { id: expenseId, reason: cleanReason });
    }
  };

  const handleUpdateHogSale = (updatedSale: IgpSale) => {
    const updatedSales = (livestockIgp.sales || []).map((s) => (s.id === updatedSale.id ? updatedSale : s));
    const updatedState: LivestockIgpState = {
      ...livestockIgp,
      sales: updatedSales,
      livestockInventory: deriveIgpLivestockInventory(
        (livestockIgp.expenses || []).filter((e) => !e.isArchived),
        updatedSales.filter((s) => !s.isArchived),
        livestockIgp.produces?.[0],
        livestockIgp.mortalityLogs || []
      )
    };
    setLivestockIgp(updatedState);
    appDataRef.current.livestockIgp = updatedState;
    updateStorage('bafa_afa_igp', updatedState);

    if (isOnline) {
      logAction('Updated IGP Revenue', `Updated ${updatedSale.produce || 'IGP'} revenue record (PHP ${updatedSale.revenue.toLocaleString()})`);
      showToastMessage('IGP revenue record updated successfully.');
      pushAllDataToCloud({ livestockIgp: updatedState }, { silent: true, source: 'IGP Revenue Update' });
    } else {
      addToSyncQueue('update', 'livestock_sale', updatedSale);
    }
  };

  const handleToggleArchiveHogSale = (saleId: string, archive: boolean, reason?: string) => {
    if (!currentUser || (!isTreasurerAuthorized(currentUser.role) && currentUser.role !== 'President')) {
      showToastMessage('Only the Treasurer or President may archive or restore IGP sales.', 'error');
      return;
    }
    const target = (livestockIgp.sales || []).find((s) => s.id === saleId);
    if (!target) return;
    const closedYears = livestockIgp.closedYears || [];
    const entryYear = Number(String(target.date || '').slice(0, 4));
    if (closedYears.includes(entryYear)) {
      showToastMessage(`Cannot modify IGP records for closed year ${entryYear}.`, 'error');
      return;
    }
    const today = new Date().toISOString().split('T')[0];
    const actorLabel = getArchiveActorLabel();
    const cleanReason = reason?.trim() || undefined;
    const updatedSales = (livestockIgp.sales || []).map((s) =>
      s.id === saleId
        ? archive
          ? { ...s, isArchived: true, archivedDate: today, archivedBy: actorLabel, archiveReason: cleanReason }
          : { ...s, isArchived: false, archivedDate: undefined, archivedBy: undefined, archiveReason: undefined }
        : s
    );
    const updatedState: LivestockIgpState = {
      ...livestockIgp,
      sales: updatedSales,
      livestockInventory: deriveIgpLivestockInventory(
        (livestockIgp.expenses || []).filter((e) => !e.isArchived),
        updatedSales.filter((s) => !s.isArchived),
        livestockIgp.produces?.[0],
        livestockIgp.mortalityLogs || []
      )
    };
    setLivestockIgp(updatedState);
    appDataRef.current.livestockIgp = updatedState;
    updateStorage('bafa_afa_igp', updatedState);
    logAction(
      archive ? 'Archived IGP Revenue' : 'Restored IGP Revenue',
      `${archive ? 'Archived' : 'Restored'} ${target.produce || 'IGP'} revenue (PHP ${target.revenue.toLocaleString()})${cleanReason ? ` — Reason: ${cleanReason}` : ''}`
    );
    if (isOnline) {
      showToastMessage(`${archive ? 'Archived' : 'Restored'} IGP revenue record.`, 'info');
      pushAllDataToCloud({ livestockIgp: updatedState }, { silent: true, source: archive ? 'IGP Sale Archived' : 'IGP Sale Restored' });
    } else {
      addToSyncQueue('update', 'livestock_sale', updatedSales.find((s) => s.id === saleId));
    }
  };

  const handleDeleteHogSale = async (saleId: string, reason?: string) => {
    if (!currentUser || currentUser.role !== 'President') {
      showToastMessage('Only the President may permanently delete archived IGP revenue records.', 'error');
      return;
    }
    const target = (livestockIgp.sales || []).find((s) => s.id === saleId);
    if (!target) return;
    if (!target.isArchived) {
      showToastMessage('Archive this IGP revenue record first before permanent deletion.', 'error');
      return;
    }
    const closedYears = livestockIgp.closedYears || [];
    const entryYear = Number(String(target.date || '').slice(0, 4));
    if (closedYears.includes(entryYear)) {
      showToastMessage(`Closed-year (${entryYear}) IGP records are archive-only and cannot be permanently deleted.`, 'error');
      return;
    }
    const cleanReason = reason?.trim() || 'Confirmed permanent deletion';
    if (isOnline) {
      const ok = await deleteFromDatabase('igp_sale', saleId, { confirmPermanent: true, reason: cleanReason });
      if (!ok) return;
    }
    const updatedSales = (livestockIgp.sales || []).filter((s) => s.id !== saleId);
    const updatedState: LivestockIgpState = {
      ...livestockIgp,
      sales: updatedSales,
      livestockInventory: deriveIgpLivestockInventory(
        (livestockIgp.expenses || []).filter((e) => !e.isArchived),
        updatedSales.filter((s) => !s.isArchived),
        livestockIgp.produces?.[0],
        livestockIgp.mortalityLogs || []
      )
    };
    setLivestockIgp(updatedState);
    appDataRef.current.livestockIgp = updatedState;
    updateStorage('bafa_afa_igp', updatedState);

    logAction('Permanently Deleted IGP Revenue', `Permanently deleted archived ${target.produce || 'IGP'} revenue (PHP ${target.revenue.toLocaleString()}) — Reason: ${cleanReason}`);
    if (isOnline) {
      showToastMessage('Archived IGP revenue record permanently deleted.', 'warning');
      pushAllDataToCloud({ livestockIgp: updatedState }, { silent: true, source: 'Permanent IGP Sale Deletion' });
    } else {
      addToSyncQueue('delete', 'livestock_sale', { id: saleId, reason: cleanReason });
    }
  };

  const handleAddProduct = (newProduct: Omit<Product, 'id'>) => {
    const product: Product = {
      ...newProduct,
      id: `prod-${Date.now()}`
    };
    const updated = [product, ...products];
    setProducts(updated);
    updateStorage('bafa_products', updated);

    if (isOnline) {
      logAction('Added Product', `Registered new product: "${product.name}" (PHP ${product.price}/${product.unit})`);
      showToastMessage(`Added new product "${product.name}"!`, 'success');
      pushAllDataToCloud({ products: updated }, { silent: true });
    } else {
      addToSyncQueue('create', 'product', product);
    }
  };

  const handleUpdateProduct = (updatedProd: Product) => {
    const updated = products.map(p => p.id === updatedProd.id ? updatedProd : p);
    setProducts(updated);
    updateStorage('bafa_products', updated);

    if (isOnline) {
      logAction('Updated Product', `Updated product details for "${updatedProd.name}"`);
      showToastMessage(`Updated product "${updatedProd.name}"!`, 'success');
      pushAllDataToCloud({ products: updated }, { silent: true });
    } else {
      addToSyncQueue('update', 'product', updatedProd);
    }
  };

  const handleToggleArchiveProduct = (id: string, archive: boolean, reason?: string) => {
    const target = products.find(p => p.id === id);
    if (!target) return;
    const today = new Date().toISOString().split('T')[0];
    const actorLabel = getArchiveActorLabel();
    const cleanReason = reason?.trim() || undefined;
    const updated = products.map(p =>
      p.id === id
        ? archive
          ? { ...p, isPublished: false, isArchived: true, archivedDate: today, archivedBy: actorLabel, archiveReason: cleanReason }
          : { ...p, isArchived: false, archivedDate: undefined, archivedBy: undefined, archiveReason: undefined }
        : p
    );
    setProducts(updated);
    appDataRef.current.products = updated;
    updateStorage('bafa_products', updated);
    logAction(
      archive ? 'Archived Product' : 'Restored Product',
      `${archive ? 'Archived' : 'Restored'} product "${target.name}"${cleanReason ? ` (Reason: ${cleanReason})` : ''}`
    );
    if (isOnline) {
      showToastMessage(`${archive ? 'Archived' : 'Restored'} product "${target.name}".`, 'info');
      pushAllDataToCloud({ products: updated }, { silent: true, source: archive ? 'Product Archived' : 'Product Restored' });
    } else {
      addToSyncQueue('update', 'product', updated.find(p => p.id === id));
    }
  };

  const handleDeleteProduct = async (id: string, reason?: string) => {
    if (!currentUser || currentUser.role !== 'President') {
      showToastMessage('Only the President may permanently delete archived products.', 'error');
      return;
    }
    const target = products.find(p => p.id === id);
    if (!target) return;
    if (!target.isArchived) {
      showToastMessage('Archive this product first before permanent deletion.', 'error');
      return;
    }
    const cleanReason = reason?.trim() || 'Confirmed permanent deletion';
    if (isOnline) {
      const ok = await deleteFromDatabase('product', id, { confirmPermanent: true, reason: cleanReason });
      if (!ok) return;
    }
    const updated = products.filter(p => p.id !== id);
    const updatedInventory = inventory.map(item =>
      item.catalogProductId === id ? { ...item, catalogProductId: undefined } : item
    );
    setProducts(updated);
    appDataRef.current.products = updated;
    updateStorage('bafa_products', updated);
    if (updatedInventory.some((item, index) => item.catalogProductId !== inventory[index]?.catalogProductId)) {
      setInventory(updatedInventory);
      updateStorage('bafa_inventory', updatedInventory);
    }
    storeDeletedId('products', id);

    logAction('Permanently Deleted Product', `Permanently deleted archived product "${target.name}" (Reason: ${cleanReason})`);
    if (isOnline) {
      showToastMessage(`Permanently deleted product "${target.name}".`, 'warning');
      pushAllDataToCloud({
        products: updated,
        ...(updatedInventory.some((item, index) => item.catalogProductId !== inventory[index]?.catalogProductId)
          ? { inventory: updatedInventory }
          : {})
      }, { silent: true, source: 'Permanent Product Deletion' });
    } else {
      addToSyncQueue('delete', 'product', { id, reason: cleanReason });
      updatedInventory.filter((item, index) => item.catalogProductId !== inventory[index]?.catalogProductId)
        .forEach(item => addToSyncQueue('update', 'inventory', item));
    }
  };

  const buildActivityAnnouncement = (act: AssociationActivity, existingDatePosted?: string): Announcement => {
    const schedDate = act.scheduledDate || act.dateScheduled || 'TBA';
    const schedTime = act.scheduledTime || act.timeScheduled || 'TBA';
    const isDisrupted = act.status === 'Cancelled' || act.status === 'Postponed';
    const statusPrefix = isDisrupted
      ? `[${act.status.toUpperCase()}] `
      : act.status === 'Completed'
        ? '[Completed Activity] '
        : '[Upcoming Activity] ';
    const detailsLines = [
      `📅 Date & Time: ${schedDate} • ${schedTime}`,
      `📍 Location: ${act.location || 'Barangay Alegria'}`,
      ...(act.targetAudience ? [`👥 Target Audience: ${act.targetAudience}`] : []),
      ...(isDisrupted && act.statusReason ? [`⚠️ ${act.status} Reason: ${act.statusReason}`] : []),
      '',
      act.description || ''
    ];
    return {
      id: `ann-act-${act.id}`,
      title: `${statusPrefix}${act.title}`,
      category: (act.category || 'General') as Announcement['category'],
      content: detailsLines.join('\n').trim(),
      datePosted: existingDatePosted || new Date().toISOString().split('T')[0],
      priority: isDisrupted ? 'High' : 'Medium',
      postedBy: act.organizer || (currentUser ? `${currentRole.replace('_', ' ')} (${currentUser.name})` : 'PIO')
    };
  };

  const handleAddActivity = (newAct: Omit<AssociationActivity, 'id'>) => {
    const activity: AssociationActivity = {
      ...newAct,
      id: `act-${Date.now()}`
    };
    const updated = [activity, ...activities];
    setActivities(updated);
    updateStorage('bafa_activities', updated);

    const linkedAnnouncement = buildActivityAnnouncement(activity);
    const updatedAnnouncements = [linkedAnnouncement, ...announcements.filter(a => a.id !== linkedAnnouncement.id)];
    setAnnouncements(updatedAnnouncements);
    updateStorage('bafa_announcements', updatedAnnouncements);

    if (isOnline) {
      logAction('Scheduled Activity', `Created association activity & announcement: "${activity.title}" scheduled for ${activity.scheduledDate || activity.dateScheduled}`);
      showToastMessage(`Published new activity and announcement "${activity.title}"!`, 'success');
      pushAllDataToCloud({ activities: [activity], announcements: [linkedAnnouncement] }, { silent: false, source: 'Activity Scheduled' });
    } else {
      addToSyncQueue('create', 'activity', activity);
      addToSyncQueue('create', 'announcement', linkedAnnouncement);
    }
  };

  const handleUpdateActivity = (updatedAct: AssociationActivity) => {
    const updated = activities.map(a => a.id === updatedAct.id ? updatedAct : a);
    setActivities(updated);
    appDataRef.current.activities = updated;
    updateStorage('bafa_activities', updated);

    const linkedAnnId = `ann-act-${updatedAct.id}`;
    const existingAnn = announcements.find(a => a.id === linkedAnnId);
    const syncedAnnouncement = buildActivityAnnouncement(updatedAct, existingAnn?.datePosted);
    const updatedAnnouncements = existingAnn
      ? announcements.map(a => a.id === linkedAnnId ? syncedAnnouncement : a)
      : [syncedAnnouncement, ...announcements];
    setAnnouncements(updatedAnnouncements);
    appDataRef.current.announcements = updatedAnnouncements;
    updateStorage('bafa_announcements', updatedAnnouncements);

    if (isOnline) {
      logAction('Updated Activity', `Updated activity & announcement for "${updatedAct.title}"`);
      showToastMessage(`Updated activity and announcement "${updatedAct.title}"!`, 'success');
      pushAllDataToCloud({ activities: [updatedAct], announcements: [syncedAnnouncement] }, { silent: false, source: 'Activity Updated' });
    } else {
      addToSyncQueue('update', 'activity', updatedAct);
      addToSyncQueue(existingAnn ? 'update' : 'create', 'announcement', syncedAnnouncement);
    }
  };

  const handleToggleArchiveActivity = (id: string, archive: boolean, reason?: string) => {
    if (!currentUser || !['PIO', 'President'].includes(currentUser.role)) {
      showToastMessage('Only the PIO or President may archive or restore activities.', 'error');
      return;
    }
    const target = activities.find(a => a.id === id);
    if (!target) return;
    const today = new Date().toISOString().split('T')[0];
    const actorLabel = getArchiveActorLabel();
    const cleanReason = reason?.trim() || undefined;
    const updated = activities.map(a =>
      a.id === id
        ? archive
          ? { ...a, isArchived: true, archivedDate: today, archivedBy: actorLabel, archiveReason: cleanReason }
          : { ...a, isArchived: false, archivedDate: undefined, archivedBy: undefined, archiveReason: undefined }
        : a
    );
    setActivities(updated);
    appDataRef.current.activities = updated;
    updateStorage('bafa_activities', updated);

    const linkedAnnId = `ann-act-${id}`;
    const hasLinkedAnn = announcements.some(a => a.id === linkedAnnId);
    const updatedAnnouncements = hasLinkedAnn
      ? announcements.map(a =>
        a.id === linkedAnnId
          ? archive
            ? { ...a, isArchived: true, archivedDate: today, archivedBy: actorLabel, archiveReason: cleanReason || 'Linked activity archived' }
            : { ...a, isArchived: false, archivedDate: undefined, archivedBy: undefined, archiveReason: undefined }
          : a
      )
      : announcements;
    if (hasLinkedAnn) {
      setAnnouncements(updatedAnnouncements);
      appDataRef.current.announcements = updatedAnnouncements;
      updateStorage('bafa_announcements', updatedAnnouncements);
    }

    logAction(
      archive ? 'Archived Activity' : 'Restored Activity',
      `${archive ? 'Archived' : 'Restored'} activity "${target.title}"${cleanReason ? ` (Reason: ${cleanReason})` : ''}`
    );
    if (isOnline) {
      showToastMessage(`${archive ? 'Archived' : 'Restored'} activity "${target.title}".`, 'info');
      pushAllDataToCloud({
        activities: updated,
        ...(hasLinkedAnn ? { announcements: updatedAnnouncements } : {})
      }, { silent: true, source: archive ? 'Activity Archived' : 'Activity Restored' });
    } else {
      addToSyncQueue('update', 'activity', updated.find(a => a.id === id));
    }
  };

  const handleDeleteActivity = async (id: string, reason?: string) => {
    if (!currentUser || currentUser.role !== 'President') {
      showToastMessage('Only the President may permanently delete archived activities.', 'error');
      return;
    }
    const target = activities.find(a => a.id === id);
    if (!target) return;
    if (!target.isArchived) {
      showToastMessage('Archive this activity first before permanent deletion.', 'error');
      return;
    }
    const cleanReason = reason?.trim() || 'Confirmed permanent deletion';
    if (isOnline) {
      const ok = await deleteFromDatabase('activity', id, { confirmPermanent: true, reason: cleanReason });
      if (!ok) return;
    }
    const updated = activities.filter(a => a.id !== id);
    setActivities(updated);
    appDataRef.current.activities = updated;
    updateStorage('bafa_activities', updated);
    storeDeletedId('activities', id);

    const linkedAnnId = `ann-act-${id}`;
    const linkedAnn = announcements.find(a => a.id === linkedAnnId);
    const updatedAnnouncements = linkedAnn
      ? announcements.filter(a => a.id !== linkedAnnId)
      : announcements;
    if (linkedAnn) {
      setAnnouncements(updatedAnnouncements);
      appDataRef.current.announcements = updatedAnnouncements;
      updateStorage('bafa_announcements', updatedAnnouncements);
      storeDeletedId('announcements', linkedAnnId);
      if (linkedAnn.isArchived) {
        await deleteFromDatabase('announcement', linkedAnnId, { confirmPermanent: true, reason: cleanReason });
      }
    }

    logAction('Permanently Deleted Activity', `Permanently deleted archived activity "${target.title}" (Reason: ${cleanReason})`);
    if (isOnline) {
      showToastMessage(`Permanently deleted activity "${target.title}".`, 'warning');
      pushAllDataToCloud({
        activities: updated,
        ...(linkedAnn ? { announcements: updatedAnnouncements } : {})
      }, { silent: true, source: 'Permanent Activity Deletion' });
    } else {
      addToSyncQueue('delete', 'activity', { id, reason: cleanReason });
      if (linkedAnn) addToSyncQueue('delete', 'announcement', { id: linkedAnnId, reason: cleanReason });
    }
  };

  const handleAddAchievement = (achievementData: Omit<AssociationAchievement, 'id'>) => {
    if (!currentUser || !['PIO', 'President'].includes(currentUser.role)) {
      showToastMessage('Only the PIO or President may manage association achievements.', 'error');
      return;
    }

    const achievement: AssociationAchievement = {
      ...achievementData,
      id: `achievement-${Date.now()}`
    };
    const updated = [achievement, ...achievements];
    setAchievements(updated);
    updateStorage('bafa_achievements', updated);

    if (isOnline) {
      logAction('Added Association Achievement', `Published "${achievement.title}" (${achievement.year})`);
      showToastMessage('Association achievement added to the guest portal.', 'success');
      pushAllDataToCloud({ achievements: updated }, { silent: true, source: 'Achievement Added' });
    } else {
      addToSyncQueue('create', 'achievement', achievement);
    }
  };

  const handleToggleArchiveAchievement = (id: string, archive: boolean, reason?: string) => {
    if (!currentUser || !['PIO', 'President'].includes(currentUser.role)) {
      showToastMessage('Only the PIO or President may archive or restore association achievements.', 'error');
      return;
    }
    const target = achievements.find(a => a.id === id);
    if (!target) return;
    const today = new Date().toISOString().split('T')[0];
    const actorLabel = getArchiveActorLabel();
    const cleanReason = reason?.trim() || undefined;
    const updated = achievements.map(a =>
      a.id === id
        ? archive
          ? { ...a, isArchived: true, archivedDate: today, archivedBy: actorLabel, archiveReason: cleanReason }
          : { ...a, isArchived: false, archivedDate: undefined, archivedBy: undefined, archiveReason: undefined }
        : a
    );
    setAchievements(updated);
    appDataRef.current.achievements = updated;
    updateStorage('bafa_achievements', updated);
    logAction(
      archive ? 'Archived Association Achievement' : 'Restored Association Achievement',
      `${archive ? 'Archived' : 'Restored'} achievement "${target.title}"${cleanReason ? ` (Reason: ${cleanReason})` : ''}`
    );
    if (isOnline) {
      showToastMessage(`${archive ? 'Archived' : 'Restored'} achievement "${target.title}".`, 'info');
      pushAllDataToCloud({ achievements: updated }, { silent: true, source: archive ? 'Achievement Archived' : 'Achievement Restored' });
    } else {
      addToSyncQueue('update', 'achievement', updated.find(a => a.id === id));
    }
  };

  const handleDeleteAchievement = async (id: string, reason?: string) => {
    if (!currentUser || currentUser.role !== 'President') {
      showToastMessage('Only the President may permanently delete archived achievements.', 'error');
      return;
    }
    const target = achievements.find(achievement => achievement.id === id);
    if (!target) return;
    if (!target.isArchived) {
      showToastMessage('Archive this achievement first before permanent deletion.', 'error');
      return;
    }
    const cleanReason = reason?.trim() || 'Confirmed permanent deletion';
    if (isOnline) {
      const ok = await deleteFromDatabase('achievement', id, { confirmPermanent: true, reason: cleanReason });
      if (!ok) return;
    }
    const updated = achievements.filter(achievement => achievement.id !== id);
    setAchievements(updated);
    appDataRef.current.achievements = updated;
    updateStorage('bafa_achievements', updated);
    storeDeletedId('achievements', id);

    logAction('Permanently Deleted Association Achievement', `Permanently deleted archived achievement "${target.title}" (Reason: ${cleanReason})`);
    if (isOnline) {
      showToastMessage(`Permanently deleted achievement "${target.title}".`, 'warning');
      pushAllDataToCloud(
        { achievements: updated, deletedIds: getStoredDeletedIds() },
        { silent: true, source: 'Permanent Achievement Deletion' }
      );
    } else {
      addToSyncQueue('delete', 'achievement', { id, reason: cleanReason });
    }
  };

  // AUDITOR INVENTORY HANDLERS (inventory custody assigned to the Auditor — no Property Custodian exists)
  const handleAddInventoryItem = (itemData: Omit<InventoryItem, 'id' | 'dateRecorded' | 'lastUpdated'>) => {
    const today = new Date().toISOString().split('T')[0];
    const newItem: InventoryItem = { ...itemData, id: `inv-${Date.now()}`, dateRecorded: today, lastUpdated: today };
    const updated = [newItem, ...inventory];
    setInventory(updated);
    updateStorage('bafa_inventory', updated);

    if (isOnline) {
      logAction('Recorded Inventory Item', `Auditor recorded inventory: "${newItem.name}" (${newItem.quantity} ${newItem.unit}, ${newItem.condition})`);
      showToastMessage(`Inventory item "${newItem.name}" recorded!`, 'success');
      pushAllDataToCloud({ inventory: updated }, { silent: true, source: 'Inventory Recorded' });
    } else {
      addToSyncQueue('create', 'inventory', newItem);
    }
  };

  const handleUpdateInventoryItem = (updatedItem: InventoryItem) => {
    const linkedProduct = updatedItem.catalogProductId
      ? products.find(product => product.id === updatedItem.catalogProductId)
      : undefined;
    const shouldUnlinkRentalProduct = Boolean(linkedProduct && updatedItem.category !== 'Rental Assets');
    const inventoryItem = shouldUnlinkRentalProduct
      ? { ...updatedItem, catalogProductId: undefined }
      : updatedItem;
    const updated = inventory.map(i => i.id === inventoryItem.id ? inventoryItem : i);
    const updatedProducts = linkedProduct
      ? products.map(product => product.id === linkedProduct.id
        ? shouldUnlinkRentalProduct
          ? {
            ...product,
            isPublished: false,
            quantityAvailable: '0 available',
            stockStatus: 'Out of Stock' as const
          }
          : {
            ...product,
            name: updatedItem.name,
            specs: updatedItem.notes || undefined,
            quantityAvailable: `${getAvailableInventoryQuantity(updatedItem)} ${updatedItem.unit} available`,
            stockStatus: getRentalStockStatus(updatedItem),
            dateUpdated: new Date().toISOString().split('T')[0]
          }
        : product)
      : products;
    setInventory(updated);
    updateStorage('bafa_inventory', updated);
    if (linkedProduct) {
      setProducts(updatedProducts);
      updateStorage('bafa_products', updatedProducts);
    }

    if (isOnline) {
      logAction('Updated Inventory Item', `Auditor updated inventory record for "${updatedItem.name}" (${updatedItem.condition})`);
      showToastMessage(`Inventory item "${updatedItem.name}" updated!`, 'success');
      pushAllDataToCloud({
        inventory: updated,
        ...(linkedProduct ? { products: updatedProducts } : {})
      }, { silent: true, source: 'Inventory Updated' });
    } else {
      addToSyncQueue('update', 'inventory', inventoryItem);
      if (linkedProduct) {
        const updatedProduct = updatedProducts.find(product => product.id === linkedProduct.id);
        if (updatedProduct) addToSyncQueue('update', 'product', updatedProduct);
      }
    }
  };

  const handleToggleArchiveInventoryItem = (id: string, archive: boolean, reason?: string) => {
    if (!currentUser || !['Auditor', 'President'].includes(currentUser.role)) {
      showToastMessage('Only the Auditor or President may archive or restore inventory items.', 'error');
      return;
    }
    const target = inventory.find(i => i.id === id);
    if (!target) return;
    const today = new Date().toISOString().split('T')[0];
    const actorLabel = getArchiveActorLabel();
    const cleanReason = reason?.trim() || undefined;
    const updated = inventory.map(i =>
      i.id === id
        ? archive
          ? { ...i, isArchived: true, archivedDate: today, archivedBy: actorLabel, archiveReason: cleanReason }
          : { ...i, isArchived: false, archivedDate: undefined, archivedBy: undefined, archiveReason: undefined }
        : i
    );
    setInventory(updated);
    appDataRef.current.inventory = updated;
    updateStorage('bafa_inventory', updated);
    logAction(
      archive ? 'Archived Inventory Item' : 'Restored Inventory Item',
      `${archive ? 'Archived' : 'Restored'} inventory item "${target.name}"${cleanReason ? ` (Reason: ${cleanReason})` : ''}`
    );
    if (isOnline) {
      showToastMessage(`${archive ? 'Archived' : 'Restored'} inventory item "${target.name}".`, 'info');
      pushAllDataToCloud({ inventory: updated }, { silent: true, source: archive ? 'Inventory Archived' : 'Inventory Restored' });
    } else {
      addToSyncQueue('update', 'inventory', updated.find(i => i.id === id));
    }
  };

  const handleDeleteInventoryItem = async (id: string, reason?: string) => {
    if (!currentUser || currentUser.role !== 'President') {
      showToastMessage('Only the President may permanently delete archived inventory items.', 'error');
      return;
    }
    const target = inventory.find(i => i.id === id);
    if (!target) return;
    if (!target.isArchived) {
      showToastMessage('Archive this inventory item first before permanent deletion.', 'error');
      return;
    }
    const cleanReason = reason?.trim() || 'Confirmed permanent deletion';
    if (isOnline) {
      const ok = await deleteFromDatabase('inventory', id, { confirmPermanent: true, reason: cleanReason });
      if (!ok) return;
    }
    const updated = inventory.filter(i => i.id !== id);
    const linkedProduct = target.catalogProductId
      ? products.find(product => product.id === target.catalogProductId)
      : undefined;
    const updatedProducts = linkedProduct
      ? products.map(product => product.id === linkedProduct.id
        ? { ...product, isPublished: false, quantityAvailable: '0 available', stockStatus: 'Out of Stock' as const }
        : product)
      : products;
    setInventory(updated);
    appDataRef.current.inventory = updated;
    updateStorage('bafa_inventory', updated);
    if (linkedProduct) {
      setProducts(updatedProducts);
      updateStorage('bafa_products', updatedProducts);
    }
    storeDeletedId('inventory', id);

    logAction('Permanently Deleted Inventory Item', `Permanently deleted archived inventory record "${target.name}" (Reason: ${cleanReason})`);
    if (isOnline) {
      showToastMessage(`Permanently deleted inventory item "${target.name}".`, 'warning');
      pushAllDataToCloud({
        inventory: updated,
        ...(linkedProduct ? { products: updatedProducts } : {})
      }, { silent: true, source: 'Permanent Inventory Deletion' });
    } else {
      addToSyncQueue('delete', 'inventory', { id, reason: cleanReason });
      if (linkedProduct) {
        const updatedProduct = updatedProducts.find(product => product.id === linkedProduct.id);
        if (updatedProduct) addToSyncQueue('update', 'product', updatedProduct);
      }
    }
  };

  const handlePublishRentalProduct = (
    item: InventoryItem,
    listing: { price: number; unit: string; description: string }
  ) => {
    const availableQuantity = getAvailableInventoryQuantity(item);
    const today = new Date().toISOString().split('T')[0];
    const product: Product = {
      id: `rental-${Date.now()}`,
      name: item.name,
      category: 'Rental Assets',
      price: listing.price,
      unit: listing.unit,
      quantityAvailable: `${availableQuantity} ${item.unit} available`,
      description: listing.description,
      specs: item.notes || undefined,
      stockStatus: getRentalStockStatus(item),
      farmerName: 'Alegria Farmers Association',
      farmerSitio: item.location || '',
      contactPerson: 'Contact an AFA officer to arrange a rental.',
      isPublished: true,
      updatedBy: `Auditor (${getOfficerName('Auditor')})`,
      managedBy: `Auditor (${getOfficerName('Auditor')})`,
      dateUpdated: today
    };
    const linkedItem: InventoryItem = { ...item, catalogProductId: product.id, lastUpdated: today };
    const updatedInventory = inventory.map(record => record.id === item.id ? linkedItem : record);
    const updatedProducts = [product, ...products];
    setInventory(updatedInventory);
    setProducts(updatedProducts);
    updateStorage('bafa_inventory', updatedInventory);
    updateStorage('bafa_products', updatedProducts);

    if (isOnline) {
      logAction('Published Rental Asset', `Published "${product.name}" in the product catalog.`);
      showToastMessage(`"${product.name}" is now in the product catalog.`, 'success');
      pushAllDataToCloud(
        { inventory: updatedInventory, products: updatedProducts },
        { silent: true, source: 'Rental Asset Published' }
      );
    } else {
      addToSyncQueue('create', 'product', product);
      addToSyncQueue('update', 'inventory', linkedItem);
    }
  };

  // Egg harvest workflow: member submits -> Auditor verifies -> President signs off (3-stage)
  const handleSubmitEggHarvest = (harvestData: Omit<EggHarvestLog, 'id' | 'status'>) => {
    if (currentUser?.role !== 'Member') {
      showToastMessage('Only member accounts may submit egg harvests. Auditors and the President approve submissions.', 'error');
      return;
    }
    const newHarvest: EggHarvestLog = {
      ...harvestData,
      id: `egg-${Date.now()}`,
      status: 'Pending Audit'
    };
    const updatedState: LivestockIgpState = {
      ...livestockIgp,
      eggHarvests: [newHarvest, ...(livestockIgp.eggHarvests || [])]
    };
    setLivestockIgp(updatedState);
    updateStorage('bafa_afa_igp', updatedState);

    if (isOnline) {
      logAction('Submitted Egg Harvest', `${newHarvest.collectedBy} submitted ${newHarvest.eggCount} eggs harvested on ${newHarvest.date}.`);
      showToastMessage('Daily egg harvest has been submitted for Auditor verification!');
      pushAllDataToCloud({ eggHarvests: updatedState.eggHarvests }, { silent: true, scope: 'eggHarvests' });
    } else {
      addToSyncQueue('create', 'egg_harvest', newHarvest);
    }
  };

  const handleUpdateEggHarvestStatus = (harvestId: string, action: 'audit' | 'return', remarks?: string) => {
    if (currentRole !== 'Auditor') return;
    const updatedHarvests = (livestockIgp.eggHarvests || []).map((h) => {
      if (h.id !== harvestId) return h;
      if (action === 'audit') {
        return {
          ...h,
          status: 'Audited' as const,
          auditedBy: currentUser?.name || 'Auditor',
          auditedDate: new Date().toISOString().split('T')[0],
          auditRemarks: remarks
        };
      }
      return {
        ...h,
        status: 'Returned' as const,
        auditRemarks: remarks || 'Returned for correction'
      };
    });
    const updatedState: LivestockIgpState = { ...livestockIgp, eggHarvests: updatedHarvests };
    setLivestockIgp(updatedState);
    updateStorage('bafa_afa_igp', updatedState);

    const target = updatedHarvests.find((h) => h.id === harvestId);
    const detail = target ? ` (harvest of ${target.date}, ${target.eggCount} eggs by ${target.collectedBy})` : '';
    const actionLabel = action === 'audit' ? 'Verified Egg Harvest' : 'Returned Egg Harvest';

    if (isOnline) {
      logAction(actionLabel, `${currentUser?.name || 'Officer'} ${action === 'audit' ? 'verified' : 'returned'} an egg harvest record.${detail}`);
      showToastMessage(action === 'audit' ? 'Egg harvest verified!' : 'Egg harvest returned to the member.');
      pushAllDataToCloud({ eggHarvests: updatedState.eggHarvests }, { silent: true, scope: 'eggHarvests' });
    } else {
      addToSyncQueue('update', 'egg_harvest', { id: harvestId, action, remarks, ...target });
    }
  };

  // Chicken / Livestock mortality tracking: deducts immediately from live headcount
  const handleAddLivestockMortality = (entry: Omit<LivestockMortalityLog, 'id' | 'recordedBy'>) => {
    const qty = Math.max(0, Math.floor(Number(entry.quantity) || 0));
    if (qty <= 0 || !entry.produce?.trim()) return;
    const actorLabel = currentUser
      ? (currentUser.role === 'Member' ? currentUser.name : `${currentUser.role.replace('_', ' ')} (${currentUser.name})`)
      : 'Caretaker';
    const newEntry: LivestockMortalityLog = {
      ...entry,
      id: `mort-${Date.now()}`,
      produce: entry.produce.trim(),
      stage: entry.stage?.trim() || 'General',
      quantity: qty,
      recordedBy: actorLabel
    };
    const updatedMortalities = [newEntry, ...(livestockIgp.mortalityLogs || [])];
    const updatedState: LivestockIgpState = {
      ...livestockIgp,
      mortalityLogs: updatedMortalities,
      livestockInventory: deriveIgpLivestockInventory(
        livestockIgp.expenses || [],
        livestockIgp.sales || [],
        livestockIgp.produces?.[0],
        updatedMortalities
      )
    };
    setLivestockIgp(updatedState);
    appDataRef.current.livestockIgp = updatedState;
    updateStorage('bafa_afa_igp', updatedState);

    const causeText = newEntry.cause ? ` (${newEntry.cause})` : '';
    if (isOnline) {
      if (currentUser?.role !== 'Member') {
        logAction('Recorded Livestock Mortality', `Logged ${qty} head(s) died in ${newEntry.produce} [${newEntry.stage}]${causeText}; automatically deducted from live headcount.`);
      }
      showToastMessage(`Recorded ${qty} head(s) mortality in ${newEntry.produce}. Live headcount updated automatically.`, 'warning');
      if (isTreasurerAuthorized(currentUser?.role)) {
        pushAllDataToCloud({ livestockIgp: updatedState }, { silent: false, source: 'Livestock Mortality' });
      } else {
        pushAllDataToCloud({ mortalityLogs: updatedMortalities }, { silent: false, scope: 'mortalityLogs', source: 'Livestock Mortality' });
      }
    } else {
      addToSyncQueue('create', 'livestock_mortality', newEntry);
      showToastMessage(`Recorded ${qty} head(s) mortality offline. Will sync on reconnection.`, 'warning');
    }
  };

  const handleAddProduce = (produceName: string) => {
    if (!canManageIgpProjects) return;
    const cleanName = produceName.trim();
    if (!cleanName) return;
    const updatedState: LivestockIgpState = {
      ...livestockIgp,
      produces: Array.from(new Set([...(livestockIgp.produces || []), cleanName]))
    };
    setLivestockIgp(updatedState);
    appDataRef.current.livestockIgp = updatedState;
    updateStorage('bafa_afa_igp', updatedState);

    if (isOnline) {
      logAction('Added AFA IGP Project', `Added current IGP project: "${cleanName}"`);
      showToastMessage(`Successfully added IGP project: "${cleanName}"`, 'success');
      pushAllDataToCloud({ livestockIgp: updatedState }, { silent: true, source: 'Added AFA IGP Project' });
    }
  };

  const handleDeleteProduce = (produceName: string) => {
    if (!canManageIgpProjects) return;
    const updatedState: LivestockIgpState = {
      ...livestockIgp,
      produces: (livestockIgp.produces || []).filter(p => p !== produceName),
      projectHandlers: (livestockIgp.projectHandlers || []).filter(
        h => h.produce.trim().toLowerCase() !== produceName.trim().toLowerCase()
      )
    };
    setLivestockIgp(updatedState);
    appDataRef.current.livestockIgp = updatedState;
    updateStorage('bafa_afa_igp', updatedState);

    if (isOnline) {
      logAction('Removed AFA IGP Project', `Removed IGP project from active list: "${produceName}"`);
      showToastMessage(`Removed IGP project: "${produceName}"`, 'info');
      pushAllDataToCloud({ livestockIgp: { produces: updatedState.produces, projectHandlers: updatedState.projectHandlers } as unknown as LivestockIgpState }, { silent: true, source: 'Removed AFA IGP Project' });
    }
  };

  const handleAddProjectHandler = (entry: Omit<IgpProjectHandler, 'id' | 'assignedBy'>) => {
    if (!isTreasurerAuthorized(currentUser?.role)) {
      showToastMessage('Only the Treasurer or Assistant Treasurer may assign IGP project handlers.', 'error');
      return;
    }
    const cleanProduce = entry.produce.trim();
    const cleanMemberId = entry.memberId.trim();
    if (!cleanProduce || !cleanMemberId) return;
    const existing = livestockIgp.projectHandlers || [];
    const duplicate = existing.some(
      h =>
        h.produce.trim().toLowerCase() === cleanProduce.toLowerCase() &&
        h.memberId === cleanMemberId &&
        h.status !== 'Inactive'
    );
    if (duplicate) {
      showToastMessage(`${entry.memberName} is already an active handler for ${cleanProduce}.`, 'warning');
      return;
    }
    const newHandler: IgpProjectHandler = {
      ...entry,
      id: `igph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      produce: cleanProduce,
      memberId: cleanMemberId,
      memberName: entry.memberName.trim(),
      roleLabel: entry.roleLabel?.trim() || 'Handler',
      assignedDate: entry.assignedDate || new Date().toISOString().split('T')[0],
      status: entry.status === 'Inactive' ? 'Inactive' : 'Active',
      assignedBy: currentUser ? `${currentUser.role.replace(/_/g, ' ')} (${currentUser.name})` : 'Treasurer',
    };
    const updatedHandlers = [...existing, newHandler];
    const updatedState: LivestockIgpState = {
      ...livestockIgp,
      projectHandlers: updatedHandlers,
    };
    setLivestockIgp(updatedState);
    appDataRef.current.livestockIgp = updatedState;
    updateStorage('bafa_afa_igp', updatedState);

    if (isOnline) {
      logAction('Assigned IGP Handler', `Assigned ${newHandler.memberName} (${newHandler.roleLabel}) as handler for "${cleanProduce}".`);
      showToastMessage(`Assigned ${newHandler.memberName} as handler for ${cleanProduce}.`, 'success');
      pushAllDataToCloud({ livestockIgp: updatedState }, { silent: true, source: 'Assigned IGP Handler' });
    } else {
      addToSyncQueue('create', 'igp_project_handler', newHandler);
      showToastMessage(`Assigned ${newHandler.memberName} offline. Will sync on reconnection.`, 'info');
    }
  };

  const handleToggleProjectHandlerStatus = (handlerId: string) => {
    if (!isTreasurerAuthorized(currentUser?.role)) {
      showToastMessage('Only the Treasurer or Assistant Treasurer may update IGP project handlers.', 'error');
      return;
    }
    const existing = livestockIgp.projectHandlers || [];
    const target = existing.find(h => h.id === handlerId);
    if (!target) return;
    const nextStatus: 'Active' | 'Inactive' = target.status === 'Inactive' ? 'Active' : 'Inactive';
    const updatedHandlers = existing.map(h => (h.id === handlerId ? { ...h, status: nextStatus } : h));
    const updatedState: LivestockIgpState = {
      ...livestockIgp,
      projectHandlers: updatedHandlers,
    };
    setLivestockIgp(updatedState);
    appDataRef.current.livestockIgp = updatedState;
    updateStorage('bafa_afa_igp', updatedState);

    if (isOnline) {
      logAction('Updated IGP Handler Status', `Marked ${target.memberName} (${target.produce}) as ${nextStatus}.`);
      showToastMessage(`${target.memberName} marked ${nextStatus} for ${target.produce}.`, 'info');
      pushAllDataToCloud({ livestockIgp: updatedState }, { silent: true, source: 'Updated IGP Handler Status' });
    } else {
      addToSyncQueue('update', 'igp_project_handler', { ...target, status: nextStatus });
    }
  };

  const handleToggleArchiveProjectHandler = (handlerId: string, archive: boolean, reason?: string) => {
    if (!currentUser || (!isTreasurerAuthorized(currentUser.role) && currentUser.role !== 'President')) {
      showToastMessage('Only the Treasurer or President may archive or restore IGP project handlers.', 'error');
      return;
    }
    const existing = livestockIgp.projectHandlers || [];
    const target = existing.find(h => h.id === handlerId);
    if (!target) return;
    const today = new Date().toISOString().split('T')[0];
    const actorLabel = getArchiveActorLabel();
    const cleanReason = reason?.trim() || undefined;
    const updatedHandlers = existing.map(h =>
      h.id === handlerId
        ? archive
          ? { ...h, status: 'Inactive' as const, isArchived: true, archivedDate: today, archivedBy: actorLabel, archiveReason: cleanReason }
          : { ...h, status: 'Active' as const, isArchived: false, archivedDate: undefined, archivedBy: undefined, archiveReason: undefined }
        : h
    );
    const updatedState: LivestockIgpState = { ...livestockIgp, projectHandlers: updatedHandlers };
    setLivestockIgp(updatedState);
    appDataRef.current.livestockIgp = updatedState;
    updateStorage('bafa_afa_igp', updatedState);
    logAction(
      archive ? 'Archived IGP Handler' : 'Restored IGP Handler',
      `${archive ? 'Archived' : 'Restored'} ${target.memberName} (${target.produce})${cleanReason ? ` — Reason: ${cleanReason}` : ''}`
    );
    if (isOnline) {
      showToastMessage(`${archive ? 'Archived' : 'Restored'} ${target.memberName} (${target.produce}).`, 'info');
      pushAllDataToCloud({ livestockIgp: updatedState }, { silent: true, source: archive ? 'Archived IGP Handler' : 'Restored IGP Handler' });
    } else {
      addToSyncQueue('update', 'igp_project_handler', updatedHandlers.find(h => h.id === handlerId));
    }
  };

  const handleDeleteProjectHandler = async (handlerId: string, reason?: string) => {
    if (!currentUser || currentUser.role !== 'President') {
      showToastMessage('Only the President may permanently delete archived IGP project handlers.', 'error');
      return;
    }
    const existing = livestockIgp.projectHandlers || [];
    const target = existing.find(h => h.id === handlerId);
    if (!target) return;
    if (!target.isArchived) {
      showToastMessage('Archive this IGP handler first before permanent deletion.', 'error');
      return;
    }
    const cleanReason = reason?.trim() || 'Confirmed permanent deletion';
    if (isOnline) {
      const ok = await deleteFromDatabase('igp_project_handler', handlerId, { confirmPermanent: true, reason: cleanReason });
      if (!ok) return;
    }
    const updatedHandlers = existing.filter(h => h.id !== handlerId);
    const updatedState: LivestockIgpState = {
      ...livestockIgp,
      projectHandlers: updatedHandlers,
    };
    setLivestockIgp(updatedState);
    appDataRef.current.livestockIgp = updatedState;
    updateStorage('bafa_afa_igp', updatedState);

    logAction('Permanently Deleted IGP Handler', `Permanently deleted archived handler ${target.memberName} from "${target.produce}" (Reason: ${cleanReason}).`);
    if (isOnline) {
      showToastMessage(`Permanently removed ${target.memberName} from ${target.produce}.`, 'warning');
      pushAllDataToCloud({ livestockIgp: updatedState }, { silent: true, source: 'Permanent IGP Handler Deletion' });
    } else {
      addToSyncQueue('delete', 'igp_project_handler', { id: handlerId, reason: cleanReason });
    }
  };

  const handleCloseDecemberBook = (year: number) => {
    const closedList = livestockIgp.closedYears || [2025];
    if (closedList.includes(year)) return;
    const updatedState: LivestockIgpState = {
      ...livestockIgp,
      closedYears: [...closedList, year]
    };
    setLivestockIgp(updatedState);
    updateStorage('bafa_afa_igp', updatedState);

    if (isOnline) {
      logAction('Closed Financial Book', `Officially closed and sealed the Livestock IGP financial book for December ${year}.`);
      showToastMessage(`Successfully closed and locked the financial books for ${year}!`, 'success');
      pushAllDataToCloud({ livestockIgp: updatedState }, { silent: true });
    } else {
      addToSyncQueue('update', 'livestock_expense', { id: `close-book-${year}`, year });
    }
  };

  // PIO ACTION HANDLERS
  const handleAddAnnouncement = (annData: Omit<Announcement, 'id' | 'datePosted'>) => {
    const newAnn: Announcement = {
      ...annData,
      id: `ann-${Date.now()}`,
      datePosted: new Date().toISOString().split('T')[0]
    };
    const updated = [newAnn, ...announcements];
    setAnnouncements(updated);
    updateStorage('bafa_announcements', updated);

    if (isOnline) {
      logAction('Posted Announcement', `Published notice: "${newAnn.title}" under ${newAnn.category}`);
      showToastMessage(`Notice published to public board.`);
      pushAllDataToCloud({ announcements: updated }, { silent: true });
    } else {
      addToSyncQueue('create', 'announcement', newAnn);
    }
  };

  const handleToggleArchiveAnnouncement = (id: string, archive: boolean, reason?: string) => {
    if (!currentUser || !['PIO', 'President'].includes(currentUser.role)) {
      showToastMessage('Only the PIO or President may archive or restore announcements.', 'error');
      return;
    }
    const targetAnn = announcements.find(a => a.id === id);
    if (!targetAnn) return;

    const today = new Date().toISOString().split('T')[0];
    const actorLabel = `${currentUser.role.replace('_', ' ')} (${currentUser.name})`;
    const cleanReason = reason?.trim() || undefined;
    const updatedAnn: Announcement = archive
      ? { ...targetAnn, isArchived: true, archivedDate: today, archivedBy: actorLabel, archiveReason: cleanReason }
      : { ...targetAnn, isArchived: false, archivedDate: undefined, archivedBy: undefined, archiveReason: undefined };

    const updated = announcements.map(a => (a.id === id ? updatedAnn : a));
    setAnnouncements(updated);
    appDataRef.current.announcements = updated;
    updateStorage('bafa_announcements', updated);

    if (isOnline) {
      logAction(
        archive ? 'Archived Announcement' : 'Restored Announcement',
        `${archive ? 'Archived' : 'Restored to active board'}: "${targetAnn.title}"${cleanReason ? ` (Reason: ${cleanReason})` : ''}`
      );
      showToastMessage(
        archive
          ? `Archived "${targetAnn.title}". It is hidden from public and member boards.`
          : `Restored "${targetAnn.title}" to the active announcements board.`,
        'info'
      );
      pushAllDataToCloud({ announcements: updated }, { silent: true, source: archive ? 'Announcement Archived' : 'Announcement Restored' });
    } else {
      addToSyncQueue('update', 'announcement', updatedAnn);
      showToastMessage(
        archive
          ? `Archived "${targetAnn.title}" offline. Will sync on reconnection.`
          : `Restored "${targetAnn.title}" offline. Will sync on reconnection.`,
        'info'
      );
    }
  };

  const handleDeleteAnnouncement = async (id: string, reason?: string) => {
    if (!currentUser || currentUser.role !== 'President') {
      showToastMessage('Only the President may permanently delete archived announcements.', 'error');
      return;
    }
    const targetAnn = announcements.find(a => a.id === id);
    if (!targetAnn) return;
    if (!targetAnn.isArchived) {
      showToastMessage('Archive this announcement first before permanent deletion.', 'error');
      return;
    }
    const titleStr = targetAnn.title;
    const cleanReason = reason?.trim() || 'Confirmed permanent deletion';
    if (isOnline) {
      const ok = await deleteFromDatabase('announcement', id, { confirmPermanent: true, reason: cleanReason });
      if (!ok) return;
    }

    const updated = announcements.filter(a => a.id !== id);
    setAnnouncements(updated);
    appDataRef.current.announcements = updated;
    updateStorage('bafa_announcements', updated);
    storeDeletedId('announcements', id);

    logAction('Permanently Deleted Announcement', `Permanently deleted archived announcement "${titleStr}" (Reason: ${cleanReason})`);
    if (isOnline) {
      showToastMessage(`Announcement "${titleStr}" permanently removed.`, 'warning');
      pushAllDataToCloud({ announcements: updated }, { silent: true, source: 'Permanent Announcement Deletion' });
    } else {
      addToSyncQueue('delete', 'announcement', { id, title: titleStr, reason: cleanReason });
    }
  };

  // EXECUTIVE ACTION HANDLERS (PRESIDENT / DELEGATED VP)
  const handleApproveResolution = (id: string) => {
    if (currentRole !== 'President' && !hasDelegatedRecordApproval) {
      showToastMessage('An active record-approval delegation from the President is required to sign resolutions.', 'error');
      return;
    }
    const updated = resolutions.map(r => r.id === id ? { ...r, status: 'Approved' as const } : r);
    setResolutions(updated);
    updateStorage('bafa_resolutions', updated);

    const targetRes = resolutions.find(r => r.id === id);
    const resNo = targetRes ? targetRes.resolutionNumber : 'Resolution';

    if (isOnline) {
      logAction('Signed & Approved Resolution', `Officially approved Resolution ${resNo}: "${targetRes?.title}"`);
      showToastMessage(`Resolution ${resNo} has been signed and enacted!`, 'success');
      pushAllDataToCloud({ resolutions: updated }, { silent: true });
    } else {
      addToSyncQueue('update', 'resolution', { id, status: 'Approved', resNo });
    }
  };

  // PRESIDENT APPROVAL WORKFLOW FOR SECRETARY MINUTES OF MEETING
  const handleApproveMeetingMinutes = (id: string, remarks?: string) => {
    if (currentRole !== 'President' && !hasDelegatedRecordApproval) {
      showToastMessage('An active record-approval delegation from the President is required to approve meeting minutes.', 'error');
      return;
    }
    const targetMeeting = meetings.find(m => m.id === id);
    const approvingOfficer = currentRole === 'Vice_President' ? 'Vice President' : 'President';
    const updated = meetings.map(m => m.id === id
      ? {
        ...m,
        minutesApprovalStatus: 'Approved' as const,
        approvedBy: `${approvingOfficer} (${currentUser?.name || getOfficerName(currentRole)})`,
        approvedDate: new Date().toISOString().split('T')[0],
        approvalRemarks: remarks
      }
      : m);
    setMeetings(updated);
    updateStorage('bafa_meetings', updated);

    if (isOnline) {
      logAction(`${approvingOfficer} Approved Minutes of Meeting`, `${approvingOfficer} approved the minutes for: "${targetMeeting?.title || 'Meeting'}"${remarks ? `. Remarks: "${remarks}"` : ''}`);
      showToastMessage(`Minutes for "${targetMeeting?.title || 'Meeting'}" approved by the ${approvingOfficer}.`, 'success');
      pushAllDataToCloud({ meetings: updated }, { silent: true });
    } else {
      addToSyncQueue('update', 'meeting', { id, minutesApprovalStatus: 'Approved', remarks });
    }
  };

  const handleReturnMeetingMinutes = (id: string, remarks: string) => {
    if (currentRole !== 'President' && !hasDelegatedRecordApproval) {
      showToastMessage('An active record-approval delegation from the President is required to return meeting minutes.', 'error');
      return;
    }
    const targetMeeting = meetings.find(m => m.id === id);
    const approvingOfficer = currentRole === 'Vice_President' ? 'Vice President' : 'President';
    const updated = meetings.map(m => m.id === id
      ? {
        ...m,
        minutesApprovalStatus: 'Returned' as const,
        approvedBy: `${approvingOfficer} (${currentUser?.name || getOfficerName(currentRole)})`,
        approvedDate: new Date().toISOString().split('T')[0],
        approvalRemarks: remarks
      }
      : m);
    setMeetings(updated);
    updateStorage('bafa_meetings', updated);

    if (isOnline) {
      logAction(`${approvingOfficer} Returned Minutes of Meeting`, `${approvingOfficer} returned the minutes for revision: "${targetMeeting?.title || 'Meeting'}". Remarks: "${remarks}"`);
      showToastMessage(`Minutes returned to the Secretary for revision.`, 'warning');
      pushAllDataToCloud({ meetings: updated }, { silent: true });
    } else {
      addToSyncQueue('update', 'meeting', { id, minutesApprovalStatus: 'Returned', remarks });
    }
  };

  // PRESIDENT APPROVAL WORKFLOW FOR AUDITED FINANCIAL REPORTS / RECORDS (Auditor → President)
  const handlePresidentApproveTransaction = (id: string, remarks?: string) => {
    if (currentRole !== 'President' && !hasDelegatedRecordApproval) {
      showToastMessage('An active record-approval delegation from the President is required to approve financial records.', 'error');
      return;
    }
    const targetTx = transactions.find(t => t.id === id);
    const approvingOfficer = currentRole === 'Vice_President' ? 'Vice President' : 'President';
    const updated = transactions.map(t => t.id === id
      ? {
        ...t,
        presidentApprovalStatus: 'Approved' as const,
        presidentApprovedBy: `${approvingOfficer} (${currentUser?.name || getOfficerName(currentRole)})`,
        presidentApprovedDate: new Date().toISOString().split('T')[0],
        presidentApprovalRemarks: remarks
      }
      : t);
    setTransactions(updated);
    updateStorage('bafa_transactions', updated);

    const txDescStr = targetTx ? `PHP ${targetTx.amount.toLocaleString()} (${targetTx.category})` : 'Transaction';

    if (isOnline) {
      logAction(`${approvingOfficer} Approved Financial Record`, `${approvingOfficer} approved the audited financial record: ${txDescStr}${remarks ? `. Remarks: "${remarks}"` : ''}`);
      showToastMessage(`Financial record approved by the ${approvingOfficer}.`, 'success');
      pushAllDataToCloud(
        { financialTransactions: updated.filter(t => t.id === id), presidentApprovalOnly: true },
        { silent: true, scope: 'presidentApproval' }
      );
    } else {
      addToSyncQueue('update', 'transaction', { id, presidentApprovalStatus: 'Approved', remarks });
    }
  };

  const handlePresidentApproveTransactionsBatch = (ids: string[], remarks?: string, groupLabel?: string) => {
    if (currentRole !== 'President' && !hasDelegatedRecordApproval) {
      showToastMessage('An active record-approval delegation from the President is required to approve financial records.', 'error');
      return;
    }
    const requestedIds = new Set(ids.filter(Boolean));
    if (requestedIds.size === 0) return;

    const targetTxs = transactions.filter(
      t =>
        requestedIds.has(t.id) &&
        t.auditedStatus === 'Audited' &&
        t.presidentApprovalStatus !== 'Approved' &&
        t.presidentApprovalStatus !== 'Returned'
    );
    if (targetTxs.length === 0) return;

    if (targetTxs.length === 1) {
      handlePresidentApproveTransaction(targetTxs[0].id, remarks);
      return;
    }

    const approvedIdSet = new Set(targetTxs.map(t => t.id));
    const approvingOfficer = currentRole === 'Vice_President' ? 'Vice President' : 'President';
    const approvedBy = `${approvingOfficer} (${currentUser?.name || getOfficerName(currentRole)})`;
    const approvedDate = new Date().toISOString().split('T')[0];

    const updated = transactions.map(t =>
      approvedIdSet.has(t.id)
        ? {
          ...t,
          presidentApprovalStatus: 'Approved' as const,
          presidentApprovedBy: approvedBy,
          presidentApprovedDate: approvedDate,
          presidentApprovalRemarks: remarks
        }
        : t
    );
    setTransactions(updated);
    updateStorage('bafa_transactions', updated);

    const totalAmount = targetTxs.reduce((sum, tx) => sum + (Number(tx.amount) || 0), 0);
    const labelStr = groupLabel ? `${groupLabel} ` : '';

    if (isOnline) {
      logAction(
        `${approvingOfficer} Approved Compiled Financial Records`,
        `${approvingOfficer} approved ${targetTxs.length} audited ${labelStr}records totaling PHP ${totalAmount.toLocaleString()}${remarks ? `. Remarks: "${remarks}"` : ''}`
      );
      showToastMessage(
        `${targetTxs.length} financial records approved by the ${approvingOfficer}.`,
        'success'
      );
      pushAllDataToCloud(
        { financialTransactions: updated.filter(t => approvedIdSet.has(t.id)), presidentApprovalOnly: true },
        { silent: true, scope: 'presidentApproval' }
      );
    } else {
      for (const tx of targetTxs) {
        addToSyncQueue('update', 'transaction', { id: tx.id, presidentApprovalStatus: 'Approved', remarks });
      }
      showToastMessage(
        `${targetTxs.length} financial records approved offline and queued for sync.`,
        'success'
      );
    }
  };

  const handlePresidentReturnTransaction = (id: string, remarks: string) => {
    if (currentRole !== 'President' && !hasDelegatedRecordApproval) {
      showToastMessage('An active record-approval delegation from the President is required to return financial records.', 'error');
      return;
    }
    const targetTx = transactions.find(t => t.id === id);
    const approvingOfficer = currentRole === 'Vice_President' ? 'Vice President' : 'President';
    const updated = transactions.map(t => t.id === id
      ? {
        ...t,
        presidentApprovalStatus: 'Returned' as const,
        presidentApprovedBy: `${approvingOfficer} (${currentUser?.name || getOfficerName(currentRole)})`,
        presidentApprovedDate: new Date().toISOString().split('T')[0],
        presidentApprovalRemarks: remarks
      }
      : t);
    setTransactions(updated);
    updateStorage('bafa_transactions', updated);

    const txDescStr = targetTx ? `PHP ${targetTx.amount.toLocaleString()} (${targetTx.category})` : 'Transaction';

    if (isOnline) {
      logAction(`${approvingOfficer} Returned Financial Record`, `${approvingOfficer} returned the financial record for revision: ${txDescStr}. Remarks: "${remarks}"`);
      showToastMessage(`Financial record returned by the ${approvingOfficer}.`, 'warning');
      pushAllDataToCloud(
        { financialTransactions: updated.filter(t => t.id === id), presidentApprovalOnly: true },
        { silent: true, scope: 'presidentApproval' }
      );
    } else {
      addToSyncQueue('update', 'transaction', { id, presidentApprovalStatus: 'Returned', remarks });
    }
  };

  type DelegationAction =
    | { action: 'request'; reason: string; scopes: DelegationScope[]; effectiveStart: string; effectiveEnd: string }
    | { action: 'approve' | 'decline' | 'revoke'; requestId: string; remarks?: string };

  const handleRefreshDelegations = async () => {
    if (!isOnline || !navigator.onLine || isRefreshingDelegations) return;
    setIsRefreshingDelegations(true);
    try {
      const response = await fetch('/api/sync/pull', { credentials: 'same-origin' });
      const result = await response.json();
      if (response.status === 401) {
        handleSessionExpired();
        return;
      }
      if (!response.ok || !result?.success || !Array.isArray(result.data?.delegationRequests)) {
        throw new Error(result?.message || 'Unable to refresh delegation requests.');
      }
      const latestRequests = result.data.delegationRequests as DelegationRequest[];
      setDelegationRequests(latestRequests);
      updateStorage('bafa_delegation_requests', latestRequests);
    } catch (error) {
      showToastMessage(error instanceof Error ? error.message : 'Unable to refresh delegation requests.', 'error');
    } finally {
      setIsRefreshingDelegations(false);
    }
  };

  const submitDelegationAction = async (action: DelegationAction): Promise<DelegationRequest | null> => {
    if (!isOnline || !navigator.onLine) {
      showToastMessage('Delegated access requests and reviews require an online connection.', 'error');
      return null;
    }

    try {
      const response = await fetch('/api/sync/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ delegationAction: action })
      });
      if (response.status === 401) {
        handleSessionExpired();
        return null;
      }
      const result = await response.json();
      if (!response.ok || !result?.success || !result.delegationRequest) {
        throw new Error(result?.message || 'Unable to save the delegated access request.');
      }

      const savedRequest = result.delegationRequest as DelegationRequest;
      const updatedRequests = [
        ...delegationRequests.filter(request => request.id !== savedRequest.id),
        savedRequest
      ];
      setDelegationRequests(updatedRequests);
      updateStorage('bafa_delegation_requests', updatedRequests);
      return savedRequest;
    } catch (error) {
      showToastMessage(error instanceof Error ? error.message : 'Unable to save the delegated access request.', 'error');
      return null;
    }
  };

  const handleRequestDelegation = async (request: {
    reason: string;
    scopes: DelegationScope[];
    effectiveStart: string;
    effectiveEnd: string;
  }): Promise<boolean> => {
    if (currentRole !== 'Vice_President') return false;
    const saved = await submitDelegationAction({ action: 'request', ...request });
    if (!saved) return false;
    logAction(
      'Requested Delegated Access',
      `Requested ${saved.scopes.join(', ')} from ${saved.effectiveStart} through ${saved.effectiveEnd}.`
    );
    await pushAllDataToCloud({ systemLogs: appDataRef.current.logs }, { silent: true, source: 'Delegation Request' });
    showToastMessage('Delegated access request sent to the President.', 'success');
    return true;
  };

  const handleReviewDelegation = async (
    requestId: string,
    decision: 'approve' | 'decline',
    remarks?: string
  ): Promise<boolean> => {
    if (currentRole !== 'President') return false;
    const saved = await submitDelegationAction({ action: decision, requestId, remarks });
    if (!saved) return false;
    logAction(
      decision === 'approve' ? 'Approved Delegated Access' : 'Declined Delegated Access',
      `${decision === 'approve' ? 'Approved' : 'Declined'} delegated access for ${saved.requestedBy}${remarks ? `: ${remarks}` : ''}.`
    );
    await pushAllDataToCloud({ systemLogs: appDataRef.current.logs }, { silent: true, source: 'Delegation Review' });
    showToastMessage(`Delegation request ${decision === 'approve' ? 'approved' : 'declined'}.`, 'success');
    return true;
  };

  const handleRevokeDelegation = async (requestId: string, remarks?: string): Promise<boolean> => {
    if (currentRole !== 'President') return false;
    const saved = await submitDelegationAction({ action: 'revoke', requestId, remarks });
    if (!saved) return false;
    logAction(
      'Revoked Delegated Access',
      `Revoked delegated access for ${saved.requestedBy}${remarks ? `: ${remarks}` : ''}.`
    );
    await pushAllDataToCloud({ systemLogs: appDataRef.current.logs }, { silent: true, source: 'Delegation Revocation' });
    showToastMessage('Delegated access revoked.', 'success');
    return true;
  };

  // USER AUTHENTICATION & MANAGEMENT ACTIONS
  const refreshCloudDataAfterLogin = async () => {
    const loginPullEpoch = localMutationEpochRef.current;
    setIsLoadingPostLogin(true);
    try {
      const response = await fetch('/api/sync/pull', { credentials: 'same-origin' });
      const text = await response.text();
      let result: { success?: boolean; message?: string; data?: Record<string, unknown> };
      try {
        result = JSON.parse(text) as typeof result;
      } catch {
        throw new Error('The database returned an unreadable response.');
      }

      if (!response.ok || !result?.success || !result.data) {
        const reason = result?.message || `Request failed with status ${response.status}.`;
        console.warn('[Cloud DB Pull After Login]:', reason);
        showToastMessage('Could not refresh database records after login. Showing locally saved data.', 'warning');
        return;
      }

      if (
        localMutationEpochRef.current !== loginPullEpoch ||
        isSyncingRef.current ||
        pendingSyncsRef.current.length > 0 ||
        pendingScopedRetriesRef.current.length > 0
      ) {
        console.log('[Cloud DB Pull After Login]: Skipping stale pull because local mutations occurred while pull was in flight.');
        return;
      }

      const data = result.data;
      const local = appDataRef.current;
      const pendingDeletes = deletedIdsRef.current;
      const hasPendingLocalChanges =
        hasPendingCloudSyncRef.current ||
        hasPendingCloudSync ||
        syncQueueRef.current.length > 0 ||
        Object.values(pendingDeletes).some(ids => Array.isArray(ids) && ids.length > 0);
      const reconcile = <T extends { id: string }>(
        remoteRows: unknown,
        localRows: T[],
        deletedIds: string[] = []
      ): T[] => {
        if (!Array.isArray(remoteRows)) return localRows;
        return hasPendingLocalChanges
          ? mergeSyncRecordsById(remoteRows as T[], localRows, deletedIds)
          : remoteRows as T[];
      };

      const usersFromPull = reconcile(data.users, local.users, pendingDeletes.users);
      const nextUsers = Array.isArray(data.users)
        ? usersFromPull.map(user => ({
          ...user,
          mfaEnabled: user.role?.toLowerCase() === 'president' || Boolean(user.mfaEnabled),
          passwordHistory: Array.isArray(user.passwordHistory) ? user.passwordHistory : [],
          mustChangePassword: false
        }))
        : usersFromPull;
      const nextMembers = reconcile(data.members, local.members, pendingDeletes.members);
      const hasQueuedPendingMembers = syncQueueRef.current.some(item =>
        ['pending_member', 'pendingmember', 'pending_members'].includes(String(item.entityType).toLowerCase())
      );
      const rawNextPendingMembers = Array.isArray(data.pendingMembers)
        ? (hasQueuedPendingMembers || (pendingDeletes.pendingMembers?.length || 0) > 0
          ? mergeSyncRecordsById(data.pendingMembers as PendingMember[], local.pendingMembers, pendingDeletes.pendingMembers)
          : (data.pendingMembers as PendingMember[]))
        : local.pendingMembers;
      const nextPendingMembers = filterOutConfirmedPendingMembers(rawNextPendingMembers, nextMembers);
      const nextMeetings = reconcile(data.meetings, local.meetings, pendingDeletes.meetings);
      const nextResolutions = reconcile(data.resolutions, local.resolutions, pendingDeletes.resolutions);
      const nextTransactions = reconcile(
        data.financialTransactions ?? data.transactions,
        local.transactions,
        [...(pendingDeletes.financialTransactions || []), ...(pendingDeletes.transactions || [])]
      );
      const nextAnnouncements = reconcile(data.announcements, local.announcements, pendingDeletes.announcements);
      const nextProducts = reconcile(data.products, local.products, pendingDeletes.products);
      const nextActivities = reconcile(data.activities, local.activities, pendingDeletes.activities);
      const nextAchievements = reconcile(data.achievements, local.achievements, pendingDeletes.achievements);
      const nextFunds = reconcile(data.funds, local.funds, pendingDeletes.funds);
      const nextInventory = reconcile(data.inventory, local.inventory, pendingDeletes.inventory);
      const nextMembershipPayments = reconcile(data.membershipPayments, local.membershipPayments, pendingDeletes.membershipPayments);
      const nextMembershipYearSnapshots = Array.isArray(data.membershipYearSnapshots)
        ? data.membershipYearSnapshots as MembershipYearSnapshot[]
        : local.membershipYearSnapshots;
      const remotePullLogs = Array.isArray(data.logs)
        ? (data.logs as SystemLog[])
        : Array.isArray(data.systemLogs)
          ? (data.systemLogs as SystemLog[])
          : [];
      const nextLogs = remotePullLogs.length > 0
        ? buildAuditChain(mergeSyncRecordsById(remotePullLogs, local.logs))
        : local.logs;
      const nextLivestockIgp = hasPendingLocalChanges || !data.livestockIgp
        ? local.livestockIgp
        : data.livestockIgp as LivestockIgpState;

      setUsers(nextUsers);
      updateStorage('bafa_users', nextUsers);
      setMembers(nextMembers);
      updateStorage('bafa_members', nextMembers);
      setPendingMembers(nextPendingMembers);
      updateStorage('bafa_pending_members', nextPendingMembers);
      setMeetings(nextMeetings);
      updateStorage('bafa_meetings', nextMeetings);
      setResolutions(nextResolutions);
      updateStorage('bafa_resolutions', nextResolutions);
      setTransactions(nextTransactions);
      updateStorage('bafa_transactions', nextTransactions);
      setAnnouncements(nextAnnouncements);
      updateStorage('bafa_announcements', nextAnnouncements);
      setProducts(nextProducts);
      updateStorage('bafa_products', nextProducts);
      setActivities(nextActivities);
      updateStorage('bafa_activities', nextActivities);
      if (Array.isArray(data.delegationRequests)) {
        setDelegationRequests(data.delegationRequests as DelegationRequest[]);
        updateStorage('bafa_delegation_requests', data.delegationRequests);
      }
      setAchievements(nextAchievements);
      updateStorage('bafa_achievements', nextAchievements);
      setFunds(nextFunds);
      updateStorage('bafa_funds', nextFunds);
      setInventory(nextInventory);
      updateStorage('bafa_inventory', nextInventory);
      setMembershipPayments(nextMembershipPayments);
      updateStorage('bafa_membership_payments', nextMembershipPayments);
      setMembershipYearSnapshots(nextMembershipYearSnapshots);
      updateStorage('bafa_membership_year_snapshots', nextMembershipYearSnapshots);
      appDataRef.current.logs = nextLogs;
      setLogs(nextLogs);
      updateStorage('bafa_logs', nextLogs);
      if (data.livestockIgp) {
        setLivestockIgp(nextLivestockIgp);
        updateStorage('bafa_afa_igp', nextLivestockIgp);
      }
      setDbStatus(previous => ({
        ...previous,
        connected: true,
        configured: true,
        checking: false
      }));
      console.log('[Cloud DB] Refreshed database records after login.');
    } catch (error) {
      console.warn('[Cloud DB Pull After Login]:', error);
      showToastMessage('Could not refresh database records after login. Showing locally saved data.', 'warning');
    } finally {
      setIsLoadingPostLogin(false);
    }
  };

  const handleLogin = (user: User, password: string, serverAuthenticated = false) => {
    authEpochRef.current += 1;
    sessionRefreshAbortRef.current?.abort();
    sessionRefreshAbortRef.current = null;
    if (import.meta.env.PROD || serverAuthenticated || dbStatus.configured) {
      void password;
      const { password: _p, passwordHash: _ph, passwordHistory: _hist, ...safeUser } = user;
      const cleanUser = safeUser as User;
      setCurrentUser(cleanUser);
      setGuestMode(false);
      setUsers(previous => [cleanUser, ...previous.filter(candidate => candidate.id !== cleanUser.id)]);
      updateStorage('bafa_current_user', cleanUser);
      if (cleanUser.role !== 'Member') {
        setCurrentRole(cleanUser.role as OfficerRole);
      }
      showToastMessage(`Successful login.`, 'success');
      if (isOnline) void refreshCloudDataAfterLogin();
      return;
    }

    const { password: legacyPassword, passwordHash, passwordHistory, ...safeUser } = user;
    const wasLegacy = isLegacyPasswordHash(passwordHash) || !passwordHash;
    const upgradedHash = wasLegacy ? hashPolicyPassword(password) : passwordHash;
    const upgradedUser: User = {
      ...user,
      passwordHash: upgradedHash,
      passwordHistory: user.passwordHistory || [],
      passwordChangedAt: user.passwordChangedAt || new Date().toISOString(),
      mustChangePassword: Boolean(user.mustChangePassword) || wasLegacy,
      failedLoginAttempts: 0,
      lockedUntil: undefined
    };
    delete upgradedUser.password;

    const upgradedUsers = users.map((candidate) => candidate.id === user.id ? upgradedUser : candidate);
    setUsers(upgradedUsers);
    setCurrentUser({ ...safeUser, passwordChangedAt: upgradedUser.passwordChangedAt, passwordHistory: upgradedUser.passwordHistory, mustChangePassword: upgradedUser.mustChangePassword } as User);
    updateStorage('bafa_current_user', { ...safeUser, passwordChangedAt: upgradedUser.passwordChangedAt, mustChangePassword: upgradedUser.mustChangePassword });
    updateStorage('bafa_users', upgradedUsers);
    if (isOnline) pushAllDataToCloud({ users: upgradedUsers }, { silent: true, source: 'Password Hash Migration' });

    if (user.role !== 'Member') {
      setCurrentRole(user.role as OfficerRole);
    }
    showToastMessage(`Successful login.`, 'success');
  };

  const handleChangeOwnPassword = async (newPassword: string) => {
    if (!currentUser) return;
    const account = users.find((candidate) => candidate.id === currentUser.id);
    if (!account) return;
    if (import.meta.env.PROD || dbStatus.configured) {
      try {
        const response = await fetch('/api/auth/password/change', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ newPassword })
        });
        const result = await response.json();
        if (!response.ok || !result?.success) {
          showToastMessage(result?.message || 'Password could not be updated. Please try again.', 'error');
          return;
        }
        const updatedCurrent = { ...currentUser, mustChangePassword: false, passwordChangedAt: result.user?.passwordChangedAt || new Date().toISOString() };
        setCurrentUser(updatedCurrent);
        setUsers(previous => previous.map(candidate => candidate.id === currentUser.id ? updatedCurrent : candidate));
        updateStorage('bafa_current_user', updatedCurrent);
        setDismissedPasswordWarningFor(null);
        showToastMessage('Your password has been updated successfully.', 'success');
      } catch {
        showToastMessage('Password could not be updated because the server could not be reached.', 'error');
      }
      return;
    }
    const policyError = validatePasswordPolicy(newPassword, account.username, account.role, account.passwordHistory);
    if (policyError) {
      showToastMessage(policyError, 'error');
      return;
    }
    const nextChangedAt = new Date().toISOString();
    const updatedHistory = [...(account.passwordHistory || []), ...(account.passwordHash ? [{ hash: account.passwordHash, changedAt: account.passwordChangedAt || new Date(0).toISOString() }] : [])].slice(-5);
    const newPasswordHash = hashPolicyPassword(newPassword);
    const updatedUsers = users.map((candidate) => candidate.id === account.id ? {
      ...candidate,
      passwordHash: newPasswordHash,
      passwordHistory: updatedHistory,
      passwordChangedAt: nextChangedAt,
      mustChangePassword: false
    } : candidate);
    setUsers(updatedUsers);
    updateStorage('bafa_users', updatedUsers);
    const changedAccount = updatedUsers.find((candidate) => candidate.id === account.id)!;
    const { password, passwordHash, passwordHistory: _history, ...safeCurrent } = changedAccount;
    const updatedCurrent = { ...safeCurrent, mustChangePassword: false, passwordChangedAt: nextChangedAt, passwordHistory: updatedHistory };
    setCurrentUser(updatedCurrent);
    setDismissedPasswordWarningFor(null);
    updateStorage('bafa_current_user', updatedCurrent);
    if (isOnline) pushAllDataToCloud({ users: updatedUsers }, { silent: true, source: 'Password Changed' });
    showToastMessage('Your password has been updated successfully.', 'success');
  };

  const handleLogout = async () => {
    const logoutEpoch = ++authEpochRef.current;
    sessionRefreshAbortRef.current?.abort();
    sessionRefreshAbortRef.current = null;

    if (currentUser) {
      logAction('Logged Out', `${currentUser.name} signed out of the system.`);
    }
    setCurrentUser(null);
    removeSecureItem('bafa_current_user');
    setGuestMode(true);
    showToastMessage('You have been signed out securely. Session ended.', 'info');

    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store'
      });
    } catch {
      // Offline or server logout unreachable; local session is already cleared.
    }

    if (authEpochRef.current === logoutEpoch) {
      removeSecureItem('bafa_current_user');
    }
  };

  const handleRegister = async (userData: Omit<User, 'id' | 'isApproved'>) => {
    const copy = { ...userData };
    if (!copy.password) {
      showToastMessage('Enter a password that meets the password policy.', 'error');
      return;
    }
    const rawPassword = copy.password;
    if (users.some((user) => user.username.toLowerCase() === copy.username.toLowerCase())) {
      showToastMessage('That username is already in use.', 'error');
      return;
    }
    const message = validatePasswordPolicy(rawPassword, copy.username, copy.role, copy.passwordHistory);
    if (message) {
      showToastMessage(message, 'error');
      return;
    }
    const hasPresidentAlready = users.some((user) => user.role === 'President');
    if (hasPresidentAlready && copy.role === 'President') {
      // Prevent privilege escalation: only the first setup may claim the President role.
      // Subsequent registrations are forced to Member status pending officer review.
      copy.role = 'Member';
    }
    const isInitialAdminBootstrap = !hasPresidentAlready && copy.role === 'President';

    copy.passwordHash = hashPolicyPassword(rawPassword);
    copy.passwordChangedAt = new Date().toISOString();
    delete copy.password;
    const newId = `member-${Date.now()}`;
    const todayStr = new Date().toISOString().split('T')[0];
    const newUser: User = {
      ...copy,
      id: isInitialAdminBootstrap ? `user-${Date.now()}` : newId,
      // Member IDs are only assigned upon confirmation by the Treasurer.
      memberIdNumber: isInitialAdminBootstrap ? copy.memberIdNumber : undefined,
      username: copy.username.trim().toLowerCase(),
      passwordHistory: [],
      passwordChangedAt: copy.passwordChangedAt || new Date().toISOString(),
      mustChangePassword: false,
      failedLoginAttempts: 0,
      isApproved: isInitialAdminBootstrap,
      joinedDate: todayStr,
      status: isInitialAdminBootstrap ? 'Active' : 'Inactive',
      inactiveReason: isInitialAdminBootstrap ? undefined : 'Pending Secretary Approval',
      mfaEnabled: isInitialAdminBootstrap ? true : Boolean(copy.mfaEnabled)
    };
    const updated = [newUser, ...users];
    setUsers(updated);
    updateStorage('bafa_users', updated);

    if (!isInitialAdminBootstrap) {
      const selfRegPending: PendingMember = {
        id: newId,
        name: newUser.name,
        username: newUser.username,
        rsbsaNumber: newUser.rsbsaNumber,
        isRsbsaRegistered: Boolean(newUser.isRsbsaRegistered),
        farmLocation: newUser.farmLocation || 'Sitio Tapon',
        primaryCrops: Array.isArray(newUser.primaryCrops) && newUser.primaryCrops.length > 0 ? newUser.primaryCrops : ['Vegetables'],
        contactNumber: newUser.contactNumber || 'None',
        registrationStatus: 'Pending Secretary Approval',
        joinedDate: todayStr
      };
      const updatedPending = [selfRegPending, ...pendingMembers];
      setPendingMembers(updatedPending);
      updateStorage('bafa_pending_members', updatedPending);
    }

    if (isOnline) {
      pushAllDataToCloud({ users: updated }, { silent: true, source: isInitialAdminBootstrap ? 'Admin Bootstrap' : 'User Registration' });
    }

    if (isInitialAdminBootstrap) {
      const { password: _p, passwordHash: _ph, passwordHistory: _hist, ...safeAdmin } = newUser;
      setCurrentUser({ ...safeAdmin, passwordChangedAt: newUser.passwordChangedAt, passwordHistory: [], mustChangePassword: false } as User);
      setCurrentRole('President');
      updateStorage('bafa_current_user', { ...safeAdmin, passwordChangedAt: newUser.passwordChangedAt, mustChangePassword: false });
      logAction('Bootstrapped Admin Account', `Created initial Admin/President account for ${newUser.name} (@${newUser.username}).`);
      showToastMessage(`Admin/President account created! Welcome, ${newUser.name}.`, 'success');
      return;
    }

    showToastMessage('Sign-up request received! Awaiting President/Admin approval.', 'warning');
  };

  const handleLoginFailed = (userId: string, state: { failedLoginAttempts: number; lockedUntil?: string }) => {
    const updated = users.map((candidate) =>
      candidate.id === userId
        ? { ...candidate, failedLoginAttempts: state.failedLoginAttempts, lockedUntil: state.lockedUntil }
        : candidate
    );
    setUsers(updated);
    updateStorage('bafa_users', updated);
  };

  const handleRequestPasswordReset = async (username: string, sitio: string) => {
    if (isOnline && (import.meta.env.PROD || dbStatus.configured)) {
      try {
        const response = await fetch('/api/auth/password/request', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, sitio })
        });
        const result = await response.json().catch(() => null);
        if (!response.ok) {
          showToastMessage(result?.message || 'Please try your password reset request again.', 'error');
          return;
        }
        showToastMessage(
          'If an account matches, your reset request has been queued for AFA officers.',
          'success'
        );
        return;
      } catch {
        // Fall through to local offline queue when the server cannot be reached.
      }
    }

    const matchedUser = users.find(u => u.username.toLowerCase() === username.toLowerCase());
    if (!matchedUser) {
      showToastMessage(
        'If an account matches, your reset request has been queued for AFA officers.',
        'success'
      );
      return;
    }
    const updated = users.map(u => u.id === matchedUser.id ? { ...u, resetRequested: true } : u);
    setUsers(updated);
    updateStorage('bafa_users', updated);

    logAction('Requested Reset', `Requested password reset for ${matchedUser.name} (${matchedUser.username}) — ${sitio}`);
    if (isOnline) {
      pushAllDataToCloud({ users: updated }, { silent: true, source: 'Password Reset Requested' });
    } else {
      addToSyncQueue('update', 'user', { id: matchedUser.id, resetRequested: true });
    }
    showToastMessage(
      'If an account matches, your reset request has been queued for AFA officers.',
      'success'
    );
  };

  const handleVerifyAdminPassword = async (
    password: string,
    totpCode?: string
  ): Promise<'verified' | 'mfa-required' | 'invalid'> => {
    if (!currentUser || (currentRole !== 'President' && currentRole !== 'Vice_President')) return 'invalid';

    if (import.meta.env.PROD || dbStatus.configured) {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: currentUser.username,
          password,
          ...(totpCode ? { totpCode } : {})
        })
      });
      const result = await response.json();
      if (result?.mfaRequired) return totpCode ? 'invalid' : 'mfa-required';
      if (!response.ok || !result?.success || result.user?.id !== currentUser.id) return 'invalid';
      return 'verified';
    }

    const account = users.find(user => user.id === currentUser.id);
    return account && verifyPassword(password, account.passwordHash, account.password)
      ? 'verified'
      : 'invalid';
  };

  /**
   * Destroys an account's authenticator so it re-enrols at next sign-in.
   * The server verifies the acting officer's password and enforces who may
   * reset whom (President: any officer; Secretary: members; self: MFA roles).
   */
  const handleResetMfa = async (
    userId: string,
    currentPassword: string
  ): Promise<{ success: boolean; message?: string }> => {
    if (!currentUser) return { success: false, message: 'Sign in to continue.' };
    const target = users.find(u => u.id === userId);
    if (!target) return { success: false, message: 'Target account was not found.' };

    if (import.meta.env.PROD || dbStatus.configured) {
      try {
        const response = await fetch('/api/auth/mfa/reset', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ targetUserId: userId, currentPassword })
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.success) {
          return { success: false, message: result?.message || 'Two-factor reset was rejected.' };
        }
        logAction('Reset 2FA', `Authenticator reset for ${target.name} (@${target.username}); re-enrolment required.`);
        return { success: true };
      } catch {
        return { success: false, message: 'Two-factor reset could not reach the server.' };
      }
    }

    // Offline mode has no server-side authenticator state to clear; the account
    // simply loses its local secret and must complete MFA setup on next sign-in.
    const updated = users.map(u =>
      u.id === userId ? { ...u, totpSecret: undefined, mfaEnabled: false } : u
    );
    setUsers(updated);
    updateStorage('bafa_users', updated);
    if (currentUser.id === userId) {
      const nextCurrent = { ...currentUser, totpSecret: undefined, mfaEnabled: false };
      setCurrentUser(nextCurrent);
      updateStorage('bafa_current_user', nextCurrent);
    }
    logAction('Reset 2FA', `Authenticator reset for ${target.name} (@${target.username}); re-enrolment required.`);
    return { success: true };
  };

  const handleResetPassword = async (userId: string, newPass: string, currentPassword = ''): Promise<PasswordResetResult> => {
    const targetUser = users.find(u => u.id === userId);
    if (!targetUser) return { success: false, message: 'That account could not be found.' };

    // The President may reset officer or member credentials; the Vice President may do so ONLY with an active 'password_change' delegation;
    // the Secretary may reset member credentials; and the President's own account can never be reset from this desk.
    const canResetPasswords =
      !!currentUser && (
        currentUser.role === 'President' ||
        (currentUser.role === 'Vice_President' && hasDelegatedPasswordChange) ||
        (['Secretary', 'Assistant_Secretary'].includes(currentUser.role) && targetUser.role === 'Member')
      );
    if (!canResetPasswords) {
      const msg = currentUser?.role === 'Vice_President'
        ? 'An active password-change delegation from the President is required to reset passwords.'
        : 'Only the President (or a delegated Vice President) may reset officer credentials; the Secretary may reset member credentials.';
      showToastMessage(msg, 'error');
      return { success: false, message: msg };
    }
    if (targetUser.role === 'President') {
      showToastMessage('The President\'s password cannot be reset.', 'error');
      return { success: false, message: 'The President\'s password cannot be reset.' };
    }

    if (import.meta.env.PROD || dbStatus.configured) {
      try {
        // `credentials` must match the sign-in call: without it the session
        // cookie is dropped, the server sees an anonymous caller and answers
        // 401 "Authentication required.".
        const response = await fetch('/api/auth/password/reset', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId, targetUserId: userId, newPassword: newPass, currentPassword })
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.success) {
          const reason = result?.message || 'Password reset was rejected.';
          showToastMessage(reason, 'error');
          return { success: false, message: reason };
        }
        const updatedTarget = { ...targetUser, mustChangePassword: true, resetRequested: false, failedLoginAttempts: 0, lockedUntil: undefined };
        setUsers(previous => previous.map(user => user.id === userId ? updatedTarget : user));
        updateStorage('bafa_users', users.map(user => user.id === userId ? updatedTarget : user));
        showToastMessage(`A temporary password was created for ${targetUser.name}; it must be changed at next sign-in.`, 'success');
        return { success: true };
      } catch {
        showToastMessage('Password reset could not be completed because the server could not be reached.', 'error');
        return { success: false, message: 'The server could not be reached. Check your connection and try again.' };
      }
    }

    if (!currentUser || !verifyPassword(currentPassword, currentUser.passwordHash, currentUser.password)) {
      showToastMessage('Your current password is incorrect.', 'error');
      return { success: false, message: 'Your current password is incorrect.' };
    }

    const safeHistory = Array.isArray(targetUser.passwordHistory) ? targetUser.passwordHistory : [];
    const policyError = validatePasswordPolicy(newPass, targetUser.username, targetUser.role, safeHistory);
    if (policyError) {
      showToastMessage(policyError, 'error');
      return { success: false, message: policyError };
    }
    const resetChangedAt = new Date().toISOString();
    const resetHash = hashPolicyPassword(newPass);
    const updated = users.map(u => {
      if (u.id === userId) {
        const { password, ...rest } = u;
        return {
          ...rest,
          passwordHash: resetHash,
          passwordHistory: [...safeHistory, ...(targetUser.passwordHash ? [{ hash: targetUser.passwordHash, changedAt: targetUser.passwordChangedAt || new Date(0).toISOString() }] : [])].slice(-5),
          passwordChangedAt: resetChangedAt,
          mustChangePassword: true,
          resetRequested: false,
          failedLoginAttempts: 0,
          lockedUntil: undefined
        };
      }
      return u;
    });
    setUsers(updated);
    updateStorage('bafa_users', updated);

    const newLog = logAction('Reset Password', `Updated password credentials for ${targetUser.name} (${targetUser.role})`);
    if (isOnline) {
      pushAllDataToCloud(
        { users: updated, systemLogs: [newLog, ...logs] },
        { silent: true, source: 'Password Reset' }
      );
    } else {
      addToSyncQueue('update', 'user', { id: userId, resetRequested: false });
    }
    showToastMessage(`Successfully reset password for ${targetUser.name}!`, 'success');
    return { success: true };
  };

  const handleToggleArchiveUser = (id: string, archive: boolean, reason?: string) => {
    if (!currentUser || currentUser.role !== 'President') {
      showToastMessage('Only the President may archive or restore user accounts.', 'error');
      return;
    }
    const targetUser = users.find(u => u.id === id);
    if (!targetUser) return;
    if (targetUser.id === currentUser.id) {
      showToastMessage('You cannot archive your own active account.', 'error');
      return;
    }
    if (targetUser.role === 'President') {
      showToastMessage('President accounts cannot be archived.', 'error');
      return;
    }
    const today = new Date().toISOString().split('T')[0];
    const actorLabel = getArchiveActorLabel();
    const cleanReason = reason?.trim() || undefined;
    const updatedUsers = users.map(u =>
      u.id === id
        ? archive
          ? { ...u, isArchived: true, archivedDate: today, archivedBy: actorLabel, archiveReason: cleanReason }
          : { ...u, isArchived: false, archivedDate: undefined, archivedBy: undefined, archiveReason: undefined }
        : u
    );
    setUsers(updatedUsers);
    appDataRef.current.users = updatedUsers;
    updateStorage('bafa_users', updatedUsers);

    const roleName = targetUser.role.replace(/_/g, ' ');
    logAction(
      archive ? 'Archived User Account' : 'Restored User Account',
      `${archive ? 'Archived' : 'Restored'} ${roleName} account for ${targetUser.name}${cleanReason ? ` (Reason: ${cleanReason})` : ''}`
    );
    if (isOnline) {
      showToastMessage(
        archive
          ? `Archived account for ${targetUser.name} (${roleName}). Sign-in is paused until restored.`
          : `Restored account for ${targetUser.name} (${roleName}).`,
        'info'
      );
      pushAllDataToCloud({ users: updatedUsers }, { silent: true, source: archive ? 'User Archived' : 'User Restored' });
    } else {
      addToSyncQueue('update', 'user', updatedUsers.find(u => u.id === id));
    }
  };

  const handleDeleteUser = async (id: string, reason?: string) => {
    const targetUser = users.find(u => u.id === id);
    if (!targetUser) return;

    // Authority guard: only the President (system admin) may permanently delete archived accounts.
    if (!currentUser || currentUser.role !== 'President') {
      showToastMessage('Only the President may permanently delete accounts.', 'error');
      return;
    }
    if (targetUser.id === currentUser.id || targetUser.role === 'President') {
      showToastMessage('The active President account cannot be deleted.', 'error');
      return;
    }
    if (!targetUser.isArchived) {
      showToastMessage('Archive this account first before permanent deletion.', 'error');
      return;
    }

    const roleName = targetUser.role.replace('_', ' ');
    const isOfficer = ['President', 'Vice_President', 'Secretary', 'Assistant_Secretary', 'Board_Member', 'Treasurer', 'Assistant_Treasurer', 'Auditor', 'PIO'].includes(targetUser.role);
    const cleanReason = reason?.trim() || 'Confirmed permanent deletion';

    if (isOnline) {
      const ok = await deleteFromDatabase('user', id, { confirmPermanent: true, reason: cleanReason });
      if (!ok) return;
    }

    const updatedUsers = users.filter(u => u.id !== id);
    setUsers(updatedUsers);
    appDataRef.current.users = updatedUsers;
    updateStorage('bafa_users', updatedUsers);
    storeDeletedId('users', id);

    // Only also remove linked member row if that member row is already archived
    const linkedArchivedMember = members.find(
      m => m.isArchived && (m.id === id || (targetUser.memberId && m.id === targetUser.memberId))
    );
    const updatedMembers = linkedArchivedMember
      ? members.filter(m => m.id !== linkedArchivedMember.id)
      : members;
    if (linkedArchivedMember) {
      setMembers(updatedMembers);
      appDataRef.current.members = updatedMembers;
      updateStorage('bafa_members', updatedMembers);
      storeDeletedId('members', linkedArchivedMember.id);
      if (isOnline) {
        await deleteFromDatabase('member', linkedArchivedMember.id, { confirmPermanent: true, reason: cleanReason });
      }
    }

    logAction(
      isOfficer ? 'Permanently Deleted Officer Account' : 'Permanently Deleted User Account',
      `Permanently deleted archived ${isOfficer ? 'officer' : 'user'} account for ${targetUser.name} (${roleName}) — Reason: ${cleanReason}`
    );

    if (isOnline) {
      showToastMessage(`Account for ${targetUser.name} (${roleName}) permanently deleted.`, 'warning');
      pushAllDataToCloud({ users: updatedUsers, members: updatedMembers }, { silent: true, source: 'Permanent User Deletion' });
    } else {
      addToSyncQueue('delete', isOfficer ? 'officer' : 'user', { id, name: targetUser.name, role: targetUser.role, reason: cleanReason });
      showToastMessage(`Queued permanent deletion for ${targetUser.name} offline.`, 'warning');
    }
  };

  const handleUpdateUserRole = async (id: string, newRole: OfficerRole | 'Member') => {
    const targetUser = users.find(u => u.id === id);
    if (!targetUser) return;

    // Authority guard: only the President (system admin) may appoint or reassign officers.
    if (!currentUser || currentUser.role !== 'President') {
      showToastMessage('Only the President may appoint or reassign officers.', 'error');
      return;
    }

    if (targetUser.role === 'President' || newRole === 'President') {
      showToastMessage('Presidential role changes must use the verified turnover workflow.', 'error');
      return;
    }
    if (
      newRole !== 'Member' &&
      newRole !== 'Board_Member' &&
      users.some(user => user.id !== id && user.role === newRole)
    ) {
      showToastMessage(`The ${newRole.replace('_', ' ')} position is already filled.`, 'error');
      return;
    }

    const oldRoleName = targetUser.role.replace('_', ' ');
    const newRoleName = newRole.replace('_', ' ');

    const updatedUsers = users.map(u => u.id === id ? { ...u, role: newRole } : u);
    setUsers(updatedUsers);
    updateStorage('bafa_users', updatedUsers);

    // If current logged-in user role changed, update session
    if (currentUser && currentUser.id === id) {
      const updatedCurrent = { ...currentUser, role: newRole };
      setCurrentUser(updatedCurrent);
      setCurrentRole(newRole as any);
      // Keep role updates in memory; do not persist an alternate session identity in web storage.
    }

    const databaseConfigured = await refreshDatabaseConfiguration();
    if (databaseConfigured === false) {
      logAction(
        'Updated Officer Role',
        `Modified governance role for ${targetUser.name} from "${oldRoleName}" to "${newRoleName}".`
      );
      showToastMessage(`${targetUser.name}'s role was saved locally. Configure the database to sync it to the cloud.`, 'warning');
      return;
    }

    if (databaseConfigured && isOnline && navigator.onLine) {
      const preRoleLogs = appDataRef.current.logs;
      logAction(
        'Updated Officer Role',
        `Modified governance role for ${targetUser.name} from "${oldRoleName}" to "${newRoleName}".`
      );
      const saved = await pushAllDataToCloud(
        { roleUpdate: { userId: id, role: newRole } },
        { silent: true, source: 'Role Updated', scope: 'roleUpdate' }
      );
      if (saved) {
        showToastMessage(`${targetUser.name}'s role was saved to the database as ${newRoleName}.`, 'success');
      } else {
        appDataRef.current.logs = preRoleLogs;
        setLogs(preRoleLogs);
        updateStorage('bafa_logs', preRoleLogs);
        const revertedUsers = updatedUsers.map(user => user.id === id ? targetUser : user);
        setUsers(revertedUsers);
        updateStorage('bafa_users', revertedUsers);
        showToastMessage(`Could not save ${targetUser.name}'s role to the database. The local change was reverted. Check the database connection and President session, then retry.`, 'error');
      }
    } else {
      addToSyncQueue('update', 'officer', { id, name: targetUser.name, newRole });
      logAction(
        'Updated Officer Role',
        `Modified governance role for ${targetUser.name} from "${oldRoleName}" to "${newRoleName}".`
      );
      showToastMessage(`Role updated offline. Will auto-sync to database once reconnected.`, 'warning');
    }
  };

  const handleAddOfficer = async (officerData: { name: string; username: string; password: string; role: OfficerRole }): Promise<boolean> => {
    if (!currentUser || currentUser.role !== 'President') {
      showToastMessage('Only the President/Admin may add officers.', 'error');
      return false;
    }
    if (officerData.role === 'President') {
      showToastMessage('The President position can only be assigned through the verified turnover workflow.', 'error');
      return false;
    }
    if (
      officerData.role !== 'Board_Member' &&
      users.some(user => user.role === officerData.role)
    ) {
      showToastMessage(`The ${officerData.role.replace('_', ' ')} position is already filled.`, 'error');
      return false;
    }

    const cleanName = officerData.name.trim();
    const cleanUsername = officerData.username.trim().toLowerCase();
    const rawPassword = officerData.password.trim();

    if (!cleanName || !cleanUsername || !rawPassword) {
      showToastMessage('Please complete the officer\'s Name, Username, and Password.', 'error');
      return false;
    }

    if (users.some(u => u.username.toLowerCase() === cleanUsername)) {
      showToastMessage('Username is already in use by another account.', 'error');
      return false;
    }

    const policyError = validatePasswordPolicy(rawPassword, cleanUsername, officerData.role, []);
    if (policyError) {
      showToastMessage(policyError, 'error');
      return false;
    }

    const nowIso = new Date().toISOString();
    const officerId = `user-${Date.now()}`;
    const provision = await provisionServerAccount({
      id: officerId,
      username: cleanUsername,
      password: rawPassword,
      name: cleanName,
      role: officerData.role
    });
    if (provision.status === 'rejected') {
      showToastMessage(provision.message, 'error');
      return false;
    }
    const accountCreated = provision.status === 'created' || provision.status === 'local';
    const newOfficer: User = {
      id: officerId,
      username: cleanUsername,
      passwordHash: accountCreated ? hashPolicyPassword(rawPassword) : '',
      passwordHistory: [],
      passwordChangedAt: nowIso,
      mustChangePassword: false,
      failedLoginAttempts: 0,
      name: cleanName,
      role: officerData.role,
      isApproved: true,
      joinedDate: nowIso.split('T')[0],
      status: 'Active'
    };

    const updatedUsers = [newOfficer, ...users];
    setUsers(updatedUsers);
    updateStorage('bafa_users', updatedUsers);

    const roleName = officerData.role.replace('_', ' ');
    logAction('Added Officer Account', `Created ${roleName} account for ${cleanName} (@${cleanUsername}).`);

    if (isOnline) {
      showToastMessage(
        accountCreated
          ? `Malampusong nadugang si ${cleanName} isip ${roleName}! Auto-syncing to database...`
          : `Added ${cleanName} as ${roleName}, but not the login. Set up credentials when the server is available.`,
        accountCreated ? 'success' : 'warning'
      );
      pushAllDataToCloud({ users: updatedUsers }, { silent: true, source: 'Officer Created' });
    } else {
      addToSyncQueue('create', 'officer', { id: newOfficer.id, name: cleanName, role: officerData.role });
      showToastMessage(`Officer ${cleanName} added offline without login credentials. Set up credentials when connected.`, 'warning');
    }
    return true;
  };

  const getPrimaryRoleDashboardLabel = (role: OfficerRole) => {
    switch (role) {
      case 'Secretary':
      case 'Assistant_Secretary':
        return 'Secretary Dashboard';
      case 'Treasurer':
      case 'Assistant_Treasurer':
        return 'Treasurer Dashboard';
      case 'Auditor':
        return 'Auditor Dashboard';
      case 'PIO':
        return 'PIO Information Board';
      case 'Board_Member':
        return 'Board Member View';
      case 'President':
      case 'Vice_President':
      default:
        return 'Executive Dashboard';
    }
  };

  const handleUpdateProfile = (updatedUser: User) => {
    const ownerFromList = currentUser ? users.find(u => u.id === currentUser.id) : undefined;
    const owner = ownerFromList || (currentUser && currentUser.id === updatedUser.id ? currentUser : null);
    if (!owner || updatedUser.id !== owner.id) {
      showToastMessage('Profile update denied: this account does not own the requested data.', 'error');
      return;
    }

    // Only allow profile fields to change; identity, role, approval, and credentials stay authoritative.
    const ownedProfile: User = {
      ...owner,
      name: updatedUser.name,
      avatarUrl: updatedUser.avatarUrl,
      memberIdNumber: updatedUser.memberIdNumber,
      rsbsaNumber: updatedUser.rsbsaNumber,
      isRsbsaRegistered: updatedUser.isRsbsaRegistered,
      farmLocation: updatedUser.farmLocation,
      primaryCrops: updatedUser.primaryCrops,
      contactNumber: updatedUser.contactNumber,
      status: updatedUser.status,
      joinedDate: updatedUser.joinedDate,
      affiliations: updatedUser.affiliations
    };

    const updatedUsers = ownerFromList
      ? users.map(u => u.id === owner.id ? ownedProfile : u)
      : [ownedProfile, ...users];
    setUsers(updatedUsers);
    void updateStorage('bafa_users', updatedUsers);

    setCurrentUser(ownedProfile);
    void updateStorage('bafa_current_user', ownedProfile);

    // Sync matching member roster record (for both Members and Officers-as-Members)
    const matchesMember = (m: Member) =>
      (ownedProfile.memberId && m.id === ownedProfile.memberId) ||
      m.id === ownedProfile.id ||
      Boolean(ownedProfile.memberIdNumber && m.memberIdNumber === ownedProfile.memberIdNumber) ||
      m.name.trim().toLowerCase() === ownedProfile.name.trim().toLowerCase() ||
      m.name.trim().toLowerCase() === owner.name.trim().toLowerCase();

    const hasMatchedMember = members.some(matchesMember);
    const updatedMembers = hasMatchedMember
      ? members.map(m => matchesMember(m) ? {
        ...m,
        name: ownedProfile.name,
        farmLocation: ownedProfile.farmLocation || m.farmLocation,
        primaryCrops: ownedProfile.primaryCrops || m.primaryCrops,
        contactNumber: ownedProfile.contactNumber || m.contactNumber,
        avatarUrl: ownedProfile.avatarUrl,
        affiliations: ownedProfile.affiliations || m.affiliations
      } : m)
      : members;

    if (hasMatchedMember) {
      setMembers(updatedMembers);
      void updateStorage('bafa_members', updatedMembers);
    }

    logAction('Updated Profile', `${ownedProfile.name} modified their profile details`);
    if (isOnline) {
      void pushAllDataToCloud(
        {
          users: updatedUsers,
          ...(hasMatchedMember ? { members: updatedMembers } : {})
        },
        { silent: true, source: 'Profile Updated' }
      );
    } else {
      addToSyncQueue('update', 'user', {
        id: ownedProfile.id,
        name: ownedProfile.name,
        avatarUrl: ownedProfile.avatarUrl,
        farmLocation: ownedProfile.farmLocation,
        contactNumber: ownedProfile.contactNumber,
        primaryCrops: ownedProfile.primaryCrops
      });
    }
    showToastMessage('Profile details updated successfully!', 'success');
  };

  const handlePresidentTurnover = (
    newPresidentId: string,
    electionDate: string,
    turnoverNotes: string,
    outgoingNewRole: 'Member' | 'Vice_President' | 'Secretary' | 'Assistant_Secretary' | 'Board_Member' | 'Treasurer' | 'Assistant_Treasurer' | 'Auditor' | 'PIO' | 'None'
  ) => {
    if (!currentUser || currentUser.role !== 'President') {
      showToastMessage('Only the currently authenticated President can complete officer turnover.', 'error');
      return;
    }
    const currentPresident = (currentUser && currentUser.role === 'President' ? users.find(u => u.id === currentUser.id) : null) || users.find(u => u.role === 'President');
    if (!currentPresident) {
      showToastMessage('Error: No active President found in the system.', 'error');
      return;
    }

    const newPresidentUser = users.find(u => u.id === newPresidentId);
    if (!newPresidentUser) {
      showToastMessage('Error: Selected new President user not found.', 'error');
      return;
    }
    if (!newPresidentUser.isApproved || newPresidentUser.role === 'Member') {
      showToastMessage('Only an approved officer may receive the presidency.', 'error');
      return;
    }
    if (newPresidentUser.id === currentPresident.id) {
      showToastMessage('Select a different officer to receive the presidency.', 'error');
      return;
    }

    const resolvedOutgoingRole = (outgoingNewRole === 'None' ? 'Member' : outgoingNewRole) as OfficerRole | 'Member';
    if (
      resolvedOutgoingRole !== 'Member' &&
      resolvedOutgoingRole !== 'Board_Member' &&
      users.some(user =>
        user.id !== currentPresident.id &&
        user.id !== newPresidentUser.id &&
        user.role === resolvedOutgoingRole
      )
    ) {
      showToastMessage(`The ${resolvedOutgoingRole.replace('_', ' ')} position is already filled.`, 'error');
      return;
    }

    const updatedUsers = users.map(user => {
      if (user.id === currentPresident.id) {
        return {
          ...user,
          role: resolvedOutgoingRole
        };
      }
      if (user.id === newPresidentId) {
        return { ...user, role: 'President' as const };
      }
      return user;
    });

    setUsers(updatedUsers);
    updateStorage('bafa_users', updatedUsers);

    const turnoverDetails = `FORMAL OFFICERS TURNOVER: Following the election on ${electionDate}, ${currentPresident.name} has formally turned over the presidency and all AFA files, keys, and assets to the newly-elected President, ${newPresidentUser.name}. Memo/Notes: ${turnoverNotes}`;
    const newLog = logAction('Presidential Turnover', turnoverDetails);

    if (isOnline) {
      pushAllDataToCloud(
        { users: updatedUsers, systemLogs: [newLog, ...logs] },
        { silent: true, source: 'Presidential Turnover' }
      );
    } else {
      addToSyncQueue('update', 'officer', {
        id: newPresidentId,
        name: newPresidentUser.name,
        newRole: 'President',
        previousPresidentId: currentPresident.id,
        outgoingNewRole: resolvedOutgoingRole
      });
    }

    if (currentUser) {
      if (currentUser.id === currentPresident.id) {
        const updatedCurrentUser = {
          ...currentUser,
          role: resolvedOutgoingRole
        };
        setCurrentUser(updatedCurrentUser);
        if (resolvedOutgoingRole !== 'Member') {
          setCurrentRole(resolvedOutgoingRole);
        }
        updateStorage('bafa_current_user', updatedCurrentUser);
      } else if (currentUser.id === newPresidentId) {
        const updatedCurrentUser = {
          ...currentUser,
          role: 'President' as const
        };
        setCurrentUser(updatedCurrentUser);
        setCurrentRole('President');
        updateStorage('bafa_current_user', updatedCurrentUser);
      }
    }

    showToastMessage(`Turnover completed! The new President is ${newPresidentUser.name}!`, 'success');
  };

  const handleRestoreSystemBackup = async (rawBackup: any): Promise<boolean> => {
    try {
      const data = rawBackup?.data || rawBackup;
      if (!data || typeof data !== 'object') {
        showToastMessage('Invalid backup format. Missing data structure.', 'error');
        return false;
      }

      let restoredCounts = 0;

      // 1. Members
      if (Array.isArray(data.members)) {
        setMembers(data.members);
        await updateStorage('bafa_members', data.members);
        restoredCounts += data.members.length;
      }

      // 2. Transactions
      const txList = Array.isArray(data.transactions) ? data.transactions : (Array.isArray(data.financialTransactions) ? data.financialTransactions : null);
      if (txList) {
        setTransactions(txList);
        await updateStorage('bafa_transactions', txList);
        restoredCounts += txList.length;
      }

      // 3. Meetings
      if (Array.isArray(data.meetings)) {
        setMeetings(data.meetings);
        await updateStorage('bafa_meetings', data.meetings);
        restoredCounts += data.meetings.length;
      }

      // 4. Resolutions
      if (Array.isArray(data.resolutions)) {
        setResolutions(data.resolutions);
        await updateStorage('bafa_resolutions', data.resolutions);
        restoredCounts += data.resolutions.length;
      }

      // 5. Announcements
      if (Array.isArray(data.announcements)) {
        setAnnouncements(data.announcements);
        await updateStorage('bafa_announcements', data.announcements);
      }

      // 6. Products
      if (Array.isArray(data.products)) {
        setProducts(data.products);
        await updateStorage('bafa_products', data.products);
      }

      // 7. Activities
      if (Array.isArray(data.activities)) {
        setActivities(data.activities);
        await updateStorage('bafa_activities', data.activities);
      }

      // 8. Achievements
      if (Array.isArray(data.achievements)) {
        setAchievements(data.achievements);
        await updateStorage('bafa_achievements', data.achievements);
      }

      // 9. Organization Funds
      if (Array.isArray(data.funds) || Array.isArray(data.organizationFunds)) {
        const fundsList = data.funds || data.organizationFunds;
        setFunds(fundsList);
        await updateStorage('bafa_funds', fundsList);
      }

      // 10. Inventory
      if (Array.isArray(data.inventory)) {
        setInventory(data.inventory);
        await updateStorage('bafa_inventory', data.inventory);
      }

      // 11. IGP / Livestock
      const igp = data.livestockIgp || data.afa_igp;
      if (igp && typeof igp === 'object') {
        setLivestockIgp(igp);
        await updateStorage('bafa_afa_igp', igp);
      }

      // 12. Users (Preserve existing credentials if not included in safe backup)
      if (Array.isArray(data.users) && data.users.length > 0) {
        const mergedUsers = [...users];
        for (const u of data.users) {
          const idx = mergedUsers.findIndex(existing => existing.id === u.id || existing.username?.toLowerCase() === u.username?.toLowerCase());
          if (idx >= 0) {
            mergedUsers[idx] = { ...mergedUsers[idx], ...u, password: mergedUsers[idx].password || u.password };
          } else {
            mergedUsers.push(u);
          }
        }
        setUsers(mergedUsers);
        await updateStorage('bafa_users', mergedUsers);
      }

      // 13. System Logs
      if (Array.isArray(data.logs) || Array.isArray(data.systemLogs)) {
        const logList = data.logs || data.systemLogs;
        setLogs(logList);
        await updateStorage('bafa_logs', logList);
      }

      const restoredState = {
        users: data.users || users,
        members: data.members || members,
        meetings: data.meetings || meetings,
        resolutions: data.resolutions || resolutions,
        financialTransactions: txList || transactions,
        announcements: data.announcements || announcements,
        products: data.products || products,
        activities: data.activities || activities,
        achievements: data.achievements || achievements,
        funds: data.funds || data.organizationFunds || funds,
        inventory: data.inventory || inventory,
        livestockIgp: igp || livestockIgp,
        systemLogs: data.logs || data.systemLogs || logs,
      };

      const synced = await pushAllDataToCloud(restoredState, { silent: true, source: 'Backup Restore' });
      if (synced) {
        checkDatabaseConnection();
        showToastMessage(`Backup successfully restored and synchronized! ${restoredCounts} core records updated.`, 'success');
      } else {
        showToastMessage(`Backup restored locally, but cloud synchronization is pending. ${restoredCounts} core records are saved on this device and will retry automatically.`, 'warning');
      }

      return true;
    } catch (err: any) {
      console.error('[Restore Error]:', err);
      showToastMessage(`Failed to restore backup: ${err?.message || 'Unknown error'}`, 'error');
      return false;
    }
  };

  const handleDownloadSystemBackup = () => {
    const backupData = {
      exportDate: new Date().toISOString(),
      exportedBy: currentUser ? `${currentUser.name} (${currentUser.role})` : 'Guest / System',
      association: 'Alegria Farmers Association (Tuburan, Cebu)',
      version: '1.0.0',
      data: {
        users: users.map(({ password, passwordHash, passwordHistory, ...safeUser }) => safeUser),
        members,
        meetings,
        resolutions,
        transactions,
        announcements,
        livestockIgp,
        products,
        activities,
        logs,
        syncQueue
      }
    };

    const jsonString = JSON.stringify(backupData, null, 2);
    const dateStr = new Date().toISOString().slice(0, 10);
    downloadBlobFile(jsonString, `AFA_System_Backup_${dateStr}.json`, 'application/json;charset=utf-8');

    showToastMessage('System Backup downloaded successfully as a formatted JSON file!', 'success');
  };

  const currentStaticPage = staticPage || (typeof window !== 'undefined'
    ? window.location.pathname === '/about' || window.location.pathname === '/about/'
      ? 'about'
      : window.location.pathname === '/privacy' || window.location.pathname === '/privacy/'
        ? 'privacy'
        : null
    : null);
  if (currentStaticPage === 'about') {
    return (
      <Suspense fallback={<DashboardSkeleton variant="app" />}>
        <About onBack={closeStaticPage} />
      </Suspense>
    );
  }
  if (currentStaticPage === 'privacy') {
    return (
      <Suspense fallback={<DashboardSkeleton variant="app" />}>
        <PrivacyPolicy onBack={closeStaticPage} />
      </Suspense>
    );
  }

  if (isHydrating) {
    return <DashboardSkeleton variant={guestMode ? 'guest' : 'officer'} />;
  }

  const activeMembers = members.filter(m => !m.isArchived);
  const activeUsers = users.filter(u => !u.isArchived);
  const activeMeetings = meetings.filter(m => !m.isArchived);
  const activeResolutions = resolutions.filter(r => !r.isArchived);
  const activeTransactions = transactions.filter(t => !t.isArchived);
  const activeAnnouncements = announcements.filter(a => !a.isArchived);
  const activeActivities = activities.filter(a => !a.isArchived);
  const activeAchievements = achievements.filter(a => !a.isArchived);
  const activeProducts = products.filter(p => !p.isArchived);
  const activeInventory = inventory.filter(i => !i.isArchived);
  const activeLivestockIgp: LivestockIgpState = {
    ...livestockIgp,
    expenses: (livestockIgp.expenses || []).filter(e => !e.isArchived),
    sales: (livestockIgp.sales || []).filter(s => !s.isArchived),
    projectHandlers: (livestockIgp.projectHandlers || []).filter(h => !h.isArchived),
  };

  if (!currentUser) {
    const publicPresidentName = cachedPublicSummary?.officers?.find(
      o => o.role.trim().toLowerCase() === 'president'
    )?.name;

    if (guestMode) {
      return (
        <Suspense fallback={<DashboardSkeleton variant="guest" />}>
          <GuestPortal
            onEnterLogin={() => setGuestMode(false)}
            onOpenAbout={() => openStaticPage('about')}
            onOpenPrivacy={() => openStaticPage('privacy')}
            members={activeMembers}
            livestockIgp={activeLivestockIgp}
            products={activeProducts}
            announcements={activeAnnouncements}
            activities={activeActivities}
            achievements={activeAchievements}
            users={activeUsers}
            cachedSummary={cachedPublicSummary}
            cachedAchievements={cachedPublicAchievements}
            cachedProducts={cachedPublicProducts}
            onPublicDataLoaded={handlePublicDataLoaded}
          />
        </Suspense>
      );
    }

    return (
      <div id="auth-screen-wrapper" className="min-h-screen bg-bafa-50">
        <Suspense fallback={<DashboardSkeleton variant="app" />}>
          <AuthScreen
            users={users}
            hasPresident={Boolean(dbStatus.hasPresident || users.some(u => u.role?.toLowerCase() === 'president'))}
            presidentName={publicPresidentName}
            onLogin={handleLogin}
            serverAuthRequired={import.meta.env.PROD || dbStatus.configured || dbStatus.checking}
            onRegister={handleRegister}
            onLoginFailed={handleLoginFailed}
            toast={showToastMessage}
            onRequestPasswordReset={handleRequestPasswordReset}
            onBackToGuest={() => setGuestMode(true)}
          />
        </Suspense>
        {toast && (
          <div className="fixed bottom-6 right-6 z-50">
            <div className={`flex items-center gap-2 px-4.5 py-3 rounded-2xl shadow-2xl border-2 text-sm font-extrabold max-w-sm ${toast.type === 'success'
              ? 'bg-bafa-700 text-bafa-100 border-bafa-600'
              : toast.type === 'warning'
                ? 'bg-amber-900 text-amber-100 border-amber-600'
                : toast.type === 'error'
                  ? 'bg-rose-950 text-rose-100 border-rose-600'
                  : 'bg-[#F7F4EF] text-[#1B4332] border-[#D5CFC1]'
              }`}>
              {toast.type === 'success' && <CheckCircle className="w-5 h-5 text-emerald-300 shrink-0" />}
              {toast.type === 'warning' && <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0" />}
              <span>{toast.message}</span>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (currentUser.role === 'Member') {
    return (
      <div id="member-screen-wrapper" className="min-h-screen bg-[#F3FAF5] text-[#163327] flex flex-col font-sans antialiased">
        {/* COMPACT STICKY DIMENSIONAL HEADER FOR MEMBER PORTAL */}
        <header className="app-header-forest shrink-0 text-white no-print">
          <div className="max-w-7xl mx-auto px-3 sm:px-6 h-[62px] sm:h-[68px] flex items-center justify-between gap-2 sm:gap-4">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <div className="w-10 h-10 sm:w-11 sm:h-11 bg-white p-0.5 rounded-full shadow-sm shrink-0 overflow-hidden border-2 border-[#7EC79F]">
                <img src="/afa-logo.png" alt="Alegria Farmers Association logo" className="w-full h-full object-contain block rounded-full" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                  <h1 className="text-[13px] sm:text-base md:text-lg font-extrabold tracking-tight text-white uppercase font-display leading-tight truncate">
                    Alegria Farmers Association
                  </h1>
                  <span className="hidden sm:inline-flex text-[10px] bg-[#2D6A4F] text-[#FFF0C2] px-2 py-0.5 rounded-full border border-[#7EC79F]/30 font-extrabold font-mono shrink-0">
                    FAMS Member
                  </span>
                </div>
                <p className="brand-subtitle text-xs text-[#D6EFD9] font-medium truncate">
                  FAMS • Member Portal • Tuburan, Cebu
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
              <button
                id="header-member-approved-ledger-btn"
                type="button"
                onClick={() => setShowApprovedLedgerModal(true)}
                className="bg-[#1E4D38] hover:bg-[#2D6A4F] text-white border border-[#95D5B2]/50 px-2.5 sm:px-3 py-2 rounded-xl font-bold text-xs cursor-pointer flex items-center gap-1.5 shrink-0 shadow-sm transition-colors"
                title="View Auditor-Verified & President-Approved Financial Transactions"
              >
                <Coins className="w-4 h-4 shrink-0 text-[#FFD166]" aria-hidden="true" />
                <span className="hidden md:inline tracking-wide">Approved Ledger</span>
                <span className="text-[11px] font-semibold font-mono bg-[#0B2219] text-[#E9F5EE] border border-[#95D5B2]/30 px-1.5 py-0.5 rounded-full">
                  {transactions.filter(tx => tx.auditedStatus === 'Audited' && tx.presidentApprovalStatus === 'Approved').length}
                </span>
              </button>
              <div className="hidden md:block">
                <OfflineIndicator dbStatus={dbStatus} />
              </div>
              <div className="hidden sm:flex items-center gap-2 bg-[#0F2D24]/80 px-2.5 py-1 rounded-xl border border-[#7EC79F]/30">
                <div className="w-7 h-7 rounded-lg bg-[#FFF0C2] text-[#163327] font-mono font-extrabold flex items-center justify-center text-xs shrink-0 uppercase overflow-hidden">
                  {currentUser?.avatarUrl ? (
                    <img src={currentUser.avatarUrl} alt={currentUser.name} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                  ) : (
                    currentUser?.name.substring(0, 2)
                  )}
                </div>
                <div className="text-left min-w-0 leading-tight">
                  <span className="block text-xs font-extrabold text-white truncate max-w-[120px] md:max-w-[160px]">{currentUser?.name}</span>
                  <span className="block text-[10px] text-[#D6EFD9] font-semibold truncate max-w-[120px]">
                    {currentUser?.farmLocation || 'Tuburan, Cebu'}
                  </span>
                </div>
              </div>
              <button
                id="header-member-logout-btn"
                type="button"
                onClick={handleLogout}
                className="btn-bevel-terracotta px-2.5 sm:px-3.5 py-2 rounded-xl font-extrabold text-xs cursor-pointer flex items-center gap-1.5 shrink-0"
                title="Sign out of member portal"
                aria-label="Logout"
              >
                <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Logout</span>
              </button>
            </div>
          </div>
          <div className="hero-banig-border !h-[6px]" aria-hidden="true" />
        </header>

        <Suspense fallback={null}>
          {currentUser.mustChangePassword && (
            <PasswordChangePrompt
              user={currentUser}
              forced
              onSubmit={handleChangeOwnPassword}
            />
          )}
          {!currentUser.mustChangePassword && !dismissedPasswordWarningFor && currentUser.passwordChangedAt && (() => {
            const expiry = getPasswordExpiryStatus(currentUser.passwordChangedAt);
            return expiry.warning ? <PasswordChangePrompt user={users.find((candidate) => candidate.id === currentUser.id) || currentUser} forced={false} warningDays={expiry.daysRemaining} onSubmit={handleChangeOwnPassword} onClose={() => setDismissedPasswordWarningFor(currentUser.id)} /> : null;
          })()}
        </Suspense>
        <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6">
          {isLoadingPostLogin && activeMembers.length === 0 && activeTransactions.length === 0 ? (
            <DashboardSkeleton variant="member" />
          ) : (
            <>
              {isLoadingPostLogin && (
                <div role="status" aria-live="polite" className="mb-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-[#EAF4EC] px-3.5 py-2 text-xs font-bold text-[#1B4332]">
                  <Loader2 className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />
                  <span>Loading latest association records from database…</span>
                </div>
              )}
              <Suspense fallback={<DashboardSkeleton variant="member" />}>
            <MemberDashboard
              currentUser={currentUser}
              onUpdateProfile={handleUpdateProfile}
              onLogout={handleLogout}
              toast={showToastMessage}
              announcements={activeAnnouncements}
              livestockIgpState={activeLivestockIgp}
              members={activeMembers}
              onSubmitEggHarvest={handleSubmitEggHarvest}
              onUpdateEggHarvestStatus={handleUpdateEggHarvestStatus}
              onAddMortality={handleAddLivestockMortality}
              products={activeProducts}
              activities={activeActivities}
              users={activeUsers}
              membershipPayments={membershipPayments}
              duesAmount={duesAmount}
              onOpenApprovedLedger={() => setShowApprovedLedgerModal(true)}
              approvedTransactionsCount={
                activeTransactions.filter(tx => tx.auditedStatus === 'Audited' && tx.presidentApprovalStatus === 'Approved').length
              }
            />
              </Suspense>
            </>
          )}
        </main>

        {showApprovedLedgerModal && (
          <Suspense fallback={null}>
            <ApprovedTransactionsModal
              isOpen={showApprovedLedgerModal}
              onClose={() => setShowApprovedLedgerModal(false)}
              transactions={activeTransactions}
              activities={activeActivities}
              meetings={activeMeetings}
            />
          </Suspense>
        )}

        {toast && (
          <div className="fixed bottom-20 md:bottom-6 right-4 left-4 sm:left-auto z-50 flex justify-center sm:justify-end pointer-events-none">
            <div className={`pointer-events-auto flex items-center gap-2 px-4 py-3 rounded-2xl shadow-2xl border text-sm font-extrabold max-w-sm ${toast.type === 'success'
              ? 'bg-[#1B4332] text-[#D8F3DC] border-[#7EC79F]/40'
              : toast.type === 'warning'
                ? 'bg-amber-900 text-amber-100 border-amber-500'
                : toast.type === 'error'
                  ? 'bg-rose-950 text-rose-100 border-rose-500'
                  : 'bg-white text-[#1B4332] border-[#1B4332]/20'
              }`}>
              {toast.type === 'success' && <CheckCircle className="w-5 h-5 text-[#F4C76D] shrink-0" />}
              {toast.type === 'warning' && <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0" />}
              <span>{toast.message}</span>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div id="application-root" className="min-h-screen bg-[#F3FAF5] text-[#163327] flex flex-col font-sans antialiased lg:pl-72">

      {/* GLOBAL TOAST NOTIFICATION BANNER */}
      {toast && (
        <div className="fixed bottom-20 md:bottom-6 right-4 left-4 sm:left-auto z-50 flex justify-center sm:justify-end pointer-events-none">
          <div className={`pointer-events-auto flex items-center gap-2 px-4 py-3 rounded-2xl shadow-2xl border text-sm font-extrabold max-w-sm ${toast.type === 'success'
            ? 'bg-[#1B4332] text-[#D8F3DC] border-[#7EC79F]/40'
            : toast.type === 'warning'
              ? 'bg-amber-900 text-amber-100 border-amber-500'
              : toast.type === 'error'
                ? 'bg-rose-950 text-rose-100 border-rose-500'
                : 'bg-white text-[#1B4332] border-[#1B4332]/20'
            }`}>
            {toast.type === 'success' && <CheckCircle className="w-5 h-5 text-[#F4C76D] shrink-0" />}
            {toast.type === 'warning' && <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0" />}
            <span>{toast.message}</span>
          </div>
        </div>
      )}
      <Suspense fallback={null}>
        {currentUser.mustChangePassword && (
          <PasswordChangePrompt
            user={currentUser}
            forced
            onSubmit={handleChangeOwnPassword}
          />
        )}
        {!currentUser.mustChangePassword && !dismissedPasswordWarningFor && currentUser.passwordChangedAt && (() => {
          const expiry = getPasswordExpiryStatus(currentUser.passwordChangedAt);
          return expiry.warning ? <PasswordChangePrompt user={users.find((candidate) => candidate.id === currentUser.id) || currentUser} forced={false} warningDays={expiry.daysRemaining} onSubmit={handleChangeOwnPassword} onClose={() => setDismissedPasswordWarningFor(currentUser.id)} /> : null;
        })()}
      </Suspense>

      {/* COMPACT STICKY DIMENSIONAL HEADER FOR OFFICER SUITE */}
      <header className="app-header-forest shrink-0 text-white no-print">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-[62px] sm:h-[68px] flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="lg:hidden w-10 h-10 bg-white p-0.5 rounded-full shadow-sm shrink-0 overflow-hidden border-2 border-[#7EC79F]">
              <img src="/afa-logo.png" alt="Alegria Farmers Association logo" className="w-full h-full object-contain block rounded-full" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                <h1 className="text-[13px] sm:text-base md:text-lg font-extrabold tracking-tight text-white uppercase font-display leading-tight truncate">
                  Alegria Farmers Association
                </h1>
              </div>
              <p className="brand-subtitle text-xs text-[#D6EFD9] font-medium truncate">
                {getPrimaryRoleDashboardLabel(currentRole)} • Barangay Alegria, Tuburan
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button
              id="header-officer-approved-ledger-btn"
              type="button"
              onClick={() => setShowApprovedLedgerModal(true)}
              className="bg-[#2D6A4F] hover:bg-[#40916C] text-[#FFF0C2] border border-[#7EC79F]/40 px-2.5 sm:px-3 py-2 rounded-xl font-extrabold text-xs cursor-pointer flex items-center gap-1.5 shrink-0 transition-colors"
              title="View Auditor-Verified & President-Approved Financial Transactions"
            >
              <Coins className="w-4 h-4 shrink-0 text-[#F4C76D]" aria-hidden="true" />
              <span className="hidden xl:inline">Approved Ledger</span>
              <span className="text-[10px] font-mono bg-[#0F2D24] text-[#D6EFD9] px-1.5 py-0.5 rounded-full">
                {transactions.filter(tx => tx.auditedStatus === 'Audited' && tx.presidentApprovalStatus === 'Approved').length}
              </span>
            </button>
            <div className="hidden sm:block">
              <OfflineIndicator dbStatus={dbStatus} />
            </div>
            {/* Active officer chip */}
            <div className="hidden md:flex items-center gap-2 bg-[#0F2D24]/80 px-2.5 py-1 rounded-xl border border-[#7EC79F]/30 shrink-0">
              <div className="w-7 h-7 rounded-lg bg-[#FFF0C2] text-[#163327] font-mono font-extrabold flex items-center justify-center text-xs shrink-0 uppercase overflow-hidden">
                {currentUser?.avatarUrl ? (
                  <img src={currentUser.avatarUrl} alt={currentUser.name} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                ) : (
                  currentUser?.name.substring(0, 2)
                )}
              </div>
              <div className="text-left min-w-0 leading-tight">
                <span className="block text-xs font-extrabold text-white truncate max-w-[140px]">{currentUser?.name}</span>
                <span className="block text-[10px] text-[#D6EFD9] font-bold uppercase tracking-wide truncate">
                  {currentUser?.role.replace('_', ' ')}
                </span>
              </div>
            </div>
            <button
              id="header-officer-logout-btn"
              type="button"
              onClick={handleLogout}
              className="lg:hidden btn-bevel-terracotta px-2.5 sm:px-3 py-2 rounded-xl font-extrabold text-xs cursor-pointer flex items-center gap-1.5 shrink-0"
              title="Sign out of administration suite"
              aria-label="Logout"
            >
              <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
        <div className="hero-banig-border !h-[6px]" aria-hidden="true" />
      </header>

      {/* PERMANENT LEFT SIDEBAR NAVIGATION (Desktop 1024px+) */}
      {!guestMode && currentUser && (currentUser.role as string) !== 'Member' && (
        <aside
          id="officer-left-sidebar"
          className="hidden lg:flex fixed inset-y-0 left-0 z-40 w-72 flex-col app-sidebar-dimensional text-white no-print"
        >
          {/* FAMS Brand Header in Sidebar */}
          <div className="px-5 py-4 border-b border-white/10 flex items-center gap-3">
            <div className="w-11 h-11 bg-white p-0.5 rounded-full shadow-md shrink-0 overflow-hidden border-2 border-[#7EC79F]">
              <img src="/afa-logo.png" alt="Alegria Farmers Association logo" className="w-full h-full object-contain block rounded-full" />
            </div>
            <div className="min-w-0 text-left">
              <span className="block font-display text-sm font-bold text-white leading-tight truncate">
                AFA • FAMS Portal
              </span>
              <span className="block text-[11px] font-bold text-[#FFF0C2] uppercase tracking-wider truncate">
                {currentUser?.role.replace('_', ' ')}
              </span>
            </div>
          </div>

          {/* Navigation */}
          <nav className="flex-1 overflow-y-auto px-3 pt-4 pb-4 space-y-1" aria-label="Officer navigation">
            <p className="px-3 pb-1 text-[11px] font-extrabold uppercase tracking-wider text-[#95D5B2]">Main Views</p>
            {([
              { tab: 'tasks' as const, label: getPrimaryRoleDashboardLabel(currentRole), icon: ShieldCheck },
              { tab: 'livestock' as const, label: 'IGP Tracker', icon: Briefcase },
              { tab: 'announcements' as const, label: 'Announcements Board', icon: Megaphone },
              { tab: 'member-view' as const, label: 'Member Portal & ID', icon: Users },
              { tab: 'products' as const, label: 'Products Catalog', icon: ShoppingBag }
            ]).map(({ tab, label, icon: Icon }) => {
              const isActive = officerTab === tab;
              return (
                <button
                  key={tab}
                  id={`sidebar-nav-${tab}`}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => {
                    setOfficerTab(tab);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-bold text-left transition-all cursor-pointer border ${isActive
                    ? 'bg-[#D6EFD9] text-[#1B4332] border-[#7EC79F] shadow-md'
                    : 'bg-transparent text-[#D6EFD9] border-transparent hover:bg-white/10 hover:text-white'
                    }`}
                >
                  <Icon className={`w-4.5 h-4.5 shrink-0 ${isActive ? 'text-[#1B4332]' : 'text-[#95D5B2]'}`} />
                  <span className="truncate">{label}</span>
                  {isActive && <span className="ml-auto w-2 h-2 rounded-full bg-[#C2410C] shrink-0" aria-hidden="true" />}
                </button>
              );
            })}

            <p className="px-3 pt-4 pb-1 text-[11px] font-extrabold uppercase tracking-wider text-[#95D5B2]">System</p>


            <button
              id="sidebar-nav-logout"
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-bold text-left bg-rose-950/50 text-rose-100 border border-rose-700/40 hover:bg-rose-900 hover:text-white transition-all cursor-pointer mt-2"
              title="Sign out of administration suite"
            >
              <LogOut className="w-4.5 h-4.5 shrink-0 text-rose-300" />
              <span className="truncate">Logout</span>
            </button>
          </nav>

          {/* Footer status */}
          <div className="px-5 py-3.5 border-t border-white/10 bg-[#0B221B]/60">
            <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#D6EFD9]">
              <span className="flex items-center gap-2 min-w-0">
                <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${dbStatus.connected ? 'bg-emerald-400' : 'bg-[#F4C76D]'}`} aria-hidden="true" />
                <span className="truncate">{dbStatus.checking ? 'Checking database…' : dbStatus.connected ? 'Supabase Live' : 'Local Storage'}</span>
              </span>
              <span className="font-mono text-[10px] text-[#95D5B2] shrink-0">DOLE #2315</span>
            </div>
          </div>
        </aside>
      )}

      {/* MAIN LAYOUT BODY */}
      <main className="flex-1 px-3 sm:px-5 lg:px-6 py-4 sm:py-5 overflow-y-auto">
        <div className="max-w-7xl mx-auto space-y-4 sm:space-y-5">

          {/* OFFICER TABLET TAB BAR (768px-1023px — mobile uses bottom dock, desktop uses left sidebar) */}
          <nav aria-label="Officer tablet navigation" className="hidden md:block lg:hidden dim-card rounded-2xl p-2 no-print">
            <div className="grid grid-cols-5 gap-1.5">
              {([
                { id: 'officer-tasks-tab-btn', tab: 'tasks' as const, label: getPrimaryRoleDashboardLabel(currentRole), icon: ShieldCheck },
                { id: 'officer-livestock-tab-btn', tab: 'livestock' as const, label: 'IGP Tracker', icon: Briefcase },
                { id: 'officer-announcements-tab-btn', tab: 'announcements' as const, label: 'Notices', icon: Megaphone },
                { id: 'officer-member-view-tab-btn', tab: 'member-view' as const, label: 'My Member ID', icon: Users },
                { id: 'officer-products-tab-btn', tab: 'products' as const, label: 'Market', icon: ShoppingBag }
              ]).map(({ id, tab, label, icon: Icon }) => {
                const isActive = officerTab === tab;
                return (
                  <button
                    key={tab}
                    id={id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => {
                      setOfficerTab(tab);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className={`px-3 py-2.5 text-xs font-extrabold transition-all flex items-center justify-center gap-1.5 rounded-xl border cursor-pointer min-w-0 ${isActive
                      ? 'bg-[#D6EFD9] border-[#1B4332]/30 text-[#1B4332] shadow-xs'
                      : 'border-transparent text-[#455C50] hover:text-[#1B4332] hover:bg-[#FAF8F5]'
                      }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{label}</span>
                  </button>
                );
              })}
            </div>
          </nav>

          {isLoadingPostLogin && activeMembers.length === 0 && activeTransactions.length === 0 ? (
            <DashboardSkeleton variant="officer" />
          ) : (
            <>
              {isLoadingPostLogin && (
                <div role="status" aria-live="polite" className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-[#EAF4EC] px-3.5 py-2 text-xs font-bold text-[#1B4332]">
                  <Loader2 className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />
                  <span>Loading latest association records from database…</span>
                </div>
              )}
              <Suspense fallback={<DashboardSkeleton variant="officer" />}>
            {officerTab === 'tasks' && (
              /* ACTIVE VIEW WRAPPER */
              <div id="officer-dashboard-window" className="dim-card p-3.5 sm:p-5 lg:p-6 rounded-3xl text-[#163327]">
                {/* President & Vice President View */}
                {(currentRole === 'President' || currentRole === 'Vice_President') && (
                  <ExecutiveView
                    members={members}
                    meetings={meetings}
                    resolutions={resolutions}
                    onApproveResolution={currentRole === 'President' || hasDelegatedRecordApproval ? handleApproveResolution : undefined}
                    transactions={transactions}
                    logs={logs}
                    currentRole={currentRole}
                    currentUserId={currentUser?.id}
                    onUpdateLogs={(newLogs) => {
                      setLogs(newLogs);
                      updateStorage('bafa_logs', newLogs);
                    }}
                    users={users}
                    onAddOfficer={handleAddOfficer}
                    onToggleArchiveUser={currentRole === 'President' ? handleToggleArchiveUser : undefined}
                    onDeleteUser={currentRole === 'President' ? handleDeleteUser : undefined}
                    onUpdateUserRole={handleUpdateUserRole}
                    announcements={announcements}
                    products={products}
                    achievements={achievements}
                    inventory={inventory}
                    onToggleArchiveMember={currentRole === 'President' ? handleToggleArchiveMember : undefined}
                    onDeleteMember={currentRole === 'President' ? handleDeleteMember : undefined}
                    onToggleArchiveMeeting={currentRole === 'President' ? handleToggleArchiveMeeting : undefined}
                    onDeleteMeeting={currentRole === 'President' ? handleDeleteMeeting : undefined}
                    onToggleArchiveResolution={currentRole === 'President' ? handleToggleArchiveResolution : undefined}
                    onDeleteResolution={currentRole === 'President' ? handleDeleteResolution : undefined}
                    onToggleArchiveTransaction={currentRole === 'President' ? handleToggleArchiveTransaction : undefined}
                    onDeleteTransaction={currentRole === 'President' ? handleDeleteTransaction : undefined}
                    onToggleArchiveFund={currentRole === 'President' ? handleToggleArchiveFund : undefined}
                    onDeleteFund={currentRole === 'President' ? handleDeleteFund : undefined}
                    onToggleArchiveAnnouncement={currentRole === 'President' ? handleToggleArchiveAnnouncement : undefined}
                    onDeleteAnnouncement={currentRole === 'President' ? handleDeleteAnnouncement : undefined}
                    onToggleArchiveActivity={currentRole === 'President' ? handleToggleArchiveActivity : undefined}
                    onDeleteActivity={currentRole === 'President' ? handleDeleteActivity : undefined}
                    onToggleArchiveAchievement={currentRole === 'President' ? handleToggleArchiveAchievement : undefined}
                    onDeleteAchievement={currentRole === 'President' ? handleDeleteAchievement : undefined}
                    onToggleArchiveProduct={currentRole === 'President' ? handleToggleArchiveProduct : undefined}
                    onDeleteProduct={currentRole === 'President' ? handleDeleteProduct : undefined}
                    onToggleArchiveInventory={currentRole === 'President' ? handleToggleArchiveInventoryItem : undefined}
                    onDeleteInventory={currentRole === 'President' ? handleDeleteInventoryItem : undefined}
                    onToggleArchiveIgpExpense={currentRole === 'President' ? handleToggleArchivePigExpense : undefined}
                    onDeleteIgpExpense={currentRole === 'President' ? handleDeletePigExpense : undefined}
                    onToggleArchiveIgpSale={currentRole === 'President' ? handleToggleArchiveHogSale : undefined}
                    onDeleteIgpSale={currentRole === 'President' ? handleDeleteHogSale : undefined}
                    onToggleArchiveIgpHandler={currentRole === 'President' ? handleToggleArchiveProjectHandler : undefined}
                    onDeleteIgpHandler={currentRole === 'President' ? handleDeleteProjectHandler : undefined}
                    onResetPassword={currentRole === 'President' || hasDelegatedPasswordChange ? handleResetPassword : undefined}
                    onResetMfa={handleResetMfa}
                    onPresidentTurnover={handlePresidentTurnover}
                    onOpenReportModal={() => setShowReportModal(true)}
                    onDownloadBackup={currentRole === 'President' ? handleDownloadSystemBackup : undefined}
                    onRestoreBackup={currentRole === 'President' ? handleRestoreSystemBackup : undefined}
                    onVerifyAdminPassword={handleVerifyAdminPassword}
                    activities={activities}
                    livestockIgp={livestockIgp}
                    funds={funds}
                    onApproveMeetingMinutes={currentRole === 'President' || hasDelegatedRecordApproval ? handleApproveMeetingMinutes : undefined}
                    onReturnMeetingMinutes={currentRole === 'President' || hasDelegatedRecordApproval ? handleReturnMeetingMinutes : undefined}
                    onPresidentReturnTransaction={currentRole === 'President' || hasDelegatedRecordApproval ? handlePresidentReturnTransaction : undefined}
                    onPresidentApproveTransaction={currentRole === 'President' || hasDelegatedRecordApproval ? handlePresidentApproveTransaction : undefined}
                    onPresidentApproveTransactionsBatch={currentRole === 'President' || hasDelegatedRecordApproval ? handlePresidentApproveTransactionsBatch : undefined}
                    delegationRequests={delegationRequests}
                    isOnline={isOnline}
                    isRefreshingDelegations={isRefreshingDelegations}
                    onRefreshDelegations={handleRefreshDelegations}
                    onRequestDelegation={handleRequestDelegation}
                    onReviewDelegation={handleReviewDelegation}
                    onRevokeDelegation={handleRevokeDelegation}
                    membershipPayments={membershipPayments}
                    membershipYear={new Date().getFullYear()}
                    onUpdateUser={(updatedUser) => {
                      const exists = users.some(u => u.id === updatedUser.id || u.username.toLowerCase() === updatedUser.username.toLowerCase());
                      const updated = exists
                        ? users.map(u => (u.id === updatedUser.id || u.username.toLowerCase() === updatedUser.username.toLowerCase()) ? { ...u, ...updatedUser } : u)
                        : [...users, updatedUser];
                      setUsers(updated);
                      updateStorage('bafa_users', updated);
                      if (currentUser?.id === updatedUser.id || currentUser?.username.toLowerCase() === updatedUser.username.toLowerCase()) {
                        const nextCurrent = { ...currentUser, ...updatedUser };
                        setCurrentUser(nextCurrent);
                        updateStorage('bafa_current_user', nextCurrent);
                      }
                      if (isOnline) {
                        pushAllDataToCloud({ users: updated }, { silent: true, source: 'User Updated' });
                      } else {
                        addToSyncQueue('update', 'user', updatedUser);
                      }
                      showToastMessage(
                        updatedUser.mfaEnabled
                          ? 'Two-factor authentication (2FA) is now required for the President account.'
                          : 'Two-factor authentication requirement disabled.',
                        'info'
                      );
                    }}
                  />
                )}

                {currentRole === 'Board_Member' && (
                  <BoardMemberView
                    resolutions={activeResolutions}
                    currentUser={currentUser!}
                    onAddResolution={handleAddResolution}
                  />
                )}

                {/* Secretary View */}
                {(currentRole === 'Secretary' || currentRole === 'Assistant_Secretary') && (
                  <SecretaryView
                    members={members}
                    pendingMembers={pendingMembers}
                    users={users}
                    currentUser={currentUser!}
                    currentRole={currentRole}
                    membershipPayments={membershipPayments}
                    membershipYear={currentMembershipYear}
                    onAddMember={async (memberData, loginCredentials) => {
                      if (loginCredentials && users.some((user) => user.username.toLowerCase() === loginCredentials.username.toLowerCase())) {
                        showToastMessage('That username is already in use.', 'error');
                        return { saved: false, accountCreated: false };
                      }
                      return handleAddMember(memberData, loginCredentials);
                    }}
                    onUpdateMember={handleUpdateMember}
                    onUpdateMemberStatus={handleUpdateMemberStatus}
                    onToggleArchiveMember={handleToggleArchiveMember}
                    onDeletePendingMember={handleDeletePendingMember}
                    onApproveMemberRegistration={handleApproveMemberRegistration}
                    onManageMemberLogin={handleManageMemberLogin}
                    onResetMemberPassword={handleResetPassword}
                    meetings={meetings}
                    onAddMeeting={handleAddMeeting}
                    onUpdateMeeting={handleUpdateMeeting}
                    onToggleArchiveMeeting={handleToggleArchiveMeeting}
                    resolutions={resolutions}
                    onAddResolution={handleAddResolution}
                    onToggleArchiveResolution={handleToggleArchiveResolution}
                    isOnline={isOnline}
                    onOpenReportModal={() => setShowReportModal(true)}
                  />
                )}

                {(currentRole === 'Treasurer' || currentRole === 'Assistant_Treasurer') && (
                  <TreasurerView
                    transactions={transactions}
                    activities={activeActivities}
                    meetings={activeMeetings}
                    funds={funds}
                    livestockIgp={activeLivestockIgp}
                    inventory={activeInventory}
                    onAddTransaction={handleAddTransaction}
                    onSubmitReceipt={handleSubmitTransactionReceipt}
                    onToggleArchiveTransaction={handleToggleArchiveTransaction}
                    onAddFund={handleAddFund}
                    onUpdateFund={handleUpdateFund}
                    onToggleArchiveFund={handleToggleArchiveFund}
                    onOpenReportModal={() => setShowReportModal(true)}
                    users={activeUsers}
                    currentUser={currentUser!}
                    currentRole={currentRole}
                    members={activeMembers}
                    pendingMembers={pendingMembers}
                    membershipPayments={membershipPayments}
                    membershipYearSnapshots={membershipYearSnapshots}
                    duesAmount={duesAmount}
                    onRecordMembershipPayment={handleRecordMembershipPayment}
                    onVoidMembershipPayment={handleVoidMembershipPayment}
                    onCloseMembershipYear={handleCloseMembershipYear}
                    onUpdateDuesAmount={handleUpdateDuesAmount}
                  />
                )}

                {currentRole === 'Auditor' && (
                  <AuditorView
                    transactions={activeTransactions}
                    activities={activeActivities}
                    meetings={activeMeetings}
                    livestockIgp={activeLivestockIgp}
                    onAuditTransaction={handleAuditTransaction}
                    onAuditTransactionsBatch={handleAuditTransactionsBatch}
                    onSubmitReceipt={handleSubmitTransactionReceipt}
                    onOpenReportModal={() => setShowReportModal(true)}
                    inventory={activeInventory}
                    products={activeProducts}
                    onUpdateInventory={handleUpdateInventoryItem}
                    onPublishRentalProduct={handlePublishRentalProduct}
                    auditorName={`Auditor (${getOfficerName('Auditor')})`}
                    users={activeUsers}
                  />
                )}

                {/* PIO View */}
                {currentRole === 'PIO' && (
                  <PioView
                    currentRole={currentRole}
                    announcements={announcements}
                    activities={activities}
                    achievements={achievements}
                    onAddAnnouncement={handleAddAnnouncement}
                    onToggleArchiveAnnouncement={handleToggleArchiveAnnouncement}
                    onAddAchievement={handleAddAchievement}
                    onToggleArchiveAchievement={handleToggleArchiveAchievement}
                    onAddActivity={handleAddActivity}
                    onUpdateActivity={handleUpdateActivity}
                    onToggleArchiveActivity={handleToggleArchiveActivity}
                    onOpenReportModal={() => setShowReportModal(true)}
                  />
                )}

              </div>
            )}

            {officerTab === 'livestock' && (
              <div id="officer-livestock-window" className="dim-card p-3.5 sm:p-5 lg:p-6 rounded-3xl text-[#163327] text-left">
                <LivestockMonitor
                  state={livestockIgp}
                  funds={funds.filter(f => !f.isArchived)}
                  members={activeMembers}
                  meetings={activeMeetings}
                  membershipPayments={membershipPayments}
                  membershipYear={currentMembershipYear}
                  onAddExpense={handleAddPigExpense}
                  onUpdateExpense={handleUpdatePigExpense}
                  onToggleArchiveExpense={handleToggleArchivePigExpense}
                  onDeleteExpense={currentRole === 'President' ? handleDeletePigExpense : undefined}
                  onAddSale={handleAddHogSale}
                  onUpdateSale={handleUpdateHogSale}
                  onToggleArchiveSale={handleToggleArchiveHogSale}
                  onDeleteSale={currentRole === 'President' ? handleDeleteHogSale : undefined}
                  onSubmitEggHarvest={handleSubmitEggHarvest}
                  onUpdateEggHarvestStatus={handleUpdateEggHarvestStatus}
                  onAddMortality={handleAddLivestockMortality}
                  onAddHandler={handleAddProjectHandler}
                  onToggleHandlerStatus={handleToggleProjectHandlerStatus}
                  onToggleArchiveHandler={handleToggleArchiveProjectHandler}
                  onDeleteHandler={currentRole === 'President' ? handleDeleteProjectHandler : undefined}
                  isAuditor={currentRole === 'Auditor'}
                  isPresident={currentRole === 'President'}
                  onAddProduce={handleAddProduce}
                  onDeleteProduce={handleDeleteProduce}
                  isTreasurerOrOfficer={['Auditor', 'Treasurer', 'Assistant_Treasurer', 'President', 'Vice_President'].includes(currentRole || '')}
                  isTreasurer={currentRole === 'Treasurer' || currentRole === 'Assistant_Treasurer'}
                  canManageProjects={canManageIgpProjects}
                  currentUser={currentUser!}
                  isOfficerMode={true}
                  users={activeUsers}
                  closedYears={livestockIgp.closedYears || [2025]}
                  onCloseDecemberBook={handleCloseDecemberBook}
                />
              </div>
            )}

            {officerTab === 'products' && (
              <div id="officer-products-window" className="w-full">
                <ProductManagementModal
                  products={products}
                  currentRole={currentRole}
                  onAddProduct={handleAddProduct}
                  onUpdateProduct={handleUpdateProduct}
                  onToggleArchiveProduct={handleToggleArchiveProduct}
                  onDeleteProduct={currentRole === 'President' ? handleDeleteProduct : undefined}
                  onClose={() => setOfficerTab('tasks')}
                  users={activeUsers}
                  members={activeMembers}
                  membershipPayments={membershipPayments}
                  membershipYear={currentMembershipYear}
                />
              </div>
            )}

            {officerTab === 'announcements' && (
              <div id="officer-announcements-window" className="dim-card p-3.5 sm:p-5 lg:p-6 rounded-3xl text-[#163327]">
                {/* President, PIO, or a Vice President with active content delegation can publish announcements & activities. */}
                {currentRole === 'President' || currentRole === 'PIO' || hasDelegatedContentPosting ? (
                  <PioView
                    currentRole={currentRole}
                    announcements={announcements}
                    activities={activities}
                    achievements={achievements}
                    onAddAnnouncement={handleAddAnnouncement}
                    onToggleArchiveAnnouncement={handleToggleArchiveAnnouncement}
                    onDeleteAnnouncement={currentRole === 'President' ? handleDeleteAnnouncement : undefined}
                    onAddAchievement={handleAddAchievement}
                    onToggleArchiveAchievement={handleToggleArchiveAchievement}
                    onDeleteAchievement={currentRole === 'President' ? handleDeleteAchievement : undefined}
                    onAddActivity={handleAddActivity}
                    onUpdateActivity={handleUpdateActivity}
                    onToggleArchiveActivity={handleToggleArchiveActivity}
                    onDeleteActivity={currentRole === 'President' ? handleDeleteActivity : undefined}
                    postedByName={
                      currentRole === 'President'
                        ? `President (${currentUser?.name || 'AFA President'})`
                        : currentRole === 'PIO'
                          ? `PIO (${currentUser?.name || 'AFA PIO'})`
                          : `Vice President (${currentUser?.name || 'AFA Vice President'})`
                    }
                    activityOrganizerName={
                      currentRole === 'President'
                        ? `President (${currentUser?.name || 'AFA President'})`
                        : currentRole === 'PIO'
                          ? `PIO (${currentUser?.name || 'AFA PIO'})`
                          : `Vice President (${currentUser?.name || 'AFA Vice President'})`
                    }
                    postingOnly={currentRole === 'Vice_President'}
                  />
                ) : (
                  <AnnouncementDashboard
                    announcements={activeAnnouncements}
                    isOfficerMode={false}
                  />
                )}
              </div>
            )}

            {officerTab === 'member-view' && (
              <div id="officer-member-view-window" className="dim-card-warm text-[#163327] p-3.5 sm:p-5 lg:p-6 rounded-3xl space-y-4">
                <div className="dim-card-mint rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 bg-[#1B4332] text-[#FFF0C2] rounded-xl shadow-xs">
                      <Users className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="font-display text-base sm:text-lg font-bold text-[#1B4332]">My Member Dashboard & ID</h2>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setOfficerTab('tasks');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="btn-bevel-forest px-4 py-2 text-xs font-extrabold rounded-xl flex items-center gap-1.5 cursor-pointer"
                  >
                    <img src="/afa-logo.png" alt="Alegria Farmers Association logo" className="w-6 h-6 object-contain rounded-full bg-white shrink-0" />
                    <span>Back to Dashboard</span>
                  </button>
                </div>

                <MemberDashboard
                  currentUser={currentUser!}
                  onUpdateProfile={handleUpdateProfile}
                  onLogout={handleLogout}
                  toast={showToastMessage}
                  announcements={activeAnnouncements}
                  livestockIgpState={activeLivestockIgp}
                  members={activeMembers}
                  onSubmitEggHarvest={handleSubmitEggHarvest}
                  onUpdateEggHarvestStatus={handleUpdateEggHarvestStatus}
                  onAddMortality={handleAddLivestockMortality}
                  products={activeProducts}
                  activities={activeActivities}
                  users={activeUsers}
                  membershipPayments={membershipPayments}
                  duesAmount={duesAmount}
                  onOpenApprovedLedger={() => setShowApprovedLedgerModal(true)}
                  approvedTransactionsCount={
                    activeTransactions.filter(tx => tx.auditedStatus === 'Audited' && tx.presidentApprovalStatus === 'Approved').length
                  }
                />
              </div>
            )}

            {/* OFFLINE SYNC QUEUE MANAGEMENT SCREEN (Always available to monitor) */}
            <div id="sync-queue-panel-window">
              <SyncQueuePanel
                queue={syncQueue}
                isOnline={isOnline}
                hasPendingCloudSync={hasPendingCloudSync}
                onSync={handleSynchronize}
                isSyncing={isSyncing}
                onClearQueue={handleClearQueue}
                onRemoveItem={handleRemoveQueueItem}
              />
            </div>
          </Suspense>
            </>
          )}

        </div>
      </main>

      {/* OFFICER REPORT & EXPORT MODAL */}
      {showReportModal && (
        <Suspense fallback={null}>
          <OfficerReportModal
            currentRole={currentRole}
            users={activeUsers}
            members={activeMembers}
            meetings={activeMeetings}
            resolutions={activeResolutions}
            transactions={activeTransactions}
            announcements={activeAnnouncements}
            activities={activeActivities}
            achievements={activeAchievements}
            inventory={activeInventory}
            products={activeProducts}
            logs={logs}
            funds={funds.filter(f => !f.isArchived)}
            livestockIgp={activeLivestockIgp}
            delegationRequests={delegationRequests}
            membershipPayments={membershipPayments}
            onClose={() => setShowReportModal(false)}
            onDownloadBackup={currentRole === 'President' ? handleDownloadSystemBackup : undefined}
          />
        </Suspense>
      )}

      {/* PRESIDENT'S LETTERHEAD REPORT (print / save as PDF) — UNIFIED EXECUTIVE SUMMARY:
          no financial statements; those are the Treasurer's exclusive export. */}
      {showPresidentReport && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/70 p-4 print-modal-shell">
          <div className="mx-auto max-w-[210mm] print-modal-shell">
            <button
              type="button"
              onClick={() => setShowPresidentReport(false)}
              className="mb-3 w-full rounded-xl bg-white px-4 py-2 text-sm font-black text-[#1B4332] shadow hover:bg-slate-100 cursor-pointer no-print print:hidden"
            >
              ✕ Close Report
            </button>
            <Suspense fallback={<div className="p-8 text-center text-white font-bold">Loading report...</div>}>
              <PresidentReport
                data={buildReportData({
                  year: new Date().getFullYear(),
                  users: activeUsers,
                  members: activeMembers,
                  meetings: activeMeetings,
                  resolutions: activeResolutions,
                  transactions: activeTransactions,
                  announcements: activeAnnouncements,
                  activities: activeActivities,
                  achievements: activeAchievements,
                  inventory: activeInventory,
                  products: activeProducts,
                  livestockIgp: activeLivestockIgp,
                  delegationRequests,
                  membershipPayments,
                })}
              />
            </Suspense>
          </div>
        </div>
      )}

      {/* PRODUCT MANAGEMENT MODAL */}
      {showProductModal && (
        <Suspense fallback={null}>
          <ProductManagementModal
            products={products}
            currentRole={currentRole}
            onAddProduct={handleAddProduct}
            onUpdateProduct={handleUpdateProduct}
            onToggleArchiveProduct={handleToggleArchiveProduct}
            onDeleteProduct={currentRole === 'President' ? handleDeleteProduct : undefined}
            onClose={() => setShowProductModal(false)}
            users={activeUsers}
            members={activeMembers}
            membershipPayments={membershipPayments}
            membershipYear={currentMembershipYear}
          />
        </Suspense>
      )}

      {/* APPROVED FINANCIAL TRANSACTIONS TRANSPARENCY MODAL */}
      {showApprovedLedgerModal && (
        <Suspense fallback={null}>
          <ApprovedTransactionsModal
            isOpen={showApprovedLedgerModal}
            onClose={() => setShowApprovedLedgerModal(false)}
            transactions={activeTransactions}
            activities={activeActivities}
            meetings={activeMeetings}
          />
        </Suspense>
      )}

      {/* CONFIRM CLEAR LOCAL CACHE IN-MODAL DIALOG */}
      <ConfirmationModal
        isOpen={showClearCacheConfirmModal}
        title="Clear Local Browser Cache?"
        description="Clear local browser table caches on this device? All official records are safely stored and synced to your live Supabase database."
        notice="🔒 Clearing the cache enforces the Zero-Residual confidential storage policy on this computer."
        icon={<Database className="w-6 h-6" />}
        confirmLabel="Yes, Clear Cache"
        cancelLabel="Cancel"
        onCancel={() => setShowClearCacheConfirmModal(false)}
        onConfirm={executeClearLocalCache}
      />

      {/* FIXED 5-TAB OFFICER MOBILE BOTTOM DOCK (<768px) */}
      <nav
        aria-label="Officer mobile navigation"
        className="mobile-bottom-dock cols-5 no-print"
      >
        {([
          { tab: 'tasks' as const, label: 'Suite', icon: ShieldCheck },
          { tab: 'livestock' as const, label: 'IGP', icon: Briefcase },
          { tab: 'announcements' as const, label: 'Notices', icon: Megaphone },
          { tab: 'member-view' as const, label: 'My ID', icon: Users },
          { tab: 'products' as const, label: 'Market', icon: ShoppingBag }
        ]).map(({ tab, label, icon: Icon }) => {
          const isActive = officerTab === tab;
          return (
            <button
              key={tab}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => {
                setOfficerTab(tab);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`mobile-dock-btn ${isActive ? 'is-active' : ''}`}
            >
              <Icon className="w-[19px] h-[19px] shrink-0" aria-hidden="true" />
              <span className="mobile-dock-label">{label}</span>
            </button>
          );
        })}
      </nav>

    </div>
  );
}
