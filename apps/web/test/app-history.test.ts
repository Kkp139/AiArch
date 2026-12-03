import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useAppHistory, AppNavSnapshot } from '../src/hooks/useAppHistory';

describe('useAppHistory (PWA & Browser Back Navigation)', () => {
  const originalPushState = window.history.pushState;
  const originalReplaceState = window.history.replaceState;

  beforeEach(() => {
    window.history.pushState = vi.fn();
    window.history.replaceState = vi.fn();
  });

  afterEach(() => {
    window.history.pushState = originalPushState;
    window.history.replaceState = originalReplaceState;
    vi.restoreAllMocks();
  });

  it('tags initial history entry and pushes new snapshots on navigation changes', () => {
    const onRestoreSnapshot = vi.fn();
    const { rerender } = renderHook(
      (props: { module: string; tab: string; sub: string | null; step: 'list' | 'detail' | 'folder' | 'progress' }) =>
        useAppHistory({
          activeDesktopModule: props.module,
          mobileTab: props.tab,
          mobileSubModule: props.sub,
          mobileProjectStep: props.step,
          hasOpenOverlay: false,
          onCloseTopOverlay: vi.fn(),
          onRestoreSnapshot,
        }),
      {
        initialProps: { module: 'dashboard', tab: 'home', sub: null as string | null, step: 'list' as const },
      }
    );

    expect(window.history.replaceState).toHaveBeenCalledWith(
      expect.objectContaining({
        __pronexNav: true,
        activeDesktopModule: 'dashboard',
        mobileTab: 'home',
      }),
      '',
      expect.any(String)
    );

    rerender({ module: 'verification', tab: 'home', sub: 'verification', step: 'list' });
    expect(window.history.pushState).toHaveBeenCalledWith(
      expect.objectContaining({
        __pronexNav: true,
        activeDesktopModule: 'verification',
        mobileSubModule: 'verification',
      }),
      '',
      expect.any(String)
    );
  });

  it('restores previous in-app page on popstate without pushing duplicate entry', () => {
    const onRestoreSnapshot = vi.fn();
    renderHook(() =>
      useAppHistory({
        activeDesktopModule: 'verification',
        mobileTab: 'home',
        mobileSubModule: 'verification',
        mobileProjectStep: 'list',
        hasOpenOverlay: false,
        onCloseTopOverlay: vi.fn(),
        onRestoreSnapshot,
      })
    );

    const prevSnap: AppNavSnapshot = {
      __pronexNav: true,
      activeDesktopModule: 'dashboard',
      mobileTab: 'home',
      mobileSubModule: null,
      mobileProjectStep: 'list',
    };

    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: prevSnap }));
    });

    expect(onRestoreSnapshot).toHaveBeenCalledWith(prevSnap);
  });

  it('closes open modal/drawer first on back press before navigating away', () => {
    const onCloseTopOverlay = vi.fn();
    const onRestoreSnapshot = vi.fn();

    renderHook(() =>
      useAppHistory({
        activeDesktopModule: 'projects',
        mobileTab: 'projects',
        mobileSubModule: null,
        mobileProjectStep: 'detail',
        hasOpenOverlay: true,
        onCloseTopOverlay,
        onRestoreSnapshot,
      })
    );

    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    });

    expect(onCloseTopOverlay).toHaveBeenCalledTimes(1);
    expect(onRestoreSnapshot).not.toHaveBeenCalled();
  });

  it('falls back to home/dashboard instead of exiting when popstate has no __pronexNav state', () => {
    const onRestoreSnapshot = vi.fn();

    renderHook(() =>
      useAppHistory({
        activeDesktopModule: 'payments',
        mobileTab: 'home',
        mobileSubModule: 'payments',
        mobileProjectStep: 'list',
        hasOpenOverlay: false,
        onCloseTopOverlay: vi.fn(),
        onRestoreSnapshot,
      })
    );

    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    });

    expect(onRestoreSnapshot).toHaveBeenCalledWith(
      expect.objectContaining({
        __pronexNav: true,
        activeDesktopModule: 'dashboard',
        mobileTab: 'home',
        mobileSubModule: null,
        mobileProjectStep: 'list',
      })
    );
  });
});
