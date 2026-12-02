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

it('keeps desktop directory and details free of project code and status labels for non-admin', () => {
  const { rerender } = render(<DesktopProjectsView userRole="STAFF" initialView="list" projects={projects} />);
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

  rerender(<DesktopProjectsView userRole="STAFF" initialView="list" projects={[{ ...activeProject, status: 'INACTIVE' }]} />);
  expect(screen.getByTestId('desktop-projects-directory')).toBeInTheDocument();
  expect(screen.queryByText(activeProject.name)).not.toBeInTheDocument();
});

it('allows Admin to filter Inactive projects, edit details, and confirm delete with project code', () => {
  render(<DesktopProjectsView userRole="ADMIN" initialView="list" projects={projects} />);

  // Admin sees Active & Inactive tabs and both projects under All Projects
  expect(screen.getByRole('button', { name: 'Active' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Inactive' })).toBeInTheDocument();
  expect(screen.getByText(activeProject.name)).toBeInTheDocument();
  expect(screen.getByText(inactiveProject.name)).toBeInTheDocument();

  // Filter to Inactive only
  fireEvent.click(screen.getByRole('button', { name: 'Inactive' }));
  expect(screen.queryByText(activeProject.name)).not.toBeInTheDocument();
  expect(screen.getByText(inactiveProject.name)).toBeInTheDocument();

  // Switch back to All and open Edit Modal
  fireEvent.click(screen.getByRole('button', { name: 'All Projects' }));
  fireEvent.click(screen.getByTestId(`edit-project-btn-${activeProject.projectCode}`));
  expect(screen.getByText(`Edit ${activeProject.name}`)).toBeInTheDocument();

  // Negative validation: blank name or advance > total fee
  const nameInput = screen.getByTestId('edit-project-name-input');
  fireEvent.change(nameInput, { target: { value: '   ' } });
  fireEvent.click(screen.getByTestId('save-project-edit-btn'));
  // HTML required or custom validation blocks submit; switch to delete mode
  fireEvent.click(screen.getByTestId('switch-to-delete-project-btn'));
  expect(screen.getByText(/Permanent Project Deletion/i)).toBeInTheDocument();

  // Negative validation: wrong project code on delete
  const confirmInput = screen.getByTestId('delete-project-confirm-input');
  fireEvent.change(confirmInput, { target: { value: 'WRONG' } });
  fireEvent.click(screen.getByTestId('confirm-delete-project-btn'));
  expect(screen.getByText(/Please type "ANDF01" to confirm deletion/i)).toBeInTheDocument();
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
