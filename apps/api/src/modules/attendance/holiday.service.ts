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
 * Checks whether the given date (YYYY-MM-DD or Date) falls within any active Holiday range.
 */
export async function findHolidayForDate(dateOrYmd: Date | string = new Date()) {
  const ymd = typeof dateOrYmd === 'string' ? dateOrYmd.slice(0, 10) : toIstDateString(dateOrYmd);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;

  const { start, end } = toUtcDayBounds(ymd);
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
