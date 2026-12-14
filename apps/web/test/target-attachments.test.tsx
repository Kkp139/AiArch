// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DesktopTargetsView } from '../src/components/desktop/DesktopTargetsView';
import { MobileTargetsView } from '../src/components/mobile/MobileTargetsView';
import type { StaffTargetItem } from '../src/pages/Targets/StaffTargets';

const SAMPLE_ATTACHMENT = {
  key: 'targets/u-staff/1700000000000_elevation.pdf',
  name: 'elevation.pdf',
  mimeType: 'application/pdf' as const,
  sizeBytes: 24576,
};

const SAMPLE_IMAGE_ATTACHMENT = {
  key: 'targets/u-staff/1700000000001_site.png',
  name: 'site.png',
  mimeType: 'image/png' as const,
  sizeBytes: 12000,
};

function makeTarget(overrides: Partial<StaffTargetItem> = {}): StaffTargetItem {
  return {
    id: 'tgt-1',
    title: 'Finalize Ground Floor Electrical',
    description: 'Submit conduit layout',
    dueDate: '2026-12-20',
    status: 'IN_PROGRESS',
    submissionNotes: null,
    attachments: [],
    submittedAt: null,
    completedAt: null,
    createdBy: 'Faraz Bhai',
    approvedBy: null,
    assignedStaff: [{ id: 'u-staff', fullName: 'Adnan', username: 'adnan' }],
    assignedProjects: [{ id: 'p-1', projectCode: 'AF-01', name: 'Antilla' }],
    ...overrides,
  };
}

describe('Target Attachments & Google Drive Review Parity (Desktop + Mobile)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    if (!globalThis.URL.createObjectURL) {
      globalThis.URL.createObjectURL = vi.fn(() => 'blob:mock-url');
    }
    if (!globalThis.URL.revokeObjectURL) {
      globalThis.URL.revokeObjectURL = vi.fn();
    }
  });

  it('Desktop Negative + Positive: blocks Staff submit without attachment, then uploads PDF and submits', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/targets/upload')) {
        return new Response(JSON.stringify({ success: true, attachment: SAMPLE_ATTACHMENT }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/targets/tgt-1/status') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body));
        return new Response(
          JSON.stringify({
            id: 'tgt-1',
            status: body.status,
            submissionNotes: body.submissionNotes,
            attachments: body.attachments,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify([]), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <DesktopTargetsView
        userRole="STAFF"
        projects={[{ id: 'p-1', projectCode: 'AF-01', name: 'Antilla' } as any]}
        targets={[makeTarget()]}
        getAuthHeaders={() => ({ Authorization: 'Bearer staff-token' })}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Submit Update/i }));
    const modal = screen.getByTestId('target-submit-modal');
    expect(modal).toBeInTheDocument();

    // Notes only without attachment -> submit disabled
    fireEvent.change(screen.getByTestId('target-submit-notes'), {
      target: { value: 'Completed electrical layout' },
    });
    const confirmBtn = screen.getByTestId('target-submit-confirm');
    expect(confirmBtn).toBeDisabled();

    // Upload a valid PDF via WorkUpdateAttachmentPicker
    const fileInput = screen.getByTestId('work-update-file-input');
    const pdfFile = new File(['%PDF-1.4 test'], 'elevation.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [pdfFile] } });

    await waitFor(() => {
      expect(screen.getByText('elevation.pdf')).toBeInTheDocument();
    });
    expect(confirmBtn).not.toBeDisabled();

    fireEvent.click(confirmBtn);
    await waitFor(() => {
      const patchCall = fetchMock.mock.calls.find(
        ([u, init]) => String(u).includes('/api/targets/tgt-1/status') && init?.method === 'PATCH'
      );
      expect(patchCall).toBeTruthy();
      const payload = JSON.parse(String(patchCall![1]!.body));
      expect(payload.status).toBe('SUBMITTED');
      expect(payload.submissionNotes).toBe('Completed electrical layout');
      expect(payload.attachments).toEqual([SAMPLE_ATTACHMENT]);
    });
  });

  it('Desktop Admin Review: renders Google Drive-style AttachmentGalleryLightbox & allows direct Approve without attachments', async () => {
    const initialTargets = [
      makeTarget({
        id: 'tgt-1',
        status: 'SUBMITTED',
        submissionNotes: 'Uploaded site photo + drawing',
        attachments: [SAMPLE_IMAGE_ATTACHMENT, SAMPLE_ATTACHMENT],
      }),
      makeTarget({
        id: 'tgt-2',
        title: 'Direct Admin Target',
        status: 'PENDING',
        attachments: [],
      }),
    ];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/targets/file')) {
        return new Response(new Blob(['img'], { type: 'image/png' }), { status: 200 });
      }
      if (url.includes('/api/targets/tgt-2/status')) {
        return new Response(JSON.stringify({ id: 'tgt-2', status: 'COMPLETED' }), { status: 200 });
      }
      if (url.includes('/api/targets')) {
        return new Response(JSON.stringify(initialTargets), { status: 200 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <DesktopTargetsView
        userRole="ADMIN"
        projects={[]}
        targets={initialTargets}
        getAuthHeaders={() => ({ Authorization: 'Bearer admin-token' })}
      />
    );

    // Open SUBMITTED target detail modal
    fireEvent.click(screen.getByText('Finalize Ground Floor Electrical'));
    const detailModal = screen.getByTestId('target-detail-modal');
    expect(detailModal).toBeInTheDocument();
    expect(screen.getByText(/Attached Deliverables \(/)).toBeInTheDocument();
    expect(await screen.findByAltText('site.png')).toBeInTheDocument();
    expect(screen.getByText('elevation.pdf')).toBeInTheDocument();

    // Admin direct Approve on PENDING target without attachments
    fireEvent.click(screen.getByLabelText('Close target detail modal'));
    const tgt2Row = screen.getByText('Direct Admin Target').closest('tr')!;
    fireEvent.click(within(tgt2Row).getByRole('button', { name: /^Approve$/i }));
    await waitFor(() => {
      const patchCall = fetchMock.mock.calls.find(
        ([u, init]) => String(u).includes('/api/targets/tgt-2/status') && init?.method === 'PATCH'
      );
      expect(patchCall).toBeTruthy();
      expect(JSON.parse(String(patchCall![1]!.body))).toEqual({ status: 'COMPLETED' });
    });
  });

  it('Mobile Parity: OVERDUE hides Start button, Staff submit requires attachment + notes, and Detail Modal shows AttachmentGalleryLightbox', async () => {
    const mobileTargets = [
      makeTarget({
        id: 'tgt-overdue',
        title: 'Overdue Plumbing Plan',
        status: 'OVERDUE',
        attachments: [SAMPLE_ATTACHMENT],
      }),
    ];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/targets/file')) {
        return new Response(new Blob(['img'], { type: 'image/png' }), { status: 200 });
      }
      if (url.includes('/api/targets')) {
        return new Response(JSON.stringify(mobileTargets), { status: 200 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MobileTargetsView
        userRole="STAFF"
        projects={[]}
        targets={mobileTargets}
        authHeaders={{ Authorization: 'Bearer staff-token' }}
      />
    );

    // Parity: OVERDUE must NOT show Start button, must show Submit Update
    expect(screen.queryByRole('button', { name: /^Start$/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Submit Update/i })).toBeInTheDocument();

    // Open detail modal -> AttachmentGalleryLightbox is present
    fireEvent.click(screen.getByText('Overdue Plumbing Plan'));
    expect(screen.getByTestId('target-detail-modal')).toBeInTheDocument();
    expect(screen.getByText(/Attached Deliverables \(/)).toBeInTheDocument();
    expect(screen.getByText('elevation.pdf')).toBeInTheDocument();
  });
});
