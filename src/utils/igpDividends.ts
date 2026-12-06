import {
  IgpProjectHandler,
  LivestockIgpState,
  Meeting,
  Member,
  MembershipPayment,
} from '../types';
import { getDerivedMemberStatus } from './membership';

/** Official AFA IGP Net Income Distribution Formula (100% total) */
export const ASSOCIATION_ROLLING_SHARE_RATE = 0.50; // 50% deposited back to association for rolling
export const HANDLERS_SHARE_RATE = 0.30; // 30% separate cut for assigned project handlers
export const MEMBER_DECEMBER_SHARE_RATE = 0.20; // 20% distributed to eligible members every December

export interface ProjectDividendBreakdown {
  produce: string;
  revenue: number;
  expenses: number;
  rawNet: number;
  netIncome: number; // Math.max(0, rawNet)
  handlersPool: number; // 30% of project netIncome
  memberPool: number; // 20% of project netIncome
  rollingPool: number; // 50% of project netIncome
  activeHandlers: IgpProjectHandler[];
  perHandlerShare: number;
  unassignedHandlersPool: number;
}

export interface HandlerPayoutRow {
  handler: IgpProjectHandler;
  produce: string;
  projectNetIncome: number;
  projectHandlersPool: number;
  activeHandlerCount: number;
  payoutAmount: number;
}

export interface MemberDividendRow {
  member: Member;
  attendedCount: number;
  totalMeetings: number;
  attendanceRate: number;
  isEligible: boolean;
  baseShare: number;
  attendanceWeight: number;
  attendanceBonus: number;
  finalDividend: number;
  reason: string;
}

export interface IgpDividendSummary {
  projects: string[];
  projectBreakdowns: ProjectDividendBreakdown[];
  totalRevenue: number;
  totalExpenses: number;
  distributableNetIncome: number;
  associationRollingFund: number; // 50%
  handlersSharePool: number; // 30%
  memberDecemberPool: number; // 20%
  handlerPayouts: HandlerPayoutRow[];
  unassignedHandlerProjects: ProjectDividendBreakdown[];
  assignedHandlersTotal: number;
  unassignedHandlersTotal: number;
  memberRoster: MemberDividendRow[];
  hasDeficitProjects: boolean;
}

const normalizeProduceName = (value?: string, fallback = 'Livestock'): string => {
  const cleaned = String(value || '').trim();
  return cleaned || fallback;
};

/**
 * Collect all unique IGP project names from produces, expenses, sales, and handler assignments.
 */
export function collectIgpProjectNames(state: LivestockIgpState): string[] {
  const seen = new Map<string, string>();
  const add = (name?: string) => {
    const cleaned = String(name || '').trim();
    if (!cleaned) return;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) seen.set(key, cleaned);
  };
  (state.produces || []).forEach(add);
  (state.expenses || []).forEach((e) => add(e.produce));
  (state.sales || []).forEach((s) => add(s.produce));
  (state.projectHandlers || []).forEach((h) => add(h.produce));
  return Array.from(seen.values());
}

/**
 * Compute the official 50% Rolling / 30% Handlers / 20% December Members dividend breakdown.
 * - Handlers cut (30%) is computed per IGP project and split equally among that project's active handlers.
 * - Member December cut (20%) is distributed using attendance-weighted shares among dues-paid active members.
 * - Association Rolling Fund (50%) is returned to the association for revolving capital.
 */
export function computeIgpDividendSummary(params: {
  livestockIgpState: LivestockIgpState;
  selectedProduce?: string; // 'all' or exact project name
  members: Member[];
  meetings: Meeting[];
  membershipPayments?: MembershipPayment[];
  dividendYear?: number;
  minAttendanceRequired?: number;
}): IgpDividendSummary {
  const {
    livestockIgpState,
    selectedProduce = 'all',
    members,
    meetings,
    membershipPayments = [],
    dividendYear = new Date().getFullYear(),
    minAttendanceRequired = 1,
  } = params;

  const allProjects = collectIgpProjectNames(livestockIgpState);
  const defaultProduce = allProjects[0] || 'Livestock';
  const targetProjects =
    selectedProduce === 'all'
      ? (allProjects.length > 0 ? allProjects : [defaultProduce])
      : [selectedProduce];

  const allExpenses = Array.isArray(livestockIgpState.expenses)
    ? livestockIgpState.expenses.filter((e) => !e.isArchived)
    : [];
  const allSales = Array.isArray(livestockIgpState.sales)
    ? livestockIgpState.sales.filter((s) => !s.isArchived)
    : [];
  const archivedMemberIds = new Set(members.filter((m) => m.isArchived).map((m) => m.id));
  const activeMembers = members.filter((m) => !m.isArchived);
  const allHandlers = Array.isArray(livestockIgpState.projectHandlers)
    ? livestockIgpState.projectHandlers.filter((h) => !h.isArchived && !archivedMemberIds.has(h.memberId))
    : [];

  const projectBreakdowns: ProjectDividendBreakdown[] = targetProjects.map((produce) => {
    const key = produce.trim().toLowerCase();
    const projectSales = allSales.filter(
      (s) => normalizeProduceName(s.produce, defaultProduce).toLowerCase() === key
    );
    const projectExpenses = allExpenses.filter(
      (e) => normalizeProduceName(e.produce, defaultProduce).toLowerCase() === key
    );
    const revenue = projectSales.reduce((sum, s) => sum + Number(s.revenue || 0), 0);
    const expenses = projectExpenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
    const rawNet = revenue - expenses;
    const netIncome = Math.max(0, rawNet);

    const handlersPool = netIncome * HANDLERS_SHARE_RATE;
    const memberPool = netIncome * MEMBER_DECEMBER_SHARE_RATE;
    const rollingPool = netIncome * ASSOCIATION_ROLLING_SHARE_RATE;

    const activeHandlers = allHandlers.filter(
      (h) =>
        normalizeProduceName(h.produce, defaultProduce).toLowerCase() === key &&
        h.status !== 'Inactive'
    );
    const perHandlerShare = activeHandlers.length > 0 ? handlersPool / activeHandlers.length : 0;
    const unassignedHandlersPool = activeHandlers.length === 0 ? handlersPool : 0;

    return {
      produce,
      revenue,
      expenses,
      rawNet,
      netIncome,
      handlersPool,
      memberPool,
      rollingPool,
      activeHandlers,
      perHandlerShare,
      unassignedHandlersPool,
    };
  });

  const totalRevenue = projectBreakdowns.reduce((sum, p) => sum + p.revenue, 0);
  const totalExpenses = projectBreakdowns.reduce((sum, p) => sum + p.expenses, 0);
  const distributableNetIncome = projectBreakdowns.reduce((sum, p) => sum + p.netIncome, 0);
  const hasDeficitProjects = projectBreakdowns.some((p) => p.rawNet < 0);

  const associationRollingFund = distributableNetIncome * ASSOCIATION_ROLLING_SHARE_RATE;
  const handlersSharePool = distributableNetIncome * HANDLERS_SHARE_RATE;
  const memberDecemberPool = distributableNetIncome * MEMBER_DECEMBER_SHARE_RATE;

  const handlerPayouts: HandlerPayoutRow[] = [];
  projectBreakdowns.forEach((proj) => {
    proj.activeHandlers.forEach((handler) => {
      handlerPayouts.push({
        handler,
        produce: proj.produce,
        projectNetIncome: proj.netIncome,
        projectHandlersPool: proj.handlersPool,
        activeHandlerCount: proj.activeHandlers.length,
        payoutAmount: proj.perHandlerShare,
      });
    });
  });

  const unassignedHandlerProjects = projectBreakdowns.filter(
    (p) => p.activeHandlers.length === 0 && p.handlersPool > 0
  );
  const assignedHandlersTotal = handlerPayouts.reduce((sum, row) => sum + row.payoutAmount, 0);
  const unassignedHandlersTotal = unassignedHandlerProjects.reduce(
    (sum, p) => sum + p.unassignedHandlersPool,
    0
  );

  // Attendance-weighted 20% December member distribution
  const isActiveMember = (member: Member) => {
    if (membershipPayments.length > 0) {
      return getDerivedMemberStatus(member, membershipPayments, dividendYear) === 'Active';
    }
    return (
      member.status === 'Active' &&
      (member.membershipPaidThrough == null || member.membershipPaidThrough >= dividendYear)
    );
  };

  const totalMeetings = Math.max(1, meetings.length);
  const attendanceMatrix = activeMembers.map((m) => {
    let attendedCount = 0;
    meetings.forEach((meet) => {
      if (meet.attendanceRecord && meet.attendanceRecord[m.id] === 'Present') {
        attendedCount += 1;
      } else if (
        meet.attendanceRecord &&
        (meet.attendanceRecord[m.name] === 'Present' || meet.attendanceRecord[m.id] === 'Present')
      ) {
        attendedCount += 1;
      } else if (!meet.attendanceRecord && isActiveMember(m)) {
        attendedCount += 1;
      }
    });

    const isEligible = isActiveMember(m) && attendedCount >= minAttendanceRequired;
    return {
      member: m,
      attendedCount,
      totalMeetings,
      attendanceRate: totalMeetings > 0 ? (attendedCount / totalMeetings) * 100 : 0,
      isEligible,
    };
  });

  const eligibleMembers = attendanceMatrix.filter((d) => d.isEligible);
  const totalAttendedUnits = eligibleMembers.reduce((sum, d) => sum + d.attendedCount, 0);

  const memberRoster: MemberDividendRow[] = attendanceMatrix.map((data) => {
    if (!data.isEligible || totalAttendedUnits === 0) {
      return {
        ...data,
        baseShare: 0,
        attendanceWeight: 0,
        attendanceBonus: 0,
        finalDividend: 0,
        reason: !isActiveMember(data.member)
          ? 'Inactive Membership (Dues Not Settled)'
          : 'Excessive Absences / Ineligible',
      };
    }

    const proportion = data.attendedCount / totalAttendedUnits;
    const finalDividend = memberDecemberPool * proportion;
    const equalShareBaseline = activeMembers.length > 0 ? memberDecemberPool / activeMembers.length : 0;
    const bonusGain = Math.max(0, finalDividend - equalShareBaseline);

    return {
      ...data,
      baseShare: equalShareBaseline,
      attendanceWeight: proportion * 100,
      attendanceBonus: bonusGain,
      finalDividend,
      reason: 'Qualified (Active & Attending)',
    };
  });

  return {
    projects: allProjects,
    projectBreakdowns,
    totalRevenue,
    totalExpenses,
    distributableNetIncome,
    associationRollingFund,
    handlersSharePool,
    memberDecemberPool,
    handlerPayouts,
    unassignedHandlerProjects,
    assignedHandlersTotal,
    unassignedHandlersTotal,
    memberRoster,
    hasDeficitProjects,
  };
}
