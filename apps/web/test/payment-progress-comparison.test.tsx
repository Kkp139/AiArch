import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ProjectSummary } from '../src/App';
import {
  derivePaymentProgressFromProject,
  PaymentProgressComparison,
} from '../src/components/shared/PaymentProgressComparison';
import { DesktopProgressReportView } from '../src/components/desktop/DesktopProgressReportView';
import { MobileProgressReportView } from '../src/components/mobile/MobileProgressReportView';

const baseProject: ProjectSummary = {
  id: 'p1',
  projectCode: 'AF-VILLA',
  name: 'Antilla Villa',
  category: 'Residential',
  siteLocation: 'Ahmedabad',
  status: 'ACTIVE',
  totalAgreedFee: 1000000,
  advancePaymentReceived: 200000,
  allowClientDownloads: 'VIEW_AND_DOWNLOAD',
  showPricingClientLeader: true,
  showPricingClientViewer: false,
  allowClientMeetings: true,
  documentCount: 10,
  folderCount: 16,
  completionPercentage: 65,
  populatedFolders: 10,
};

afterEach(() => vi.unstubAllGlobals());

describe('Payment Progress Comparison (Win-Win Dual Bar & RBAC)', () => {
  it('respects pricing visibility RBAC for Admin, Client Leader, and Client Viewer', () => {
    expect(derivePaymentProgressFromProject(baseProject, 'ADMIN')?.percentage).toBe(20);
    expect(derivePaymentProgressFromProject(baseProject, 'CLIENT_LEADER')?.percentage).toBe(20);
    expect(derivePaymentProgressFromProject(baseProject, 'CLIENT_VIEWER')).toBeNull();
    expect(derivePaymentProgressFromProject({ ...baseProject, totalAgreedFee: 0 }, 'ADMIN')).toBeNull();
  });

  it('shows polite Payment due nudge when work is ahead, Payments ahead when payment leads, and Aligned when balanced', () => {
    const { rerender } = render(
      <PaymentProgressComparison
        projectPercentage={65}
        paymentProgress={{ totalAgreedFee: 1000000, totalPaid: 200000, percentage: 20 }}
      />,
    );
    expect(screen.getByTestId('payment-progress-comparison').textContent).toContain('Work ahead by 45% • Payment due');

    rerender(
      <PaymentProgressComparison
        projectPercentage={20}
        paymentProgress={{ totalAgreedFee: 1000000, totalPaid: 650000, percentage: 65 }}
      />,
    );
    expect(screen.getByTestId('payment-progress-comparison').textContent).toContain('Payments ahead by 45%');

    rerender(
      <PaymentProgressComparison
        projectPercentage={50}
        paymentProgress={{ totalAgreedFee: 1000000, totalPaid: 550000, percentage: 55 }}
      />,
    );
    expect(screen.getByTestId('payment-progress-comparison').textContent).toContain('Aligned');
  });

  it('renders Payment Progress inside Desktop and Mobile Progress Report when pricing is visible, and hides when disabled', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          projectCode: 'AF-VILLA',
          projectName: 'Antilla Villa',
          completionPercentage: 63,
          populatedCategories: 10,
          pendingCategories: 6,
          totalCategories: 16,
          paymentProgress: { totalAgreedFee: 1000000, totalPaid: 200000, remainingAmount: 800000, percentage: 20 },
          folders: Array.from({ length: 16 }, (_, i) => ({
            categoryCode: `C${i}`,
            folderName: `Folder ${i}`,
            phaseGroup: i < 6 ? 'CONCEPT' : 'CONSTRUCTION',
            fileCount: i < 10 ? 1 : 0,
          })),
          categories: [],
        }),
      }),
    );

    const { unmount } = render(
      <DesktopProgressReportView
        userRole="CLIENT_LEADER"
        projects={[baseProject]}
        selectedProjectCode="AF-VILLA"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Antilla Villa/i }));
    expect(await screen.findByTestId('payment-progress-comparison')).toBeInTheDocument();
    expect(screen.getByTestId('payment-progress-comparison').textContent).toContain('Work ahead by 43% • Payment due');
    unmount();

    // Mobile: Client Leader sees it; Client Viewer (showPricingClientViewer=false) does NOT see it
    const { unmount: unmountMobileLeader } = render(
      <MobileProgressReportView
        userRole="CLIENT_LEADER"
        projects={[baseProject]}
        selectedProjectCode="AF-VILLA"
        onBack={() => {}}
      />,
    );
    expect(await screen.findByTestId('payment-progress-comparison')).toBeInTheDocument();
    unmountMobileLeader();

    render(
      <MobileProgressReportView
        userRole="CLIENT_LEADER"
        projects={[{ ...baseProject, showPricingClientLeader: false }]}
        selectedProjectCode="AF-VILLA"
        onBack={() => {}}
      />,
    );
    await screen.findByRole('button', { name: 'View all categories' });
    expect(screen.queryByTestId('payment-progress-comparison')).not.toBeInTheDocument();
  });
});
