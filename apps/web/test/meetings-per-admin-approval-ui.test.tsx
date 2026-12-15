// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DesktopMeetingsView } from '../src/components/desktop/DesktopMeetingsView';
import { MobileMeetingsView } from '../src/components/mobile/MobileMeetingsView';

const PARTIAL_MEETING = {
  id: 'm-multi-1',
  projectCode: 'AF-01',
  projectName: 'Antilla',
  requestedBy: 'Dr. Mehta',
  bookingDate: '2026-12-20',
  slot: '12:00 – 13:30',
  agenda: 'Structural & Facade Review',
  type: 'OFFICE_MEETING',
  status: 'REQUESTED',
  hostAdminIds: ['adm-1', 'adm-2'],
  hostAdminNames: { 'adm-1': 'Faraz Bhai', 'adm-2': 'Admin Two' },
  adminApprovals: { 'adm-1': 'APPROVED', 'adm-2': 'PENDING' },
  approvalProgress: {
    approvedCount: 1,
    totalCount: 2,
    pendingAdminIds: ['adm-2'],
    approvedAdminIds: ['adm-1'],
  },
  canCurrentAdminApprove: false,
} as any;

describe('Meetings Per-Admin Multi-Approval UI Parity (Desktop + Mobile)', () => {
  it('DesktopMeetingsView: shows 1/2 Approved, per-host pills, and hides Approve for Admin 1 who already approved', () => {
    const { rerender } = render(
      <DesktopMeetingsView
        userRole="ADMIN"
        currentUserId="adm-1"
        meetings={[PARTIAL_MEETING]}
      />
    );

    expect(screen.getByText('1/2 Approved')).toBeInTheDocument();
    expect(screen.getByText(/Faraz Bhai/)).toBeInTheDocument();
    expect(screen.getByText(/Admin Two/)).toBeInTheDocument();
    expect(screen.getByText(/You Approved • Awaiting Co-Host/i)).toBeInTheDocument();
    expect(screen.queryByTestId('approve-meeting-btn')).not.toBeInTheDocument();

    // Admin 2 (pending) sees Approve button inside detail modal
    rerender(
      <DesktopMeetingsView
        userRole="ADMIN"
        currentUserId="adm-2"
        meetings={[{ ...PARTIAL_MEETING, canCurrentAdminApprove: true }]}
      />
    );
    fireEvent.click(screen.getByTestId('view-details-btn-m-multi-1'));
    expect(screen.getByTestId('approve-meeting-btn')).toBeInTheDocument();
  });

  it('MobileMeetingsView: shows 1/2 Approved, per-host pills, and gates Approve identically to Desktop', () => {
    const { rerender } = render(
      <MobileMeetingsView
        userRole="ADMIN"
        currentUserId="adm-1"
        meetings={[PARTIAL_MEETING]}
      />
    );

    expect(screen.getByText('1/2 Approved')).toBeInTheDocument();
    expect(screen.getByText(/You Approved • Awaiting Co-Host/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Approve$/i })).not.toBeInTheDocument();

    rerender(
      <MobileMeetingsView
        userRole="ADMIN"
        currentUserId="adm-2"
        meetings={[{ ...PARTIAL_MEETING, canCurrentAdminApprove: true }]}
      />
    );
    expect(screen.getByRole('button', { name: /^Approve$/i })).toBeInTheDocument();
  });

  it('MobileMeetingsView: shows 0/2 Approved badge, resolves Record hostAdminNames, and survives async projects allowClientMeetings flip without hook crash', () => {
    const zeroApprovedMeeting = {
      ...PARTIAL_MEETING,
      id: 'm-zero-1',
      adminApprovals: { 'adm-1': 'PENDING', 'adm-2': 'PENDING' },
      approvalProgress: {
        approvedCount: 0,
        totalCount: 2,
        pendingAdminIds: ['adm-1', 'adm-2'],
        approvedAdminIds: [],
      },
      canCurrentAdminApprove: true,
    };

    render(
      <MobileMeetingsView
        userRole="ADMIN"
        currentUserId="adm-1"
        meetings={[zeroApprovedMeeting]}
      />
    );
    expect(screen.getByText('0/2 Approved')).toBeInTheDocument();
    expect(screen.getByText(/Faraz Bhai/)).toBeInTheDocument();
    expect(screen.getByText(/Admin Two/)).toBeInTheDocument();

    // Verify no React hook order crash when projects load asynchronously for CLIENT_LEADER
    const { rerender: rerenderClient } = render(
      <MobileMeetingsView
        userRole="CLIENT_LEADER"
        currentUserId="cli-1"
        projects={[]}
        meetings={[]}
      />
    );
    rerenderClient(
      <MobileMeetingsView
        userRole="CLIENT_LEADER"
        currentUserId="cli-1"
        projects={[{ id: 'p1', projectCode: 'AF-01', name: 'Antilla', allowClientMeetings: false }]}
        meetings={[]}
      />
    );
    expect(screen.getByText(/Meetings Disabled by Studio/i)).toBeInTheDocument();
  });

  it('removes I am In / I am Out RSVP buttons and hides Reschedule/Cancel for CLIENT_LEADER on CONFIRMED meetings (Desktop + Mobile)', () => {
    const confirmedMeeting = {
      ...PARTIAL_MEETING,
      id: 'm-conf-1',
      slot: '12:00–12:30',
      status: 'CONFIRMED',
      requestedBy: 'Dr. Mehta',
    };

    const { unmount } = render(
      <DesktopMeetingsView
        userRole="CLIENT_LEADER"
        userName="Dr. Mehta"
        currentUserId="cli-1"
        meetings={[confirmedMeeting]}
      />
    );
    fireEvent.click(screen.getByTestId('view-details-btn-m-conf-1'));
    expect(screen.queryByTestId('rsvp-in-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('rsvp-out-btn')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Reschedule$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Cancel Meeting/i })).not.toBeInTheDocument();
    unmount();

    render(
      <MobileMeetingsView
        userRole="CLIENT_LEADER"
        userFullName="Dr. Mehta"
        currentUserId="cli-1"
        meetings={[confirmedMeeting]}
      />
    );
    expect(screen.queryByRole('button', { name: /I'm In/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /I'm Out/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Reschedule$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Cancel$/i })).not.toBeInTheDocument();
  });
});
