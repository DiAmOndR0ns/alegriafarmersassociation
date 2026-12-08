import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import PrintMinutesModal from './PrintMinutesModal';
import { Meeting, User } from '../types';

const sampleMeeting: Meeting = {
  id: 'meet-2026-01',
  title: 'First Quarter General Assembly',
  date: '2026-03-15',
  location: 'Barangay Alegria Multi-Purpose Hall',
  agenda: '1. Call to Order\n2. Financial Report\n3. Corn Seed Distribution',
  minutes:
    'The assembly was called to order with a quorum present.\n\nThe Treasurer presented the first-quarter financial report and members unanimously approved the seed distribution schedule.',
  attendanceCount: 42,
  officerInCharge: 'Claire L. Diamante',
};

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
];

describe('PrintMinutesModal (aligned with AFAMemberLists official roster format)', () => {
  it('renders the official AFA DOLE letterhead, logo, paper selector, and roster-aligned structure', () => {
    const html = renderToStaticMarkup(
      <PrintMinutesModal meeting={sampleMeeting} users={sampleUsers} onClose={vi.fn()} />
    );

    // Official AFAMemberLists letterhead & DOLE registration
    expect(html).toContain('class="afa-sheet print-area-root"');
    expect(html).toContain('class="afa-head"');
    expect(html).toContain('/afa-logo.png');
    expect(html).toContain('Republic of the Philippines');
    expect(html).toContain('Province of Cebu');
    expect(html).toContain('Municipality of Tuburan');
    expect(html).toContain('Barangay Alegria');
    expect(html).toContain('Alegria Farmers Association (AFA)');
    expect(html).toContain('DOLE Registration NO. 2315');

    // No legacy placeholder header strings
    expect(html).not.toContain('Barangay Alegria Portal');
    expect(html).not.toContain('afa.alegria@gmail.com');

    // Paper selector options matching AFAMemberLists
    expect(html).toContain('Letter (8.5 × 11 in)');
    expect(html).toContain('A4 (210 × 297 mm)');
    expect(html).toContain('Long bond (8.5 × 13 in)');
    expect(html).toContain('Legal (8.5 × 14 in)');

    // Content & signatories matching AFAMemberLists footer
    expect(html).toContain('First Quarter General Assembly');
    expect(html).toContain('March 15, 2026');
    expect(html).toContain('42 member(s) present');
    expect(html).toContain('I. Meeting Agenda');
    expect(html).toContain('II. Minutes of Discussion');
    expect(html).toContain('III. Adjournment');
    expect(html).toContain('class="afa-foot"');
    expect(html).toContain('Certified True and Correct:');
    expect(html).toContain('Claire L. Diamante');
    expect(html).toContain('Attested by:');
    expect(html).toContain('Zenaida A. Elbina');
  });

  it('returns empty markup when meeting is null', () => {
    const html = renderToStaticMarkup(
      <PrintMinutesModal meeting={null} users={sampleUsers} onClose={vi.fn()} />
    );
    expect(html).toBe('');
  });
});
