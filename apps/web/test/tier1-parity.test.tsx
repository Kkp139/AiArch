import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MobilePaymentView } from '../src/components/mobile/MobilePaymentView';
import { MobileDrawingFolderView } from '../src/components/mobile/MobileDrawingFolderView';
import { MobileProgressReportView } from '../src/components/mobile/MobileProgressReportView';
import { MobileUserManagementView } from '../src/components/mobile/MobileUserManagementView';
import { MobileActivityLogView } from '../src/components/mobile/MobileActivityLogView';
import { MobileMoreMenu } from '../src/components/mobile/MobileMoreMenu';

describe('Tier 1 Security, RBAC & Data-Correctness Parity', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('MobilePaymentView restricts Report Discrepancy to CLIENT_LEADER (blocks CLIENT_VIEWER)', () => {
    const project = {
      id: 'p1',
      projectCode: 'AF-01',
      name: 'Antilla',
      category: 'Residential',
      siteLocation: 'Ahmedabad',
      status: 'ACTIVE' as const,
      totalAgreedFee: 100000,
      advancePaymentReceived: 20000,
      allowClientDownloads: 'VIEW_AND_DOWNLOAD' as const,
      showPricingClientLeader: true,
      showPricingClientViewer: true,
      allowClientMeetings: true,
    };
    const payments = [
      {
        id: 'pay-1',
        projectId: 'p1',
        projectCode: 'AF-01',
        projectName: 'Antilla',
        milestoneTitle: 'Booking',
        amount: 20000,
        paymentMode: 'UPI',
        status: 'CONFIRMED',
        recordedBy: 'Admin',
        createdAt: '2026-12-10',
      },
    ];

    const { rerender } = render(
      <MobilePaymentView
        userRole="CLIENT_VIEWER"
        showPricing={true}
        projects={[project]}
        selectedProjectCode="AF-01"
        onSelectProjectCode={() => {}}
        payments={payments as any}
        onCreatePayment={async () => {}}
        onUpdatePayment={async () => {}}
        onSubmitDiscrepancy={async () => {}}
        onBack={() => {}}
      />,
    );
    expect(screen.queryByRole('button', { name: /Report Discrepancy/i })).not.toBeInTheDocument();

    rerender(
      <MobilePaymentView
        userRole="CLIENT_LEADER"
        showPricing={true}
        projects={[project]}
        selectedProjectCode="AF-01"
        onSelectProjectCode={() => {}}
        payments={payments as any}
        onCreatePayment={async () => {}}
        onUpdatePayment={async () => {}}
        onSubmitDiscrepancy={async () => {}}
        onBack={() => {}}
      />,
    );
    expect(screen.getByRole('button', { name: /Report Discrepancy/i })).toBeInTheDocument();
  });

  it('MobileDrawingFolderView restricts direct Upload button to ADMIN (blocks STAFF)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          projectStatus: 'ACTIVE',
          allowClientDownloads: 'VIEW_AND_DOWNLOAD',
          folders: [],
        }),
      }),
    );

    const { rerender } = render(
      <MobileDrawingFolderView
        projectName="Antilla"
        projectCode="AF-01"
        phaseName="Concept Design"
        folderName="01 Site Drawings"
        userRole="STAFF"
        onBack={() => {}}
        onNavigateProjects={() => {}}
        onNavigateDetail={() => {}}
        onSelectDrawing={() => {}}
      />,
    );
    await waitFor(() => expect(screen.queryByRole('button', { name: /Upload/i })).not.toBeInTheDocument());

    rerender(
      <MobileDrawingFolderView
        projectName="Antilla"
        projectCode="AF-01"
        phaseName="Concept Design"
        folderName="01 Site Drawings"
        userRole="ADMIN"
        onBack={() => {}}
        onNavigateProjects={() => {}}
        onNavigateDetail={() => {}}
        onSelectDrawing={() => {}}
      />,
    );
    expect(screen.getAllByRole('button', { name: /Upload/i }).length).toBeGreaterThan(0);
  });

  it('MobileProgressReportView fetches /api/projects/:code/progress-report for dynamic custom folder totals', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        projectCode: 'AF-01',
        projectName: 'Antilla',
        completionPercentage: 50,
        populatedCategories: 9,
        totalCategories: 18,
        phaseBreakdown: {
          concept: { populated: 3, total: 6, percentage: 50 },
          construction: { populated: 5, total: 10, percentage: 50 },
          other: { populated: 1, total: 2, percentage: 50 },
        },
        categories: [],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MobileProgressReportView
        userRole="ADMIN"
        projects={[
          {
            id: 'p1',
            projectCode: 'AF-01',
            name: 'Antilla',
            category: 'Residential',
            siteLocation: 'Ahmedabad',
            status: 'ACTIVE',
            totalAgreedFee: 0,
            advancePaymentReceived: 0,
            allowClientDownloads: 'VIEW_AND_DOWNLOAD',
            showPricingClientLeader: true,
            showPricingClientViewer: false,
            allowClientMeetings: true,
          },
        ]}
        selectedProjectCode="AF-01"
        onBack={() => {}}
      />,
    );

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/projects/AF-01/progress-report',
        expect.any(Object),
      );
    });
    expect(screen.getAllByText('50%').length).toBeGreaterThan(0);
  });

  it('MobileActivityLogView renders and searches summary field cleanly', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          logs: [
            {
              id: 'log-1',
              action: 'UPDATE',
              actorName: 'Faraz Bhai',
              entityType: 'PROJECT',
              summary: 'Renamed Villa Alpha',
              createdAt: '2026-12-10T10:00:00Z',
            },
          ],
        }),
      }),
    );

    render(
      <MobileActivityLogView
        userRole="ADMIN"
        onBack={() => {}}
      />,
    );

    expect(await screen.findByText('Renamed Villa Alpha')).toBeInTheDocument();
    const search = screen.getByPlaceholderText(/Search/i);
    fireEvent.change(search, { target: { value: 'Villa Alpha' } });
    expect(screen.getByText('Renamed Villa Alpha')).toBeInTheDocument();

    fireEvent.change(search, { target: { value: 'nonexistent-xyz' } });
    expect(screen.queryByText('Renamed Villa Alpha')).not.toBeInTheDocument();
  });

  it('MobileMoreMenu calls onOpenProfile when provided', () => {
    const onOpenProfile = vi.fn();
    render(
      <MobileMoreMenu
        user={{
          id: 'u1',
          username: 'faraz',
          fullName: 'Faraz Bhai',
          role: 'ADMIN',
          mobile: '+919876543210',
        }}
        userRole="ADMIN"
        projects={[]}
        onOpenUserManagement={() => {}}
        onOpenProfile={onOpenProfile}
        onNavigateTab={() => {}}
        onLogout={() => {}}
      />,
    );

    fireEvent.click(screen.getByText('My Profile'));
    expect(onOpenProfile).toHaveBeenCalledTimes(1);
  });

  it('MobileUserManagementView validates 10-digit Indian mobile on Edit User', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        users: [
          {
            id: 'u2',
            username: 'adnan',
            fullName: 'Adnan',
            role: 'STAFF',
            mobile: '+919876543210',
            status: 'ACTIVE',
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MobileUserManagementView
        userRole="ADMIN"
        projects={[]}
        onBack={() => {}}
      />,
    );

    const userCard = await screen.findByText('Adnan');
    fireEvent.click(userCard);
    const mobileInput = screen.getByDisplayValue('9876543210');
    fireEvent.change(mobileInput, { target: { value: '12345' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Role & Projects/i }));

    expect(fetchMock).not.toHaveBeenCalledWith(
      expect.stringContaining('/api/auth/users/u2'),
      expect.objectContaining({ method: 'PATCH' }),
    );
  });
});
