import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { ProjectSummary } from '../src/App';
import { DesktopProjectsView } from '../src/components/desktop/DesktopProjectsView';
import { MobileProjectsView } from '../src/components/mobile/MobileProjectsView';

const activeProject: ProjectSummary = {
  id: 'active-project',
  projectCode: 'ANDF01',
  name: 'Courtyard House',
  category: 'Residential',
  siteLocation: 'Ahmedabad',
  status: 'ACTIVE',
  totalAgreedFee: 0,
  advancePaymentReceived: 0,
  allowClientDownloads: 'VIEW_ONLY',
  showPricingClientLeader: false,
  showPricingClientViewer: false,
  allowClientMeetings: false,
  documentCount: 2,
  folderCount: 16,
  completionPercentage: 13,
  populatedFolders: 2,
};
const inactiveProject = {
  ...activeProject,
  id: 'inactive-project',
  name: 'Archived Villa',
  projectCode: 'ANDF02',
  status: 'INACTIVE',
};
const projects = [activeProject, inactiveProject];

it('keeps desktop directory and details free of project code and status labels', () => {
  const { rerender } = render(<DesktopProjectsView initialView="list" projects={projects} />);
  expect(screen.queryByText(inactiveProject.name)).not.toBeInTheDocument();
  expect(screen.queryByText(activeProject.projectCode)).not.toBeInTheDocument();
  expect(screen.queryByText('Active')).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Table View' }));
  expect(screen.getByRole('table')).toHaveTextContent(activeProject.name);
  expect(screen.getByRole('table')).not.toHaveTextContent(inactiveProject.name);
  expect(screen.getByRole('table')).not.toHaveTextContent(activeProject.projectCode);

  fireEvent.click(screen.getByRole('button', { name: 'Open' }));
  expect(screen.getByTestId('desktop-project-phases')).toBeInTheDocument();
  expect(screen.queryByText(activeProject.projectCode)).not.toBeInTheDocument();
  expect(screen.queryByText('Active')).not.toBeInTheDocument();

  rerender(<DesktopProjectsView initialView="list" projects={[{ ...activeProject, status: 'INACTIVE' }]} />);
  expect(screen.getByTestId('desktop-projects-directory')).toBeInTheDocument();
  expect(screen.queryByText(activeProject.name)).not.toBeInTheDocument();
});

it.each(['grid', 'list'] as const)('shows only active mobile projects in %s mode', (viewMode) => {
  const onOpen = vi.fn();
  render(<MobileProjectsView projects={projects} viewMode={viewMode} onOpenProjectDetail={onOpen} />);

  expect(screen.queryByText(inactiveProject.name)).not.toBeInTheDocument();
  expect(screen.queryByText(activeProject.projectCode)).not.toBeInTheDocument();
  expect(screen.queryByText('Active')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Courtyard House/ }));
  expect(onOpen).toHaveBeenCalledWith(activeProject.projectCode);
});
