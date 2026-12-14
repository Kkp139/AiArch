import { useEffect, useRef } from 'react';

export const REALTIME_SYNC_EVENT = 'af-realtime-sync';

export interface RealtimeSyncDetail {
  domain: string;
  projectId?: string;
  projectCode?: string;
  action?: string;
  timestamp?: number;
}

/**
 * Dispatches a global real-time sync event so any mounted Desktop/Mobile view
 * holding its own local state can re-fetch silently without a page reload.
 */
export function dispatchRealtimeSync(detail: RealtimeSyncDetail): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<RealtimeSyncDetail>(REALTIME_SYNC_EVENT, { detail }));
}

/**
 * Subscribes a view/component to real-time updates for specific data domains.
 * Passing '*' in domains matches every sync event (e.g. tab-focus/reconnect sync).
 */
export function useRealtimeSync(
  domains: string[],
  onSync: (detail: RealtimeSyncDetail) => void,
  enabled: boolean = true,
  debounceMs: number = 250,
): void {
  const callbackRef = useRef(onSync);
  callbackRef.current = onSync;

  const domainsKey = domains.join(',');

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    const allowed = new Set(domainsKey.split(',').filter(Boolean));
    let timerId: number | null = null;

    const handler = (event: Event) => {
      const custom = event as CustomEvent<RealtimeSyncDetail>;
      const detail = custom.detail;
      if (!detail) return;
      if (detail.domain === '*' || allowed.has('*') || allowed.has(detail.domain)) {
        if (debounceMs <= 0) {
          callbackRef.current(detail);
          return;
        }
        if (timerId !== null) {
          window.clearTimeout(timerId);
        }
        timerId = window.setTimeout(() => {
          timerId = null;
          callbackRef.current(detail);
        }, debounceMs);
      }
    };

    window.addEventListener(REALTIME_SYNC_EVENT, handler);
    return () => {
      window.removeEventListener(REALTIME_SYNC_EVENT, handler);
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
    };
  }, [domainsKey, enabled, debounceMs]);
}
