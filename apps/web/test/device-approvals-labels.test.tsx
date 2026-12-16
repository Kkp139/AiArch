// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { UnifiedDeviceApprovalsView } from '../src/components/shared/UnifiedDeviceApprovalsView';
import { UnifiedSettingsView } from '../src/components/shared/UnifiedSettingsView';

const SAMPLE_DEVICES = [
  {
    id: 'd-pend',
    userName: 'Pending User',
    deviceName: 'iPhone 15',
    status: 'PENDING',
    createdAt: '2026-12-16T08:00:00Z',
  },
  {
    id: 'd-app',
    userName: 'Approved User',
    deviceName: 'MacBook Pro',
    status: 'TRUSTED',
    createdAt: '2026-12-15T08:00:00Z',
  },
  {
    id: 'd-dec',
    userName: 'Declined User',
    deviceName: 'Old Android',
    status: 'REVOKED',
    createdAt: '2026-12-14T08:00:00Z',
  },
];

describe('Device Approvals: Pending -> Approved -> Declined (Mobile & Desktop Parity)', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/auth/devices/') && url.endsWith('/approve')) {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (url.includes('/api/auth/devices/') && url.endsWith('/revoke')) {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (url.includes('/api/auth/devices')) {
          return new Response(JSON.stringify(SAMPLE_DEVICES), { status: 200 });
        }
        return new Response(JSON.stringify([]), { status: 200 });
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('MobileDeviceApprovalsView renders Pending -> Approved -> Declined tabs in order and handles Approve/Decline', async () => {
    render(<UnifiedDeviceApprovalsView userRole="ADMIN" authHeaders={{}} onBack={() => {}} />);

    await waitFor(() => {
      expect(screen.getByText('Pending User')).toBeInTheDocument();
    });

    const pendingTab = screen.getByRole('button', { name: /Pending \(1\)/i });
    const approvedTab = screen.getByRole('button', { name: /Approved \(1\)/i });
    const declinedTab = screen.getByRole('button', { name: /Declined \(1\)/i });

    expect(
      Boolean(pendingTab.compareDocumentPosition(approvedTab) & Node.DOCUMENT_POSITION_FOLLOWING)
    ).toBe(true);
    expect(
      Boolean(approvedTab.compareDocumentPosition(declinedTab) & Node.DOCUMENT_POSITION_FOLLOWING)
    ).toBe(true);
    expect(screen.queryByText(/Trusted \(/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Revoked \(/i)).not.toBeInTheDocument();

    // Approve action on Pending device
    fireEvent.click(screen.getByRole('button', { name: /Approve Device/i }));
    await waitFor(() => {
      expect(screen.getByText('Device approved.')).toBeInTheDocument();
    });

    // Switch to Approved tab -> shows Approved User & Decline button
    fireEvent.click(approvedTab);
    expect(screen.getByText('Approved User')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Decline$/i }));
    await waitFor(() => {
      expect(screen.getByText('Device declined.')).toBeInTheDocument();
    });

    // Switch to Declined tab -> shows Declined User & Approve Device button
    fireEvent.click(declinedTab);
    expect(screen.getByText('Declined User')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Approve Device/i })).toBeInTheDocument();
  });

  it('MobileDeviceApprovalsView negative cases: blocks non-ADMIN and shows proper empty states', async () => {
    const { unmount } = render(
      <UnifiedDeviceApprovalsView userRole="STAFF" authHeaders={{}} onBack={() => {}} />
    );
    expect(screen.getByText('Admin Access Only')).toBeInTheDocument();
    unmount();

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify([]), { status: 200 }))
    );
    render(<UnifiedDeviceApprovalsView userRole="ADMIN" authHeaders={{}} onBack={() => {}} />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Declined \(0\)/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Declined \(0\)/i }));
    expect(screen.getByText('No declined devices')).toBeInTheDocument();
  });

  it('DesktopSettingsView Device Approvals tab renders Pending -> Approved -> Declined parity', async () => {
    render(<UnifiedSettingsView userRole="ADMIN" authHeaders={{}} />);

    fireEvent.click(screen.getByRole('button', { name: /Device Approvals/i }));

    await waitFor(() => {
      expect(screen.getByText('Pending User')).toBeInTheDocument();
    });

    const pendingTab = screen.getByRole('button', { name: /Pending \(1\)/i });
    const approvedTab = screen.getByRole('button', { name: /Approved \(1\)/i });
    const declinedTab = screen.getByRole('button', { name: /Declined \(1\)/i });

    expect(
      Boolean(pendingTab.compareDocumentPosition(approvedTab) & Node.DOCUMENT_POSITION_FOLLOWING)
    ).toBe(true);
    expect(
      Boolean(approvedTab.compareDocumentPosition(declinedTab) & Node.DOCUMENT_POSITION_FOLLOWING)
    ).toBe(true);

    fireEvent.click(approvedTab);
    expect(screen.getByText('APPROVED')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Decline$/i })).toBeInTheDocument();

    fireEvent.click(declinedTab);
    expect(screen.getByText('DECLINED')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Approve Device/i })).toBeInTheDocument();
  });

  it('DesktopSettingsView hides Device Approvals for non-ADMIN and Mobile shows error banner on API failure', async () => {
    const { unmount } = render(<UnifiedSettingsView userRole="STAFF" authHeaders={{}} />);
    expect(screen.queryByRole('button', { name: /Device Approvals/i })).not.toBeInTheDocument();
    unmount();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/approve')) {
          return new Response(JSON.stringify({ error: 'Permission denied' }), { status: 403 });
        }
        return new Response(JSON.stringify(SAMPLE_DEVICES), { status: 200 });
      })
    );

    render(<UnifiedDeviceApprovalsView userRole="ADMIN" authHeaders={{}} onBack={() => {}} />);
    await waitFor(() => {
      expect(screen.getByText('Pending User')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Approve Device/i }));
    await waitFor(() => {
      expect(screen.getByText('Permission denied')).toBeInTheDocument();
    });
  });
});
