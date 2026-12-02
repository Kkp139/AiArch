import { useState, useEffect, useCallback } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

export type InstallPlatform = 'chromium' | 'ios' | 'mac-safari' | 'other' | null;

const DISMISS_STORAGE_KEY = 'pwa_install_dismissed_until';

interface PwaInstallState {
  deferredPrompt: BeforeInstallPromptEvent | null;
  isStandalone: boolean;
  platform: InstallPlatform;
  isDismissed: boolean;
  showGuideModal: boolean;
}

const listeners = new Set<() => void>();
let initialized = false;

const state: PwaInstallState = {
  deferredPrompt: null,
  isStandalone: false,
  platform: null,
  isDismissed: false,
  showGuideModal: false,
};

function notify() {
  listeners.forEach((l) => l());
}

function detectPlatform(): InstallPlatform {
  if (typeof window === 'undefined') return null;
  const userAgent = window.navigator?.userAgent ? window.navigator.userAgent.toLowerCase() : '';
  const isIosDevice =
    /iphone|ipad|ipod/.test(userAgent) ||
    (window.navigator?.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);

  if (isIosDevice) return 'ios';

  const isMacSafariBrowser =
    /macintosh/.test(userAgent) &&
    /safari/.test(userAgent) &&
    !/chrome|chromium|crios|edg|fxios|firefox|opr|opera/.test(userAgent);

  if (isMacSafariBrowser) return 'mac-safari';

  if (/firefox|fxios/.test(userAgent)) return 'other';

  return null;
}

function checkStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    (typeof window.matchMedia === 'function' &&
      (window.matchMedia('(display-mode: standalone)')?.matches ||
        window.matchMedia('(display-mode: window-controls-overlay)')?.matches)) ||
      (window.navigator as any)?.standalone === true
  );
}

function checkDismissed(): boolean {
  try {
    const dismissedUntil = localStorage.getItem(DISMISS_STORAGE_KEY);
    return Boolean(dismissedUntil && Date.now() < parseInt(dismissedUntil, 10));
  } catch {
    return false;
  }
}

function ensureInitialized() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  state.isStandalone = checkStandalone();
  state.isDismissed = checkDismissed();
  state.platform = detectPlatform();

  const navAny = window.navigator as any;
  if (!state.isStandalone && typeof navAny?.getInstalledRelatedApps === 'function') {
    navAny
      .getInstalledRelatedApps()
      .then((apps: any[]) => {
        if (Array.isArray(apps) && apps.length > 0) {
          state.isStandalone = true;
          notify();
        }
      })
      .catch(() => {});
  }

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    state.deferredPrompt = e as BeforeInstallPromptEvent;
    state.platform = 'chromium';
    notify();
  });

  window.addEventListener('appinstalled', () => {
    state.deferredPrompt = null;
    state.isStandalone = true;
    state.showGuideModal = false;
    notify();
  });
}

export function resetPwaInstallForTests() {
  initialized = false;
  state.deferredPrompt = null;
  state.isStandalone = false;
  state.platform = null;
  state.isDismissed = false;
  state.showGuideModal = false;
}

export function usePwaInstall() {
  const [, setTick] = useState(() => {
    ensureInitialized();
    return 0;
  });

  useEffect(() => {
    const listener = () => setTick((t) => t + 1);
    listeners.add(listener);

    ensureInitialized();
    // Re-sync platform/standalone/dismissed on mount (helpful for tests & dynamic state)
    const nextStandalone = checkStandalone();
    const nextDismissed = checkDismissed();
    const nextPlatform = state.deferredPrompt ? state.platform : detectPlatform();
    if (
      nextStandalone !== state.isStandalone ||
      nextDismissed !== state.isDismissed ||
      nextPlatform !== state.platform
    ) {
      state.isStandalone = nextStandalone;
      state.isDismissed = nextDismissed;
      state.platform = nextPlatform;
      setTick((t) => t + 1);
    }

    return () => {
      listeners.delete(listener);
    };
  }, []);

  const triggerInstall = useCallback(async () => {
    if (state.deferredPrompt) {
      await state.deferredPrompt.prompt();
      const choiceResult = await state.deferredPrompt.userChoice;
      if (choiceResult?.outcome === 'accepted') {
        state.isStandalone = true;
      }
      state.deferredPrompt = null;
      notify();
    } else {
      state.showGuideModal = true;
      notify();
    }
  }, []);

  const dismissBanner = useCallback((days = 7) => {
    state.isDismissed = true;
    state.showGuideModal = false;
    try {
      localStorage.setItem(DISMISS_STORAGE_KEY, (Date.now() + days * 24 * 60 * 60 * 1000).toString());
    } catch {}
    notify();
  }, []);

  const closeGuideModal = useCallback(() => {
    state.showGuideModal = false;
    notify();
  }, []);

  const canShowBanner = !state.isStandalone && !state.isDismissed && (!!state.deferredPrompt || state.platform !== null);
  const canShowInstallButton = !state.isStandalone;

  return {
    isStandalone: state.isStandalone,
    platform: state.platform,
    showGuideModal: state.showGuideModal,
    canShowBanner,
    canShowInstallButton,
    triggerInstall,
    dismissBanner,
    closeGuideModal,
  };
}
