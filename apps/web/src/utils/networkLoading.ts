import { useSyncExternalStore } from 'react';

const SHOW_DELAY_MS = 250;
const WRAPPED_FETCH_FLAG = '__afGlobalNetworkLoadingWrapped';
const EXCLUDED_API_PREFIXES = [
  '/api/notifications',
  '/api/attendance/status',
  '/api/health',
];

type LoadingListener = () => void;

let activeCount = 0;
let isLoading = false;
let delayTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<LoadingListener>();

function emitChange(): void {
  listeners.forEach((listener) => {
    listener();
  });
}

function setLoadingState(next: boolean): void {
  if (isLoading === next) return;
  isLoading = next;
  emitChange();
}

function beginTrackedRequest(): void {
  activeCount += 1;
  if (activeCount === 1 && !isLoading && delayTimer === null) {
    delayTimer = setTimeout(() => {
      delayTimer = null;
      if (activeCount > 0) {
        setLoadingState(true);
      }
    }, SHOW_DELAY_MS);
  }
}

function endTrackedRequest(): void {
  activeCount = Math.max(0, activeCount - 1);
  if (activeCount === 0) {
    if (delayTimer !== null) {
      clearTimeout(delayTimer);
      delayTimer = null;
    }
    setLoadingState(false);
  }
}

function extractRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (typeof URL !== 'undefined' && input instanceof URL) return input.toString();
  if (typeof Request !== 'undefined' && input instanceof Request) return input.url;
  return String(input ?? '');
}

function headersContainSilentFlag(headers?: HeadersInit): boolean {
  if (!headers) return false;
  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    const val = headers.get('x-silent-loader');
    return val !== null && val !== 'false' && val !== '0';
  }
  if (Array.isArray(headers)) {
    return headers.some(
      ([key, value]) =>
        key.toLowerCase() === 'x-silent-loader' &&
        value !== undefined &&
        value !== 'false' &&
        value !== '0'
    );
  }
  if (typeof headers === 'object') {
    return Object.entries(headers).some(
      ([key, value]) =>
        key.toLowerCase() === 'x-silent-loader' &&
        value !== undefined &&
        value !== 'false' &&
        value !== '0'
    );
  }
  return false;
}

function shouldTrackRequest(input: RequestInfo | URL, init?: RequestInit): boolean {
  if (headersContainSilentFlag(init?.headers)) {
    return false;
  }
  if (typeof Request !== 'undefined' && input instanceof Request && headersContainSilentFlag(input.headers)) {
    return false;
  }

  const rawUrl = extractRequestUrl(input);
  let pathname = rawUrl;
  try {
    const base = typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost';
    pathname = new URL(rawUrl, base).pathname;
  } catch {
    pathname = rawUrl.split('?')[0] ?? rawUrl;
  }

  if (!pathname.startsWith('/api/')) {
    return false;
  }

  return !EXCLUDED_API_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

/**
 * Idempotently wraps `window.fetch` to track in-flight `/api/` requests
 * (excluding silent/polling endpoints and `x-silent-loader` requests).
 */
export function initGlobalNetworkLoading(): void {
  if (typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return;
  }

  const currentFetch = window.fetch as typeof window.fetch & {
    [WRAPPED_FETCH_FLAG]?: boolean;
  };
  if (currentFetch[WRAPPED_FETCH_FLAG]) {
    return;
  }

  const originalFetch = currentFetch.bind(window);

  const wrappedFetch: typeof window.fetch & { [WRAPPED_FETCH_FLAG]?: boolean } = (
    input: RequestInfo | URL,
    init?: RequestInit
  ): Promise<Response> => {
    if (!shouldTrackRequest(input, init)) {
      return originalFetch(input, init);
    }

    beginTrackedRequest();
    try {
      const responsePromise = originalFetch(input, init);
      return responsePromise.then(
        (response) => {
          endTrackedRequest();
          return response;
        },
        (error) => {
          endTrackedRequest();
          throw error;
        }
      );
    } catch (error) {
      endTrackedRequest();
      throw error;
    }
  };

  wrappedFetch[WRAPPED_FETCH_FLAG] = true;
  window.fetch = wrappedFetch;
}

export function subscribeGlobalNetworkLoading(listener: LoadingListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getGlobalNetworkLoading(): boolean {
  return isLoading;
}

export function useGlobalNetworkLoading(): boolean {
  return useSyncExternalStore(
    subscribeGlobalNetworkLoading,
    getGlobalNetworkLoading,
    () => false
  );
}
