import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DesktopVerificationView } from '../src/components/desktop/DesktopVerificationView';

describe('Task 7: Desktop Master-Detail Drawing Verification', () => {
  it('strictly blocks CLIENT roles as verification is an internal studio workflow', () => {
    render(<DesktopVerificationView userRole="CLIENT_LEADER" />);

    expect(screen.getByTestId('verification-client-restricted')).toBeInTheDocument();
    expect(screen.getByText('Internal Studio Verification Workflow')).toBeInTheDocument();
    expect(screen.queryByTestId('master-detail-split')).not.toBeInTheDocument();
  });

  it('renders Figma verification table layout for ADMIN', () => {
    render(<DesktopVerificationView userRole="ADMIN" />);

    expect(screen.getByTestId('desktop-verification-view')).toBeInTheDocument();
    expect(screen.getByTestId('verification-overview-kpis')).toBeInTheDocument();
    expect(screen.getByTestId('verification-table-card')).toBeInTheDocument();
    expect(screen.getByTestId('queue-item-ver-101')).toBeInTheDocument();
  });

  it('opens Drawing Review modal when clicking a row or Review button', () => {
    render(<DesktopVerificationView userRole="ADMIN" />);

    const item2 = screen.getByTestId('queue-item-ver-102');
    fireEvent.click(item2);

    expect(screen.getByTestId('drawing-review-modal')).toBeInTheDocument();
    expect(
      screen.getAllByText('Courtyard Reflecting Pool Hydraulic Drainage Sump Section').length
    ).toBeGreaterThan(0);
  });

  it('ADMIN can approve drawing inside Drawing Review modal and apply official studio seal', () => {
    const onApprove = vi.fn();
    render(<DesktopVerificationView userRole="ADMIN" onApprove={onApprove} />);

    // Open Drawing Review modal for ver-101
    fireEvent.click(screen.getByTestId('row-review-btn-ver-101'));
    expect(screen.getByTestId('drawing-review-modal')).toBeInTheDocument();
    expect(screen.queryByTestId('official-studio-seal')).not.toBeInTheDocument();

    // Click Approve button inside modal
    const approveBtn = screen.getByTestId('approve-seal-btn');
    fireEvent.click(approveBtn);

    expect(onApprove).toHaveBeenCalledWith('ver-101');
    expect(screen.getByTestId('official-studio-seal')).toBeInTheDocument();
    expect(screen.getByText('APPROVED FOR CONSTRUCTION')).toBeInTheDocument();
  });

  it('ADMIN can request revision via Drawing Review modal and centered Send for Revision modal', () => {
    const onRequestRevision = vi.fn();
    render(<DesktopVerificationView userRole="ADMIN" onRequestRevision={onRequestRevision} />);

    // Open Drawing Review modal for ver-101
    fireEvent.click(screen.getByTestId('row-review-btn-ver-101'));

    // Click Send for Revision button
    const revisionBtn = screen.getByTestId('request-revision-btn');
    fireEvent.click(revisionBtn);

    expect(screen.getByTestId('revision-modal')).toBeInTheDocument();

    // Fill notes
    const textarea = screen.getByTestId('textarea-revision-feedback');
    fireEvent.change(textarea, {
      target: { value: 'Adjust column centerlines along grid axis C-4' },
    });

    const submitBtn = screen.getByTestId('submit-revision-btn');
    fireEvent.click(submitBtn);

    expect(onRequestRevision).toHaveBeenCalledWith(
      'ver-101',
      'Adjust column centerlines along grid axis C-4'
    );
    expect(screen.queryByTestId('revision-modal')).not.toBeInTheDocument();
  });

  it('STAFF can resubmit a revision-required drawing via pre-filled Resubmit Design modal', () => {
    render(<DesktopVerificationView userRole="STAFF" />);

    fireEvent.click(screen.getByTestId('row-resubmit-btn-ver-104'));
    expect(screen.getByTestId('staff-submit-drawing-modal')).toBeInTheDocument();
    expect(screen.getByText('Resubmit Design')).toBeInTheDocument();
    expect(screen.getByTestId('input-submit-title')).toHaveValue(
      'Master Bedroom Smoked Oak Wardrobe Joinery Details'
    );
  });

  it('STAFF can submit a new drawing for technical verification', () => {
    const onSubmitDrawing = vi.fn();
    render(<DesktopVerificationView userRole="STAFF" onSubmitDrawing={onSubmitDrawing} />);

    // Staff sees submit button
    const submitBtn = screen.getByTestId('staff-submit-drawing-btn');
    fireEvent.click(submitBtn);

    expect(screen.getByTestId('staff-submit-drawing-modal')).toBeInTheDocument();

    // Enter details
    const titleInput = screen.getByTestId('input-submit-title');
    fireEvent.change(titleInput, { target: { value: 'Reflected Ceiling Cove Detailing' } });

    const modal = screen.getByTestId('staff-submit-drawing-modal');
    const fileInput = modal.querySelector('input[type="file"]') as HTMLInputElement;
    const pdfFile = new File(['%PDF-1.4'], 'AF-VILLA_CEILING_Cove_Detailing.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [pdfFile] } });

    const confirmBtn = screen.getByTestId('confirm-staff-submit-btn');
    fireEvent.click(confirmBtn);

    expect(onSubmitDrawing).toHaveBeenCalledWith(
      expect.objectContaining({
        drawingTitle: 'Reflected Ceiling Cove Detailing',
        status: 'PENDING_APPROVAL',
      })
    );
    expect(screen.queryByTestId('staff-submit-drawing-modal')).not.toBeInTheDocument();
  });
});
