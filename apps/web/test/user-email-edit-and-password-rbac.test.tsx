import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ProfileSlidebar } from '../src/components/layout/ProfileSlidebar';
import { MobileProfileView } from '../src/components/mobile/MobileProfileView';

describe('Admin-Only Change Password UI (Desktop & Mobile)', () => {
  it('hides Change Password for STAFF, CLIENT_LEADER, and CLIENT_VIEWER and shows it for ADMIN', () => {
    const onChangePassword = vi.fn();

    for (const role of ['STAFF', 'CLIENT_LEADER', 'CLIENT_VIEWER'] as const) {
      const { unmount } = render(
        <ProfileSlidebar
          isOpen={true}
          onClose={() => {}}
          user={{ fullName: 'Test User', username: 'user1', role }}
          onChangePassword={onChangePassword}
        />,
      );
      expect(screen.queryByTestId('slidebar-change-password-btn')).not.toBeInTheDocument();
      unmount();

      const { unmount: unmountMobile } = render(
        <MobileProfileView
          user={{ fullName: 'Test User', username: 'user1', role }}
          onBack={() => {}}
          onChangePassword={onChangePassword}
        />,
      );
      expect(screen.queryByRole('button', { name: /Change Password/i })).not.toBeInTheDocument();
      unmountMobile();
    }

    // Admin sees Change Password on both Desktop and Mobile
    const { unmount: unmountAdminDesk } = render(
      <ProfileSlidebar
        isOpen={true}
        onClose={() => {}}
        user={{ fullName: 'Faraz Bhai', username: 'farazbhai', role: 'ADMIN', isMainAdmin: true }}
        onChangePassword={onChangePassword}
      />,
    );
    expect(screen.getByTestId('slidebar-change-password-btn')).toBeInTheDocument();
    unmountAdminDesk();

    render(
      <MobileProfileView
        user={{ fullName: 'Faraz Bhai', username: 'farazbhai', role: 'ADMIN', isMainAdmin: true }}
        onBack={() => {}}
        onChangePassword={onChangePassword}
      />,
    );
    expect(screen.getByRole('button', { name: /Change Password/i })).toBeInTheDocument();
  });
});
