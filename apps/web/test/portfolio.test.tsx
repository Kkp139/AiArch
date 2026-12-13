import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DesktopDashboardView } from '../src/components/desktop/DesktopDashboardView';
import { MobileDashboard } from '../src/components/mobile/MobileDashboard';
import { PortfolioView } from '../src/components/shared/PortfolioView';

describe('Portfolio Module UI & Desktop-Mobile Parity', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('P-01 & N-05: shows Portfolio tile ONLY for ADMIN on both Desktop and Mobile Dashboards', () => {
    const adminUser = {
      id: 'u1',
      username: 'faraz',
      fullName: 'Faraz Bhai',
      role: 'ADMIN' as const,
      mobile: '9999999999',
    };

    const { rerender } = render(
      <DesktopDashboardView
        user={adminUser}
        projects={[]}
        verifications={[]}
        payments={[]}
        meetings={[]}
      />,
    );
    expect(screen.getByText('Portfolio')).toBeInTheDocument();

    rerender(
      <DesktopDashboardView
        user={{ ...adminUser, role: 'STAFF' }}
        projects={[]}
        verifications={[]}
        payments={[]}
        meetings={[]}
      />,
    );
    expect(screen.queryByText('Portfolio')).not.toBeInTheDocument();

    const { rerender: rerenderMobile } = render(
      <MobileDashboard user={adminUser} onNavigateTab={() => {}} />,
    );
    expect(screen.getByText('Portfolio')).toBeInTheDocument();

    for (const role of ['STAFF', 'CLIENT_LEADER', 'CLIENT_VIEWER'] as const) {
      rerenderMobile(
        <MobileDashboard user={{ ...adminUser, role }} onNavigateTab={() => {}} />,
      );
      expect(screen.queryByText('Portfolio')).not.toBeInTheDocument();
    }
  });

  it('N-05: blocks non-ADMIN users from PortfolioView directly', () => {
    render(
      <PortfolioView
        userRole="STAFF"
        authHeaders={{ Authorization: 'Bearer tok' }}
        onBack={() => {}}
      />,
    );
    expect(screen.getByTestId('portfolio-access-denied')).toBeInTheDocument();
  });

  it('P-03, P-14, N-06, E-04: creates project, toggles Grid/List, clears modal error on reopen', async () => {
    const projectsStore: any[] = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/portfolio/projects' && (!init?.method || init.method === 'GET')) {
        return {
          ok: true,
          json: async () => ({ projects: projectsStore }),
        };
      }
      if (url === '/api/portfolio/projects' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body || '{}'));
        const created = {
          id: 'p-1',
          name: body.name,
          location: body.location,
          category: body.category,
          _count: { items: 0 },
        };
        projectsStore.unshift(created);
        return { ok: true, json: async () => ({ project: created }) };
      }
      return { ok: true, json: async () => ({}) };
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <PortfolioView
        userRole="ADMIN"
        authHeaders={{ Authorization: 'Bearer tok' }}
        onBack={() => {}}
        compact={true}
      />,
    );

    expect(await screen.findByTestId('portfolio-empty-state')).toBeInTheDocument();

    // Open modal, trigger validation error, close & reopen -> stale error cleared
    fireEvent.click(screen.getByTestId('new-portfolio-project-btn'));
    fireEvent.click(screen.getByTestId('portfolio-save-btn'));
    expect(screen.getByText('Project name is required.')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Cancel'));
    fireEvent.click(screen.getByTestId('new-portfolio-project-btn'));
    expect(screen.queryByText('Project name is required.')).not.toBeInTheDocument();

    // Create Ahmedabad Metro
    fireEvent.change(screen.getByTestId('portfolio-name-input'), {
      target: { value: 'Ahmedabad Metro' },
    });
    fireEvent.click(screen.getByTestId('portfolio-save-btn'));

    await waitFor(() => {
      expect(screen.getByText('Ahmedabad Metro')).toBeInTheDocument();
    });

    // Toggle Grid -> List
    expect(screen.getByTestId('portfolio-grid')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'List View' }));
    expect(screen.getByTestId('portfolio-list')).toBeInTheDocument();
  });
});
