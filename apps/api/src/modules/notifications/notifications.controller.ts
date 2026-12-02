import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { resolveUserFromRequest } from '../../lib/auth-guard';
import { pushStoreService } from '../../lib/push-store.service';

const pushSubscriptionSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
});

const unsubscribeSchema = z.object({
  endpoint: z.string().url(),
});

export async function notificationRoutes(app: FastifyInstance) {
  // Expose VAPID public key for Web Push client registration
  app.get('/api/notifications/vapid-public-key', async (_request: FastifyRequest, reply: FastifyReply) => {
    const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
    if (!publicKey) {
      return reply.status(503).send({ error: 'Web Push VAPID key not configured' });
    }
    return reply.status(200).send({ publicKey });
  });
  // Get all notifications for the current authenticated user (NO fake auto-seeding)
  app.get('/api/notifications', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required to view notifications.' });
    }

    try {
      const whereClause: any = { recipientId: user.id };
      if (user.role !== 'ADMIN') {
        whereClause.OR = [
          { projectId: null },
          { project: { status: 'ACTIVE' } },
        ];
      }

      const dbNotifications = await prisma.notification.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: {
          project: {
            select: { id: true, projectCode: true, name: true },
          },
        },
      });

      const formatted = dbNotifications.map((n) => ({
        id: n.id,
        recipientId: n.recipientId,
        projectId: n.projectId,
        projectCode: n.project?.projectCode || null,
        projectName: n.project?.name || null,
        category: n.category,
        title: n.title,
        message: n.message,
        deepLink: n.deepLink || '/meetings',
        isRead: n.isRead,
        createdAt: n.createdAt.toISOString(),
      }));

      const unreadCount = formatted.filter((n) => !n.isRead).length;

      return {
        notifications: formatted,
        unreadCount,
      };
    } catch (err) {
      console.error('Failed to query notifications:', err);
      return reply.status(500).send({ error: 'Failed to retrieve notifications.' });
    }
  });

  // Mark single notification as read (supports both POST and PATCH)
  const markSingleReadHandler = async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }

    const { id } = request.params;
    try {
      const existing = await prisma.notification.findFirst({
        where: { id, recipientId: user.id },
      });
      if (!existing) {
        return reply.status(404).send({ error: 'Notification not found' });
      }
      const updated = await prisma.notification.update({
        where: { id },
        data: { isRead: true },
      });
      return { success: true, id: updated.id, isRead: updated.isRead };
    } catch (err) {
      console.error('Failed to mark notification as read:', err);
      return reply.status(500).send({ error: 'Failed to update notification.' });
    }
  };

  app.post('/api/notifications/:id/read', markSingleReadHandler);
  app.patch('/api/notifications/:id/read', markSingleReadHandler);

  const markAllHandler = async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }

    try {
      await prisma.notification.updateMany({
        where: { recipientId: user.id, isRead: false },
        data: { isRead: true },
      });
      return { success: true, message: 'All notifications marked as read' };
    } catch (err) {
      console.error('Failed to mark all notifications as read:', err);
      return reply.status(500).send({ error: 'Failed to update notifications.' });
    }
  };

  // Support both read-all and mark-all-read endpoints (POST & PATCH) for compatibility
  app.post('/api/notifications/read-all', markAllHandler);
  app.patch('/api/notifications/read-all', markAllHandler);
  app.post('/api/notifications/mark-all-read', markAllHandler);
  app.patch('/api/notifications/mark-all-read', markAllHandler);

  // Register Web Push subscription for authenticated client device
  app.post('/api/notifications/subscribe', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }

    const parsed = pushSubscriptionSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'Invalid push subscription payload',
        details: parsed.error.flatten(),
      });
    }

    await pushStoreService.saveSubscription(user.id, parsed.data);

    return {
      success: true,
      message: 'Push subscription registered successfully',
    };
  });

  // Unregister Web Push subscription for authenticated client device
  app.delete('/api/notifications/unsubscribe', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }

    const parsed = unsubscribeSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'Invalid unsubscribe payload',
        details: parsed.error.flatten(),
      });
    }

    const removed = await pushStoreService.removeSubscription(user.id, parsed.data.endpoint);

    return {
      success: true,
      removed,
      message: 'Push subscription removed successfully',
    };
  });
}
