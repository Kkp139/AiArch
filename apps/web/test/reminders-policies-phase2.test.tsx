// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UnifiedRemindersView } from '../src/components/shared/UnifiedRemindersView';
import { UnifiedAnnouncementsView } from '../src/components/shared/UnifiedAnnouncementsView';

describe('Phase 2 Figma UI: 11 · Reminders & 12 · Policies', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('Reminders renders Figma 4 underline tabs, filters, Done -> Trash -> Restore flow', async () => {
    const db = [
      {
        id: 'r-1',
        title: 'Ras Hotel Site Check',
        notes: 'Coordinate with contractor',
        projectId: 'p1',
        projectCode: 'AF-RAS',
        projectName: 'Ras Hotel',
        dueAt: '2027-01-17T09:00:00.000Z',
        priority: 'MEDIUM',
        isCompleted: false,
        isTrashed: false,
      },
      {
        id: 'r-2',
        title: 'Completed Call',
        dueAt: '2026-12-10T09:00:00.000Z',
        priority: 'NORMAL',
        isCompleted: true,
        isTrashed: false,
      },
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method || 'GET';
        if (url === '/api/reminders' && method === 'GET') {
          return new Response(JSON.stringify({ reminders: db }), { status: 200 });
        }
        if (url.startsWith('/api/reminders/') && method === 'PATCH') {
          const id = url.split('/').pop();
          const body = JSON.parse(String(init?.body || '{}'));
          const item = db.find((x) => x.id === id);
          if (item) Object.assign(item, body);
          return new Response(JSON.stringify({ success: true, reminder: item }), { status: 200 });
        }
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }),
    );

    render(
      <UnifiedRemindersView
        userRole="ADMIN"
        authHeaders={{ Authorization: 'Bearer admin' }}
        projects={[{ id: 'p1', projectCode: 'AF-RAS', name: 'Ras Hotel' }]}
        onBack={() => {}}
      />,
    );

    // 4 Figma underline tabs
    expect(screen.getByRole('button', { name: 'Upcoming' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Completed' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Trash' })[0]).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Create reminder/i })).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Ras Hotel Site Check')).toBeInTheDocument();
    });
    expect(screen.queryByText('Completed Call')).not.toBeInTheDocument();

    // Trash action moves item to Trash tab
    const trashButtons = screen.getAllByRole('button', { name: 'Trash' });
    fireEvent.click(trashButtons[trashButtons.length - 1]);

    await waitFor(() => {
      expect(screen.queryByText('Ras Hotel Site Check')).not.toBeInTheDocument();
    });

    // Switch to Trash tab and Restore
    fireEvent.click(trashButtons[0]);
    await waitFor(() => {
      expect(screen.getByText('Ras Hotel Site Check')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));

    await waitFor(() => {
      expect(screen.getByText('Trash is empty')).toBeInTheDocument();
    });

    // Verify back in Upcoming
    fireEvent.click(screen.getByRole('button', { name: 'Upcoming' }));
    await waitFor(() => {
      expect(screen.getByText('Ras Hotel Site Check')).toBeInTheDocument();
    });

    // Interactive search + priority filters
    fireEvent.change(screen.getByPlaceholderText('Search reminders'), { target: { value: 'NoSuchThing' } });
    expect(screen.queryByText('Ras Hotel Site Check')).not.toBeInTheDocument();
    expect(screen.getByText('Try clearing your filters or search query.')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Search reminders'), { target: { value: '' } });
    expect(screen.getByText('Ras Hotel Site Check')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Filter by priority'), { target: { value: 'HIGH' } });
    expect(screen.queryByText('Ras Hotel Site Check')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filter by priority'), { target: { value: 'MEDIUM' } });
    expect(screen.getByText('Ras Hotel Site Check')).toBeInTheDocument();
  });

  it('Policies renders Figma 2 underline tabs, Audience/Project meta, Withdraw -> Republish, Delete modal', async () => {
    const db = [
      {
        id: 'pol-1',
        title: 'Site visit & safety policy',
        content: 'Follow studio safety guidelines.',
        audiences: ['ALL'],
        projectIds: ['p1'],
        projects: [{ id: 'p1', projectCode: 'AF-RAS', name: 'Ras Hotel' }],
        attachments: [
          {
            key: 'announcements/123_safety.pdf',
            name: 'Site safety policy.pdf',
            mimeType: 'application/pdf',
            sizeBytes: 2048,
          },
        ],
        isWithdrawn: false,
        publisherName: 'Faraz Bhai',
        createdAt: '2026-12-01T10:00:00.000Z',
        isAcknowledged: false,
      },
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method || 'GET';
        if (url === '/api/policies' && method === 'GET') {
          return new Response(JSON.stringify(db), { status: 200 });
        }
        if (url.endsWith('/withdraw') && method === 'PATCH') {
          db[0].isWithdrawn = true;
          return new Response(JSON.stringify({ success: true }), { status: 200 });
        }
        if (url === '/api/policies/pol-1' && method === 'PATCH') {
          const body = JSON.parse(String(init?.body || '{}'));
          if (body.isWithdrawn !== undefined) db[0].isWithdrawn = body.isWithdrawn;
          return new Response(JSON.stringify({ success: true }), { status: 200 });
        }
        return new Response(JSON.stringify([]), { status: 200 });
      }),
    );

    render(
      <UnifiedAnnouncementsView
        userRole="ADMIN"
        authHeaders={{ Authorization: 'Bearer admin' }}
        initialSection="policies"
        projects={[{ id: 'p1', projectCode: 'AF-RAS', name: 'Ras Hotel' }]}
        onBack={() => {}}
      />,
    );

    expect(screen.getByRole('button', { name: 'Live' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Withdrawn' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add Policy/i })).toBeInTheDocument();

    // Open Add Policy modal and verify inline validation error on empty title
    fireEvent.click(screen.getByRole('button', { name: /Add Policy/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Publish Policy' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Policy title is required.');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    await waitFor(() => {
      expect(screen.getByText('Site visit & safety policy')).toBeInTheDocument();
    });
    expect(screen.getByText('A&F Policy')).toBeInTheDocument();
    expect(screen.getByText('Site safety policy.pdf')).toBeInTheDocument();

    // Withdraw via confirmation modal
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw' }));
    const confirmBtns = await screen.findAllByRole('button', { name: 'Withdraw' });
    fireEvent.click(confirmBtns[confirmBtns.length - 1]);

    await waitFor(() => {
      expect(screen.queryByText('Site visit & safety policy')).not.toBeInTheDocument();
    });

    // Switch to Withdrawn tab and Republish
    fireEvent.click(screen.getByRole('button', { name: 'Withdrawn' }));
    await waitFor(() => {
      expect(screen.getByText('Site visit & safety policy')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Republish' }));
    const republishConfirmBtns = await screen.findAllByRole('button', { name: 'Republish' });
    fireEvent.click(republishConfirmBtns[republishConfirmBtns.length - 1]);

    await waitFor(() => {
      expect(screen.getByText('No withdrawn policies')).toBeInTheDocument();
    });
  });

  it('Policies hides Admin controls for Staff and shows Acknowledge button', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === '/api/policies') {
          return new Response(
            JSON.stringify([
              {
                id: 'pol-s',
                title: 'Studio Leave Policy',
                content: 'Submit leave requests in advance.',
                audiences: ['STAFF'],
                projectIds: [],
                attachments: [],
                isWithdrawn: false,
                publisherName: 'Faraz Bhai',
                createdAt: '2026-12-01T10:00:00.000Z',
                isAcknowledged: false,
              },
            ]),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify([]), { status: 200 });
      }),
    );

    render(
      <UnifiedAnnouncementsView
        userRole="STAFF"
        authHeaders={{ Authorization: 'Bearer staff' }}
        initialSection="policies"
        onBack={() => {}}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Studio Leave Policy')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /Add Policy/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Withdrawn' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Acknowledge' })).toBeInTheDocument();
  });
});
