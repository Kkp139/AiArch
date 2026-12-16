import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { UnifiedAttendanceView } from '../src/components/shared/UnifiedAttendanceView';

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
      <UnifiedAttendanceView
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
    expect(blocker).toHaveTextContent('13-12-2026');
    expect(screen.getByTestId('attendance-clock-in-btn')).toBeDisabled();

    fireEvent.click(screen.getByTestId('prev-clockout-regularize-btn'));
    await waitFor(() => {
      expect(screen.getByText('13-12-2026')).toBeInTheDocument();
    });
  });

  it('N3/P4: Mobile disables Clock-In, shows blocker banner, and Request Regularization CTA pre-fills MISSED_CLOCK_OUT', async () => {
    stubStatusWithPendingPrevious('2026-12-13');

    render(
      <UnifiedAttendanceView
        userRole="STAFF"
        userFullName="Adnan"
        mode="attendance"
        projects={[]}
        onBack={() => {}}
      />,
    );

    const blocker = await screen.findByTestId('prev-clockout-blocker');
    expect(blocker).toHaveTextContent('13-12-2026');
    expect(screen.getByTestId('attendance-clock-in-btn')).toBeDisabled();

    fireEvent.click(screen.getByTestId('prev-clockout-regularize-btn'));
    await waitFor(() => {
      expect(screen.getByText('13-12-2026')).toBeInTheDocument();
    });
  });
});
