import { describe, expect, it } from 'vitest';
import {
  addDaysYmd,
  formatDateDDMMYYYY,
  formatDateTimeDDMMYYYY,
  formatDateTimeWithSecondsDDMMYYYY,
  formatTimeHHMM,
  formatTimeHHMMSS,
  getTodayIstYmd,
  toIstYmd,
} from './dateFormat';
import {
  DEFAULT_WORK_UPDATE_SLOTS,
  buildSlotLabel,
  getSlotReminderSummary,
  normalizeWorkUpdateSlots,
  validateWorkUpdateSlots,
} from './workSlots';

describe('dateFormat utility (DD-MM-YYYY & 24h HH:MM IST)', () => {
  it('formats pure YYYY-MM-DD strings as DD-MM-YYYY without TZ drift', () => {
    expect(formatDateDDMMYYYY('2026-12-14')).toBe('14-12-2026');
    expect(formatDateDDMMYYYY('2024-02-29')).toBe('29-02-2024');
  });

  it('formats UTC ISO timestamps in IST (Asia/Kolkata) including midnight rollover', () => {
    // 2026-12-14T18:30:00.000Z === 2026-12-15 00:00 IST
    expect(formatDateDDMMYYYY('2026-12-14T18:30:00.000Z')).toBe('15-12-2026');
    expect(formatDateTimeDDMMYYYY('2026-12-14T18:30:00.000Z')).toBe('15-12-2026 00:00');
    expect(formatTimeHHMM('2026-12-14T18:30:00.000Z')).toBe('00:00');
    expect(formatTimeHHMMSS('2026-12-14T18:30:05.000Z')).toBe('00:00:05');

    // 2026-12-14T18:29:59.000Z === 2026-12-14 23:59:59 IST
    expect(formatDateDDMMYYYY('2026-12-14T18:29:59.000Z')).toBe('14-12-2026');
    expect(formatDateTimeDDMMYYYY('2026-12-14T18:29:59.000Z')).toBe('14-12-2026 23:59');
    expect(formatDateTimeWithSecondsDDMMYYYY('2026-12-14T18:29:59.000Z')).toBe('14-12-2026 23:59:59');
  });

  it('formats 24-hour times cleanly without AM/PM', () => {
    expect(formatTimeHHMM('2026-12-14T09:00:00.000Z')).toBe('14:30');
    expect(formatTimeHHMM('9:05')).toBe('09:05');
    expect(formatTimeHHMM('00:00')).toBe('00:00');
    expect(formatTimeHHMM('23:59:45')).toBe('23:59');
  });

  it('handles null, undefined, empty, and invalid dates safely', () => {
    expect(formatDateDDMMYYYY(null)).toBe('—');
    expect(formatDateDDMMYYYY(undefined)).toBe('—');
    expect(formatDateDDMMYYYY('')).toBe('—');
    expect(formatDateDDMMYYYY('not-a-date')).toBe('—');
    expect(formatDateTimeDDMMYYYY('not-a-date', 'N/A')).toBe('N/A');
    expect(formatTimeHHMM('invalid')).toBe('—');
    expect(toIstYmd('invalid')).toBe('');
  });

  it('computes IST YMD and calendar day shifts accurately', () => {
    // 2026-12-14T20:00:00Z is already 2026-12-15 01:30 IST
    const istDate = new Date('2026-12-14T20:00:00.000Z');
    expect(getTodayIstYmd(istDate)).toBe('2026-12-15');
    expect(toIstYmd('2026-12-14T20:00:00.000Z')).toBe('2026-12-15');
    expect(addDaysYmd('2026-12-14', 7)).toBe('2026-12-21');
    expect(addDaysYmd('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDaysYmd('2024-03-01', -1)).toBe('2024-02-29');
  });
});

describe('workSlots 24-hour formatting & normalization', () => {
  it('uses 24-hour HH:MM labels for all 3 default work slots', () => {
    expect(DEFAULT_WORK_UPDATE_SLOTS.map((s) => s.label)).toEqual([
      '10:30 - 13:30',
      '14:30 - 17:00',
      '17:00 - 19:30',
    ]);
    expect(buildSlotLabel('14:30', '17:00')).toBe('14:30 - 17:00');
    expect(getSlotReminderSummary('13:30')).toBe('13:00 & 13:20');
    expect(getSlotReminderSummary('17:00')).toBe('16:30 & 16:50');
    expect(getSlotReminderSummary('19:30')).toBe('19:00 & 19:20');
  });

  it('migrates legacy 12h slot labels from DB into 24-hour HH:MM labels', () => {
    const normalized = normalizeWorkUpdateSlots([
      { id: 'slot-1', label: '10:30 AM - 1:30 PM', startTime: '10:30', endTime: '13:30' },
      { id: 'slot-2', label: '2:30 PM - 5:00 PM', startTime: '14:30', endTime: '17:00' },
    ]);
    expect(normalized.map((s) => s.label)).toEqual(['10:30 - 13:30', '14:30 - 17:00']);
  });

  it('rejects invalid or inverted work slot ranges', () => {
    expect(
      validateWorkUpdateSlots([{ id: 's1', label: '14:30 - 14:30', startTime: '14:30', endTime: '14:30' }])
    ).toBeTruthy();
    expect(
      validateWorkUpdateSlots([{ id: 's1', label: '17:00 - 13:30', startTime: '17:00', endTime: '13:30' }])
    ).toBeTruthy();
  });
});
