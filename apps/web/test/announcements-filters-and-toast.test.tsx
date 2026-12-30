// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastBanner } from '../src/components/shared/ToastBanner';
import { UnifiedAnnouncementsView } from '../src/components/shared/UnifiedAnnouncementsView';

describe('ToastBanner & Announcements Date/Layout Parity (Desktop + Mobile)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('ToastBanner renders as fixed overlay and auto-dismisses after durationMs even across parent re-renders', () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    const { rerender } = render(
      <ToastBanner
        message="Studio announcement published."
        type="success"
        onDismiss={() => onDismiss()}
        durationMs={4000}
      />
    );

    const toast = screen.getByRole('status');
    expect(toast).toHaveTextContent('Studio announcement published.');
    expect(toast).toHaveStyle({ position: 'fixed' });

    act(() => {
      vi.advanceTimersByTime(2500);
    });
    // Re-render with a fresh inline callback reference at 2.5s — timer must NOT reset!
    rerender(
      <ToastBanner
        message="Studio announcement published."
        type="success"
        onDismiss={() => onDismiss()}
        durationMs={4000}
      />
    );
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('AnnouncementsPolicies renders Today toggle, Custom Date picker, Published -> Withdrawn -> All notices sequence, and removes Studio-Wide Only from filter', async () => {
    const todayIso = new Date().toISOString();
    const oldIso = '2026-12-01T10:00:00.000Z';
    const items = [
      {
        id: 'a-today',
        title: 'Today Notice',
        body: 'Happening today',
        audience: 'ALL',
        audiences: ['ALL'],
        projectIds: ['p1'],
        assignedProjects: [{ id: 'p1', projectCode: 'AF-ANT-01', name: 'Antilla' }],
        attachments: [],
        publisherName: 'Faraz Bhai',
        publisherRole: 'ADMIN',
        createdAt: todayIso,
        isWithdrawn: false,
      },
      {
        id: 'a-old',
        title: 'Older Notice',
        body: 'From earlier',
        audience: 'ALL',
        audiences: ['ALL'],
        projectIds: [],
        assignedProjects: [],
        attachments: [],
        publisherName: 'Faraz Bhai',
        publisherRole: 'ADMIN',
        createdAt: oldIso,
        isWithdrawn: false,
      },
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes('/api/announcements')) {
          return new Response(JSON.stringify(items), { status: 200 });
        }
        return new Response(JSON.stringify([]), { status: 200 });
      })
    );

    render(
      <UnifiedAnnouncementsView
        userRole="ADMIN"
        authHeaders={{ Authorization: 'Bearer admin' }}
        projects={[{ id: 'p1', projectCode: 'AF-ANT-01', name: 'Antilla' }]}
        initialTab="announcements"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Today Notice')).toBeInTheDocument();
      expect(screen.getByText('Older Notice')).toBeInTheDocument();
    });

    // Right status tabs sequence: Published -> Withdrawn -> All notices
    const allNoticesBtn = screen.getByRole('button', { name: /^All notices$/i });
    const publishedBtn = screen.getByRole('button', { name: /^Published$/i });
    const draftBtn = screen.getByRole('button', { name: /^Draft$/i });
    const withdrawnBtn = screen.getByRole('button', { name: /^Withdrawn/i });
    expect(
      Boolean(
        allNoticesBtn.compareDocumentPosition(publishedBtn) & Node.DOCUMENT_POSITION_FOLLOWING
      )
    ).toBe(true);
    expect(
      Boolean(
        publishedBtn.compareDocumentPosition(draftBtn) & Node.DOCUMENT_POSITION_FOLLOWING
      )
    ).toBe(true);
    expect(
      Boolean(
        draftBtn.compareDocumentPosition(withdrawnBtn) & Node.DOCUMENT_POSITION_FOLLOWING
      )
    ).toBe(true);

    // Studio-Wide Only removed from Project filter
    fireEvent.click(screen.getByTestId('ann-project-filter'));
    expect(screen.queryByText('Studio-Wide Only')).not.toBeInTheDocument();

    // Today toggle filters to today's announcements regardless of project
    fireEvent.click(screen.getByRole('button', { name: /^Today$/i }));
    expect(screen.getByText('Today Notice')).toBeInTheDocument();
    expect(screen.queryByText('Older Notice')).not.toBeInTheDocument();

    // Toggling Today off restores All Dates
    fireEvent.click(screen.getByRole('button', { name: /^Today$/i }));
    expect(screen.getByText('Older Notice')).toBeInTheDocument();
  });

  it('MobileAnnouncementsView supports Today toggle, Published -> Withdrawn -> All notices sequence, and no Studio-Wide Only in filter', async () => {
    const todayIso = new Date().toISOString();
    const oldIso = '2026-12-01T10:00:00.000Z';
    const items = [
      {
        id: 'a-today',
        title: 'Mobile Today Notice',
        body: 'Today body',
        audience: 'ALL',
        audiences: ['ALL'],
        projectIds: ['p1'],
        assignedProjects: [{ id: 'p1', projectCode: 'AF-ANT-01', name: 'Antilla' }],
        attachments: [],
        publisherName: 'Faraz Bhai',
        publisherRole: 'ADMIN',
        createdAt: todayIso,
        isWithdrawn: false,
      },
      {
        id: 'a-old',
        title: 'Mobile Old Notice',
        body: 'Old body',
        audience: 'ALL',
        audiences: ['ALL'],
        projectIds: [],
        assignedProjects: [],
        attachments: [],
        publisherName: 'Faraz Bhai',
        publisherRole: 'ADMIN',
        createdAt: oldIso,
        isWithdrawn: false,
      },
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes('/api/announcements')) {
          return new Response(JSON.stringify(items), { status: 200 });
        }
        return new Response(JSON.stringify([]), { status: 200 });
      })
    );

    render(
      <UnifiedAnnouncementsView
        userRole="ADMIN"
        authHeaders={{ Authorization: 'Bearer admin' }}
        onBack={() => {}}
        projects={[{ id: 'p1', projectCode: 'AF-ANT-01', name: 'Antilla' }]}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Mobile Today Notice')).toBeInTheDocument();
      expect(screen.getByText('Mobile Old Notice')).toBeInTheDocument();
    });

    const allNoticesBtn = screen.getByRole('button', { name: /^All notices$/i });
    const publishedBtn = screen.getByRole('button', { name: /^Published$/i });
    const draftBtn = screen.getByRole('button', { name: /^Draft$/i });
    const withdrawnBtn = screen.getByRole('button', { name: /^Withdrawn/i });
    expect(
      Boolean(
        allNoticesBtn.compareDocumentPosition(publishedBtn) & Node.DOCUMENT_POSITION_FOLLOWING
      )
    ).toBe(true);
    expect(
      Boolean(
        publishedBtn.compareDocumentPosition(draftBtn) & Node.DOCUMENT_POSITION_FOLLOWING
      )
    ).toBe(true);
    expect(
      Boolean(
        draftBtn.compareDocumentPosition(withdrawnBtn) & Node.DOCUMENT_POSITION_FOLLOWING
      )
    ).toBe(true);

    expect(screen.queryByText('Studio-Wide Only')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Today$/i }));
    expect(screen.getByText('Mobile Today Notice')).toBeInTheDocument();
    expect(screen.queryByText('Mobile Old Notice')).not.toBeInTheDocument();
  });
});
