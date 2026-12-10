import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockPrisma = vi.hoisted(() => ({
  holiday: { findFirst: vi.fn() },
  studioSetting: { findUnique: vi.fn() },
  attendance: { findMany: vi.fn() },
  notification: { findFirst: vi.fn(), create: vi.fn() },
}));

const mockEnqueuePush = vi.hoisted(() => vi.fn().mockResolvedValue({ success: true }));
const mockEmitNotif = vi.hoisted(() => vi.fn());

vi.mock('../src/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('../src/lib/queue.service', () => ({
  notificationQueueService: { enqueuePushNotification: mockEnqueuePush },
}));
vi.mock('../src/gateway/socket.gateway', () => ({
  emitNotificationToUser: mockEmitNotif,
}));

import {
  processWorkSlotReminders,
  clearSentReminderCacheForTest,
} from '../src/modules/attendance/slot-reminder.scheduler';
import { DEFAULT_WORK_UPDATE_SLOTS } from '../src/modules/attendance/work-slots.service';

describe('Slot Reminder Scheduler (Unit, Smoke & Edge Cases)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearSentReminderCacheForTest();
    mockPrisma.holiday.findFirst.mockResolvedValue(null);
    mockPrisma.studioSetting.findUnique.mockResolvedValue({
      fixedUpdateSlots: DEFAULT_WORK_UPDATE_SLOTS,
    });
    mockPrisma.notification.findFirst.mockResolvedValue(null);
    mockPrisma.notification.create.mockImplementation(async ({ data }: any) => ({
      id: `notif-${Math.random()}`,
      ...data,
      createdAt: new Date(),
    }));
  });

  it('Positive: sends 30m and 10m IST reminders for pending slot and deduplicates repeat ticks', async () => {
    mockPrisma.attendance.findMany.mockResolvedValue([
      {
        id: 'att-1',
        userId: 'staff-1',
        clockInAt: new Date('2026-12-10T05:00:00.000Z'), // 10:30 IST
        user: { id: 'staff-1', fullName: 'Staff A' },
        dailyUpdates: [],
      },
    ]);

    // 13:05 IST = 07:35 UTC -> inside 30m window (13:00..13:30) for Slot 1 (ends 13:30)
    const at1305Ist = new Date('2026-12-10T07:35:00.000Z');
    const first = await processWorkSlotReminders(at1305Ist);
    expect(first).toBe(1);
    expect(mockPrisma.notification.create).toHaveBeenCalledTimes(1);
    expect(mockEmitNotif).toHaveBeenCalledTimes(1);
    expect(mockEnqueuePush).toHaveBeenCalledTimes(1);

    // Repeat tick at 13:06 IST -> deduplicated (0 new)
    const repeat = await processWorkSlotReminders(new Date('2026-12-10T07:36:00.000Z'));
    expect(repeat).toBe(0);

    // 13:22 IST = 07:52 UTC -> inside 10m window (13:20..13:30) -> sends 2nd reminder
    const at1322Ist = new Date('2026-12-10T07:52:00.000Z');
    const second = await processWorkSlotReminders(at1322Ist);
    expect(second).toBe(1);
  });

  it('Negative: suppresses reminders on Studio Holidays and for already-submitted slots', async () => {
    mockPrisma.holiday.findFirst.mockResolvedValue({ id: 'h1', title: 'Diwali' });
    const onHoliday = await processWorkSlotReminders(new Date('2026-12-10T07:35:00.000Z'));
    expect(onHoliday).toBe(0);

    mockPrisma.holiday.findFirst.mockResolvedValue(null);
    mockPrisma.attendance.findMany.mockResolvedValue([
      {
        id: 'att-2',
        userId: 'staff-2',
        clockInAt: new Date('2026-12-10T05:00:00.000Z'),
        user: { id: 'staff-2', fullName: 'Staff B' },
        dailyUpdates: [{ scheduledSlot: '10:30 AM - 1:30 PM' }],
      },
    ]);
    const alreadySubmitted = await processWorkSlotReminders(new Date('2026-12-10T07:35:00.000Z'));
    expect(alreadySubmitted).toBe(0);
  });

  it('Edge: skips Slot 1 reminder if Staff clocked in AFTER Slot 1 ended (Not Applicable)', async () => {
    mockPrisma.attendance.findMany.mockResolvedValue([
      {
        id: 'att-3',
        userId: 'staff-3',
        clockInAt: new Date('2026-12-10T08:30:00.000Z'), // 14:00 IST (after 13:30)
        user: { id: 'staff-3', fullName: 'Staff C' },
        dailyUpdates: [],
      },
    ]);
    // Even if somehow checked at 13:25, Slot 1 is Not Applicable for a 14:00 clock-in
    const count = await processWorkSlotReminders(new Date('2026-12-10T07:55:00.000Z'));
    expect(count).toBe(0);
  });
});
