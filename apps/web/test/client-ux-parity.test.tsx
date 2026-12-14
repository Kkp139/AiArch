// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DesktopDashboardView } from '../src/components/desktop/DesktopDashboardView';
import { MobileDashboard } from '../src/components/mobile/MobileDashboard';

const SAMPLE_PROJECTS = [
  { id: 'p1', projectCode: 'AF-01', name: 'Antilla', status: 'ACTIVE' },
  { id: 'p2', projectCode: 'AF-02', name: 'Old Site', status: 'INACTIVE' },
] as any[];

const SAMPLE_VERIFICATIONS = [
  { id: 'v1', status: 'APPROVED', title: 'Drawing 1' },
  { id: 'v2', status: 'APPROVED', title: 'Drawing 2' },
  { id: 'v3', status: 'PENDING', title: 'Drawing 3' },
] as any[];

describe('Client UX & RBAC Parity (Desktop + Mobile)', () => {
  it('DesktopDashboardView hides Progress Report from CLIENT_VIEWER & STAFF, shows accurate Active & Pending counts', () => {
    const onNavigateTab = vi.fn();
    const { rerender } = render(
      <DesktopDashboardView
        user={{ fullName: 'Viewer', role: 'CLIENT_VIEWER' }}
        projects={SAMPLE_PROJECTS}
        verifications={SAMPLE_VERIFICATIONS}
        onNavigateTab={onNavigateTab}
      />
    );
    expect(screen.queryByText('Progress Reports')).not.toBeInTheDocument();

    rerender(
      <DesktopDashboardView
        user={{ fullName: 'Staff', role: 'STAFF' }}
        projects={SAMPLE_PROJECTS}
        verifications={SAMPLE_VERIFICATIONS}
        onNavigateTab={onNavigateTab}
      />
    );
    expect(screen.queryByText('Progress Reports')).not.toBeInTheDocument();

    rerender(
      <DesktopDashboardView
        user={{ fullName: 'Faraz Bhai', role: 'ADMIN' }}
        projects={SAMPLE_PROJECTS}
        verifications={SAMPLE_VERIFICATIONS}
        onNavigateTab={onNavigateTab}
      />
    );
    expect(screen.getByText('Progress Reports')).toBeInTheDocument();
    expect(screen.getByText('1 Active')).toBeInTheDocument();
    expect(screen.getByText('1 Pending')).toBeInTheDocument();
  });

  it('MobileDashboard hides Progress Report from CLIENT_VIEWER & STAFF and routes Staff Quick Actions correctly', () => {
    const onNavigate = vi.fn();
    const { rerender } = render(
      <MobileDashboard
        user={{ fullName: 'Viewer', role: 'CLIENT_VIEWER' }}
        projects={SAMPLE_PROJECTS}
        onNavigate={onNavigate}
      />
    );
    expect(screen.queryByText('Progress Report')).not.toBeInTheDocument();

    rerender(
      <MobileDashboard
        user={{ fullName: 'Adnan', role: 'STAFF' }}
        projects={SAMPLE_PROJECTS}
        onNavigate={onNavigate}
      />
    );
    expect(screen.queryByText('Progress Report')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Upload drawing'));
    expect(onNavigate).toHaveBeenCalledWith('projects');

    fireEvent.click(screen.getByText('Review Approvals'));
    expect(onNavigate).toHaveBeenCalledWith('verification');
  });
});
