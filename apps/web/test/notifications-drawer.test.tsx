import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { MobileNotificationsSheet } from '../src/components/mobile/MobileNotificationsSheet';

it.each([false, true])('opens notifications in the shared right drawer (mobile=%s)', (isMobile) => {
  const close = vi.fn();
  const markRead = vi.fn();
  render(<MobileNotificationsSheet isOpen isMobile={isMobile} onClose={close} notifications={[]} unreadCount={2} onMarkAllRead={markRead} />);

  const panel = screen.getByRole('dialog', { name: 'Notifications' });
  const overlay = screen.getByTestId('notifications-drawer-overlay');
  expect(panel).toHaveStyle({ width: isMobile ? '86vw' : '360px', height: '100%' });
  expect(overlay).toHaveStyle({ justifyContent: 'flex-end' });
  fireEvent.click(screen.getByText('Notifications'));
  expect(close).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Mark Read' }));
  expect(markRead).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(document, { key: 'Escape' });
  fireEvent.click(overlay);
  expect(close).toHaveBeenCalledTimes(2);
});
