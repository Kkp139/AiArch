import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { LoginPage } from '../src/pages/Auth/LoginPage';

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

vi.mock('../src/hooks/useResponsive', () => ({
  useResponsive: () => ({ isMobile: false, isTablet: false, isDesktop: true }),
}));

vi.mock('../src/pwa/usePwaInstall', () => ({
  usePwaInstall: () => ({ canShowInstallButton: false, triggerInstall: vi.fn() }),
}));

describe('LoginPage Device Approval Flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows read-only Full Name & WhatsApp Number and waits for device approval for non-Admin users', async () => {
    const fetchMock = vi
      .fn()
      // 1. POST /api/auth/login -> requireDeviceApproval
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          requireDeviceApproval: true,
          approvalChallengeToken: 'devchal_test_123.sig',
          userPreview: {
            id: 'u-1',
            username: 'kamal_af',
            fullName: 'Kamal Patel',
            mobile: '+919876543210',
            role: 'CLIENT_LEADER',
            projects: [{ id: 'p-1', projectCode: 'AF-01', name: 'Villa' }],
          },
        }),
      })
      // 2. POST /api/auth/devices/request-approval
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true, status: 'PENDING', deviceId: 'dev-1' }),
      })
      // 3. POST /api/auth/devices/poll-approval -> TRUSTED
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          status: 'TRUSTED',
          success: true,
          token: 'auth_real_jwt.sig',
          user: { id: 'u-1', username: 'kamal_af', fullName: 'Kamal Patel', role: 'CLIENT_LEADER' },
        }),
      });

    vi.stubGlobal('fetch', fetchMock);

    render(<LoginPage />);

    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'kamal_af' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: '12345678' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(screen.getByTestId('device-approval-confirm')).toBeInTheDocument();
    });

    const nameInput = screen.getByDisplayValue('Kamal Patel') as HTMLInputElement;
    const mobileInput = screen.getByDisplayValue('+919876543210') as HTMLInputElement;
    expect(nameInput).toHaveAttribute('readonly');
    expect(mobileInput).toHaveAttribute('readonly');
    expect(screen.getByText(/AF-01 — Villa/)).toBeInTheDocument();
    expect(mockLogin).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('send-device-approval-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('device-approval-waiting')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('check-approval-status-btn'));

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith(
        expect.objectContaining({ username: 'kamal_af' }),
        'auth_real_jwt.sig',
      );
    }, { timeout: 3000 });
  });
});
