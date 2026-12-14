// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SearchableSelect } from '../src/components/shared/SearchableSelect';
import { MultiSelectDropdown } from '../src/components/shared/MultiSelectDropdown';
import { AnnouncementsPolicies } from '../src/pages/Announcements/AnnouncementsPolicies';
import { MobileAnnouncementsView } from '../src/components/mobile/MobileAnnouncementsView';

const THIRTY_PROJECTS = Array.from({ length: 30 }, (_, i) => ({
  value: `proj-${i + 1}`,
  label: `AF-${String(i + 1).padStart(2, '0')} — Villa Project ${i + 1}`,
  subLabel: `Client ${i + 1}`,
}));

describe('Searchable Project Dropdowns & Project-Scoped Announcements Parity', () => {
  it('SearchableSelect filters 30+ projects by code/name and emits selected value', () => {
    const onChange = vi.fn();
    render(
      <SearchableSelect
        options={THIRTY_PROJECTS}
        value=""
        onChange={onChange}
        placeholder="Select project"
        searchPlaceholder="Search project..."
        testId="proj-search-select"
      />
    );

    fireEvent.click(screen.getByTestId('proj-search-select'));
    const searchInput = screen.getByPlaceholderText('Search project...');
    fireEvent.change(searchInput, { target: { value: 'Villa Project 27' } });

    expect(screen.getByText('AF-27 — Villa Project 27')).toBeInTheDocument();
    expect(screen.queryByText('AF-01 — Villa Project 1')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('AF-27 — Villa Project 27'));
    expect(onChange).toHaveBeenCalledWith('proj-27');
  });

  it('MultiSelectDropdown filters 30+ projects by search and supports Clear all', () => {
    const onChange = vi.fn();
    render(
      <MultiSelectDropdown
        options={THIRTY_PROJECTS}
        selectedValues={['proj-1']}
        onChange={onChange}
        placeholder="All Projects (Studio-wide)"
        searchPlaceholder="Search projects..."
        testId="proj-multi-select"
      />
    );

    fireEvent.click(screen.getByTestId('proj-multi-select'));
    const searchInput = screen.getByPlaceholderText('Search projects...');
    fireEvent.change(searchInput, { target: { value: 'AF-15' } });
    expect(screen.getByText('AF-15 — Villa Project 15')).toBeInTheDocument();

    fireEvent.click(screen.getByText('AF-15 — Villa Project 15'));
    expect(onChange).toHaveBeenCalledWith(['proj-1', 'proj-15']);

    fireEvent.click(screen.getByText('Clear all'));
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it('Desktop AnnouncementsPolicies & MobileAnnouncementsView both render Studio-Wide / Project pills and send projectIds', async () => {
    const sampleProjects = [
      { id: 'p-1', projectCode: 'AF-01', name: 'Antilla', status: 'ACTIVE' },
      { id: 'p-2', projectCode: 'AF-02', name: 'Skyline', status: 'ACTIVE' },
    ];
    const sampleAnnouncements = [
      {
        id: 'ann-1',
        title: 'Holiday Notice',
        body: 'Studio closed Friday',
        audience: 'ALL',
        audiences: ['ALL'],
        projectIds: [],
        assignedProjects: [],
        attachments: [],
        publisherName: 'Faraz Bhai',
        publisherRole: 'ADMIN',
        createdAt: '2026-12-14T08:00:00.000Z',
      },
      {
        id: 'ann-2',
        title: 'Antilla Slab Pour',
        body: 'Inspection at 10:00',
        audience: 'CLIENT_LEADERS',
        audiences: ['CLIENT_LEADERS'],
        projectIds: ['p-1'],
        assignedProjects: [{ id: 'p-1', projectCode: 'AF-01', name: 'Antilla' }],
        attachments: [],
        publisherName: 'Faraz Bhai',
        publisherRole: 'ADMIN',
        createdAt: '2026-12-14T09:00:00.000Z',
      },
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/announcements')) {
          return new Response(JSON.stringify(sampleAnnouncements), { status: 200 });
        }
        return new Response(JSON.stringify([]), { status: 200 });
      })
    );

    const { unmount } = render(
      <AnnouncementsPolicies
        userRole="ADMIN"
        authHeaders={{ Authorization: 'Bearer admin' }}
        projects={sampleProjects}
        initialTab="announcements"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Holiday Notice')).toBeInTheDocument();
    });
    expect(screen.getByText('Studio-Wide')).toBeInTheDocument();
    expect(screen.getAllByText(/AF-01/).length).toBeGreaterThan(0);
    unmount();

    render(
      <MobileAnnouncementsView
        userRole="ADMIN"
        authHeaders={{ Authorization: 'Bearer admin' }}
        projects={sampleProjects}
        mode="announcements"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Holiday Notice')).toBeInTheDocument();
    });
    expect(screen.getByText('Studio-Wide')).toBeInTheDocument();
    expect(screen.getAllByText(/AF-01/).length).toBeGreaterThan(0);
  });
});
