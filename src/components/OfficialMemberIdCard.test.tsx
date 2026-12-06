import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  buildMemberIdPrintHtml,
  OfficialMemberIdCardPair,
} from './OfficialMemberIdCard';
import type { User } from '../types';

const officers: User[] = [
  {
    id: 'u-pres',
    username: 'pres',
    name: 'Elena M. Villarin',
    role: 'President',
    isApproved: true,
    joinedDate: '2024-01-01',
    farmLocation: 'Sitio Tapon',
    primaryCrops: ['Corn'],
    contactNumber: '09170000001',
    status: 'Active',
  },
  {
    id: 'u-treas',
    username: 'treas',
    name: 'Jose R. Mendoza',
    role: 'Treasurer',
    isApproved: true,
    joinedDate: '2024-01-01',
    farmLocation: 'Sitio Pundok 1',
    primaryCrops: ['Vegetables'],
    contactNumber: '09170000002',
    status: 'Active',
  },
];

const sampleMember = {
  id: 'm-1',
  name: 'Dela Cruz, Roberto C.',
  memberIdNumber: 'AFA-2026-014',
  farmLocation: 'Sitio Pundok 1',
  contactNumber: '0918-334-7721',
  primaryCrops: ['Corn', 'Vegetables'],
  isRsbsaRegistered: true,
  rsbsaNumber: '07-22-51-001-000219',
  affiliations: [{ id: 'a1', name: '4Ps Beneficiary', idNumber: '4PS-009', type: '4Ps' as const }],
  joinedDate: '2025-02-10',
  status: 'Active',
};

describe('OfficialMemberIdCard unified template', () => {
  it('renders identical Front and Back official fields in React preview and print HTML', () => {
    const reactHtml = renderToStaticMarkup(
      <OfficialMemberIdCardPair
        member={sampleMember}
        users={officers}
        membershipYear={2026}
        duesAmount={145}
      />
    );
    const printHtml = buildMemberIdPrintHtml({
      members: [sampleMember],
      users: officers,
      membershipYear: 2026,
      duesAmount: 145,
    });

    for (const output of [reactHtml, printHtml]) {
      expect(output).toContain('/afa-logo.png');
      expect(output).toContain('Alegria Farmers Association');
      expect(output).toContain('Dela Cruz, Roberto C.');
      expect(output).toContain('AFA-2026-014');
      expect(output).toContain('Sitio Pundok 1');
      expect(output).toContain('0918-334-7721');
      expect(output).toContain('Corn, Vegetables');
      expect(output).toContain('RSBSA: 07-22-51-001-000219');
      expect(output).toContain('4Ps Beneficiary (4PS-009)');
      expect(output).toContain('Joined: 2025-02-10');
      expect(output).toContain('DOLE ROSTER: 2026');
      expect(output).toContain('Terms of Membership');
      expect(output).toContain('PHP 145.00');
      expect(output).toContain('Elena M. Villarin');
      expect(output).toContain('Jose R. Mendoza');
    }
  });
});
