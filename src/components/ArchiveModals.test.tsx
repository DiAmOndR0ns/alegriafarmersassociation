import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import ArchiveRecordModal from './ArchiveRecordModal';
import PermanentDeleteModal from './PermanentDeleteModal';
import ArchiveVaultModal, { countArchivedRecords } from './ArchiveVaultModal';

describe('Archive-First & Permanent Delete UI Modals', () => {
  it('renders ArchiveRecordModal with non-destructive guidance and Move to Archive button', () => {
    const html = renderToStaticMarkup(
      <ArchiveRecordModal
        isOpen={true}
        entityLabel="Member"
        recordTitle="Dela Cruz, Roberto"
        recordSubtitle="ID: AFA-2026-001 • Sitio Tapon"
        onConfirm={vi.fn()}
        onClose={vi.fn()}
      />
    );
    expect(html).toContain('Archive Member');
    expect(html).toContain('Dela Cruz, Roberto');
    expect(html).toContain('Move to Archive');
    expect(html).toContain('recoverable anytime');
  });

  it('renders PermanentDeleteModal with disabled submit button by default and typed DELETE prompt', () => {
    const html = renderToStaticMarkup(
      <PermanentDeleteModal
        isOpen={true}
        entityLabel="Meeting"
        recordTitle="January General Assembly"
        archivedDate="2026-03-01"
        archivedBy="Secretary (Maria)"
        archiveReason="Duplicate draft"
        onConfirm={vi.fn()}
        onClose={vi.fn()}
      />
    );
    expect(html).toContain('Permanently Delete Meeting');
    expect(html).toContain('January General Assembly');
    expect(html).toContain('Archived on 2026-03-01 by Secretary (Maria)');
    expect(html).toContain('DELETE');
    expect(html).toContain('disabled=""');
  });

  it('counts archived records and marks audited financial transactions as Archive-Only Protected in ArchiveVaultModal', () => {
    const props = {
      members: [
        {
          id: 'm-1',
          name: 'Archived Farmer',
          farmLocation: 'Sitio Tapon',
          primaryCrops: ['Corn'],
          contactNumber: '09171234567',
          status: 'Active' as const,
          joinedDate: '2025-01-01',
          isArchived: true,
          archivedDate: '2026-02-01',
          archivedBy: 'Secretary',
        },
      ],
      users: [],
      meetings: [],
      resolutions: [],
      funds: [],
      transactions: [
        {
          id: 'tx-1',
          type: 'expense' as const,
          category: 'Seeds',
          amount: 1200,
          date: '2026-02-10',
          description: 'Audited Corn Seeds Purchase',
          recordedBy: 'Treasurer',
          auditedStatus: 'Audited' as const,
          presidentApprovalStatus: 'Approved' as const,
          isArchived: true,
          archivedDate: '2026-03-01',
          archivedBy: 'President',
        },
      ],
      announcements: [],
      activities: [],
      achievements: [],
      products: [],
      inventory: [],
      livestockIgp: { expenses: [], sales: [], closedYears: [2025] },
    };

    expect(countArchivedRecords(props)).toBe(2);

    const html = renderToStaticMarkup(
      <ArchiveVaultModal
        isOpen={true}
        onClose={vi.fn()}
        onRestore={vi.fn()}
        onPermanentDelete={vi.fn()}
        {...props}
      />
    );
    expect(html).toContain('President Archive Vault (2)');
    expect(html).toContain('Archived Farmer');
    expect(html).toContain('Audited Corn Seeds Purchase');
    expect(html).toContain('Archive-Only');
    expect(html).toContain('Protected');
    expect(html).toContain('Delete Permanently');
  });

  it('excludes hidden announcements and archived activities from countArchivedRecords and ArchiveVaultModal', () => {
    const props = {
      members: [],
      users: [],
      meetings: [],
      resolutions: [],
      funds: [],
      transactions: [],
      announcements: [
        {
          id: 'ann-1',
          title: 'Hidden Irrigation Advisory',
          content: 'Water schedule update',
          category: 'Weather' as const,
          datePosted: '2026-03-10',
          postedBy: 'PIO',
          priority: 'Medium' as const,
          isArchived: true,
          archivedDate: '2026-03-15',
          archivedBy: 'PIO',
        },
      ],
      activities: [
        {
          id: 'act-1',
          title: 'Archived Planting Seminar',
          description: 'Completed field seminar',
          category: 'Seminar' as const,
          scheduledDate: '2026-02-20',
          scheduledTime: '09:00',
          location: 'Barangay Hall',
          organizer: 'PIO',
          status: 'Completed' as const,
          isArchived: true,
          archivedDate: '2026-03-01',
          archivedBy: 'PIO',
        },
      ],
      achievements: [
        {
          id: 'ach-1',
          title: 'Archived Typo Award',
          description: 'Duplicate entry',
          year: '2026',
          icon: 'Trophy' as const,
          isArchived: true,
          archivedDate: '2026-03-02',
          archivedBy: 'PIO',
        },
      ],
      products: [],
      inventory: [],
    };

    expect(countArchivedRecords(props)).toBe(1);

    const html = renderToStaticMarkup(
      <ArchiveVaultModal
        isOpen={true}
        onClose={vi.fn()}
        onRestore={vi.fn()}
        onPermanentDelete={vi.fn()}
        {...props}
      />
    );
    expect(html).toContain('President Archive Vault (1)');
    expect(html).toContain('Archived Typo Award');
    expect(html).not.toContain('Hidden Irrigation Advisory');
    expect(html).not.toContain('Archived Planting Seminar');
  });

  it('renders ArchiveRecordModal in hide mode for announcements', () => {
    const html = renderToStaticMarkup(
      <ArchiveRecordModal
        isOpen={true}
        mode="hide"
        entityLabel="Announcement"
        recordTitle="Old Advisory"
        onConfirm={vi.fn()}
        onClose={vi.fn()}
      />
    );
    expect(html).toContain('Hide Announcement');
    expect(html).toContain('Hidden Notices');
    expect(html).toContain('Reason for hiding (optional)');
  });
});
