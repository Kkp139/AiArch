import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { WorkSlotsEditor } from '../src/components/shared/WorkSlotsEditor';
import { DEFAULT_WORK_UPDATE_SLOTS } from '../src/utils/workSlots';
import { DesktopDashboardView } from '../src/components/desktop/DesktopDashboardView';
import { MobileDashboard } from '../src/components/mobile/MobileDashboard';
import { AttendanceHistoryView } from '../src/components/shared/AttendanceHistoryView';
import { DesktopAttendanceView } from '../src/components/desktop/DesktopAttendanceView';
import { MobileSettingsView } from '../src/components/mobile/MobileSettingsView';
import { MobileAttendanceView } from '../src/components/mobile/MobileAttendanceView';

describe('Work Slots Editor & Staff Dashboard Pending Update UI', () => {
  it('WorkSlotsEditor: renders default 3 slots with IST reminders and supports add/edit/remove', () => {
    const onChange = vi.fn();
    render(<WorkSlotsEditor slots={DEFAULT_WORK_UPDATE_SLOTS} onChange={onChange} />);

    expect(screen.getByText(/Slot 1: 10:30 AM - 1:30 PM/)).toBeInTheDocument();
    expect(screen.getByText(/Slot 2: 2:30 PM - 5:00 PM/)).toBeInTheDocument();
    expect(screen.getByText(/Slot 3: 5:00 PM - 7:30 PM/)).toBeInTheDocument();
    expect(screen.getByText(/1:00 PM & 1:20 PM/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Add Slot/i }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toHaveLength(4);

    fireEvent.click(screen.getByRole('button', { name: /Remove slot 2/i }));
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange.mock.calls[1][0]).toHaveLength(2);
  });

  it('WorkSlotsEditor Negative: disables remove button when only 1 slot remains', () => {
    const onChange = vi.fn();
    render(<WorkSlotsEditor slots={[DEFAULT_WORK_UPDATE_SLOTS[0]]} onChange={onChange} />);
    const removeBtn = screen.getByRole('button', { name: /Remove slot 1/i });
    expect(removeBtn).toBeDisabled();
  });

  it('DesktopDashboardView: shows pending work updates banner only for clocked-in STAFF with pending slots', () => {
    const onNavigateTab = vi.fn();
    const { rerender } = render(
      <DesktopDashboardView
        user={{ fullName: 'Staff A', role: 'STAFF' }}
        projects={[]}
        attendanceStatus={{
          isClockedIn: true,
          pendingUpdates: ['10:30 AM - 1:30 PM', '2:30 PM - 5:00 PM'],
        }}
        onNavigateTab={onNavigateTab}
      />
    );

    expect(screen.getByTestId('desktop-pending-updates-banner')).toBeInTheDocument();
    expect(screen.getByText(/2 Daily Work Updates Pending/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Submit Update/i }));
    expect(onNavigateTab).toHaveBeenCalledWith('updates');

    // Negative: hidden when 0 pending updates
    rerender(
      <DesktopDashboardView
        user={{ fullName: 'Staff A', role: 'STAFF' }}
        projects={[]}
        attendanceStatus={{ isClockedIn: true, pendingUpdates: [] }}
        onNavigateTab={onNavigateTab}
      />
    );
    expect(screen.queryByTestId('desktop-pending-updates-banner')).not.toBeInTheDocument();
  });

  it('MobileDashboard: shows pending work updates banner for clocked-in STAFF and navigates on tap', () => {
    const onNavigate = vi.fn();
    render(
      <MobileDashboard
        user={{ fullName: 'Staff A', role: 'STAFF' }}
        attendanceStatus={{
          isClockedIn: true,
          pendingUpdates: ['5:00 PM - 7:30 PM'],
        }}
        onNavigate={onNavigate}
      />
    );

    const banner = screen.getByTestId('mobile-pending-updates-banner');
    expect(banner).toBeInTheDocument();
    expect(screen.getByText(/1 Work Update Pending/i)).toBeInTheDocument();
    fireEvent.click(banner);
    expect(onNavigate).toHaveBeenCalledWith('attendance');
  });

  it('AttendanceHistoryView: past-day missing Clock-Out shows Missing / 0h 0m, and updates after Regularization', () => {
    const yesterday = new Date(Date.now() - 86400000);
    const ymd = new Date(yesterday.getTime() + 330 * 60000).toISOString().slice(0, 10);
    const clockInIso = `${ymd}T05:00:00.000Z`;
    const clockOutIso = `${ymd}T13:00:00.000Z`;

    const { rerender } = render(
      <AttendanceHistoryView
        staff={{ userId: 'u1', fullName: 'Staff A', username: 'staffa' }}
        sessions={[
          {
            id: 's1',
            staffName: 'Staff A',
            username: 'staffa',
            clockInAt: clockInIso,
            clockOutAt: null,
            dailyUpdates: [],
          },
        ]}
        regularizations={[]}
      />
    );

    expect(screen.getByText(/Missing Clock-Out/)).toBeInTheDocument();
    expect(screen.getByText('0h 0m')).toBeInTheDocument();

    // After Admin approves Regularization setting clockOutAt to +8h
    rerender(
      <AttendanceHistoryView
        staff={{ userId: 'u1', fullName: 'Staff A', username: 'staffa' }}
        sessions={[
          {
            id: 's1',
            staffName: 'Staff A',
            username: 'staffa',
            clockInAt: clockInIso,
            clockOutAt: clockOutIso,
            isRegularized: true,
            dailyUpdates: [],
          },
        ]}
        regularizations={[]}
      />
    );
    expect(screen.getByText('8h 0m')).toBeInTheDocument();
  });

  it('DesktopAttendanceView (updates mode): renders inline form for clocked-in STAFF and clean cards for ADMIN without Update Schedule clutter', () => {
    const { rerender } = render(
      <DesktopAttendanceView
        user={{ id: 's1', fullName: 'Staff A', role: 'STAFF', username: 'staffa' } as any}
        mode="updates"
        projects={[{ id: 'p1', projectCode: 'AF-VILLA', name: 'Villa' } as any]}
        isClockedIn={true}
        pendingUpdates={['10:30 AM - 1:30 PM']}
      />
    );

    expect(screen.getByTestId('desktop-staff-updates-layout')).toBeInTheDocument();
    expect(screen.getByText('Submit Daily Work Log')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Log Work Update/i })).toBeInTheDocument();
    expect(screen.queryByText('Update Schedule')).not.toBeInTheDocument();

    // Negative: not clocked-in Staff sees clear Clock-In notice instead of form
    rerender(
      <DesktopAttendanceView
        user={{ id: 's1', fullName: 'Staff A', role: 'STAFF', username: 'staffa' } as any}
        mode="updates"
        projects={[]}
        isClockedIn={false}
        pendingUpdates={[]}
      />
    );
    expect(screen.getByTestId('desktop-updates-not-clocked-in')).toBeInTheDocument();

    // Admin sees clean card layout + staff filter, no Update Schedule button
    rerender(
      <DesktopAttendanceView
        user={{ id: 'a1', fullName: 'Admin', role: 'ADMIN', username: 'admin' } as any}
        mode="updates"
        projects={[]}
      />
    );
    expect(screen.getByTestId('desktop-admin-updates-layout')).toBeInTheDocument();
    const staffSelect = screen.getByLabelText('Filter updates by staff');
    expect(staffSelect).toBeInTheDocument();
    expect(screen.queryByText('Update Schedule')).not.toBeInTheDocument();

    // Interactive filter: toggle All Dates & Reset
    fireEvent.click(screen.getByRole('button', { name: 'All Dates' }));
    fireEvent.change(staffSelect, { target: { value: 'ALL' } });
  });

  it('DesktopAttendanceView (Leave Modal Parity): renders RequiredMark, required attrs, and inline error instead of silent disabled submit', () => {
    render(
      <DesktopAttendanceView
        user={{ id: 'a1', fullName: 'Admin', role: 'ADMIN', username: 'admin' } as any}
        mode="attendance"
        projects={[]}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Leave/i }));
    fireEvent.click(screen.getByRole('button', { name: /Add Staff Leave/i }));

    const submitBtn = screen.getByRole('button', { name: /Add & Approve Leave/i });
    expect(submitBtn).not.toBeDisabled();

    // Negative: submitting with < 3 chars shows inline modal error inside modal (not silent)
    const reasonBox = screen.getByPlaceholderText(/Explain the reason for regularization or leave/i);
    expect(reasonBox).toBeRequired();
    fireEvent.change(reasonBox, { target: { value: 'ab' } });
    fireEvent.submit(submitBtn.closest('form')!);
    expect(screen.getByText('Please enter a reason (at least 3 characters).')).toBeInTheDocument();
  });

  it('MobileSettingsView Negative: blocks saving empty Studio Brand Title or Allowed Extensions', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        settings: {
          firmName: 'A&F Design',
          maxFileSizeMb: 50,
          allowedExtensions: '.pdf,.dwg',
          updateTriggerMode: 'FIXED_SLOTS',
        },
      }),
    }));

    render(<MobileSettingsView userRole="ADMIN" onBack={() => {}} />);
    const firmInput = await screen.findByDisplayValue('A&F Design');
    fireEvent.change(firmInput, { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Studio Governance/i }));
    expect(screen.getByText('Studio / Firm Name is required.')).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('MobileAttendanceView (updates mode): matches Desktop Updates — hides Geofence/Holiday/Attendance tabs for ADMIN and shows Staff/Date filters', () => {
    render(
      <MobileAttendanceView
        userRole="ADMIN"
        userFullName="Faraz Bhai"
        mode="updates"
        projects={[]}
        onBack={() => {}}
      />
    );

    // Negative: Attendance-only controls MUST NOT appear in Updates mode
    expect(screen.queryByText('Geofence')).not.toBeInTheDocument();
    expect(screen.queryByText('Holiday')).not.toBeInTheDocument();
    expect(screen.queryByText(/Staff Roster/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Regularization/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Total Staff')).not.toBeInTheDocument();

    // Positive: Updates-only controls MUST appear (Today, All Dates, Submitted, Pending, Staff dropdown, Date picker)
    expect(screen.getByRole('button', { name: 'Today' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All Dates' })).toBeInTheDocument();
    expect(screen.getByText(/0 Submitted/i)).toBeInTheDocument();
    expect(screen.getByText(/0 Pending/i)).toBeInTheDocument();
    expect(screen.getByLabelText('Filter mobile updates by staff')).toBeInTheDocument();
    expect(screen.getByLabelText('Filter mobile updates by date')).toBeInTheDocument();
  });
});
