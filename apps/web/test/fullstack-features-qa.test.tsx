import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { LoginPage } from '../src/pages/Auth/LoginPage';
import { DesktopTopNav } from '../src/components/desktop/DesktopTopNav';
import { MobileShell } from '../src/components/mobile/MobileShell';
import {
  UnifiedAttendanceView,
  computeLeaveDurationDays,
  formatLeaveTypeLabel,
} from '../src/components/shared/UnifiedAttendanceView';
import { UnifiedMeetingsView } from '../src/components/shared/UnifiedMeetingsView';
import { AttendanceSummaryPanel } from '../src/components/shared/AttendanceSummaryPanel';
import { AttendanceHistoryView } from '../src/components/shared/AttendanceHistoryView';
import { getTodayIstYmd, addDaysYmd } from '../src/utils/dateFormat';

const mockLogin = vi.fn();
vi.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({
    login: mockLogin,
    user: null,
    token: null,
    isAuthenticated: false,
    logout: vi.fn(),
  }),
}));

let mockIsMobile = false;
vi.mock('../src/hooks/useResponsive', () => ({
  useResponsive: () => ({ isMobile: mockIsMobile, isTablet: false, isDesktop: !mockIsMobile }),
}));

vi.mock('../src/pwa/usePwaInstall', () => ({
  usePwaInstall: () => ({ canShowInstallButton: false, triggerInstall: vi.fn() }),
}));

describe('Full-Stack Features QA Matrix (Avatar Upload, Leave Types/Multi-Day, Admin Unavailability)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    mockIsMobile = false;
  });

  describe('Feature 1: Profile Photo Upload & Avatar Display Parity', () => {
    it('shows avatar <img> in both DesktopTopNav and MobileShell when avatarUrl is provided, and falls back to initials when null', () => {
      const { rerender, container } = render(
        <DesktopTopNav
          user={{ fullName: 'Aarav Patel', role: 'ADMIN', avatarUrl: '/api/auth/avatar/u1?v=abc' }}
        />
      );
      expect(container.querySelector('img[src="/api/auth/avatar/u1?v=abc"]')).not.toBeNull();

      rerender(<DesktopTopNav user={{ fullName: 'Aarav Patel', role: 'ADMIN', avatarUrl: null }} />);
      expect(container.querySelector('img[src="/api/auth/avatar/u1?v=abc"]')).toBeNull();
      expect(screen.getByText('AP')).toBeInTheDocument();

      const mobileRender = render(
        <MobileShell
          user={{ fullName: 'Aarav Patel', role: 'ADMIN', avatarUrl: '/api/auth/avatar/u1?v=xyz' }}
          activeTab="home"
          onTabChange={vi.fn()}
          onOpenNotifications={vi.fn()}
        >
          <div>content</div>
        </MobileShell>
      );
      expect(mobileRender.container.querySelector('img[src="/api/auth/avatar/u1?v=xyz"]')).not.toBeNull();
    });

    it('validates MIME/size and uploads a real PNG photo on Confirm Details step', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes('/api/auth/login')) {
          return new Response(
            JSON.stringify({
              success: true,
              requireDeviceApproval: true,
              approvalChallengeToken: 'challenge-token-123456',
              userPreview: {
                id: 'u-meera',
                fullName: 'Meera Shah',
                username: 'meerashah',
                role: 'STAFF',
                mobile: '9876543210',
                avatarUrl: null,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.includes('/api/auth/devices/upload-avatar')) {
          return new Response(
            JSON.stringify({
              success: true,
              avatarKey: 'avatars/u-meera_1.png',
              avatarUrl: '/api/auth/avatar/u-meera?v=avatars/u-meera_1.png',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({}), { status: 200 });
      });

      mockIsMobile = false;
      render(<LoginPage />);

      fireEvent.change(screen.getByLabelText(/^Username$/i), { target: { value: 'meerashah' } });
      fireEvent.change(screen.getByLabelText(/^Password$/i), { target: { value: 'pass1234' } });
      fireEvent.click(screen.getByRole('button', { name: /^Sign in$/i }));

      await waitFor(() => {
        expect(screen.getByTestId('confirm-upload-photo-btn')).toBeInTheDocument();
      });

      const fileInput = screen.getByTestId('confirm-avatar-file-input') as HTMLInputElement;

      // Negative: reject non-image MIME type (SVG/PDF)
      const badFile = new File(['<svg></svg>'], 'bad.svg', { type: 'image/svg+xml' });
      fireEvent.change(fileInput, { target: { files: [badFile] } });
      await waitFor(() => {
        expect(screen.getByRole('alert')).toHaveTextContent(/Only PNG, JPG, or WEBP/i);
      });

      // Negative: reject oversized (> 5 MB) PNG
      const hugeBuf = new Uint8Array(5 * 1024 * 1024 + 10);
      const hugeFile = new File([hugeBuf], 'huge.png', { type: 'image/png' });
      fireEvent.change(fileInput, { target: { files: [hugeFile] } });
      await waitFor(() => {
        expect(screen.getByRole('alert')).toHaveTextContent(/5 MB/i);
      });

      // Positive: valid PNG uploads and updates preview avatar <img> + CTA label
      const goodFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10])], 'meera.png', {
        type: 'image/png',
      });
      fireEvent.change(fileInput, { target: { files: [goodFile] } });
      await waitFor(() => {
        expect(screen.getByTestId('confirm-upload-photo-btn')).toHaveTextContent(/Change photo/i);
      });
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/auth/devices/upload-avatar',
        expect.objectContaining({ method: 'POST' })
      );
      fetchSpy.mockRestore();
    });
  });

  describe('Feature 2: Leave Types & Multi-Day Leave Duration', () => {
    it('formats leave type labels and computes multi-day duration accurately without TZ drift', () => {
      expect(formatLeaveTypeLabel('CASUAL')).toBe('Casual Leave');
      expect(formatLeaveTypeLabel('SICK')).toBe('Sick Leave');
      expect(formatLeaveTypeLabel('PAID')).toBe('Paid Leave');
      expect(formatLeaveTypeLabel('UNPAID')).toBe('Unpaid Leave');
      expect(formatLeaveTypeLabel(undefined)).toBe('Casual Leave');

      expect(computeLeaveDurationDays('2026-11-10', '2026-11-10')).toBe(1);
      expect(computeLeaveDurationDays('2026-11-10', '2026-11-12')).toBe(3);
      // Edge: endDate earlier than startDate clamps to 1
      expect(computeLeaveDurationDays('2026-11-12', '2026-11-10')).toBe(1);
    });

    it('renders Leave Type dropdown, multi-day End Date duration preview, and resets on Cancel/Close', async () => {
      const today = getTodayIstYmd();
      const plus2 = addDaysYmd(today, 2);

      render(
        <UnifiedAttendanceView
          userRole="STAFF"
          userName="Ananya Roy"
          regularizationQueue={[
            {
              id: 'lv-1',
              staffName: 'Ananya Roy',
              userId: 'u-1',
              date: today,
              endDate: plus2,
              durationDays: 3,
              leaveType: 'SICK',
              reason: 'Flu recovery',
              requestedTime: 'Full Day Leave',
              status: 'APPROVED',
              requestType: 'LEAVE',
            },
          ]}
        />
      );

      // Open Leave modal via tab or Add button
      const leaveTab = screen.getByRole('button', { name: /Leave/i });
      fireEvent.click(leaveTab);

      expect(screen.getAllByText('Sick Leave').length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText(/3 days/i).length).toBeGreaterThanOrEqual(1);

      const addBtn = screen.getByRole('button', { name: /Apply Leave|Request Leave|Add Leave|Submit Leave/i });
      fireEvent.click(addBtn);

      const select = screen.getByTestId('leave-type-select') as HTMLSelectElement;
      expect(select.value).toBe('CASUAL');
      fireEvent.change(select, { target: { value: 'PAID' } });
      expect(select.value).toBe('PAID');

      // Cancel resets state cleanly on reopen
      fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
      fireEvent.click(addBtn);
      expect((screen.getByTestId('leave-type-select') as HTMLSelectElement).value).toBe('CASUAL');
    });

    it('expands multi-day approved leaves across every covered date in AttendanceSummaryPanel & AttendanceHistoryView', () => {
      const today = getTodayIstYmd();
      const dayMinus2 = addDaysYmd(today, -2);

      render(
        <AttendanceSummaryPanel
          staffRoster={[
            {
              id: 'u1',
              fullName: 'Rajesh Patel',
              username: 'rajesh',
              todayStatus: 'ON_LEAVE',
              accountCreatedAt: '2026-01-01',
            },
          ]}
          sessions={[]}
          regularizations={[
            {
              id: 'lv-multi',
              userId: 'u1',
              staffName: 'Rajesh Patel',
              requestType: 'LEAVE',
              leaveType: 'SICK',
              status: 'APPROVED',
              targetDate: dayMinus2,
              endDate: today,
              durationDays: 3,
            },
          ]}
          onSelectStaff={vi.fn()}
        />
      );
      expect(screen.getAllByText('Rajesh Patel').length).toBeGreaterThanOrEqual(1);

      const { container } = render(
        <AttendanceHistoryView
          staff={{ userId: 'u1', fullName: 'Rajesh Patel', username: 'rajesh', accountCreatedAt: '2026-01-01' }}
          sessions={[]}
          regularizations={[
            {
              id: 'lv-multi',
              userId: 'u1',
              staffName: 'Rajesh Patel',
              requestType: 'LEAVE',
              targetDate: dayMinus2,
              endDate: today,
              leaveType: 'SICK',
              durationDays: 3,
              status: 'APPROVED',
            },
          ]}
        />
      );
      // 3 distinct dates (today-2, today-1, today) should compute leaveCount = 3d in KPI
      expect(container.textContent).toMatch(/Leave\s*3d/);
    });
  });

  describe('Feature 3: Admin Mark Unavailable (Desktop + Mobile Parity)', () => {
    it('allows Admin to open Unavailable modal from Desktop button and Mobile ... menu, add a Full Day block, see Unavailable badge, and delete it', async () => {
      render(<UnifiedMeetingsView userRole="ADMIN" userName="Farhan Admin" />);

      // Desktop button
      fireEvent.click(screen.getByTestId('admin-mark-unavailable-btn'));
      expect(screen.getByTestId('unavailable-modal')).toBeInTheDocument();

      // Add full-day block on default date 2026-11-04
      fireEvent.change(screen.getByTestId('unavail-reason-input'), {
        target: { value: 'Client site travel' },
      });
      fireEvent.click(screen.getByTestId('save-unavailable-btn'));

      await waitFor(() => {
        expect(screen.getByTestId('unavailable-blocks-list')).toHaveTextContent('Client site travel');
        expect(screen.getByTestId('unavailable-blocks-list')).toHaveTextContent('Full Day');
      });

      // Close modal & check slots -> slot-3 is open on 2026-11-04 (slot-1 & slot-2 have booked meetings) so it shows Unavailable!
      fireEvent.click(screen.getByTestId('close-unavailable-modal'));
      expect(screen.queryByTestId('unavailable-modal')).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Check Available Slots/i }));
      await waitFor(() => {
        expect(screen.getByTestId('slot-unavailable-badge-slot-3')).toHaveTextContent('Unavailable');
      });

      // Mobile ... menu opens same modal & allows deleting the block
      fireEvent.click(screen.getByTestId('meetings-mobile-more-btn'));
      expect(screen.getByTestId('mobile-menu-unavailable-btn')).toBeInTheDocument();
      expect(screen.getByTestId('mobile-menu-schedule-btn')).toBeInTheDocument();
      fireEvent.click(screen.getByTestId('mobile-menu-unavailable-btn'));

      const deleteBtn = screen.getByRole('button', { name: /Remove unavailability/i });
      fireEvent.click(deleteBtn);

      await waitFor(() => {
        expect(screen.queryByTestId('unavailable-blocks-list')).not.toBeInTheDocument();
        expect(screen.queryByTestId('slot-unavailable-badge-slot-3')).not.toBeInTheDocument();
      });
    });

    it('hides Mark Unavailable and Mobile ... menu from CLIENT_LEADER (RBAC)', () => {
      render(<UnifiedMeetingsView userRole="CLIENT_LEADER" userName="Client User" meetings={[]} />);
      expect(screen.queryByTestId('admin-mark-unavailable-btn')).not.toBeInTheDocument();
      expect(screen.queryByTestId('meetings-mobile-more-btn')).not.toBeInTheDocument();
      expect(screen.getByTestId('client-request-meeting-btn')).toBeInTheDocument();
    });
  });
});
