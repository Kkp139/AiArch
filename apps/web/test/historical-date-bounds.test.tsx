// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MobilePaymentView } from '../src/components/mobile/MobilePaymentView';
import { DesktopPaymentsView } from '../src/components/desktop/DesktopPaymentsView';
import { MobileAnnouncementsView } from '../src/components/mobile/MobileAnnouncementsView';
import { AnnouncementsPolicies } from '../src/pages/Announcements/AnnouncementsPolicies';
import { StaffReportsPanel } from '../src/components/shared/StaffReportsPanel';
import { RegularizationFilterBar, RegularizationFilterState } from '../src/components/shared/RegularizationFilterBar';

describe('Historical date filters disallow future dates', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-16T10:00:00+05:30'));
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve([]),
        } as Response)
      )
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('MobilePaymentView From and To date pickers disable dates after today and handle To-first + clear edge cases', () => {
    render(<MobilePaymentView userRole="ADMIN" />);

    // Select To first (Dec 14) -> From should disable > Dec 14 (e.g. 15, 16, 17)
    fireEvent.click(screen.getByRole('button', { name: 'To date' }));
    expect(screen.getByRole('button', { name: '16' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: '17' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '25' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '14' }));

    fireEvent.click(screen.getByRole('button', { name: 'From date' }));
    expect(screen.getByRole('button', { name: '14' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: '15' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '16' })).toBeDisabled();

    // Clear To -> From should now allow up to today (Dec 16) again, while still blocking Dec 17
    const clearBtns = screen.getAllByRole('button', { name: 'Clear date' });
    fireEvent.click(clearBtns[0]);

    const fromBtn = screen.getByRole('button', { name: 'From date' });
    if (fromBtn.getAttribute('aria-expanded') !== 'true') {
      fireEvent.click(fromBtn);
    }
    expect(screen.getByRole('button', { name: '16' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: '17' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '16' }));
    expect(screen.getByRole('button', { name: 'From date' })).toHaveTextContent('16-12-2026');
  });

  it('DesktopPaymentsView Filter Payments disables future dates and applies date filter on Apply Filters', () => {
    render(<DesktopPaymentsView userRole="ADMIN" />);

    fireEvent.click(screen.getByRole('button', { name: 'Open Filters' }));

    fireEvent.click(screen.getByRole('button', { name: 'Filter payments from date' }));
    expect(screen.getByRole('button', { name: '16' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: '17' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '16' }));

    fireEvent.click(screen.getByRole('button', { name: 'Filter payments to date' }));
    expect(screen.getByRole('button', { name: '15' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '16' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: '17' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '16' }));

    fireEvent.click(screen.getByRole('button', { name: 'Apply Filters' }));
    expect(screen.getByRole('button', { name: 'Open Filters' })).toBeInTheDocument();
  });

  it('MobileAnnouncementsView and Desktop AnnouncementsPolicies From/To filters disable dates after today and Mobile shows Announcements header without subtitle', () => {
    const { unmount } = render(<MobileAnnouncementsView userRole="ADMIN" />);

    expect(screen.getByRole('heading', { name: 'Announcements' })).toBeInTheDocument();
    expect(screen.queryByText(/Bulletins & Policies/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/A&F Design Official Notices/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'From date' }));
    expect(screen.getByRole('button', { name: '16' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: '17' })).toBeDisabled();
    // Monkey test: clicking disabled future date 17 is ignored and does not change From value
    fireEvent.click(screen.getByRole('button', { name: '17' }));
    expect(screen.getByRole('button', { name: 'From date' })).toHaveTextContent('DD-MM-YYYY');

    fireEvent.click(screen.getByRole('button', { name: '14' }));

    fireEvent.click(screen.getByRole('button', { name: 'To date' }));
    expect(screen.getByRole('button', { name: '13' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '16' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: '17' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '16' }));

    // Monkey test: rapidly toggle Today on/off, then Clear Dates restores empty range
    const todayBtn = screen.getByRole('button', { name: /^Today$/i });
    fireEvent.click(todayBtn);
    fireEvent.click(todayBtn);
    fireEvent.click(todayBtn);
    expect(screen.getByRole('button', { name: 'Clear Dates' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear Dates' }));
    expect(screen.getByRole('button', { name: 'From date' })).toHaveTextContent('DD-MM-YYYY');
    expect(screen.getByRole('button', { name: 'To date' })).toHaveTextContent('DD-MM-YYYY');
    unmount();

    render(<AnnouncementsPolicies userRole="ADMIN" />);
    fireEvent.click(screen.getByTestId('ann-pol-from-date-filter'));
    expect(screen.getByRole('button', { name: '16' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: '17' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '14' }));

    fireEvent.click(screen.getByTestId('ann-pol-to-date-filter'));
    expect(screen.getByRole('button', { name: '13' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '16' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: '17' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '16' }));

    // Desktop Clear Dates button parity
    fireEvent.click(screen.getByRole('button', { name: 'Clear Dates' }));
    expect(screen.getByTestId('ann-pol-from-date-filter')).toHaveTextContent('From (DD-MM-YYYY)');
  });

  it('StaffReportsPanel From and To date pickers disable dates after today and enforce From <= To', () => {
    render(<StaffReportsPanel />);

    fireEvent.click(screen.getByRole('button', { name: 'Report from date' }));
    expect(screen.getByRole('button', { name: '16' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: '17' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '14' }));

    fireEvent.click(screen.getByRole('button', { name: 'Report to date' }));
    expect(screen.getByRole('button', { name: '13' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '16' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: '17' })).toBeDisabled();
  });

  it('RegularizationFilterBar blocks future dates when maxDate is today and allows future dates when maxDate is undefined', () => {
    const Harness: React.FC<{ maxDate?: string }> = ({ maxDate }) => {
      const [filters, setFilters] = useState<RegularizationFilterState>({
        period: 'CUSTOM',
        customFrom: '',
        customTo: '',
        status: 'ALL',
        staffId: 'ALL',
      });
      return (
        <RegularizationFilterBar
          filters={filters}
          onChange={setFilters}
          staffOptions={[]}
          showStaffFilter={false}
          totalCount={0}
          approvedCount={0}
          pendingCount={0}
          maxDate={maxDate}
        />
      );
    };

    const { rerender } = render(<Harness maxDate="2026-12-16" />);
    fireEvent.click(screen.getByRole('button', { name: 'Custom range from date' }));
    expect(screen.getByRole('button', { name: '16' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: '17' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '14' }));

    fireEvent.click(screen.getByRole('button', { name: 'Custom range to date' }));
    expect(screen.getByRole('button', { name: '13' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '17' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '16' }));

    // Leave mode: maxDate is undefined -> future dates allowed
    rerender(<Harness maxDate={undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Custom range to date' }));
    expect(screen.getByRole('button', { name: '25' })).not.toBeDisabled();
  });
});
