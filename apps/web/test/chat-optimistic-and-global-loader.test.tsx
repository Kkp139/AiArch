import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { DesktopChatView } from '../src/components/desktop/DesktopChatView';
import { GlobalLoadingOverlay } from '../src/components/shared/GlobalLoadingOverlay';
import { initGlobalNetworkLoading } from '../src/utils/networkLoading';

describe('Fast Chat Optimistic UI & Smart 250ms Global Loading Overlay', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('Smart 250ms Global Loader: skips fast <250ms calls, skips silent polling, shows on >=250ms calls', async () => {
    let resolveSlow: (v: any) => void = () => {};
    const fetchMock = vi.fn((url: any) => {
      const s = String(url);
      if (s.includes('/api/fast')) {
        return Promise.resolve({ ok: true, json: async () => ({}) } as any);
      }
      if (s.includes('/api/notifications')) {
        return new Promise((res) => {
          setTimeout(() => res({ ok: true } as any), 600);
        });
      }
      return new Promise((res) => {
        resolveSlow = res;
      });
    });

    // Reset guard for isolated test
    delete (window as any).__afGlobalNetworkLoadingWrapped;
    vi.stubGlobal('fetch', fetchMock);
    initGlobalNetworkLoading();

    render(<GlobalLoadingOverlay />);
    expect(screen.queryByTestId('global-loading-overlay')).not.toBeInTheDocument();

    // Fast request (<250ms) never shows overlay
    await act(async () => {
      await window.fetch('/api/fast');
    });
    expect(screen.queryByTestId('global-loading-overlay')).not.toBeInTheDocument();

    // Silent polling (/api/notifications) >250ms never shows overlay
    act(() => {
      void window.fetch('/api/notifications');
      vi.advanceTimersByTime(400);
    });
    expect(screen.queryByTestId('global-loading-overlay')).not.toBeInTheDocument();

    // Slow user action >=250ms shows overlay and hides when resolved
    act(() => {
      void window.fetch('/api/projects');
      vi.advanceTimersByTime(260);
    });
    expect(screen.getByTestId('global-loading-overlay')).toBeInTheDocument();

    await act(async () => {
      resolveSlow({ ok: true });
      await Promise.resolve();
    });
    expect(screen.queryByTestId('global-loading-overlay')).not.toBeInTheDocument();
  });

  it('DesktopChatView shows instant optimistic bubble with Uploading... spinner while uploading original file', async () => {
    vi.useRealTimers();
    let resolveUpload: (v: any) => void = () => {};
    const fetchMock = vi.fn((url: any) => {
      const s = String(url);
      if (s.includes('/messages')) {
        return Promise.resolve({ ok: true, json: async () => ({ messages: [] }) });
      }
      if (s.includes('/upload')) {
        return new Promise((res) => {
          resolveUpload = res;
        });
      }
      return Promise.resolve({ ok: true, json: async () => ({}) });
    });
    vi.stubGlobal('fetch', fetchMock);
    if (!URL.createObjectURL) {
      (URL as any).createObjectURL = vi.fn(() => 'blob:local-preview');
    }

    const onSendMessage = vi.fn(async () => {});
    const { container } = render(
      <DesktopChatView
        user={{ id: 'u1', username: 'faraz', fullName: 'Faraz Bhai', role: 'ADMIN', mobile: '9999999999' }}
        projects={[
          {
            id: 'p1',
            projectCode: 'AF-01',
            name: 'Antilla',
            category: 'Residential',
            siteLocation: 'Ahmedabad',
            status: 'ACTIVE',
            totalAgreedFee: 0,
            advancePaymentReceived: 0,
            allowClientDownloads: 'VIEW_AND_DOWNLOAD',
            showPricingClientLeader: true,
            showPricingClientViewer: false,
            allowClientMeetings: true,
          },
        ]}
        activeProjectCode="AF-01"
        onSendMessage={onSendMessage}
      />,
    );

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const pngFile = new File([new Uint8Array([137, 80, 78, 71])], 'facade.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [pngFile] } });
    expect(screen.getByText('facade.png')).toBeInTheDocument();

    const sendBtn = container.querySelector('button[type="submit"]') as HTMLButtonElement;
    fireEvent.click(sendBtn);

    expect(await screen.findByTestId('chat-uploading-indicator')).toBeInTheDocument();
    expect(screen.getByText(/Uploading\.\.\./i)).toBeInTheDocument();

    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/upload'),
        expect.any(Object),
      );
    });

    resolveUpload({
      ok: true,
      json: async () => ({
        attachmentKey: 'chat/AF-01/123_facade.png',
        attachmentUrl: '/api/chat/attachment?key=chat%2FAF-01%2F123_facade.png',
        fileName: 'facade.png',
      }),
    });

    await vi.waitFor(() => {
      expect(onSendMessage).toHaveBeenCalledWith(
        'Shared attachment: facade.png',
        'chat/AF-01/123_facade.png',
        'facade.png',
      );
    });
  });
});
