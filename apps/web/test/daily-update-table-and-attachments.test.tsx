import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DesktopAttendanceView } from '../src/components/desktop/DesktopAttendanceView';
import { MobileAttendanceView } from '../src/components/mobile/MobileAttendanceView';
import { WorkUpdateAttachmentPicker } from '../src/components/shared/WorkUpdateAttachmentPicker';
import {
  MAX_WORK_UPDATE_ATTACHMENT_SIZE_BYTES,
  MAX_WORK_UPDATE_ATTACHMENTS,
  normalizeWorkUpdateAttachments,
  validateWorkUpdateAttachmentFile,
} from '../src/utils/workUpdateAttachments';

describe('Work Update Attachments Validation & Normalization', () => {
  it('accepts valid PDF, PNG, JPG, JPEG files within size limit', () => {
    const validPng = new File(['abc'], 'site.png', { type: 'image/png' });
    const validPdf = new File(['%PDF-1.4'], 'drawing.pdf', { type: 'application/pdf' });
    expect(validateWorkUpdateAttachmentFile(validPng)).toBeNull();
    expect(validateWorkUpdateAttachmentFile(validPdf)).toBeNull();
  });

  it('rejects unsupported file types, empty (0 KB) files, and >10 MB files', () => {
    const badExt = new File(['abc'], 'script.exe', { type: 'application/octet-stream' });
    const emptyFile = new File([], 'empty.png', { type: 'image/png' });
    const oversized = {
      name: 'huge.pdf',
      size: MAX_WORK_UPDATE_ATTACHMENT_SIZE_BYTES + 1,
    } as File;

    expect(validateWorkUpdateAttachmentFile(badExt)).toContain('not supported');
    expect(validateWorkUpdateAttachmentFile(emptyFile)).toContain('empty (0 KB)');
    expect(validateWorkUpdateAttachmentFile(oversized)).toContain('exceeds the 10 MB');
  });

  it('normalizes stored attachments and caps at 5', () => {
    const items = Array.from({ length: 7 }, (_, i) => ({
      key: `daily-updates/u1/${i + 1}_photo.png`,
      name: `photo-${i + 1}.png`,
      mimeType: 'image/png',
      sizeBytes: 1200,
    }));
    const normalized = normalizeWorkUpdateAttachments(items);
    expect(normalized).toHaveLength(MAX_WORK_UPDATE_ATTACHMENTS);
  });
});

describe('WorkUpdateAttachmentPicker Component', () => {
  it('shows inline error for invalid file and removes attached files on trash click', () => {
    const onChange = vi.fn();
    const onError = vi.fn();
    render(
      <WorkUpdateAttachmentPicker
        attachments={[
          {
            key: 'daily-updates/u1/1_site.png',
            name: 'site.png',
            mimeType: 'image/png',
            sizeBytes: 2048,
          },
        ]}
        onChange={onChange}
        headers={{}}
        onError={onError}
      />,
    );

    expect(screen.getByText('site.png')).toBeTruthy();
    expect(screen.getByText('1/5')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Remove site.png' }));
    expect(onChange).toHaveBeenCalledWith([]);

    const input = screen.getByTestId('work-update-file-input');
    const badFile = new File(['bad'], 'virus.exe', { type: 'application/octet-stream' });
    fireEvent.change(input, { target: { files: [badFile] } });
    expect(screen.getByRole('alert').textContent).toContain('not supported');
  });
});

describe('Admin Updates 5-Column Table & Detail Modal (Desktop + Mobile Parity)', () => {
  const mockOverview = {
    records: [
      {
        id: 'sess-1',
        userId: 'u1',
        staffName: 'Adnan',
        username: 'adnan',
        role: 'STAFF',
        clockInAt: new Date().toISOString(),
        clockInAddress: 'Studio HQ',
        clockOutAt: null,
        isRegularized: false,
        pendingUpdates: ['5:00 PM - 7:30 PM'],
        notApplicableSlots: [],
        dailyUpdates: [
          {
            id: 'upd-1',
            slot: '10:30 AM - 1:30 PM',
            workSummary: 'Completed Villa Elevation CAD & Site Photos',
            submittedAt: new Date().toISOString(),
            projectCode: 'AF-VILLA',
            adminRating: null,
            ratingNote: null,
            attachments: [
              {
                key: 'daily-updates/u1/1700000000_site.png',
                name: 'site.png',
                mimeType: 'image/png',
                sizeBytes: 2048,
              },
              {
                key: 'daily-updates/u1/1700000001_plan.pdf',
                name: 'plan.pdf',
                mimeType: 'application/pdf',
                sizeBytes: 4096,
              },
            ],
          },
        ],
      },
    ],
    staffRoster: [],
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/attendance/admin/overview')) {
          return new Response(JSON.stringify(mockOverview), { status: 200 });
        }
        if (url.includes('/api/attendance/status')) {
          return new Response(JSON.stringify({ isClockedIn: false, scheduledSlots: [] }), { status: 200 });
        }
        if (url.includes('/api/attendance/regularizations')) {
          return new Response(JSON.stringify({ requests: [] }), { status: 200 });
        }
        if (url.includes('/api/attendance/holidays')) {
          return new Response(JSON.stringify({ holidays: [] }), { status: 200 });
        }
        if (url.includes('/api/attendance/daily-update/file')) {
          return new Response(new Blob(['fake-image'], { type: 'image/png' }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }),
    );
  });

  it('Desktop Admin Updates renders 5-column table and opens Detail Modal + Attachment Lightbox', async () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'development';
    try {
      render(
        <DesktopAttendanceView
          userRole="ADMIN"
          userName="Admin"
          mode="updates"
          projects={[{ id: 'p1', projectCode: 'AF-VILLA', name: 'Antilla Villa' } as any]}
        />,
      );

      await waitFor(() => {
        expect(screen.getByTestId('admin-updates-table')).toBeTruthy();
      });

      const table = screen.getByTestId('admin-updates-table');
      expect(table.textContent).toContain('Staff');
      expect(table.textContent).toContain('Time Slot');
      expect(table.textContent).toContain('Rating');
      expect(table.textContent).toContain('Status');
      expect(table.textContent).toContain('View Details');
      expect(table.textContent).toContain('Adnan');
      expect(table.textContent).toContain('10:30 AM - 1:30 PM');

      const viewButtons = screen.getAllByRole('button', { name: /View Details/i });
      fireEvent.click(viewButtons[0]);

      await waitFor(() => {
        expect(screen.getByTestId('work-update-detail-modal')).toBeTruthy();
      });

      const modal = screen.getByTestId('work-update-detail-modal');
      expect(modal.textContent).toContain('Completed Villa Elevation CAD & Site Photos');
      expect(modal.textContent).toContain('Attachments (2)');
      expect(modal.textContent).toContain('plan.pdf');

      // Open Google Drive-style Lightbox for PDF
      fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
      await waitFor(() => {
        expect(screen.getByTestId('work-update-attachment-lightbox')).toBeTruthy();
      });
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });

  it('Mobile Admin Updates renders structured list and opens Detail Modal on View Details', async () => {
    render(
      <MobileAttendanceView
        userRole="ADMIN"
        mode="updates"
        projects={[{ id: 'p1', projectCode: 'AF-VILLA', name: 'Antilla Villa' } as any]}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('mobile-admin-updates-list')).toBeTruthy();
    });

    const viewButtons = screen.getAllByRole('button', { name: /View Details/i });
    fireEvent.click(viewButtons[0]);

    await waitFor(() => {
      expect(screen.getByTestId('work-update-detail-modal')).toBeTruthy();
    });
    expect(screen.getByTestId('work-update-detail-modal').textContent).toContain(
      'Completed Villa Elevation CAD & Site Photos',
    );
  });
});
