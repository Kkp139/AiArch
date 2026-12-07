import { prisma } from '../../lib/prisma';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * Returns YYYY-MM-DD string in IST (Asia/Kolkata) for a given Date.
 */
export function toIstDateString(date: Date = new Date()): string {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  return ist.toISOString().slice(0, 10);
}

/**
 * Converts a YYYY-MM-DD string to UTC day bounds for consistent date-only comparisons.
 */
export function toUtcDayBounds(ymd: string): { start: Date; end: Date } {
  return {
    start: new Date(`${ymd}T00:00:00.000Z`),
    end: new Date(`${ymd}T23:59:59.999Z`),
  };
}

/**
 * Converts a YYYY-MM-DD string to IST (Asia/Kolkata, +05:30) day bounds.
 */
export function toIstDayBounds(ymd: string): { start: Date; end: Date } {
  return {
    start: new Date(`${ymd}T00:00:00.000+05:30`),
    end: new Date(`${ymd}T23:59:59.999+05:30`),
  };
}

/**
 * Validates that a YYYY-MM-DD string is a real calendar date (rejects e.g. 2026-02-30).
 */
export function isValidCalendarYmd(ymd: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
  const d = new Date(`${ymd}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === ymd;
}

/**
 * Checks whether the given date (YYYY-MM-DD or Date) falls within any active Holiday range.
 */
export async function findHolidayForDate(dateOrYmd: Date | string = new Date()) {
  const ymd = typeof dateOrYmd === 'string' ? dateOrYmd.slice(0, 10) : toIstDateString(dateOrYmd);
  if (!isValidCalendarYmd(ymd)) return null;

  const { start, end } = toUtcDayBounds(ymd);
  return prisma.holiday.findFirst({
    where: {
      startDate: { lte: end },
      endDate: { gte: start },
    },
    orderBy: { startDate: 'asc' },
  });
}

/**
 * Checks if any existing Holiday overlaps with [startYmd, endYmd].
 */
export async function findOverlappingHoliday(startYmd: string, endYmd: string) {
  const { start } = toUtcDayBounds(startYmd);
  const { end } = toUtcDayBounds(endYmd);
  return prisma.holiday.findFirst({
    where: {
      startDate: { lte: end },
      endDate: { gte: start },
    },
    orderBy: { startDate: 'asc' },
  });
}

export function formatHolidayRangeLabel(startDate: Date, endDate: Date): string {
  const s = startDate.toISOString().slice(0, 10);
  const e = endDate.toISOString().slice(0, 10);
  return s === e ? s : `${s} to ${e}`;
}
