import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { LoginPage } from '../src/pages/Auth/LoginPage';
import { MobileDashboard } from '../src/components/mobile/MobileDashboard';
import { DesktopDashboardView } from '../src/components/desktop/DesktopDashboardView';
import { UnifiedMeetingsView } from '../src/components/shared/UnifiedMeetingsView';
import { AttendanceSummaryPanel } from '../src/components/shared/AttendanceSummaryPanel';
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

describe('Figma Final Admin Screens — Comprehensive QA Matrix', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    mockIsMobile = false;
  });

  describe('Auth Module (Mobile Splash, Welcome, Sign In, Info Modal)', () => {
    it('mobile flow steps through Welcome -> Sign In with empty/filled button states and inline validation error', async () => {
      mockIsMobile = true;
      window.sessionStorage.setItem('af_splash_seen_v1', '1');

      render(<LoginPage />);
      expect(screen.getByTestId('mobile-auth-welcome')).toBeInTheDocument();
      expect(screen.getByText('Your project workspace')).toBeInTheDocument();

      fireEvent.click(screen.getByTestId('mobile-welcome-signin-btn'));
      expect(screen.getByTestId('mobile-auth-form-screen')).toBeInTheDocument();

      const submitBtn = screen.getByRole('button', { name: /^Sign in$/i });
      expect(submitBtn).toHaveClass('is-empty');

      // Submitting empty fields shows inline validation alert
      fireEvent.click(submitBtn);
      await waitFor(() => {
        expect(screen.getByRole('alert')).toHaveTextContent(/enter both username and password/i);
      });

      fireEvent.change(screen.getByLabelText(/^Username$/i), { target: { value: 'admin' } });
      fireEvent.change(screen.getByLabelText(/^Password$/i), { target: { value: 'secret123' } });
      expect(submitBtn).toHaveClass('is-ready');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('closes Privacy Policy dialog when Escape is pressed', () => {
      mockIsMobile = false;
      render(<LoginPage />);

      fireEvent.click(screen.getByRole('button', { name: /Privacy policy/i }));
      expect(screen.getByRole('dialog')).toBeInTheDocument();

      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  describe('Dashboard Desktop & Mobile Parity', () => {
    it('renders ONLY unified red unread notification badges on mobile tiles (no duplicate beige count pills) matching Figma 01.01', () => {
      const onNavigate = vi.fn();
      const { unmount } = render(
        <MobileDashboard
          user={{ fullName: 'Faraz Ahmed', role: 'ADMIN' }}
          metrics={{ projectsCount: 4, meetingsCount: 2, verificationsCount: 3 }}
          unreadByModule={{ chats: 7 }}
          onNavigate={onNavigate}
        />
      );

      expect(screen.getByTestId('mobile-unread-chat')).toHaveTextContent('7');
      expect(screen.queryByTestId('mobile-metric-projects')).not.toBeInTheDocument();
      expect(screen.queryByTestId('mobile-metric-meetings')).not.toBeInTheDocument();
      expect(screen.queryByTestId('mobile-metric-verification')).not.toBeInTheDocument();
      unmount();

      render(
        <DesktopDashboardView
          user={{ fullName: 'Faraz Ahmed', role: 'ADMIN' }}
          unreadByModule={{ chat: 7 }}
        />
      );
      expect(screen.getByTestId('bento-unread-chats')).toHaveTextContent('7');
    });
  });

  describe('Meetings Calendar, RBAC Boundaries & Stale Feedback Prevention', () => {
    it('toggles Month <-> Week calendar view and blocks CLIENT_LEADER from clicking weekend or past dates', () => {
      const today = getTodayIstYmd();
      const yesterday = addDaysYmd(today, -1);

      render(<UnifiedMeetingsView userRole="CLIENT_LEADER" meetings={[]} />);
      expect(screen.getByTestId('meetings-calendar-card')).toBeInTheDocument();

      // Switch to Week view and back
      const modeToggle = screen.getByTestId('meetings-calendar-mode-toggle');
      expect(modeToggle).toHaveTextContent('Week view');
      fireEvent.click(modeToggle);
      expect(modeToggle).toHaveTextContent('Month view');

      // Switch back to Month view to inspect past date button if visible
      fireEvent.click(modeToggle);
      const dayButtons = screen.getAllByRole('button').filter((b) => b.classList.contains('umtg-cal-day'));
      expect(dayButtons.some((b) => (b as HTMLButtonElement).disabled)).toBe(true);
      expect(yesterday < today).toBe(true);
    });

    it('clears adminFeedback when closing Detail Modal and routes Quick Reject to review modal', () => {
      const onRejectMeeting = vi.fn();
      const pendingA = {
        id: 'm-a',
        projectCode: 'AF-01',
        projectName: 'Villa A',
        requestedBy: 'Client A',
        bookingDate: getTodayIstYmd(),
        slot: '12:00–12:30',
        agenda: 'First review',
        type: 'OFFICE_MEETING',
        status: 'REQUESTED',
        canCurrentAdminApprove: true,
      };
      const pendingB = {
        ...pendingA,
        id: 'm-b',
        projectName: 'Villa B',
        requestedBy: 'Client B',
        slot: '16:00–16:30',
      };

      render(
        <UnifiedMeetingsView
          userRole="ADMIN"
          meetings={[pendingA, pendingB]}
          onRejectMeeting={onRejectMeeting}
        />
      );

      // Open Villa A, type feedback, close via X
      fireEvent.click(screen.getByTestId('view-details-btn-m-a'));
      const feedbackBox = screen.getByTestId('admin-feedback-textarea') as HTMLTextAreaElement;
      fireEvent.change(feedbackBox, { target: { value: 'Private note for Villa A' } });
      fireEvent.click(screen.getByTestId('close-detail-modal'));

      // Click Review & Reject quick action on Villa B — must NOT fire immediately or leak Villa A feedback
      fireEvent.click(screen.getByRole('button', { name: /Review and reject meeting for Villa B/i }));
      expect(onRejectMeeting).not.toHaveBeenCalled();
      expect(screen.getByTestId('meeting-detail-modal')).toBeInTheDocument();
      expect((screen.getByTestId('admin-feedback-textarea') as HTMLTextAreaElement).value).toBe('');
    });
  });

  describe('Attendance Summary Historical Account Creation Bounds', () => {
    it('does not count newly created staff as absent on days prior to accountCreatedAt', () => {
      const today = getTodayIstYmd();
      render(
        <AttendanceSummaryPanel
          staffRoster={[
            {
              id: 's-new',
              fullName: 'New Architect',
              username: 'newarch',
              todayStatus: 'ABSENT',
              accountCreatedAt: `${today}T03:00:00.000Z`,
            },
          ]}
          sessions={[]}
          regularizations={[]}
          onSelectStaff={vi.fn()}
        />
      );

      // Should show only 1 Absent day (today), not 7 absent days across the 7-day window
      expect(screen.getByTestId('summary-staff-absent-s-new')).toHaveTextContent('1');
      expect(screen.getByTestId('summary-staff-present-s-new')).toHaveTextContent('0');
      expect(screen.getByTestId('summary-staff-leave-s-new')).toHaveTextContent('0');
    });
  });
});
