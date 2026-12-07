import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DesktopDashboardView } from '../src/components/desktop/DesktopDashboardView';

describe('Task 3: DesktopDashboardView', () => {
  it('renders compact Bento Grid and quick actions for ADMIN role', () => {
    const adminUser = { fullName: 'Farhaz Patel', role: 'ADMIN' as const };
    const onOpenUpload = vi.fn();
    const onScheduleMeeting = vi.fn();

    render(
      <DesktopDashboardView
        user={adminUser}
        onOpenUpload={onOpenUpload}
        onScheduleMeeting={onScheduleMeeting}
      />
    );

    expect(screen.getByTestId('desktop-dashboard-view')).toBeInTheDocument();
    expect(screen.getByTestId('dashboard-bento-grid')).toBeInTheDocument();
    expect(screen.getByTestId('bento-card-projects')).toBeInTheDocument();
    expect(screen.getByTestId('bento-card-meetings')).toBeInTheDocument();
    expect(screen.getByTestId('bento-card-payments')).toBeInTheDocument();
    expect(screen.getByTestId('bento-card-verification')).toBeInTheDocument();
    expect(screen.getByTestId('dashboard-next-move-bar')).toBeInTheDocument();

    // Quick Action buttons in Make the next move bar
    const uploadBtn = screen.getByTestId('quick-action-upload');
    fireEvent.click(uploadBtn);
    expect(onOpenUpload).toHaveBeenCalledTimes(1);

    const scheduleBtn = screen.getByTestId('quick-action-schedule');
    fireEvent.click(scheduleBtn);
    expect(onScheduleMeeting).toHaveBeenCalledTimes(1);
  });

  it('STAFF role strictly hides Payments and Meetings per RBAC specification', () => {
    const staffUser = { fullName: 'Priya Mehta', role: 'STAFF' as const };

    render(<DesktopDashboardView user={staffUser} />);

    // Financials and Meetings must NEVER be rendered for Staff
    expect(screen.queryByTestId('bento-card-payments')).not.toBeInTheDocument();
    expect(screen.queryByTestId('bento-card-meetings')).not.toBeInTheDocument();

    // Staff sees assigned targets, verification, and attendance card (Punch Attendance quick button removed)
    expect(screen.getByTestId('bento-card-targets')).toBeInTheDocument();
    expect(screen.getByTestId('bento-card-verification')).toBeInTheDocument();
    expect(screen.getByTestId('bento-card-attendance')).toBeInTheDocument();
    expect(screen.queryByTestId('dashboard-punch-btn')).not.toBeInTheDocument();
  });

  it('CLIENT_LEADER role renders Projects & Progress and only displays Payments when showPricing is true', () => {
    const clientNoPricing = {
      fullName: 'Aakash Mehta',
      role: 'CLIENT_LEADER' as const,
      showPricing: false,
    };

    const { rerender } = render(<DesktopDashboardView user={clientNoPricing} />);

    expect(screen.getByTestId('bento-card-projects')).toBeInTheDocument();
    expect(screen.queryByTestId('bento-card-payments')).not.toBeInTheDocument();

    const clientWithPricing = {
      fullName: 'Aakash Mehta',
      role: 'CLIENT_LEADER' as const,
      showPricing: true,
    };

    rerender(<DesktopDashboardView user={clientWithPricing} />);
    expect(screen.getByTestId('bento-card-payments')).toBeInTheDocument();
  });

  it('navigates to Meetings and Verification modules when Bento cards are clicked', () => {
    const adminUser = { fullName: 'Farhaz Patel', role: 'ADMIN' as const };
    const onNavigateTab = vi.fn();
    render(<DesktopDashboardView user={adminUser} onNavigateTab={onNavigateTab} />);

    fireEvent.click(screen.getByTestId('bento-card-meetings'));
    expect(onNavigateTab).toHaveBeenCalledWith('meetings');

    fireEvent.click(screen.getByTestId('bento-card-verification'));
    expect(onNavigateTab).toHaveBeenCalledWith('verification');
  });
});
