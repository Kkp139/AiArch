import React, { useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { StarRating } from '../src/components/common/StarRating';
import { DesktopVerificationView } from '../src/components/desktop/DesktopVerificationView';
import { DesktopAttendanceView } from '../src/components/desktop/DesktopAttendanceView';

describe('5-Star Design Verification Rating & Approved Leave Clock-In/Out Gate', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('StarRating supports 1-5 selection, toggle-clear, and readOnly display', () => {
    const Wrapper = () => {
      const [val, setVal] = useState<number | null>(null);
      return <StarRating value={val} onChange={setVal} />;
    };
    const { rerender } = render(<Wrapper />);

    fireEvent.click(screen.getByTestId('star-btn-4'));
    expect(screen.getByTestId('star-rating-value')).toHaveTextContent('4/5');

    // Clicking the same star clears selection back to null (optional)
    fireEvent.click(screen.getByTestId('star-btn-4'));
    expect(screen.queryByTestId('star-rating-value')).not.toBeInTheDocument();

    rerender(<StarRating value={5} readOnly />);
    expect(screen.queryByTestId('star-btn-1')).not.toBeInTheDocument();
    expect(screen.getByTestId('star-rating-value')).toHaveTextContent('5/5');
  });

  it('ADMIN can optionally select 5-star rating when approving and STAFF sees the rating', () => {
    const onApprove = vi.fn();
    const { unmount } = render(<DesktopVerificationView userRole="ADMIN" onApprove={onApprove} />);

    fireEvent.click(screen.getByTestId('row-review-btn-ver-101'));
    fireEvent.click(screen.getByTestId('star-btn-4'));
    fireEvent.click(screen.getByTestId('approve-seal-btn'));

    expect(onApprove).toHaveBeenCalledWith(
      'ver-101',
      'Officially certified with Studio Architectural Seal.',
      4
    );
    unmount();

    // Staff sees approved item rating
    render(
      <DesktopVerificationView
        userRole="STAFF"
        items={[
          {
            id: 'ver-rated',
            drawingTitle: 'Rated Elevation Sheet',
            category: '04 Complete Architectural Package',
            revisionNumber: 1,
            status: 'APPROVED',
            starRating: 4,
            submittedAt: '2026-12-01T10:00:00Z',
          },
        ]}
      />
    );
    expect(screen.getByTestId('star-rating-value')).toHaveTextContent('4/5');
  });

  it('STAFF on approved leave today sees block banner, disabled Clock-In, and can request Admin leave cancellation', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, message: 'Leave cancellation request sent to Admin.' }),
    });
    globalThis.fetch = mockFetch as any;

    render(
      <DesktopAttendanceView
        userRole="STAFF"
        attendanceStatus={{
          isClockedIn: false,
          pendingUpdates: [],
          approvedLeaveToday: {
            id: 'leave-today-1',
            reason: 'Personal errand',
            targetDate: '2026-12-03',
          },
        }}
      />
    );

    expect(screen.getByTestId('approved-leave-block-banner')).toBeInTheDocument();
    expect(screen.getByTestId('attendance-clock-in-btn')).toBeDisabled();

    const reqBtn = screen.getByTestId('request-leave-cancel-btn');
    fireEvent.click(reqBtn);

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledWith(
        '/api/attendance/regularizations/leave-today-1/request-cancel',
        expect.objectContaining({ method: 'POST' })
      );
    });
    expect(screen.getByTestId('request-leave-cancel-btn')).toHaveTextContent(
      'Cancel Request Sent to Admin'
    );
  });
});
