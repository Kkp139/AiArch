export interface WorkUpdateSlot {
  id: string;
  label: string;
  startTime: string; // 24h "HH:mm"
  endTime: string; // 24h "HH:mm"
}

export const DEFAULT_WORK_UPDATE_SLOTS: WorkUpdateSlot[] = [
  { id: 'slot-1', label: '10:30 - 13:30', startTime: '10:30', endTime: '13:30' },
  { id: 'slot-2', label: '14:30 - 17:00', startTime: '14:30', endTime: '17:00' },
  { id: 'slot-3', label: '17:00 - 19:30', startTime: '17:00', endTime: '19:30' },
];

const HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;
const LEGACY_12H_LABEL_REGEX = /^\d{1,2}:\d{2}\s*(AM|PM)\s*-\s*\d{1,2}:\d{2}\s*(AM|PM)$/i;

export function parseTimeToMinutes(hhmm: string): number | null {
  const m = HHMM_REGEX.exec((hhmm || '').trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function formatMinutesTo24h(totalMins: number): string {
  const clamped = ((totalMins % 1440) + 1440) % 1440;
  const h24 = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h24).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatTime24h(hhmm: string): string {
  const mins = parseTimeToMinutes(hhmm);
  return mins === null ? hhmm : formatMinutesTo24h(mins);
}

export function buildSlotLabel(startTime: string, endTime: string): string {
  return `${formatTime24h(startTime)} - ${formatTime24h(endTime)}`;
}

export function getSlotReminderSummary(endTime: string): string {
  const endMins = parseTimeToMinutes(endTime);
  if (endMins === null) return '';
  const r1 = endMins >= 30 ? formatMinutesTo24h(endMins - 30) : null;
  const r2 = endMins >= 10 ? formatMinutesTo24h(endMins - 10) : null;
  return [r1, r2].filter(Boolean).join(' & ');
}

export function normalizeWorkUpdateSlots(raw: unknown): WorkUpdateSlot[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_WORK_UPDATE_SLOTS.map((s) => ({ ...s }));
  }

  if (
    raw.every((item) => typeof item === 'string') &&
    raw.length === 2 &&
    raw[0] === '12:00' &&
    raw[1] === '17:30'
  ) {
    return DEFAULT_WORK_UPDATE_SLOTS.map((s) => ({ ...s }));
  }

  const out: WorkUpdateSlot[] = [];
  raw.forEach((item, idx) => {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (!trimmed) return;
      out.push({ id: `slot-${idx + 1}`, label: trimmed, startTime: '10:30', endTime: '13:30' });
      return;
    }
    if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      const startTime = typeof obj.startTime === 'string' ? obj.startTime.trim() : '';
      const endTime = typeof obj.endTime === 'string' ? obj.endTime.trim() : '';
      if (!HHMM_REGEX.test(startTime) || !HHMM_REGEX.test(endTime)) return;
      const customLabel = typeof obj.label === 'string' ? obj.label.trim() : '';
      const resolvedLabel =
        customLabel && !LEGACY_12H_LABEL_REGEX.test(customLabel)
          ? customLabel
          : buildSlotLabel(startTime, endTime);
      out.push({
        id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `slot-${idx + 1}`,
        label: resolvedLabel,
        startTime,
        endTime,
      });
    }
  });

  return out.length > 0 ? out : DEFAULT_WORK_UPDATE_SLOTS.map((s) => ({ ...s }));
}

export function validateWorkUpdateSlots(slots: WorkUpdateSlot[]): string | null {
  if (!Array.isArray(slots) || slots.length === 0) {
    return 'At least 1 daily work update slot is required.';
  }
  const seenRanges = new Set<string>();
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    const startMins = parseTimeToMinutes(s.startTime);
    const endMins = parseTimeToMinutes(s.endTime);
    if (startMins === null || endMins === null) {
      return `Slot #${i + 1}: Please select valid start and end times.`;
    }
    if (startMins >= endMins) {
      return `Slot #${i + 1}: End time must be after start time.`;
    }
    const key = `${s.startTime}-${s.endTime}`;
    if (seenRanges.has(key)) {
      return `Slot #${i + 1}: Duplicate time range is not allowed.`;
    }
    seenRanges.add(key);
  }
  return null;
}
