import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import PioView, { matchesPioDateFilter } from './PioView';
import { Announcement, AssociationActivity } from '../types';

const sampleAnnouncements: Announcement[] = [
  {
    id: 'ann-1',
    title: 'January Assembly Notice',
    category: 'Meeting',
    content: 'General assembly at Barangay Hall.',
    datePosted: '2026-01-15',
    priority: 'High',
    postedBy: 'PIO',
  },
  {
    id: 'ann-2',
    title: 'March Seed Distribution',
    category: 'Assistance',
    content: 'Hybrid corn seeds available.',
    datePosted: '2026-03-10',
    priority: 'Medium',
    postedBy: 'PIO',
  },
];

const sampleActivities: AssociationActivity[] = [
  {
    id: 'act-1',
    title: 'Organic Fertilizer Workshop',
    category: 'Training / Workshop',
    scheduledDate: '2026-02-20',
    scheduledTime: '09:00 AM',
    location: 'Covered Court',
    description: 'Hands-on training.',
    status: 'Scheduled',
    organizer: 'PIO',
  },
];

describe('PioView date picker & date range filter', () => {
  it('filters records accurately by start date, end date, and closed ranges', () => {
    expect(matchesPioDateFilter('2026-02-15', '', '')).toBe(true);
    expect(matchesPioDateFilter('2026-02-15', '2026-02-01', '2026-02-28')).toBe(true);
    expect(matchesPioDateFilter('2026-01-15', '2026-02-01', '')).toBe(false);
    expect(matchesPioDateFilter('2026-03-10', '', '2026-02-28')).toBe(false);
    expect(matchesPioDateFilter('2026-02-15', '2026-02-15', '2026-02-15')).toBe(true);
    expect(matchesPioDateFilter('', '2026-02-01', '')).toBe(false);
  });

  it('renders PIO date range filter inputs on the Announcements tab', () => {
    const html = renderToStaticMarkup(
      <PioView
        currentRole="PIO"
        announcements={sampleAnnouncements}
        activities={sampleActivities}
        achievements={[]}
        onAddAnnouncement={vi.fn()}
        onAddAchievement={vi.fn()}
        onAddActivity={vi.fn()}
        onUpdateActivity={vi.fn()}
      />
    );

    expect(html).toContain('id="pio-bulletin-date-from"');
    expect(html).toContain('id="pio-bulletin-date-to"');
    expect(html).toContain('January Assembly Notice');
    expect(html).toContain('March Seed Distribution');
  });
});
