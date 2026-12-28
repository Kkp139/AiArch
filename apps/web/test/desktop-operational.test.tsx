import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { UnifiedAttendanceView } from '../src/components/shared/UnifiedAttendanceView';
import { UnifiedTargetsView } from '../src/components/shared/UnifiedTargetsView';

describe('Task 9: Desktop Attendance & Targets Operational Views', () => {
  describe('DesktopAttendanceView', () => {
    it('renders full staff roster, geofence audit, and metrics for ADMIN', () => {
      const adminUser = { fullName: 'Farhaz Patel', role: 'ADMIN' as const };
      const onApproveRegularization = vi.fn();

      render(
        <UnifiedAttendanceView
          user={adminUser}
          onApproveRegularization={onApproveRegularization}
        />
      );

      // Attendance Table (4 KPI cards, Audit Log, and Date-wise Staff Attendance Log were intentionally removed)
      expect(screen.queryByTestId('attendance-metric-total')).not.toBeInTheDocument();
      expect(screen.queryByText('Audit Log')).not.toBeInTheDocument();
      expect(screen.getAllByText('Work Hours').length).toBeGreaterThanOrEqual(1);

      // Staff Roster Table + Date Filter + Create Holiday
      expect(screen.getByTestId('attendance-roster-table')).toBeInTheDocument();
      expect(screen.getByTestId('roster-date-filter')).toBeInTheDocument();
      expect(screen.getByTestId('create-holiday-btn')).toBeInTheDocument();
      expect(screen.queryByTestId('attendance-register-table')).not.toBeInTheDocument();
      expect(screen.queryByText('Date-wise Staff Attendance Log')).not.toBeInTheDocument();
      expect(screen.getAllByText('Farhan Admani').length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText('Sonu Sharma').length).toBeGreaterThanOrEqual(1);

      // Tabs: switch to Regularization
      const regTab = screen.getByTestId('attendance-tab-regularization');
      fireEvent.click(regTab);
      expect(screen.getByTestId('attendance-regularization-queue')).toBeInTheDocument();
    });

    it('renders clock-in / clock-out controls for STAFF role', () => {
      const staffUser = { fullName: 'Priya Mehta', role: 'STAFF' as const };
      const onClockIn = vi.fn();

      render(
        <UnifiedAttendanceView
          user={staffUser}
          isClockedIn={false}
          onClockIn={onClockIn}
        />
      );

      const clockInBtn = screen.getByTestId('attendance-clock-in-btn');
      expect(clockInBtn).toBeInTheDocument();
      fireEvent.click(clockInBtn);
      expect(onClockIn).toHaveBeenCalledTimes(1);
    });

    it('restricts CLIENT_LEADER role with security card', () => {
      const clientUser = { fullName: 'Dr. Sameer Mehta', role: 'CLIENT_LEADER' as const };

      render(<UnifiedAttendanceView user={clientUser} />);

      expect(screen.getByTestId('attendance-restricted-card')).toBeInTheDocument();
      expect(screen.queryByTestId('attendance-roster-table')).not.toBeInTheDocument();
    });
  });

  describe('DesktopTargetsView', () => {
    it('renders targets board, metrics, and create modal for ADMIN', () => {
      const adminUser = { fullName: 'Farhaz Patel', role: 'ADMIN' as const };
      const onCreateTarget = vi.fn();

      render(
        <UnifiedTargetsView
          user={adminUser}
          onCreateTarget={onCreateTarget}
        />
      );

      // Metrics
      expect(screen.getByTestId('targets-metric-in-progress')).toBeInTheDocument();
      expect(screen.getByTestId('targets-metric-submitted')).toBeInTheDocument();
      expect(screen.getByTestId('targets-metric-completed')).toBeInTheDocument();

      // Targets Table
      expect(screen.getByTestId('targets-data-table')).toBeInTheDocument();
      expect(screen.getByText(/Complete Ground Floor Working Drawing Package/i)).toBeInTheDocument();

      // Admin + Create Target button & dialog
      const createBtn = screen.getByTestId('targets-create-btn');
      fireEvent.click(createBtn);
      expect(screen.getByTestId('targets-create-modal')).toBeInTheDocument();
    });

    it('allows STAFF to submit target for review with completion notes and attachment', async () => {
      const staffUser = { fullName: 'Rajesh Patel', role: 'STAFF' as const };
      const onSubmitReview = vi.fn();
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          if (String(input).includes('/api/targets/upload')) {
            return new Response(
              JSON.stringify({
                success: true,
                attachment: {
                  key: 'targets/u1/1700000000000_layout.pdf',
                  name: 'layout.pdf',
                  mimeType: 'application/pdf',
                  sizeBytes: 1024,
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          return new Response(JSON.stringify([]), { status: 200 });
        })
      );

      render(
        <UnifiedTargetsView
          user={staffUser}
          onSubmitReview={onSubmitReview}
        />
      );

      const submitBtn = screen.getByTestId('target-submit-btn-tgt-1');
      fireEvent.click(submitBtn);

      expect(screen.getByTestId('target-submit-modal')).toBeInTheDocument();
      const notesInput = screen.getByTestId('target-submit-notes');
      fireEvent.change(notesInput, { target: { value: 'All DWG layouts finalized.' } });

      const fileInput = screen.getByTestId('work-update-file-input');
      fireEvent.change(fileInput, {
        target: { files: [new File(['%PDF-1.4'], 'layout.pdf', { type: 'application/pdf' })] },
      });
      await screen.findByText('layout.pdf');

      const confirmBtn = screen.getByTestId('target-submit-confirm');
      fireEvent.click(confirmBtn);

      expect(onSubmitReview).toHaveBeenCalledWith('tgt-1', 'All DWG layouts finalized.');
      vi.unstubAllGlobals();
    });

    it('restricts CLIENT_LEADER from staff targets board', () => {
      const clientUser = { fullName: 'Dr. Sameer Mehta', role: 'CLIENT_LEADER' as const };

      render(<UnifiedTargetsView user={clientUser} />);

      expect(screen.getByTestId('targets-restricted-card')).toBeInTheDocument();
      expect(screen.queryByTestId('targets-data-table')).not.toBeInTheDocument();
    });
  });
});

