// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UnifiedAnnouncementsView } from '../src/components/shared/UnifiedAnnouncementsView';
import { UnifiedTargetsView } from '../src/components/shared/UnifiedTargetsView';

describe('Phase 3 Figma UI: 08 · Announcements & 09 · Targets', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('08 · Announcements renders chat-timeline feed, bottom composer -> Share modal -> Save draft', async () => {
    const db: any[] = [
      {
        id: 'ann-1',
        title: 'Greenland Resort',
        body: 'Office closed for Diwali.',
        audience: 'CLIENT_LEADERS',
        audiences: ['CLIENT_LEADERS'],
        projectIds: [],
        attachments: [],
        isDraft: false,
        isWithdrawn: false,
        publisherName: 'Faraz Patel',
        publisherRole: 'ADMIN',
        createdAt: '2026-12-10T04:00:00.000Z',
      },
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method || 'GET';
        if (url === '/api/announcements' && method === 'GET') {
          return new Response(JSON.stringify(db), { status: 200 });
        }
        if (url === '/api/announcements' && method === 'POST') {
          const body = JSON.parse(String(init?.body || '{}'));
          const item = {
            id: `ann-${db.length + 1}`,
            ...body,
            audience: 'ALL',
            publisherName: 'Faraz Patel',
            publisherRole: 'ADMIN',
            isWithdrawn: false,
            createdAt: new Date().toISOString(),
          };
          db.push(item);
          return new Response(JSON.stringify({ success: true, announcement: item }), { status: 200 });
        }
        return new Response(JSON.stringify([]), { status: 200 });
      }),
    );

    render(
      <UnifiedAnnouncementsView
        userRole="ADMIN"
        authHeaders={{ Authorization: 'Bearer admin' }}
        initialSection="announcements"
        onBack={() => {}}
      />,
    );

    expect(screen.getByRole('button', { name: 'All notices' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Published' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Draft' })).toBeInTheDocument();
    expect(screen.getByText('Choose recipients in the next step')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Greenland Resort')).toBeInTheDocument();
    });

    // Type message in bottom composer -> click Next -> Save draft
    fireEvent.change(screen.getByPlaceholderText('Message...'), {
      target: { value: 'New site visit tomorrow at 10 AM' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Share Announcement')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => {
      expect(screen.getByText('Draft saved.')).toBeInTheDocument();
    });

    // Switch to Draft tab and verify saved draft appears
    fireEvent.click(screen.getByRole('button', { name: 'Draft' }));
    await waitFor(() => {
      expect(screen.getAllByText('New site visit tomorrow at 10 AM').length).toBeGreaterThanOrEqual(1);
    });
  });

  it('09 · Targets renders 2-col card grid, inline Approve/Note/Reschedule, and Figma 07.09 Assign modal', async () => {
    const db = [
      {
        id: 't-1',
        title: 'Complete ground floor electrical layouts',
        description: 'Coordinate with MEP consultant.',
        category: 'MEP Coordination',
        priority: 'HIGH',
        dueDate: '2027-02-20',
        status: 'IN_PROGRESS',
        createdBy: 'Faraz Ahmed',
        assignedStaff: [
          { id: 's-1', fullName: 'Adnan', username: 'adnan', role: 'STAFF' },
          { id: 'a-1', fullName: 'Faraz Ahmed', username: 'faraz', role: 'ADMIN' },
        ],
        assignedProjects: [{ id: 'p-1', projectCode: 'AF-ANT-01', name: 'Antilla' }],
        notes: [],
      },
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method || 'GET';
        if (url === '/api/targets/t-1/notes' && method === 'POST') {
          const body = JSON.parse(String(init?.body || '{}'));
          return new Response(
            JSON.stringify({
              success: true,
              note: {
                id: 'n-1',
                note: body.note,
                authorId: 'a-1',
                authorName: 'Faraz Ahmed',
                authorRole: 'ADMIN',
                createdAt: new Date().toISOString(),
              },
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify(db), { status: 200 });
      }),
    );

    render(
      <UnifiedTargetsView
        userRole="ADMIN"
        targets={db as any}
        authHeaders={{ Authorization: 'Bearer admin' }}
        onBack={() => {}}
      />,
    );

    expect(screen.getByTestId('targets-card-grid')).toBeInTheDocument();
    expect(screen.getByText('Adnan · Staff, Faraz Ahmed · Admin')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Note' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reschedule' })).toBeInTheDocument();

    // Quick Note flow
    fireEvent.click(screen.getByRole('button', { name: 'Note' }));
    fireEvent.change(screen.getByPlaceholderText('Write a review comment or update note...'), {
      target: { value: 'Please verify conduit sizes.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Note' }));
    await waitFor(() => {
      expect(screen.getByText('Note added to target.')).toBeInTheDocument();
    });

    // Open Figma 07.09 Assign modal
    fireEvent.click(screen.getByTestId('targets-create-btn'));
    expect(screen.getByRole('heading', { name: 'Assign target' })).toBeInTheDocument();
    expect(screen.getByText('Category')).toBeInTheDocument();
    expect(screen.getByText('Priority')).toBeInTheDocument();
    expect(screen.getByText('Add link')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close modal' }));
  });
});
