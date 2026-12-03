import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ProfileSlidebar } from '../src/components/layout/ProfileSlidebar';
import { MobileProfileView } from '../src/components/mobile/MobileProfileView';

describe('Self-Delete Account UI (Desktop Slidebar & Mobile Profile)', () => {
  it('hides Delete My Account for the fixed Main Admin ("admin") on Desktop and Mobile', () => {
    const onDelete = vi.fn();
    const { unmount } = render(
      <ProfileSlidebar
        isOpen={true}
        onClose={() => {}}
        user={{ fullName: 'Kamal Patel', username: 'admin', role: 'ADMIN', isMainAdmin: true }}
        onDeleteAccount={onDelete}
        onLogout={() => {}}
      />
    );
    expect(screen.queryByTestId('slidebar-delete-account-btn')).not.toBeInTheDocument();
    unmount();

    render(
      <MobileProfileView
        user={{ fullName: 'Kamal Patel', username: 'admin', role: 'ADMIN', isMainAdmin: true }}
        onBack={() => {}}
        onDeleteAccount={onDelete}
        onLogout={() => {}}
      />
    );
    expect(screen.queryByTestId('mobile-delete-account-btn')).not.toBeInTheDocument();
  });

  it('allows secondary Admins, Staff, and Clients to self-delete with 15-day reactivation notice', () => {
    const onDelete = vi.fn();
    const { unmount } = render(
      <ProfileSlidebar
        isOpen={true}
        onClose={() => {}}
        user={{ fullName: 'Secondary Admin', username: 'kamaladmin_745', role: 'ADMIN', isMainAdmin: false }}
        onDeleteAccount={onDelete}
        onLogout={() => {}}
      />
    );

    fireEvent.click(screen.getByTestId('slidebar-delete-account-btn'));
    expect(screen.getByText(/Log back in within 15 days to reactivate it automatically/i)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('slidebar-confirm-delete-btn'));
    expect(onDelete).toHaveBeenCalledTimes(1);
    unmount();

    const onMobileDelete = vi.fn();
    render(
      <MobileProfileView
        user={{ fullName: 'Priya Staff', username: 'priya_staff', role: 'STAFF' }}
        onBack={() => {}}
        onDeleteAccount={onMobileDelete}
        onLogout={() => {}}
      />
    );

    fireEvent.click(screen.getByTestId('mobile-delete-account-btn'));
    expect(screen.getByText(/Log back in within 15 days to reactivate it automatically/i)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('mobile-confirm-delete-btn'));
    expect(onMobileDelete).toHaveBeenCalledTimes(1);
  });
});
