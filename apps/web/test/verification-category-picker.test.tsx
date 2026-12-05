import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { buildRoutedDrawingFilename, parseDrawingFilename } from '../src/utils/drawingNaming';
import { DrawingCategoryPicker } from '../src/components/verification/DrawingCategoryPicker';
import { DesktopVerificationView } from '../src/components/desktop/DesktopVerificationView';

describe('Drawing Category Picker & Auto-Routed Filename Builder', () => {
  it('converts any arbitrary filename into a valid backend-routed filename', () => {
    const routed = buildRoutedDrawingFilename('Kirti Oct 2026.pdf', 'AF-KAMPRO', '12_CEILING_DRGS');
    expect(routed).toBe('AF-KAMPRO_CEILING_Sheet_Kirti_Oct_2026.pdf');

    const parsed = parseDrawingFilename(routed, 'AF-KAMPRO');
    expect(parsed.valid).toBe(true);
    expect(parsed.categoryCode).toBe('12_CEILING_DRGS');
  });

  it('DrawingCategoryPicker supports 2-segment tabs, cross-segment search, and closes on select', () => {
    const onChange = vi.fn();
    render(<DrawingCategoryPicker value="01_SITE_DRGS" onChange={onChange} />);

    // Initially closed
    expect(screen.queryByTestId('category-option-01_SITE_DRGS')).not.toBeInTheDocument();

    // Open dropdown
    fireEvent.click(screen.getByTestId('category-picker-trigger'));

    // Concept tab shows 01 Site Drawings
    expect(screen.getByTestId('category-option-01_SITE_DRGS')).toBeInTheDocument();

    // Switch to Construction Design
    fireEvent.click(screen.getByTestId('category-segment-CONSTRUCTION'));
    expect(screen.getByTestId('category-option-12_CEILING_DRGS')).toBeInTheDocument();

    // Search across all categories and select
    fireEvent.change(screen.getByTestId('category-picker-search'), { target: { value: 'plumbing' } });
    fireEvent.click(screen.getByTestId('category-option-08_PLUMBING_DRGS'));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ id: '08_PLUMBING_DRGS', token: 'PLUMBING' }));

    // Closed after selecting
    expect(screen.queryByTestId('category-option-08_PLUMBING_DRGS')).not.toBeInTheDocument();
  });

  it('DesktopVerificationView accepts arbitrary PDF filenames and rejects unsupported extensions', () => {
    render(<DesktopVerificationView userRole="STAFF" projectCode="AF-KAMPRO" />);
    fireEvent.click(screen.getByTestId('staff-submit-drawing-btn'));

    const fileInput = screen.getByTestId('verification-file-input') as HTMLInputElement;

    // Positive: arbitrary filename allowed
    const validFile = new File(['%PDF-1.4'], 'Kirti Oct 2026.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [validFile] } });
    expect(screen.queryByText(/Invalid filename/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Kirti Oct 2026\.pdf/i)).toBeInTheDocument();

    // Negative: unsupported extension rejected
    const badFile = new File(['bad'], 'notes.txt', { type: 'text/plain' });
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    expect(screen.getByText(/Only PDF, DWG, PNG, and JPG files are allowed/i)).toBeInTheDocument();
  });
});
