import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { VerificationDestinationPathBox } from '../src/components/shared/VerificationDestinationPathBox';
import { DesktopProjectsView } from '../src/components/desktop/DesktopProjectsView';

describe('Verification Destination Save Path Box & Staff Direct Vault Upload Guard', () => {
  it('displays full destination save path without Other warning for standard folders', () => {
    render(
      <VerificationDestinationPathBox
        projectName="Antilla Villa"
        projectCode="AF-VILLA"
        phaseGroup="CONCEPT"
        categoryCode="01_SITE_DRGS"
        categoryName="01 Site Drawings & Topographic Layout"
        drawingTitle="Kamal Plan"
        fileKey="projects/AF-VILLA/1700000000_kamal.pdf"
      />,
    );

    const box = screen.getByTestId('verification-destination-path');
    expect(box.textContent).toContain('Save Path on Approval');
    expect(box.textContent).toContain('Antilla Villa (AF-VILLA)');
    expect(box.textContent).toContain('Concept Design');
    expect(box.textContent).toContain('01 Site Drawings & Topographic Layout');
    expect(box.textContent).toContain('kamal.pdf');
    expect(box.textContent).not.toContain('Other — Verify Path');
  });

  it('highlights Other folder with Other — Verify Path badge so Admin can verify or request revision', () => {
    render(
      <VerificationDestinationPathBox
        projectName="Antilla Villa"
        projectCode="AF-VILLA"
        phaseGroup="OTHER"
        categoryCode="16_OTHER"
        categoryName="16 Other Reference & Handover"
        drawingTitle="Misc Sheet"
        fileKey="projects/AF-VILLA/1700000001_notes.pdf"
      />,
    );

    const box = screen.getByTestId('verification-destination-path');
    expect(box.textContent).toContain('Other — Verify Path');
    expect(box.textContent).toContain('notes.pdf');
  });

  it('hides direct Upload Drawing button in DesktopProjectsView for STAFF while keeping it for ADMIN', () => {
    const project = {
      id: 'p1',
      projectCode: 'AF-VILLA',
      name: 'Antilla Villa',
      category: 'Residential',
      siteLocation: 'Ahmedabad',
      status: 'ACTIVE' as const,
      totalAgreedFee: 0,
      advancePaymentReceived: 0,
      allowClientDownloads: 'VIEW_AND_DOWNLOAD',
      showPricingClientLeader: true,
      showPricingClientViewer: false,
      allowClientMeetings: true,
    };

    const { rerender } = render(
      <DesktopProjectsView
        userRole="STAFF"
        projects={[project]}
        selectedProjectCode="AF-VILLA"
        initialView="vault"
        onOpenUpload={() => {}}
      />,
    );
    expect(screen.queryByTestId('upload-drawing-btn')).not.toBeInTheDocument();

    rerender(
      <DesktopProjectsView
        userRole="ADMIN"
        projects={[project]}
        selectedProjectCode="AF-VILLA"
        initialView="vault"
        onOpenUpload={() => {}}
      />,
    );
    expect(screen.getByTestId('upload-drawing-btn')).toBeInTheDocument();
  });
});
