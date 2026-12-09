import { prisma } from '../../lib/prisma';
import { emitNotificationToUser } from '../../gateway/socket.gateway';
import { notificationQueueService } from '../../lib/queue.service';
import { findHolidayForDate, toIstDateString, toIstDayBounds } from './holiday.service';
import {
  formatTime12h,
  getConfiguredWorkSlots,
  getIstMinutesOfDay,
  getSessionSlotBreakdown,
  getSlotReminderWindows,
  parseTimeToMinutes,
} from './work-slots.service';

const sentReminderKeys = new Set<string>();
let reminderTickInFlight = false;

export function clearSentReminderCacheForTest(): void {
  sentReminderKeys.clear();
}

export async function processWorkSlotReminders(now: Date = new Date()): Promise<number> {
  if (reminderTickInFlight) return 0;
  reminderTickInFlight = true;
  try {
  const holiday = await findHolidayForDate(now);
  if (holiday) return 0;

  const configuredSlots = await getConfiguredWorkSlots();
  if (configuredSlots.length === 0) return 0;

  const nowIstMins = getIstMinutesOfDay(now);
  const todayIstYmd = toIstDateString(now);
  const { start: startOfTodayIst, end: endOfTodayIst } = toIstDayBounds(todayIstYmd);

  const activeSessions = await prisma.attendance.findMany({
    where: {
      clockOutAt: null,
      clockInAt: { gte: startOfTodayIst, lte: endOfTodayIst },
      user: { role: 'STAFF', status: 'ACTIVE' },
    },
    include: {
      user: { select: { id: true, fullName: true } },
      dailyUpdates: { select: { scheduledSlot: true } },
    },
  });

  if (activeSessions.length === 0) return 0;

  let sentCount = 0;

  for (const session of activeSessions) {
    const submitted = session.dailyUpdates.map((u) => u.scheduledSlot);
    const { pendingSlots } = getSessionSlotBreakdown(configuredSlots, {
      clockInAt: session.clockInAt,
      referenceTime: now,
      submittedSlots: submitted,
      forClockOut: false,
    });
    const pendingLabels = new Set(pendingSlots.map((l) => l.toLowerCase()));

    for (const slot of configuredSlots) {
      if (!pendingLabels.has(slot.label.toLowerCase())) continue;

      const endMins = parseTimeToMinutes(slot.endTime);
      if (endMins === null) continue;

      const windows = getSlotReminderWindows(slot);
      for (const win of windows) {
        if (nowIstMins < win.triggerMinutes || nowIstMins >= endMins) continue;

        const dedupeKey = `${todayIstYmd}:${session.id}:${slot.id}:${win.offsetMinutes}`;
        if (sentReminderKeys.has(dedupeKey)) continue;

        const title = `Work Update Due (${slot.label}) — ${win.offsetMinutes} min left`;
        const alreadySentInDb = await prisma.notification.findFirst({
          where: {
            recipientId: session.userId,
            category: 'WORK_UPDATE_REMINDER',
            title,
            createdAt: { gte: startOfTodayIst, lte: endOfTodayIst },
          },
          select: { id: true },
        });

        if (alreadySentInDb) {
          sentReminderKeys.add(dedupeKey);
          continue;
        }

        const endLabel = formatTime12h(slot.endTime);
        const message = `Reminder ${win.offsetMinutes === 30 ? '1' : '2'}/2: Your "${slot.label}" work update is still pending. Slot ends at ${endLabel} IST.`;

        const notif = await prisma.notification.create({
          data: {
            recipientId: session.userId,
            category: 'WORK_UPDATE_REMINDER',
            title,
            message,
            deepLink: '/attendance',
          },
        });

        emitNotificationToUser(session.userId, notif);
        await notificationQueueService.enqueuePushNotification({
          recipientId: session.userId,
          title,
          rawBody: message,
          projectCode: 'STUDIO',
          inAppNotificationId: notif.id,
        });

        sentReminderKeys.add(dedupeKey);
        sentCount++;
      }
    }
  }

  return sentCount;
  } finally {
    reminderTickInFlight = false;
  }
}

export function startSlotReminderScheduler(): NodeJS.Timeout | null {
  if (process.env.NODE_ENV === 'test') return null;

  const timer = setInterval(() => {
    processWorkSlotReminders().catch((err) => {
      console.error('[SlotReminderScheduler] Tick error:', err);
    });
  }, 60 * 1000);

  if (typeof timer.unref === 'function') {
    timer.unref();
  }
  return timer;
}
