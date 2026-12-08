import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import SecretaryTemplatesModal from './SecretaryTemplatesModal';
import { Member, User } from '../types';

const sampleMembers: Member[] = [
  {
    id: 'm-1',
    name: 'Dela Cruz, Roberto',
    farmLocation: 'Sitio Tapon',
    primaryCrops: ['Corn'],
    contactNumber: '09171234567',
    status: 'Active',
    joinedDate: '2025-01-10',
  },
];

const sampleUsers: User[] = [
  {
    id: 'u-pres',
    username: 'president',
    name: 'Zenaida A. Elbina',
    role: 'President',
    isApproved: true,
    status: 'Active',
  },
  {
    id: 'u-sec',
    username: 'secretary',
    name: 'Claire L. Diamante',
    role: 'Secretary',
    isApproved: true,
    status: 'Active',
  },
  {
    id: 'u-aud',
    username: 'auditor',
    name: 'Jose M. Reyes',
    role: 'Auditor',
    isApproved: true,
    status: 'Active',
  },
];

describe('SecretaryTemplatesModal (aligned with AFAMemberLists letterhead & live preview)', () => {
  it('renders Edit/Preview controls, Paper selector, Export PDF, Print, and the official DOLE roster letterhead', () => {
    const html = renderToStaticMarkup(
      <SecretaryTemplatesModal
        isOpen={true}
        onClose={vi.fn()}
        members={sampleMembers}
        resolutions={[]}
        users={sampleUsers}
      />
    );

    // Controls, preview toggle & zoom controls
    expect(html).toContain('Edit Fields');
    expect(html).toContain('Preview Document');
    expect(html).toContain('Zoom out preview');
    expect(html).toContain('Zoom in preview');
    expect(html).toContain('Export PDF');
    expect(html).toContain('Letter (8.5 × 11 in)');
    expect(html).toContain('A4 (210 × 297 mm)');
    expect(html).toContain('Long bond (8.5 × 13 in)');
    expect(html).toContain('Legal (8.5 × 14 in)');

    // Mounted official document sheet aligned with AFAMemberLists
    expect(html).toContain('class="afa-sheet print-area-root"');
    expect(html).toContain('class="afa-head"');
    expect(html).toContain('/afa-logo.png');
    expect(html).toContain('Republic of the Philippines');
    expect(html).toContain('Province of Cebu');
    expect(html).toContain('Municipality of Tuburan');
    expect(html).toContain('Barangay Alegria');
    expect(html).toContain('Alegria Farmers Association (AFA)');
    expect(html).toContain('DOLE Registration NO. 2315');

    // Live signatories from users
    expect(html).toContain('class="afa-foot"');
    expect(html).toContain('Claire L. Diamante');
    expect(html).toContain('Zenaida A. Elbina');
  });

  it('returns empty markup when closed', () => {
    const html = renderToStaticMarkup(
      <SecretaryTemplatesModal
        isOpen={false}
        onClose={vi.fn()}
        members={sampleMembers}
        resolutions={[]}
        users={sampleUsers}
      />
    );
    expect(html).toBe('');
  });
});
