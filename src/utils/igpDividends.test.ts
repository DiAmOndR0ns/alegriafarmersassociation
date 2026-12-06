import { describe, expect, it } from 'vitest';
import {
  ASSOCIATION_ROLLING_SHARE_RATE,
  HANDLERS_SHARE_RATE,
  MEMBER_DECEMBER_SHARE_RATE,
  computeIgpDividendSummary,
} from './igpDividends';
import type { LivestockIgpState, Meeting, Member } from '../types';

const makeMember = (id: string, name: string, paidThrough = 2026): Member => ({
  id,
  name,
  farmLocation: 'Sitio Tapon',
  primaryCrops: ['Corn'],
  contactNumber: '09170000000',
  status: 'Active',
  joinedDate: '2025-01-01',
  isRsbsaRegistered: true,
  membershipPaidThrough: paidThrough,
});

describe('computeIgpDividendSummary (50% Rolling / 30% Handlers / 20% December Members)', () => {
  it('allocates exact 50/30/20 shares totaling 100% of net income', () => {
    expect(ASSOCIATION_ROLLING_SHARE_RATE + HANDLERS_SHARE_RATE + MEMBER_DECEMBER_SHARE_RATE).toBeCloseTo(1, 10);

    const state: LivestockIgpState = {
      produces: ['Poultry Raising (RTL)', 'Corn Production'],
      expenses: [
        { id: 'e1', produce: 'Poultry Raising (RTL)', date: '2026-02-01', category: 'Feeds', description: 'Feeds', amount: 4000, recordedBy: 'Treasurer' },
        { id: 'e2', produce: 'Corn Production', date: '2026-02-05', category: 'Seeds', description: 'Seeds', amount: 2000, recordedBy: 'Treasurer' },
      ],
      sales: [
        { id: 's1', produce: 'Poultry Raising (RTL)', date: '2026-06-01', quantity: 1000, revenue: 14000, recordedBy: 'Treasurer' },
        { id: 's2', produce: 'Corn Production', date: '2026-08-01', quantity: 500, revenue: 7000, recordedBy: 'Treasurer' },
      ],
      projectHandlers: [
        { id: 'h1', produce: 'Poultry Raising (RTL)', memberId: 'm1', memberName: 'Juan', roleLabel: 'Lead Handler', assignedDate: '2026-01-01', status: 'Active' },
        { id: 'h2', produce: 'Poultry Raising (RTL)', memberId: 'm2', memberName: 'Maria', roleLabel: 'Co-Handler', assignedDate: '2026-01-01', status: 'Active' },
        { id: 'h3', produce: 'Corn Production', memberId: 'm3', memberName: 'Pedro', roleLabel: 'Lead Handler', assignedDate: '2026-01-01', status: 'Active' },
      ],
    };

    const members = [makeMember('m1', 'Juan'), makeMember('m2', 'Maria'), makeMember('m3', 'Pedro')];
    const meetings: Meeting[] = [
      {
        id: 'mtg-1',
        title: 'Q1 Assembly',
        date: '2026-03-01',
        location: 'Hall',
        attendanceCount: 2,
        agenda: 'Updates',
        minutes: 'Approved',
        officerInCharge: 'Secretary',
        attendanceRecord: { m1: 'Present', m2: 'Present', m3: 'Absent' },
      },
    ];

    const result = computeIgpDividendSummary({
      livestockIgpState: state,
      selectedProduce: 'all',
      members,
      meetings,
      dividendYear: 2026,
      minAttendanceRequired: 1,
    });

    // Poultry net = 10,000; Corn net = 5,000; Total distributable net = 15,000
    expect(result.distributableNetIncome).toBe(15000);
    expect(result.associationRollingFund).toBe(7500); // 50%
    expect(result.handlersSharePool).toBe(4500); // 30%
    expect(result.memberDecemberPool).toBe(3000); // 20%

    // Poultry 30% = 3,000 split equally between Juan & Maria => 1,500 each
    // Corn 30% = 1,500 to Pedro
    expect(result.handlerPayouts).toHaveLength(3);
    expect(result.handlerPayouts.find((p) => p.handler.id === 'h1')?.payoutAmount).toBe(1500);
    expect(result.handlerPayouts.find((p) => p.handler.id === 'h2')?.payoutAmount).toBe(1500);
    expect(result.handlerPayouts.find((p) => p.handler.id === 'h3')?.payoutAmount).toBe(1500);
    expect(result.assignedHandlersTotal).toBe(4500);
    expect(result.unassignedHandlersTotal).toBe(0);

    // 20% Member pool (3,000) split attendance-weighted between m1 & m2 (m3 absent => 0)
    expect(result.memberRoster.find((r) => r.member.id === 'm1')?.finalDividend).toBe(1500);
    expect(result.memberRoster.find((r) => r.member.id === 'm2')?.finalDividend).toBe(1500);
    expect(result.memberRoster.find((r) => r.member.id === 'm3')?.finalDividend).toBe(0);
  });

  it('flags profitable projects with no active handler assigned and ignores inactive handlers', () => {
    const state: LivestockIgpState = {
      produces: ['Poultry Raising (RTL)'],
      expenses: [{ id: 'e1', produce: 'Poultry Raising (RTL)', date: '2026-02-01', category: 'Feeds', description: 'Feeds', amount: 1000, recordedBy: 'Treasurer' }],
      sales: [{ id: 's1', produce: 'Poultry Raising (RTL)', date: '2026-03-01', quantity: 500, revenue: 6000, recordedBy: 'Treasurer' }],
      projectHandlers: [
        { id: 'h-old', produce: 'Poultry Raising (RTL)', memberId: 'm1', memberName: 'Juan', assignedDate: '2025-01-01', status: 'Inactive' },
      ],
    };

    const result = computeIgpDividendSummary({
      livestockIgpState: state,
      selectedProduce: 'Poultry Raising (RTL)',
      members: [makeMember('m1', 'Juan')],
      meetings: [],
      dividendYear: 2026,
    });

    expect(result.distributableNetIncome).toBe(5000);
    expect(result.handlersSharePool).toBe(1500);
    expect(result.handlerPayouts).toHaveLength(0);
    expect(result.unassignedHandlerProjects).toHaveLength(1);
    expect(result.unassignedHandlersTotal).toBe(1500);
  });

  it('removes archived members and archived handlers from dividend rosters', () => {
    const state: LivestockIgpState = {
      produces: ['Poultry Raising (RTL)'],
      expenses: [{ id: 'e1', produce: 'Poultry Raising (RTL)', date: '2026-02-01', category: 'Feeds', description: 'Feeds', amount: 1000, recordedBy: 'Treasurer' }],
      sales: [{ id: 's1', produce: 'Poultry Raising (RTL)', date: '2026-03-01', quantity: 500, revenue: 6000, recordedBy: 'Treasurer' }],
      projectHandlers: [
        { id: 'h-live', produce: 'Poultry Raising (RTL)', memberId: 'm1', memberName: 'Juan', assignedDate: '2026-01-01', status: 'Active' },
        { id: 'h-arch', produce: 'Poultry Raising (RTL)', memberId: 'm2', memberName: 'Archived Maria', assignedDate: '2026-01-01', status: 'Active' },
      ],
    };

    const result = computeIgpDividendSummary({
      livestockIgpState: state,
      selectedProduce: 'Poultry Raising (RTL)',
      members: [
        makeMember('m1', 'Juan'),
        { ...makeMember('m2', 'Archived Maria'), isArchived: true },
      ],
      meetings: [],
      dividendYear: 2026,
    });

    expect(result.memberRoster.map((r) => r.member.id)).toEqual(['m1']);
    expect(result.handlerPayouts.map((p) => p.handler.id)).toEqual(['h-live']);
  });
});
