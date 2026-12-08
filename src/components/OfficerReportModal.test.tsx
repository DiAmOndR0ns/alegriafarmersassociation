import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import OfficerReportModal from './OfficerReportModal';
import { Member, MembershipPayment, User } from '../types';

const sampleUsers: User[] = [
  {
    id: 'u-sec',
    username: 'secretary',
    name: 'Claire L. Diamante',
    role: 'Secretary',
    isApproved: true,
    status: 'Active',
  },
];

const sampleMembers: Member[] = [
  {
    id: 'm-paid',
    name: 'Paid Farmer',
    farmLocation: 'Sitio Tapon',
    primaryCrops: ['Corn'],
    contactNumber: '09171234567',
    status: 'Active',
    joinedDate: '2025-01-10',
  },
  {
    id: 'm-unpaid',
    name: 'Unpaid Farmer',
    farmLocation: 'Sitio Lamak',
    primaryCrops: ['Cacao'],
    contactNumber: '09179876543',
    status: 'Active',
    joinedDate: '2025-01-12',
  },
];

const samplePayments: MembershipPayment[] = [
  {
    id: 'pay-2026-1',
    memberId: 'm-paid',
    memberName: 'Paid Farmer',
    year: 2026,
    amount: 145,
    datePaid: '2026-01-15',
    method: 'Cash',
    recordedBy: 'Treasurer',
    recordedAt: '2026-01-15T08:00:00.000Z',
    status: 'Verified',
  },
];

describe('OfficerReportModal (Secretary Export Report & Member Lists)', () => {
  it('includes the Member Lists & Officers (Print) launcher inside Secretary Export Report and derives active count from dues', () => {
    const html = renderToStaticMarkup(
      <OfficerReportModal
        currentRole="Secretary"
        users={sampleUsers}
        members={sampleMembers}
        meetings={[]}
        resolutions={[]}
        transactions={[]}
        announcements={[]}
        logs={[]}
        funds={[]}
        membershipPayments={samplePayments}
        membershipYear={2026}
        onClose={vi.fn()}
      />
    );

    expect(html).toContain('Secretary Official Report Center');
    expect(html).toContain('id="secretary-member-lists-btn"');
    expect(html).toContain('Member Lists &amp; Officers (Print)');
    expect(html).toContain('1 Members'); // Only m-paid is active for 2026
    expect(html).not.toContain('Source of Funds &amp; Budget Allocations Included in Report:');
  });
});
