import { formatDateDDMMYYYY, formatDateTimeDDMMYYYY } from '../../utils/dateFormat';
import { isClientViewerLikeRole } from '../../utils/roleLabels';

export type AuthHeadersInput = Record<string, string> | (() => Record<string, string>);

/**
 * Resolves Authorization headers from an explicit headers object, getter callback,
 * or persisted session token in localStorage.
 */
export function resolveAuthHeaders(
  headersOrGetter?: AuthHeadersInput,
  includeJsonContentType = false
): Record<string, string> {
  const base: Record<string, string> = {};

  if (typeof headersOrGetter === 'function') {
    Object.assign(base, headersOrGetter());
  } else if (headersOrGetter) {
    Object.assign(base, headersOrGetter);
  }

  if (!base.Authorization && !base.authorization && typeof window !== 'undefined') {
    const token = window.localStorage.getItem('pronex_auth_token');
    if (token) {
      base.Authorization = `Bearer ${token}`;
    }
  }

  if (includeJsonContentType && !base['Content-Type']) {
    base['Content-Type'] = 'application/json';
  }

  return base;
}

/**
 * Formats an integer/number INR amount cleanly using Indian numbering system.
 */
export function formatInrAmount(amount?: number | null): string {
  const safe = Number(amount ?? 0);
  if (!Number.isFinite(safe)) return '₹ 0';
  return `₹ ${safe.toLocaleString('en-IN')}`;
}

/**
 * Formats an INR amount concisely (Cr / L / full) for dashboard summary cards.
 */
export function formatInrCompact(amount?: number | null): string {
  const safe = Number(amount ?? 0);
  if (!Number.isFinite(safe) || safe === 0) return '₹ 0';
  if (Math.abs(safe) >= 10000000) {
    return `₹ ${(safe / 10000000).toFixed(2)} Cr`;
  }
  if (Math.abs(safe) >= 100000) {
    return `₹ ${(safe / 100000).toFixed(2)} L`;
  }
  return `₹ ${safe.toLocaleString('en-IN')}`;
}

/**
 * Normalizes backend date strings safely for display (DD-MM-YYYY).
 */
export function formatShortDate(value?: string | Date | null): string {
  return formatDateDDMMYYYY(value);
}

/**
 * Formats backend timestamp safely as DD-MM-YYYY HH:MM (24-hour IST).
 */
export function formatShortDateTime(value?: string | Date | null): string {
  return formatDateTimeDDMMYYYY(value);
}

export function isMobileClientRole(role?: string): boolean {
  return role === 'CLIENT_LEADER' || isClientViewerLikeRole(role);
}
