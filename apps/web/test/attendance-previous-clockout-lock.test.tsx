import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DesktopAttendanceView } from '../src/components/desktop/DesktopAttendanceView';
import { MobileAttendanceView } from '../src/components/mobile/MobileAttendanceView';

describe('Previous-Day Missing Clock-Out UI Blocker (Desktop & Mobile Parity)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  function stubStatusWithPendingPrevious(dateStr = '2026-12-13') {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/api/attendance/status')) {
          return {
            ok: true,
            json: async () => ({
              isClockedIn: false,
              activeSession: null,
              pendingPreviousSession: {
                id: 'att-prev-1',
                clockInAt: `${dateStr}T04:30:00.000Z`,
                date: dateStr,
              },
              pendingUpdates: [],
              holidayToday: null,
              approvedLeaveToday: null,
            }),
          };
        }
        if (url.includes('/api/attendance/regularizations')) {
          return { ok: true, json: async () => ({ regularizations: [] }) };
        }
        if (url.includes('/api/attendance/my-history')) {
          return { ok: true, json: async () => ({ history: [] }) };
        }
        return { ok: true, json: async () => ({}) };
      }),
    );
  }

  it('N3/P4: Desktop disables Clock-In, shows blocker banner, and Request Regularization CTA pre-fills MISSED_CLOCK_OUT', async () => {
    stubStatusWithPendingPrevious('2026-12-13');

    render(
      <DesktopAttendanceView
        userRole="STAFF"
        userName="Adnan"
        mode="attendance"
        projects={[]}
        attendanceStatus={{
          isClockedIn: false,
          activeSession: null,
          pendingPreviousSession: {
            id: 'att-prev-1',
            clockInAt: '2026-12-13T04:30:00.000Z',
            date: '2026-12-13',
          },
          pendingUpdates: [],
        } as any}
      />,
    );

    const blocker = await screen.findByTestId('prev-clockout-blocker');
    expect(blocker).toHaveTextContent('2026-12-13');
    expect(screen.getByTestId('attendance-clock-in-btn')).toBeDisabled();

    fireEvent.click(screen.getByTestId('prev-clockout-regularize-btn'));
    await waitFor(() => {
      expect(screen.getByDisplayValue('2026-12-13')).toBeInTheDocument();
    });
  });

  it('N3/P4: Mobile disables Clock-In, shows blocker banner, and Request Regularization CTA pre-fills MISSED_CLOCK_OUT', async () => {
    stubStatusWithPendingPrevious('2026-12-13');

    render(
      <MobileAttendanceView
        userRole="STAFF"
        userFullName="Adnan"
        mode="attendance"
        projects={[]}
      />,
    );

    const blocker = await screen.findByTestId('mobile-prev-clockout-blocker');
    expect(blocker).toHaveTextContent('2026-12-13');
    expect(screen.getByTestId('mobile-clock-in-btn')).toBeDisabled();

    fireEvent.click(screen.getByTestId('mobile-prev-clockout-regularize-btn'));
    await waitFor(() => {
      expect(screen.getByDisplayValue('2026-12-13')).toBeInTheDocument();
    });
  });
});
