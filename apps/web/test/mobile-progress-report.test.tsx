import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ProjectSummary } from '../src/App';
import { UnifiedProgressReportView } from '../src/components/shared/UnifiedProgressReportView';

const project: ProjectSummary = {
  id: 'project-1',
  projectCode: 'PR-1',
  name: 'Courtyard House',
  category: '',
  siteLocation: '',
  status: 'ACTIVE',
  totalAgreedFee: 0,
  advancePaymentReceived: 0,
  allowClientDownloads: '',
  showPricingClientLeader: false,
  showPricingClientViewer: false,
  allowClientMeetings: false,
  documentCount: 2,
  folderCount: 16,
  completionPercentage: 6,
  populatedFolders: 1,
};

afterEach(() => vi.unstubAllGlobals());

it('opens the grouped categories for the current project and returns to the report', async () => {
  const fetchReport = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      projectCode: 'PR-1',
      projectName: 'Courtyard House',
      completionPercentage: 6,
      populatedCategories: 1,
      totalCategories: 16,
      categories: [
        { categoryCode: 'A', folderName: 'Master Plan', phaseGroup: 'CONCEPT', documentCount: 2, isPopulated: true },
        { categoryCode: 'B', folderName: 'Working Drawings', phaseGroup: 'CONSTRUCTION', documentCount: 0, isPopulated: false },
      ],
    }),
  });
  vi.stubGlobal('fetch', fetchReport);
  const onBack = vi.fn();
  render(<UnifiedProgressReportView userRole="ADMIN" projects={[project]} selectedProjectCode="ALL" onBack={onBack} />);

  fireEvent.click(screen.getByRole('button', { name: /Courtyard House/i }));
  const viewCategories = await screen.findByRole('button', { name: 'View all categories' });
  expect(screen.queryByText('Master Plan')).not.toBeInTheDocument();
  fireEvent.click(viewCategories);
  expect(screen.getByRole('heading', { name: 'Category Wise Progress' })).toHaveFocus();
  expect(screen.getByText('Concept Design (1)')).toBeInTheDocument();
  expect(screen.getByText('Master Plan')).toBeInTheDocument();
  expect(screen.getByText('Completed')).toBeInTheDocument();
  expect(screen.getByText('Working Drawings')).toBeInTheDocument();
  expect(screen.getByText('Pending')).toBeInTheDocument();
  expect(screen.queryByRole('combobox', { name: 'Project' })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Back to progress report' }));
  expect(screen.getByRole('combobox', { name: 'Project' })).toHaveValue('PR-1');
  expect(screen.queryByText('Master Plan')).not.toBeInTheDocument();
  expect(fetchReport).toHaveBeenCalledTimes(1);
  expect(fetchReport).toHaveBeenCalledWith('/api/projects/PR-1/progress-report', expect.anything());
  expect(onBack).not.toHaveBeenCalled();
});

it('keeps the report restricted for staff', () => {
  const fetchReport = vi.fn();
  vi.stubGlobal('fetch', fetchReport);
  render(<UnifiedProgressReportView userRole="STAFF" projects={[project]} onBack={() => {}} />);
  expect(screen.getByText('Progress Report Restricted')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'View all categories' })).not.toBeInTheDocument();
  expect(fetchReport).not.toHaveBeenCalled();
});
