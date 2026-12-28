import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { UnifiedMeetingsView, FIXED_DAILY_SLOTS } from '../src/components/shared/UnifiedMeetingsView';

describe('Task 5: Unified Meetings Scheduler', () => {
  it('blocks STAFF role strictly per Master Spec Chapter 14', () => {
    render(<UnifiedMeetingsView userRole="STAFF" />);

    expect(screen.getByTestId('meetings-staff-restricted')).toBeInTheDocument();
    expect(screen.getByText('Meetings Access Restricted')).toBeInTheDocument();
    expect(screen.queryByTestId('daily-slots-grid')).not.toBeInTheDocument();
  });

  it('renders calendar date picker and the 3 studio daily slots (12:00, 16:00, 18:00) after checking availability', () => {
    render(<UnifiedMeetingsView userRole="ADMIN" />);

    expect(screen.getByTestId('figma-meeting-panel')).toBeInTheDocument();
    expect(screen.getByTestId('meeting-date-picker')).toBeInTheDocument();
    expect(screen.getByTestId('figma-meeting-slots')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Check Available Slots/i }));

    // Verify 3 daily slots
    expect(FIXED_DAILY_SLOTS).toHaveLength(3);
    expect(screen.getByTestId('reserve-slot-slot-1')).toBeInTheDocument();
    expect(screen.getByTestId('reserve-slot-slot-2')).toBeInTheDocument();
    expect(screen.getByTestId('reserve-slot-slot-3')).toBeInTheDocument();
  });

  it('renders office meetings only without 1-tap Google Meet links', () => {
    render(<UnifiedMeetingsView userRole="ADMIN" />);

    expect(screen.queryByTestId('meet-btn-m-101')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Google Meet/i })).not.toBeInTheDocument();
  });

  it('ADMIN can schedule consultation directly via centered modal dialog', () => {
    const onScheduleSuccess = vi.fn();
    render(<UnifiedMeetingsView userRole="ADMIN" onScheduleSuccess={onScheduleSuccess} />);

    // Open schedule modal via unified [...] menu (matching Figma 02.01 / 02.03)
    fireEvent.click(screen.getByTestId('meetings-more-btn'));
    fireEvent.click(screen.getByTestId('menu-schedule-btn'));

    expect(screen.getByTestId('schedule-meeting-modal')).toBeInTheDocument();

    // Fill agenda
    const agendaInput = screen.getByTestId('textarea-meeting-agenda');
    fireEvent.change(agendaInput, {
      target: { value: 'Structural column alignment & plumbing sleeve approval' },
    });

    // Confirm
    const submitBtn = screen.getByTestId('confirm-schedule-btn');
    fireEvent.click(submitBtn);

    expect(onScheduleSuccess).toHaveBeenCalledWith(
      expect.objectContaining({
        agenda: 'Structural column alignment & plumbing sleeve approval',
        status: 'CONFIRMED',
      })
    );
  });

  it('CLIENT_LEADER creates consultation request with PENDING_APPROVAL status', () => {
    const onScheduleSuccess = vi.fn();
    render(<UnifiedMeetingsView userRole="CLIENT_LEADER" onScheduleSuccess={onScheduleSuccess} />);

    // Client sees Request Meeting button
    const requestBtn = screen.getByTestId('client-request-meeting-btn');
    fireEvent.click(requestBtn);

    expect(screen.getByTestId('schedule-meeting-modal')).toBeInTheDocument();

    const agendaInput = screen.getByTestId('textarea-meeting-agenda');
    fireEvent.change(agendaInput, {
      target: { value: 'Requesting review of poolside terrace finishes' },
    });

    const submitBtn = screen.getByTestId('confirm-schedule-btn');
    fireEvent.click(submitBtn);

    expect(onScheduleSuccess).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'PENDING_APPROVAL',
      })
    );
  });

  it('opens reschedule modal from meeting details and updates meeting status to RESCHEDULED', () => {
    render(<UnifiedMeetingsView userRole="ADMIN" />);

    fireEvent.click(screen.getByTestId('view-details-btn-m-101'));
    const detailModal = screen.getByTestId('meeting-detail-modal');
    expect(detailModal).toBeInTheDocument();

    const rescheduleBtn = within(detailModal).getByRole('button', { name: /^Reschedule$/i });
    fireEvent.click(rescheduleBtn);

    expect(screen.getByTestId('reschedule-meeting-modal')).toBeInTheDocument();

    const confirmBtn = screen.getByTestId('confirm-reschedule-btn');
    fireEvent.click(confirmBtn);

    // Modal closes and meeting status becomes Reschedule Pending
    expect(screen.queryByTestId('reschedule-meeting-modal')).not.toBeInTheDocument();
    expect(screen.getByText('Reschedule Pending')).toBeInTheDocument();
    expect(screen.getByTestId('filter-tab-rescheduled')).toHaveTextContent('Rescheduled (1)');
  });
});
