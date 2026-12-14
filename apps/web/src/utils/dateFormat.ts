export const APP_TIME_ZONE = 'Asia/Kolkata';

const ISO_DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_ONLY_REGEX = /^([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;

function toValidDate(value?: string | Date | null): Date | null {
  if (!value) return null;
  const date = typeof value === 'string' ? new Date(value) : value;
  return Number.isNaN(date.getTime()) ? null : date;
}

function getIstParts(date: Date): Record<string, string> {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts: Record<string, string> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') {
      parts[part.type] = part.value;
    }
  }
  if (parts.hour === '24') parts.hour = '00';
  return parts;
}

/**
 * Formats a date or ISO timestamp as DD-MM-YYYY (e.g. "14-12-2026") in IST.
 * Pure "YYYY-MM-DD" strings are formatted without timezone shifting.
 */
export function formatDateDDMMYYYY(value?: string | Date | null, fallback = '—'): string {
  if (!value) return fallback;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const match = ISO_DATE_ONLY_REGEX.exec(trimmed);
    if (match) {
      return `${match[3]}-${match[2]}-${match[1]}`;
    }
  }
  const date = toValidDate(value);
  if (!date) return fallback;
  const p = getIstParts(date);
  return `${p.day}-${p.month}-${p.year}`;
}

/**
 * Formats a timestamp or Date as DD-MM-YYYY HH:MM (24-hour, e.g. "14-12-2026 14:30") in IST.
 */
export function formatDateTimeDDMMYYYY(value?: string | Date | null, fallback = '—'): string {
  if (!value) return fallback;
  if (typeof value === 'string' && ISO_DATE_ONLY_REGEX.test(value.trim())) {
    return formatDateDDMMYYYY(value, fallback);
  }
  const date = toValidDate(value);
  if (!date) return fallback;
  const p = getIstParts(date);
  return `${p.day}-${p.month}-${p.year} ${p.hour}:${p.minute}`;
}

/**
 * Formats a timestamp, Date, or "HH:MM[:SS]" string as 24-hour HH:MM (e.g. "14:30") in IST.
 */
export function formatTimeHHMM(value?: string | Date | null, fallback = '—'): string {
  if (!value) return fallback;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const timeMatch = TIME_ONLY_REGEX.exec(trimmed);
    if (timeMatch) {
      return `${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}`;
    }
  }
  const date = toValidDate(value);
  if (!date) return fallback;
  const p = getIstParts(date);
  return `${p.hour}:${p.minute}`;
}

/**
 * Formats a timestamp or Date as 24-hour HH:MM:SS (e.g. "14:30:05") in IST.
 */
export function formatTimeHHMMSS(value?: string | Date | null, fallback = '—'): string {
  if (!value) return fallback;
  const date = toValidDate(value);
  if (!date) return fallback;
  const p = getIstParts(date);
  return `${p.hour}:${p.minute}:${p.second}`;
}

/**
 * Formats a timestamp or Date as DD-MM-YYYY HH:MM:SS (24-hour) in IST.
 */
export function formatDateTimeWithSecondsDDMMYYYY(value?: string | Date | null, fallback = '—'): string {
  if (!value) return fallback;
  const date = toValidDate(value);
  if (!date) return fallback;
  const p = getIstParts(date);
  return `${p.day}-${p.month}-${p.year} ${p.hour}:${p.minute}:${p.second}`;
}

/**
 * Returns today's date in IST as "YYYY-MM-DD" (safe for API params & CalendarDatePicker).
 */
export function getTodayIstYmd(now: Date = new Date()): string {
  const p = getIstParts(now);
  return `${p.year}-${p.month}-${p.day}`;
}

/**
 * Adds/subtracts calendar days to a "YYYY-MM-DD" string without local-TZ drift.
 */
export function addDaysYmd(ymd: string, deltaDays: number): string {
  const m = ISO_DATE_ONLY_REGEX.exec((ymd || '').trim());
  if (!m) return ymd;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays));
  const y = dt.getUTCFullYear();
  const mo = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${d}`;
}

/**
 * Converts a timestamp/Date to IST "YYYY-MM-DD" for accurate date-range filtering.
 */
export function toIstYmd(value?: string | Date | null): string {
  if (!value) return '';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (ISO_DATE_ONLY_REGEX.test(trimmed)) return trimmed;
  }
  const date = toValidDate(value);
  if (!date) return '';
  const p = getIstParts(date);
  return `${p.year}-${p.month}-${p.day}`;
}
