import { prisma } from '../../lib/prisma';
import { toIstDateString } from './holiday.service';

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
  const match = HHMM_REGEX.exec((hhmm || '').trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function formatMinutesToHHMM(totalMinutes: number): string {
  const clamped = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatTime12h(hhmm: string): string {
  const mins = parseTimeToMinutes(hhmm);
  if (mins === null) return hhmm;
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

export function buildSlotLabel(startTime: string, endTime: string): string {
  return `${startTime} - ${endTime}`;
}

function isSlotSubmitted(slot: WorkUpdateSlot, submittedNormalized: Set<string>): boolean {
  if (submittedNormalized.has(slot.label.trim().toLowerCase())) return true;
  const legacyLabel = `${formatTime12h(slot.startTime)} - ${formatTime12h(slot.endTime)}`.toLowerCase();
  if (submittedNormalized.has(legacyLabel)) return true;
  const canonical24h = `${slot.startTime} - ${slot.endTime}`.toLowerCase();
  return submittedNormalized.has(canonical24h);
}

export function getIstMinutesOfDay(date: Date = new Date()): number {
  // IST is UTC+5:30 (330 minutes)
  const istMs = date.getTime() + 330 * 60 * 1000;
  const ist = new Date(istMs);
  return ist.getUTCHours() * 60 + ist.getUTCMinutes();
}

export function normalizeWorkUpdateSlots(raw: unknown): WorkUpdateSlot[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_WORK_UPDATE_SLOTS.map((s) => ({ ...s }));
  }

  // Upgrade legacy default ['12:00', '17:30'] to the new 3-slot studio schedule
  if (
    raw.every((item) => typeof item === 'string') &&
    raw.length === 2 &&
    raw[0] === '12:00' &&
    raw[1] === '17:30'
  ) {
    return DEFAULT_WORK_UPDATE_SLOTS.map((s) => ({ ...s }));
  }

  const normalized: WorkUpdateSlot[] = [];
  raw.forEach((item, idx) => {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (!trimmed) return;
      const timeMatch = /(\d{1,2}:\d{2})/.exec(trimmed);
      const hhmm = timeMatch ? timeMatch[1].padStart(5, '0') : '12:00';
      normalized.push({
        id: `slot-${idx + 1}`,
        label: trimmed,
        startTime: hhmm,
        endTime: hhmm,
      });
      return;
    }

    if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      const startTime = typeof obj.startTime === 'string' ? obj.startTime.trim() : '';
      const endTime = typeof obj.endTime === 'string' ? obj.endTime.trim() : '';
      if (!HHMM_REGEX.test(startTime) || !HHMM_REGEX.test(endTime)) return;
      const customLabel = typeof obj.label === 'string' ? obj.label.trim() : '';
      const label =
        customLabel && !LEGACY_12H_LABEL_REGEX.test(customLabel)
          ? customLabel
          : buildSlotLabel(startTime, endTime);
      const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `slot-${idx + 1}`;
      normalized.push({ id, label, startTime, endTime });
    }
  });

  return normalized.length > 0 ? normalized : DEFAULT_WORK_UPDATE_SLOTS.map((s) => ({ ...s }));
}

export function validateWorkUpdateSlotsInput(
  raw: unknown
): { valid: true; slots: WorkUpdateSlot[] } | { valid: false; error: string } {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { valid: false, error: 'At least 1 daily work update slot is required.' };
  }
  if (raw.length > 10) {
    return { valid: false, error: 'Maximum 10 daily work update slots are allowed.' };
  }

  const seenLabels = new Set<string>();
  const seenRanges = new Set<string>();
  const validated: WorkUpdateSlot[] = [];

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') {
      return { valid: false, error: `Slot #${i + 1} must be a valid object with startTime and endTime.` };
    }
    const obj = item as Record<string, unknown>;
    const startTime = typeof obj.startTime === 'string' ? obj.startTime.trim() : '';
    const endTime = typeof obj.endTime === 'string' ? obj.endTime.trim() : '';

    const startMins = parseTimeToMinutes(startTime);
    const endMins = parseTimeToMinutes(endTime);
    if (startMins === null || endMins === null) {
      return { valid: false, error: `Slot #${i + 1} requires valid 24h HH:mm start and end times.` };
    }
    if (startMins >= endMins) {
      return { valid: false, error: `Slot #${i + 1} end time must be after start time.` };
    }

    const customLabel = typeof obj.label === 'string' ? obj.label.trim() : '';
    const label = customLabel || buildSlotLabel(startTime, endTime);
    const labelKey = label.toLowerCase();
    const rangeKey = `${startTime}-${endTime}`;

    if (seenLabels.has(labelKey)) {
      return { valid: false, error: `Duplicate slot label "${label}" is not allowed.` };
    }
    if (seenRanges.has(rangeKey)) {
      return { valid: false, error: `Duplicate slot time range ${startTime}–${endTime} is not allowed.` };
    }

    seenLabels.add(labelKey);
    seenRanges.add(rangeKey);
    const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `slot-${i + 1}`;
    validated.push({ id, label, startTime, endTime });
  }

  return { valid: true, slots: validated };
}

export interface SlotReminderWindow {
  offsetMinutes: 30 | 10;
  triggerMinutes: number;
  triggerTime: string;
}

export function getSlotReminderWindows(slot: WorkUpdateSlot): SlotReminderWindow[] {
  const endMins = parseTimeToMinutes(slot.endTime);
  if (endMins === null) return [];
  const windows: SlotReminderWindow[] = [];
  for (const offset of [30, 10] as const) {
    const triggerMinutes = endMins - offset;
    if (triggerMinutes >= 0) {
      windows.push({
        offsetMinutes: offset,
        triggerMinutes,
        triggerTime: formatMinutesToHHMM(triggerMinutes),
      });
    }
  }
  return windows;
}

export function getPendingSlotLabels(
  configuredSlots: WorkUpdateSlot[],
  submittedSlots: string[]
): string[] {
  const submittedNormalized = new Set(submittedSlots.map((s) => s.trim().toLowerCase()));
  return configuredSlots
    .filter((s) => !isSlotSubmitted(s, submittedNormalized))
    .map((s) => s.label);
}

export interface SessionSlotBreakdownItem {
  slot: WorkUpdateSlot;
  status: 'SUBMITTED' | 'PENDING' | 'NOT_APPLICABLE';
  reason?: string;
}

export function getSessionSlotBreakdown(
  configuredSlots: WorkUpdateSlot[],
  params: {
    clockInAt: Date;
    referenceTime?: Date;
    submittedSlots: string[];
    forClockOut?: boolean;
  }
): {
  pendingSlots: string[];
  notApplicableSlots: Array<{ label: string; reason: string }>;
  breakdown: SessionSlotBreakdownItem[];
} {
  const refTime = params.referenceTime ?? new Date();
  const clockInYmd = toIstDateString(params.clockInAt);
  const refYmd = toIstDateString(refTime);

  const clockInMins = getIstMinutesOfDay(params.clockInAt);
  // If referenceTime is on a later IST day (e.g. forgotten clock-out), treat clockIn day as ended (1440)
  const refMins = refYmd > clockInYmd ? 1440 : getIstMinutesOfDay(refTime);

  const submittedNormalized = new Set(
    params.submittedSlots.map((s) => s.trim().toLowerCase())
  );

  const pendingSlots: string[] = [];
  const notApplicableSlots: Array<{ label: string; reason: string }> = [];
  const breakdown: SessionSlotBreakdownItem[] = [];

  for (const slot of configuredSlots) {
    if (isSlotSubmitted(slot, submittedNormalized)) {
      breakdown.push({ slot, status: 'SUBMITTED' });
      continue;
    }

    const startMins = parseTimeToMinutes(slot.startTime) ?? 0;
    const endMins = parseTimeToMinutes(slot.endTime) ?? 1440;

    if (clockInMins >= endMins) {
      const reason = 'Not Applicable (Clocked in after slot ended)';
      notApplicableSlots.push({ label: slot.label, reason });
      breakdown.push({ slot, status: 'NOT_APPLICABLE', reason });
      continue;
    }

    if (params.forClockOut && refMins < startMins) {
      const reason = 'Not Applicable (Clocked out before slot started)';
      notApplicableSlots.push({ label: slot.label, reason });
      breakdown.push({ slot, status: 'NOT_APPLICABLE', reason });
      continue;
    }

    pendingSlots.push(slot.label);
    breakdown.push({ slot, status: 'PENDING' });
  }

  return { pendingSlots, notApplicableSlots, breakdown };
}

export async function getConfiguredWorkSlots(): Promise<WorkUpdateSlot[]> {
  const setting = await prisma.studioSetting.findUnique({
    where: { id: 'singleton' },
    select: { fixedUpdateSlots: true },
  });
  return normalizeWorkUpdateSlots(setting?.fixedUpdateSlots);
}
