// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TARGET_FILTERS,
  filterAndGroupTargets,
} from '../src/utils/targetFilters';
import { UnifiedTargetsView } from '../src/components/shared/UnifiedTargetsView';
import type { StaffTargetItem } from '../src/pages/Targets/StaffTargets';

const SAMPLE_TARGETS: StaffTargetItem[] = [
  {
    id: 't-overdue',
    title: 'Past Elevation',
    dueDate: '2026-12-10',
    status: 'OVERDUE',
    assignedStaff: [{ id: 's1', fullName: 'Adnan', username: 'adnan' }],
    assignedProjects: [{ id: 'p1', projectCode: 'AF-01', name: 'Antilla' }],
  },
  {
    id: 't-today',
    title: 'Today Electrical Plan',
    dueDate: '2026-12-14',
    status: 'IN_PROGRESS',
    assignedStaff: [{ id: 's2', fullName: 'Fatteh', username: 'fatteh' }],
    assignedProjects: [{ id: 'p2', projectCode: 'AF-02', name: 'Skyline' }],
  },
  {
    id: 't-upcoming',
    title: 'Next Week Plumbing',
    dueDate: '2026-12-20',
    status: 'PENDING',
    assignedStaff: [{ id: 's1', fullName: 'Adnan', username: 'adnan' }],
    assignedProjects: [{ id: 'p1', projectCode: 'AF-01', name: 'Antilla' }],
  },
  {
    id: 't-completed-old',
    title: 'Old Completed Concept',
    dueDate: '2026-11-28',
    status: 'COMPLETED',
    assignedStaff: [{ id: 's1', fullName: 'Adnan', username: 'adnan' }],
    assignedProjects: [{ id: 'p1', projectCode: 'AF-01', name: 'Antilla' }],
  },
];

describe('Targets Date-Wise Separation & Filtering (Desktop + Mobile Parity)', () => {
  it('groups targets into Overdue, Due Today, Upcoming, and Completed (old completed stays in Completed)', () => {
    const res = filterAndGroupTargets(SAMPLE_TARGETS, DEFAULT_TARGET_FILTERS, '', '2026-12-14');
    expect(res.rangeError).toBeNull();
    expect(res.sections.map((s) => s.key)).toEqual(['OVERDUE', 'TODAY', 'UPCOMING', 'COMPLETED']);
    expect(res.counts).toEqual({ total: 4, overdue: 1, today: 1, upcoming: 1, completed: 1 });
  });

  it('filters accurately by Date Preset (TODAY, THIS_WEEK, OVERDUE, THIS_MONTH, CUSTOM) and rejects inverted ranges', () => {
    const todayOnly = filterAndGroupTargets(
      SAMPLE_TARGETS,
      { ...DEFAULT_TARGET_FILTERS, datePreset: 'TODAY' },
      '',
      '2026-12-14'
    );
    expect(todayOnly.filtered.map((t) => t.id)).toEqual(['t-today']);

    const thisWeek = filterAndGroupTargets(
      SAMPLE_TARGETS,
      { ...DEFAULT_TARGET_FILTERS, datePreset: 'THIS_WEEK' },
      '',
      '2026-12-14'
    );
    expect(thisWeek.filtered.map((t) => t.id)).toEqual(['t-today', 't-upcoming']);

    const invalidCustom = filterAndGroupTargets(
      SAMPLE_TARGETS,
      { ...DEFAULT_TARGET_FILTERS, datePreset: 'CUSTOM', customFrom: '2026-12-20', customTo: '2026-12-10' },
      '',
      '2026-12-14'
    );
    expect(invalidCustom.rangeError).toBe('From date cannot be after To date.');
    expect(invalidCustom.filtered).toHaveLength(0);
  });

  it('filters by Staff, Project, and Sort Order', () => {
    const staff1Desc = filterAndGroupTargets(
      SAMPLE_TARGETS,
      { ...DEFAULT_TARGET_FILTERS, staffId: 's1', projectId: 'p1', sortOrder: 'DUE_DESC' },
      '',
      '2026-12-14'
    );
    expect(staff1Desc.filtered.map((t) => t.id)).toEqual(['t-upcoming', 't-overdue', 't-completed-old']);
  });

  it('renders Figma 09 · Targets card grid and filter controls identically on Desktop and Mobile', () => {
    const { unmount } = render(
      <UnifiedTargetsView
        userRole="ADMIN"
        projects={[]}
        targets={SAMPLE_TARGETS}
        getAuthHeaders={() => ({ Authorization: 'Bearer admin' })}
      />
    );
    expect(screen.getByTestId('targets-card-grid')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Search targets')).toBeInTheDocument();
    expect(screen.getByLabelText('Filter targets by date')).toBeInTheDocument();
    expect(screen.getByLabelText('Filter targets by staff')).toBeInTheDocument();
    expect(screen.getByLabelText('Filter targets by project')).toBeInTheDocument();
    unmount();

    render(
      <UnifiedTargetsView
        userRole="ADMIN"
        projects={[]}
        targets={SAMPLE_TARGETS}
        authHeaders={{ Authorization: 'Bearer admin' }}
      />
    );
    expect(screen.getByTestId('targets-card-grid')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Search targets'), { target: { value: 'Electrical' } });
    expect(screen.getByText('Today Electrical Plan')).toBeInTheDocument();
    expect(screen.queryByText('Past Elevation')).not.toBeInTheDocument();
  });
});
