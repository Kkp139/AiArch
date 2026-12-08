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

it('filters notifications by Last 24h, Last 7 Days, and 1 Month', () => {
  const now = Date.now();
  const sample = [
    { id: 'n-1', category: 'SECURITY', title: 'Recent 2h', message: 'm1', isRead: false, createdAt: new Date(now - 2 * 3600 * 1000).toISOString() },
    { id: 'n-2', category: 'ATTENDANCE', title: '5 Days Ago', message: 'm2', isRead: false, createdAt: new Date(now - 5 * 86400 * 1000).toISOString() },
    { id: 'n-3', category: 'MEETING', title: '20 Days Ago', message: 'm3', isRead: true, createdAt: new Date(now - 20 * 86400 * 1000).toISOString() },
    { id: 'n-4', category: 'PAYMENT', title: '45 Days Ago', message: 'm4', isRead: true, createdAt: new Date(now - 45 * 86400 * 1000).toISOString() },
  ];

  render(<MobileNotificationsSheet isOpen isMobile={false} onClose={vi.fn()} notifications={sample} unreadCount={2} />);

  expect(screen.getByText('Recent 2h')).toBeInTheDocument();
  expect(screen.getByText('45 Days Ago')).toBeInTheDocument();

  fireEvent.click(screen.getByTestId('notif-filter-24H'));
  expect(screen.getByText('Recent 2h')).toBeInTheDocument();
  expect(screen.queryByText('5 Days Ago')).not.toBeInTheDocument();

  fireEvent.click(screen.getByTestId('notif-filter-7D'));
  expect(screen.getByText('Recent 2h')).toBeInTheDocument();
  expect(screen.getByText('5 Days Ago')).toBeInTheDocument();
  expect(screen.queryByText('20 Days Ago')).not.toBeInTheDocument();

  fireEvent.click(screen.getByTestId('notif-filter-1M'));
  expect(screen.getByText('20 Days Ago')).toBeInTheDocument();
  expect(screen.queryByText('45 Days Ago')).not.toBeInTheDocument();
});
