import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AFA_LOGO_SRC, buildAfaLetterheadHtml } from '../utils/exportHeader';
import AFAMemberLists, { buildDefaultPages } from './AFAMemberLists';
import PresidentReport, { buildPresidentReportPrintHtml, buildReportData } from './PresidentReport';
import AuditorReport, { buildAuditorReportData, buildAuditorReportPrintHtml } from './AuditorReport';
import FinancialStatement from './FinancialStatement';
import TreasurerFinancialReport from './TreasurerFinancialReport';
import PrintAttendanceModal from './PrintAttendanceModal';
import PrintMinutesModal from './PrintMinutesModal';
import OfficialPrintPreviewModal from './OfficialPrintPreviewModal';
import { ExportSectionSelector } from './ExportSectionSelector';
import type { Member, Meeting, User } from '../types';

const sampleUsers: User[] = [
  { id: 'u1', username: 'pres', name: 'Elena Villarin', role: 'President', isApproved: true, status: 'Active', contactNumber: '0917-000-0001' },
  { id: 'u2', username: 'sec', name: 'Maria Santos', role: 'Secretary', isApproved: true, status: 'Active', contactNumber: '0917-000-0002' },
  { id: 'u3', username: 'tres', name: 'Ana Reyes', role: 'Treasurer', isApproved: true, status: 'Active', contactNumber: '0917-000-0003' },
  { id: 'u4', username: 'aud', name: 'Ramon Cruz', role: 'Auditor', isApproved: true, status: 'Active', contactNumber: '0917-000-0004' },
];

const sampleMembers: Member[] = [
  { id: 'm1', name: 'Juan Dela Cruz', farmLocation: 'Sitio Proper', primaryCrops: ['Corn'], contactNumber: '0917-111-1111', status: 'Active', joinedDate: '2025-01-10' },
  { id: 'm2', name: 'Pedro Penduko', farmLocation: 'Sitio Tapon', primaryCrops: ['Banana'], contactNumber: '0917-222-2222', status: 'Active', joinedDate: '2025-01-11' },
];

const sampleMeeting: Meeting = {
  id: 'mtg-1',
  title: 'Q1 General Assembly',
  date: '2026-02-15',
  location: 'Barangay Hall',
  attendanceCount: 25,
  agenda: '1. Roll Call\n2. IGP Update',
  minutes: 'Assembly opened at 9:00 AM with quorum.',
  officerInCharge: 'Elena Villarin',
};

describe('Exportables refactor — AFA Logo & Officer Section Choosers', () => {
  it('buildAfaLetterheadHtml embeds the official /afa-logo.png and DOLE Registration No. 2315', () => {
    const html = buildAfaLetterheadHtml({
      title: 'Official Test Report',
      subtitle: 'Fiscal Year 2026',
    });

    expect(html).toContain(`src="${AFA_LOGO_SRC}"`);
    expect(html).toContain('DOLE Registration No. 2315');
    expect(html).toContain('Official Test Report');
    expect(html).toContain('Fiscal Year 2026');
  });

  it('AFAMemberLists supports choosing Officers Only, Members Only, or Both rosters', () => {
    const bothPages = buildDefaultPages(sampleUsers, sampleMembers, [], 2026, 'All', 'both');
    const officersOnlyPages = buildDefaultPages(sampleUsers, sampleMembers, [], 2026, 'All', 'officers');
    const membersOnlyPages = buildDefaultPages(sampleUsers, sampleMembers, [], 2026, 'All', 'members');

    expect(bothPages.some((p) => p.kind === 'officers')).toBe(true);
    expect(bothPages.some((p) => p.kind === 'members')).toBe(true);

    expect(officersOnlyPages.every((p) => p.kind === 'officers')).toBe(true);
    expect(officersOnlyPages.length).toBeGreaterThan(0);

    expect(membersOnlyPages.every((p) => p.kind === 'members')).toBe(true);
    expect(membersOnlyPages.length).toBeGreaterThan(0);

    const rendered = renderToStaticMarkup(
      <AFAMemberLists users={sampleUsers} members={sampleMembers} membershipYear={2026} />
    );
    expect(rendered).toContain('Officers Roster Only');
    expect(rendered).toContain('Members Roster Only');
    expect(rendered).toContain('Officers &amp; Members (Both)');
    expect(rendered).toContain(AFA_LOGO_SRC);
  });

  it('PresidentReport filters both React preview and standalone print HTML by includedSections', () => {
    const data = buildReportData({
      year: 2026,
      users: sampleUsers,
      members: sampleMembers,
      highlights: ['Completed organic fertilizer training'],
      plans: ['Expand swine pen capacity'],
    });

    const officersOnlyHtml = buildPresidentReportPrintHtml(data, ['officers']);
    expect(officersOnlyHtml).toContain(AFA_LOGO_SRC);
    expect(officersOnlyHtml).toContain('List of Officers with Contact Information');
    expect(officersOnlyHtml).not.toContain('Highlights of Programs and Activities');
    expect(officersOnlyHtml).not.toContain('Plans and Programs for 2027');

    const previewMarkup = renderToStaticMarkup(
      <PresidentReport data={data} hideToolbar includedSections={['highlights']} />
    );
    expect(previewMarkup).toContain('Completed organic fertilizer training');
    expect(previewMarkup).not.toContain('List of Officers with Contact Information');
  });

  it('AuditorReport uses valid /afa-logo.png and filters sections cleanly', () => {
    const data = buildAuditorReportData({
      year: 2026,
      users: sampleUsers,
      transactions: [],
      funds: [],
      inventory: [],
    });

    expect(data.org.logoSrc).toBe(AFA_LOGO_SRC);

    const inventoryOnlyHtml = buildAuditorReportPrintHtml(data, ['inventory']);
    expect(inventoryOnlyHtml).toContain(`src="${AFA_LOGO_SRC}"`);
    expect(inventoryOnlyHtml).toContain('Association Property &amp; Custodial Inventory Registry');
    expect(inventoryOnlyHtml).not.toContain('II. Fund Source Compliance Audit');

    const previewMarkup = renderToStaticMarkup(
      <AuditorReport data={data} hideToolbar includedSections={['fund_compliance']} />
    );
    expect(previewMarkup).toContain(`src="${AFA_LOGO_SRC}"`);
    expect(previewMarkup).toContain('II. Fund Source Compliance Audit');
    expect(previewMarkup).not.toContain('V. Association Property &amp; Custodial Inventory Registry');
  });

  it('FinancialStatement and TreasurerFinancialReport render the AFA logo and section chooser', () => {
    const fsMarkup = renderToStaticMarkup(
      <FinancialStatement year={2026} transactions={[]} funds={[]} users={sampleUsers} />
    );
    expect(fsMarkup).toContain(`src="${AFA_LOGO_SRC}"`);
    expect(fsMarkup).toContain('Choose Financial Statement Sections to Print');

    const tfrMarkup = renderToStaticMarkup(
      <TreasurerFinancialReport year={2026} transactions={[]} funds={[]} users={sampleUsers} />
    );
    expect(tfrMarkup).toContain(`src="${AFA_LOGO_SRC}"`);
    expect(tfrMarkup).toContain('Choose Financial Statement Sections to Print / Export');
  });

  it('PrintAttendanceModal and PrintMinutesModal display the official AFA logo and print options', () => {
    const attendanceMarkup = renderToStaticMarkup(
      <PrintAttendanceModal
        isOpen
        members={sampleMembers}
        users={sampleUsers}
        onClose={() => {}}
      />
    );
    expect(attendanceMarkup).toContain(`src="${AFA_LOGO_SRC}"`);
    expect(attendanceMarkup).toContain('Officers');
    expect(attendanceMarkup).toContain('Officers &amp; Members');
    expect(attendanceMarkup).toContain('Include Signatory Footer');

    const minutesMarkup = renderToStaticMarkup(
      <PrintMinutesModal
        meeting={sampleMeeting}
        users={sampleUsers}
        onClose={() => {}}
      />
    );
    expect(minutesMarkup).toContain(`src="${AFA_LOGO_SRC}"`);
    expect(minutesMarkup).toContain('Choose minutes sections to print');
  });

  it('ExportSectionSelector disables unchecking when only one section remains selected', () => {
    const markup = renderToStaticMarkup(
      <ExportSectionSelector
        options={[
          { id: 'a', label: 'Section A' },
          { id: 'b', label: 'Section B' },
        ]}
        selected={['a']}
        onChange={() => {}}
      />
    );

    expect(markup).toContain('1/2');
    expect(markup).toContain('Select All');
    expect(markup).toContain('disabled=""');
  });

  it('OfficialPrintPreviewModal renders the AFAMemberLists-style DOLE letterhead, paper/layout pickers, logo, and signatories', () => {
    const markup = renderToStaticMarkup(
      <OfficialPrintPreviewModal
        isOpen
        onClose={() => {}}
        title="Secretary's Membership & Legislative Minutes Report"
        subtitle="Official LGU & DOLE Registry Report"
        filename="AFA-Secretary-Report-2026"
        metaItems={[{ label: 'Date Generated', value: '2026-12-09' }]}
        signatories={[
          { label: 'Prepared By:', name: 'Maria Santos', role: 'Secretary' },
          { label: 'Attested By:', name: 'Elena Villarin', role: 'President' },
        ]}
      >
        <p>Sample report body content</p>
      </OfficialPrintPreviewModal>
    );

    expect(markup).toContain(`src="${AFA_LOGO_SRC}"`);
    expect(markup).toContain('DOLE Registration NO. 2315');
    expect(markup).toContain('Paper');
    expect(markup).toContain('Layout');
    expect(markup).toContain('Export PDF');
    expect(markup).toContain('Print');
    expect(markup).toContain('Maria Santos');
    expect(markup).toContain('Sample report body content');
  });
});
