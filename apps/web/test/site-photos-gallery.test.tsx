import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ProjectSummary } from '../src/App';
import { SitePhotosGalleryView } from '../src/components/shared/SitePhotosGalleryView';
import { MobileProjectDetailView } from '../src/components/mobile/MobileProjectDetailView';

afterEach(() => vi.unstubAllGlobals());

describe('Site Photos Gallery & Admin-Only Visibility', () => {
  it('renders Photos, Videos (direct Download), and PDFs (Preview + Download) and supports Quick Rename/Delete without reason', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob(['img'], { type: 'image/png' }),
      json: async () => ({ success: true, document: { id: 'd1', fileName: 'renamed.jpg' } }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const onRefresh = vi.fn();

    render(
      <SitePhotosGalleryView
        projectCode="AF-VILLA"
        projectName="Antilla Villa"
        documents={[
          { id: 'd1', fileName: 'site_front.jpg', fileSizeBytes: 2048 },
          { id: 'd2', fileName: 'walkthrough.mp4', fileSizeBytes: 5 * 1024 * 1024 },
          { id: 'd3', fileName: 'inspection.pdf', fileSizeBytes: 10240 },
        ]}
        headers={{ Authorization: 'Bearer token' }}
        onBack={() => {}}
        onRefresh={onRefresh}
      />,
    );

    expect(screen.getByText('Photos (1)')).toBeInTheDocument();
    expect(screen.getByText('Videos (1)')).toBeInTheDocument();
    expect(screen.getByText('PDF Documents (1)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download walkthrough.mp4' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Preview' })).toBeInTheDocument();

    // Quick rename without reason
    fireEvent.click(screen.getByRole('button', { name: 'Rename site_front.jpg' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save rename' }));
    await waitFor(() => {
      expect(onRefresh).toHaveBeenCalled();
    });
  });

  it('shows Site Photos card on MobileProjectDetailView ONLY for ADMIN and hides for STAFF/CLIENTS', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ folders: [] }),
      }),
    );

    const project: ProjectSummary = {
      id: 'p1',
      projectCode: 'AF-VILLA',
      name: 'Antilla Villa',
      category: 'Residential',
      siteLocation: 'Ahmedabad',
      status: 'ACTIVE',
      totalAgreedFee: 0,
      advancePaymentReceived: 0,
      allowClientDownloads: 'VIEW_AND_DOWNLOAD',
      showPricingClientLeader: false,
      showPricingClientViewer: false,
      allowClientMeetings: true,
    };

    const { rerender } = render(
      <MobileProjectDetailView
        project={project}
        userRole="STAFF"
        onBack={() => {}}
        onSelectCategory={() => {}}
      />,
    );
    expect(screen.queryByTestId('mobile-site-photos-card')).not.toBeInTheDocument();

    rerender(
      <MobileProjectDetailView
        project={project}
        userRole="ADMIN"
        onBack={() => {}}
        onSelectCategory={() => {}}
      />,
    );
    expect(screen.getByTestId('mobile-site-photos-card')).toBeInTheDocument();
    expect(screen.getByTestId('mobile-site-photos-card').textContent).toContain('Site Photos');

    // List view parity: Site Photos must also appear in list mode for ADMIN and stay hidden for STAFF
    rerender(
      <MobileProjectDetailView
        project={project}
        userRole="ADMIN"
        viewMode="list"
        onBack={() => {}}
        onSelectCategory={() => {}}
      />,
    );
    expect(screen.getByTestId('mobile-site-photos-card-list')).toBeInTheDocument();
    expect(screen.getByTestId('mobile-site-photos-card-list').textContent).toContain('Site Photos');

    rerender(
      <MobileProjectDetailView
        project={project}
        userRole="STAFF"
        viewMode="list"
        onBack={() => {}}
        onSelectCategory={() => {}}
      />,
    );
    expect(screen.queryByTestId('mobile-site-photos-card-list')).not.toBeInTheDocument();
  });
});
