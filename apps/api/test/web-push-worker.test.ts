import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { notificationRoutes } from '../src/modules/notifications/notifications.controller';
import { notificationsService } from '../src/modules/notifications/notifications.service';
import { notificationQueueService } from '../src/lib/queue.service';
import { pushStoreService } from '../src/lib/push-store.service';
import {
  calculateNextRetryDelay,
  processPushJob,
} from '../../worker/src/processors/push.processor';

const db = vi.hoisted(() => ({
  findMany: vi.fn(),
  findFirst: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
}));

vi.mock('../src/lib/prisma', () => ({
  prisma: {
    notification: {
      findMany: db.findMany,
      findFirst: db.findFirst,
      update: db.update,
      updateMany: db.updateMany,
    },
  },
}));

vi.mock('../src/lib/auth-guard', () => ({
  resolveUserFromRequest: async (request: { headers: Record<string, string | undefined> }) => {
    const auth = request.headers.authorization;
    if (!auth) return null;
    return {
      id: 'user-recipient-1',
      username: 'client1',
      fullName: 'Client Leader',
      role: 'CLIENT_LEADER',
      status: 'ACTIVE',
      assignedProjects: [],
    };
  },
}));

describe('Web Push, VAPID & Notification Worker E2E', () => {
  const originalVapidPublic = process.env.VAPID_PUBLIC_KEY;

  beforeEach(async () => {
    vi.clearAllMocks();
    notificationQueueService.clearEnqueuedPushJobs();
    await pushStoreService.clearAll();
    delete process.env.VAPID_PUBLIC_KEY;
  });

  afterEach(() => {
    if (originalVapidPublic !== undefined) {
      process.env.VAPID_PUBLIC_KEY = originalVapidPublic;
    } else {
      delete process.env.VAPID_PUBLIC_KEY;
    }
  });

  it('GET /api/notifications/vapid-public-key returns 503 when unset and 200 when set', async () => {
    const app = Fastify();
    await app.register(notificationRoutes);

    try {
      const unsetRes = await app.inject({
        method: 'GET',
        url: '/api/notifications/vapid-public-key',
      });
      expect(unsetRes.statusCode).toBe(503);
      expect(unsetRes.json()).toEqual({ error: 'Web Push VAPID key not configured' });

      process.env.VAPID_PUBLIC_KEY = 'BTestPublicKey1234567890';
      const setRes = await app.inject({
        method: 'GET',
        url: '/api/notifications/vapid-public-key',
      });
      expect(setRes.statusCode).toBe(200);
      expect(setRes.json()).toEqual({ publicKey: 'BTestPublicKey1234567890' });
    } finally {
      await app.close();
    }
  });

  it('POST /api/notifications/subscribe validates payload, stores per user, and DELETE /api/notifications/unsubscribe removes it', async () => {
    const app = Fastify();
    await app.register(notificationRoutes);
    const authHeader = { authorization: 'Bearer test-token' };
    const subscription = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/sub-123',
      keys: {
        p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
        auth: 'tBHItJI5svbpez7KI4CCXg',
      },
    };

    try {
      const invalidRes = await app.inject({
        method: 'POST',
        url: '/api/notifications/subscribe',
        headers: authHeader,
        payload: { endpoint: 'https://fcm.googleapis.com/fcm/send/sub-123' },
      });
      expect(invalidRes.statusCode).toBe(400);

      const subRes = await app.inject({
        method: 'POST',
        url: '/api/notifications/subscribe',
        headers: authHeader,
        payload: subscription,
      });
      expect(subRes.statusCode).toBe(200);
      expect(subRes.json()).toMatchObject({ success: true });

      const stored = await pushStoreService.getSubscriptions('user-recipient-1');
      expect(stored).toHaveLength(1);
      expect(stored[0]).toEqual(subscription);

      const unsubRes = await app.inject({
        method: 'DELETE',
        url: '/api/notifications/unsubscribe',
        headers: authHeader,
        payload: { endpoint: subscription.endpoint },
      });
      expect(unsubRes.statusCode).toBe(200);
      expect(unsubRes.json()).toMatchObject({ success: true, removed: true });

      const afterUnsub = await pushStoreService.getSubscriptions('user-recipient-1');
      expect(afterUnsub).toHaveLength(0);
    } finally {
      await app.close();
    }
  });

  it('dispatches notification to push-retry-queue, lists inbox with unreadCount, and marks read via PATCH', async () => {
    const subscription = {
      endpoint: 'https://push.example.com/device-1',
      keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
    };
    await pushStoreService.saveSubscription('user-recipient-1', subscription);

    const dispatched = await notificationsService.dispatchNotification({
      recipientId: 'user-recipient-1',
      projectId: 'proj-1',
      projectCode: 'PRJ-01',
      type: 'PAYMENT_RECORDED',
      title: 'Payment Update',
      message: 'Received Rs 50,000 via NEFT',
    });

    expect(dispatched.inAppNotification.recipientId).toBe('user-recipient-1');
    expect(dispatched.queueResult.success).toBe(true);

    const enqueued = notificationQueueService.getEnqueuedPushJobs();
    expect(enqueued).toHaveLength(1);
    expect(enqueued[0].subscription).toEqual(subscription);
    expect(enqueued[0].rawBody).toBe(
      'A payment update has been recorded for Project PRJ-01. Log in to view details.'
    );

    const inboxRows = [
      {
        id: 'notif-1',
        recipientId: 'user-recipient-1',
        projectId: 'proj-1',
        category: 'PAYMENT_RECORDED',
        title: 'Payment Update',
        message: 'Received Rs 50,000 via NEFT',
        deepLink: '/payments',
        isRead: false,
        createdAt: new Date('2026-12-01T00:00:00Z'),
        project: { id: 'proj-1', projectCode: 'PRJ-01', name: 'Villa Alpha' },
      },
      {
        id: 'notif-2',
        recipientId: 'user-recipient-1',
        projectId: 'proj-1',
        category: 'MEETING_SCHEDULED',
        title: 'Meeting Scheduled',
        message: 'Design review at 3 PM',
        deepLink: '/meetings',
        isRead: false,
        createdAt: new Date('2026-12-01T01:00:00Z'),
        project: { id: 'proj-1', projectCode: 'PRJ-01', name: 'Villa Alpha' },
      },
    ];

    db.findMany.mockResolvedValueOnce(inboxRows);
    db.findFirst.mockResolvedValueOnce(inboxRows[0]);
    db.update.mockResolvedValueOnce({ ...inboxRows[0], isRead: true });
    db.updateMany.mockResolvedValueOnce({ count: 1 });

    const app = Fastify();
    await app.register(notificationRoutes);
    const authHeader = { authorization: 'Bearer test-token' };

    try {
      const inboxRes = await app.inject({
        method: 'GET',
        url: '/api/notifications',
        headers: authHeader,
      });
      expect(inboxRes.statusCode).toBe(200);
      expect(inboxRes.json().unreadCount).toBe(2);
      expect(inboxRes.json().notifications).toHaveLength(2);

      const markOneRes = await app.inject({
        method: 'PATCH',
        url: '/api/notifications/notif-1/read',
        headers: authHeader,
      });
      expect(markOneRes.statusCode).toBe(200);
      expect(markOneRes.json()).toEqual({ success: true, id: 'notif-1', isRead: true });

      const markAllRes = await app.inject({
        method: 'PATCH',
        url: '/api/notifications/read-all',
        headers: authHeader,
      });
      expect(markAllRes.statusCode).toBe(200);
      expect(markAllRes.json()).toMatchObject({ success: true });
    } finally {
      await app.close();
    }
  });

  it('handles transient push failure -> retry -> success and 410 expired subscription cleanup', async () => {
    const subscription = {
      endpoint: 'https://push.example.com/device-retry',
      keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
    };
    await pushStoreService.saveSubscription('user-recipient-1', subscription);

    const sendMock = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('Service Unavailable'), { statusCode: 503 }))
      .mockResolvedValueOnce({ statusCode: 201 });

    // Attempt 0: transient error throws for BullMQ retry/backoff
    await expect(
      processPushJob(
        {
          recipientId: 'user-recipient-1',
          subscription,
          title: 'Drawing Approved',
          rawBody: 'Floor plan v2 approved',
          projectCode: 'PRJ-01',
          attempt: 0,
        },
        {
          sendNotification: sendMock,
          throwOnTransientError: true,
        }
      )
    ).rejects.toThrow('Service Unavailable');

    expect(calculateNextRetryDelay(1)).toBe(60_000);
    expect(calculateNextRetryDelay(2)).toBe(300_000);
    expect(calculateNextRetryDelay(3)).toBe(900_000);
    expect(calculateNextRetryDelay(4)).toBeNull();

    // Retry Attempt 1: succeeds
    const retryResult = await processPushJob(
      {
        recipientId: 'user-recipient-1',
        subscription,
        title: 'Drawing Approved',
        rawBody: 'Floor plan v2 approved',
        projectCode: 'PRJ-01',
        attempt: 1,
      },
      {
        sendNotification: sendMock,
        throwOnTransientError: true,
      }
    );
    expect(retryResult.success).toBe(true);
    expect(retryResult.expired).toBe(false);
    expect(sendMock).toHaveBeenCalledTimes(2);

    // 410 Gone: deletes expired subscription without throwing
    const goneSendMock = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('Gone'), { statusCode: 410 }));

    const expiredResult = await processPushJob(
      {
        recipientId: 'user-recipient-1',
        subscription,
        title: 'Drawing Approved',
        rawBody: 'Floor plan v2 approved',
        projectCode: 'PRJ-01',
        attempt: 0,
      },
      {
        sendNotification: goneSendMock,
        throwOnTransientError: true,
        onExpiredSubscription: async (recipientId, endpoint) => {
          await pushStoreService.removeSubscription(recipientId, endpoint);
        },
      }
    );

    expect(expiredResult.success).toBe(false);
    expect(expiredResult.expired).toBe(true);
    expect(expiredResult.nextRetryDelayMs).toBeNull();
    expect(await pushStoreService.getSubscriptions('user-recipient-1')).toHaveLength(0);
  });
});
