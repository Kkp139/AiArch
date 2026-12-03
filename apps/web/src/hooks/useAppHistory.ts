import { useEffect, useRef } from 'react';

export interface AppNavSnapshot {
  __pronexNav: true;
  activeDesktopModule: string;
  mobileTab: string;
  mobileSubModule: string | null;
  mobileProjectStep: 'list' | 'detail' | 'folder' | 'progress';
}

export interface UseAppHistoryOptions {
  activeDesktopModule: string;
  mobileTab: string;
  mobileSubModule: string | null;
  mobileProjectStep: 'list' | 'detail' | 'folder' | 'progress';
  hasOpenOverlay: boolean;
  onCloseTopOverlay: () => void;
  onRestoreSnapshot: (snap: AppNavSnapshot) => void;
}

function buildSnapshotKey(s: Omit<AppNavSnapshot, '__pronexNav'>): string {
  return `${s.activeDesktopModule}|${s.mobileTab}|${s.mobileSubModule ?? ''}|${s.mobileProjectStep}`;
}

/**
 * Synchronizes React navigation state with browser/PWA History (`pushState` + `popstate`)
 * so pressing Hardware Back (Android PWA) or Browser Back navigates within the app
 * instead of exiting the application immediately.
 */
export function useAppHistory({
  activeDesktopModule,
  mobileTab,
  mobileSubModule,
  mobileProjectStep,
  hasOpenOverlay,
  onCloseTopOverlay,
  onRestoreSnapshot,
}: UseAppHistoryOptions): void {
  const isRestoringRef = useRef(false);
  const initializedRef = useRef(false);
  const lastKeyRef = useRef<string>('');

  const latestRef = useRef({
    activeDesktopModule,
    mobileTab,
    mobileSubModule,
    mobileProjectStep,
    hasOpenOverlay,
    onCloseTopOverlay,
    onRestoreSnapshot,
  });
  latestRef.current = {
    activeDesktopModule,
    mobileTab,
    mobileSubModule,
    mobileProjectStep,
    hasOpenOverlay,
    onCloseTopOverlay,
    onRestoreSnapshot,
  };

  // 1. Tag initial history entry and push new entries on navigation changes
  useEffect(() => {
    if (typeof window === 'undefined' || !window.history) return;

    const snapshot: AppNavSnapshot = {
      __pronexNav: true,
      activeDesktopModule,
      mobileTab,
      mobileSubModule,
      mobileProjectStep,
    };
    const nextKey = buildSnapshotKey(snapshot);

    if (!initializedRef.current) {
      initializedRef.current = true;
      lastKeyRef.current = nextKey;
      try {
        window.history.replaceState(
          snapshot,
          '',
          `${window.location.pathname}${window.location.search}`
        );
      } catch {
        // Ignore in restricted environments
      }
      return;
    }

    if (isRestoringRef.current) {
      isRestoringRef.current = false;
      lastKeyRef.current = nextKey;
      return;
    }

    if (lastKeyRef.current !== nextKey) {
      lastKeyRef.current = nextKey;
      try {
        window.history.pushState(
          snapshot,
          '',
          `${window.location.pathname}${window.location.search}`
        );
      } catch {
        // Ignore in restricted environments
      }
    }
  }, [activeDesktopModule, mobileTab, mobileSubModule, mobileProjectStep]);

  // 2. Intercept browser/PWA back button (`popstate`)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handlePopState = (event: PopStateEvent) => {
      const cur = latestRef.current;

      // If any modal/drawer is open, close it and stay on the current page
      if (cur.hasOpenOverlay) {
        cur.onCloseTopOverlay();
        const staySnap: AppNavSnapshot = {
          __pronexNav: true,
          activeDesktopModule: cur.activeDesktopModule,
          mobileTab: cur.mobileTab,
          mobileSubModule: cur.mobileSubModule,
          mobileProjectStep: cur.mobileProjectStep,
        };
        try {
          window.history.pushState(
            staySnap,
            '',
            `${window.location.pathname}${window.location.search}`
          );
        } catch {
          // Ignore
        }
        return;
      }

      const state = event.state as Partial<AppNavSnapshot> | null;
      if (state && state.__pronexNav) {
        isRestoringRef.current = true;
        cur.onRestoreSnapshot({
          __pronexNav: true,
          activeDesktopModule: state.activeDesktopModule || 'dashboard',
          mobileTab: state.mobileTab || 'home',
          mobileSubModule: state.mobileSubModule ?? null,
          mobileProjectStep: state.mobileProjectStep || 'list',
        });
        return;
      }

      // If no __pronexNav state (e.g. deep link) and not at root, navigate to home/dashboard instead of exiting
      const isAtRoot =
        cur.activeDesktopModule === 'dashboard' &&
        cur.mobileTab === 'home' &&
        cur.mobileSubModule === null &&
        cur.mobileProjectStep === 'list';

      if (!isAtRoot) {
        isRestoringRef.current = true;
        const rootSnap: AppNavSnapshot = {
          __pronexNav: true,
          activeDesktopModule: 'dashboard',
          mobileTab: 'home',
          mobileSubModule: null,
          mobileProjectStep: 'list',
        };
        cur.onRestoreSnapshot(rootSnap);
        try {
          window.history.pushState(
            rootSnap,
            '',
            `${window.location.pathname}${window.location.search}`
          );
        } catch {
          // Ignore
        }
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);
}
