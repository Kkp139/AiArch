// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { UnifiedChatView } from '../src/components/shared/UnifiedChatView';

describe('Phase 4 Figma UI: 10 · Chats', () => {
  const threads = [
    {
      id: 'p1',
      projectCode: 'AF-RAS',
      projectName: 'Ras Hotel',
      clientName: 'Aabidali Patel',
      projectStatus: 'ACTIVE',
      lastMessage: 'Reference shared',
      lastMessageTime: '2026-12-30T10:24:00.000Z',
      lastSenderRole: 'CLIENT_LEADER',
      unreadCount: 2,
      isPinned: false,
      isFavourite: false,
    },
    {
      id: 'p2',
      projectCode: 'AF-VIL',
      projectName: 'Villa Nova',
      clientName: 'Sameer Mehta',
      projectStatus: 'INACTIVE',
      lastMessage: 'Archived thread',
      lastMessageTime: '2026-12-29T10:00:00.000Z',
      lastSenderRole: 'ADMIN',
      unreadCount: 0,
      isPinned: false,
      isFavourite: true,
    },
  ];

  const messages = [
    {
      id: 'm1',
      senderName: 'Faraz Ahmed',
      senderRole: 'ADMIN' as const,
      text: 'Can you share the updated drawings?',
      createdAt: new Date().toISOString(),
    },
  ];

  it('renders Figma tabs (All/Unread/Favourites), 3 dropdowns, Pin chat, Today divider, and Voice note -> Send swap', () => {
    const onSend = vi.fn();
    render(
      <UnifiedChatView
        user={{ fullName: 'Faraz Ahmed', role: 'ADMIN' }}
        threads={threads}
        activeProjectCode="AF-RAS"
        messages={messages}
        onSendMessage={onSend}
      />,
    );

    // 3 underline tabs
    expect(screen.getByRole('button', { name: 'All' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unread' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Favourites' })).toBeInTheDocument();

    // 3 filter dropdowns
    expect(screen.getByLabelText('Filter chats by project')).toBeInTheDocument();
    expect(screen.getByLabelText('Filter chats by role')).toBeInTheDocument();
    expect(screen.getByLabelText('Filter chats by status')).toBeInTheDocument();

    // Today divider & message bubble
    expect(screen.getByText('Today')).toBeInTheDocument();
    expect(screen.getByText('Can you share the updated drawings?')).toBeInTheDocument();

    // Favourites tab filters to AF-VIL only
    fireEvent.click(screen.getByRole('button', { name: 'Favourites' }));
    expect(screen.getByTestId('chat-thread-AF-VIL')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-thread-AF-RAS')).not.toBeInTheDocument();

    // Unread tab filters to AF-RAS only
    fireEvent.click(screen.getByRole('button', { name: 'Unread' }));
    expect(screen.getByTestId('chat-thread-AF-RAS')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-thread-AF-VIL')).not.toBeInTheDocument();

    // Pin chat toggle inside conversation header
    const convPane = screen.getByTestId('chat-conversation-pane');
    fireEvent.click(within(convPane).getByRole('button', { name: 'Pin chat' }));
    expect(within(convPane).getByRole('button', { name: 'Pinned' })).toBeInTheDocument();

    // Voice note swaps to Send when typing
    expect(screen.getByTestId('chat-voice-note-btn')).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('chat-input-textarea'), { target: { value: 'Hello team' } });
    expect(screen.getByTestId('chat-send-btn')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('chat-send-btn'));
    expect(onSend).toHaveBeenCalledWith('Hello team', undefined);
  });

  it('keeps Staff strictly restricted from Chats', () => {
    render(
      <UnifiedChatView
        user={{ fullName: 'Adnan', role: 'STAFF' }}
        threads={threads}
      />,
    );
    expect(screen.getByTestId('chat-restricted-card')).toBeInTheDocument();
  });
});
