import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import path from 'path';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { AnnouncementAudience, Prisma, UserRole } from '@prisma/client';
import { resolveUserFromRequest } from '../../lib/auth-guard';
import { recordAuditLog } from '../../lib/audit.service';
import {
  canUserReadAnnouncement,
  isValidAnnouncementFileKey,
  MAX_ANNOUNCEMENT_ATTACHMENTS,
  MAX_ATTACHMENT_SIZE_BYTES,
  normalizeAnnouncementAudiences,
  normalizeAnnouncementProjectIds,
  resolveAllowedAttachmentMime,
  sanitizeStoredAttachments,
} from './announcements.service';
import { notificationQueueService } from '../../lib/queue.service';
import { setFileStreamingHeaders } from '../../lib/file-headers';
import { storageService } from '../../services/storage.service';

const attachmentItemSchema = z.object({
  key: z.string().refine(isValidAnnouncementFileKey, {
    message: 'External URLs are not permitted. Please upload PDF, PNG, JPG, or JPEG files.',
  }),
  name: z.string().min(1, 'Attachment filename is required').max(255),
  mimeType: z.enum(['application/pdf', 'image/png', 'image/jpeg']),
  sizeBytes: z.number().int().positive('Empty (0 KB) attachments are not permitted').max(
    MAX_ATTACHMENT_SIZE_BYTES,
    'Attachment exceeds the 10 MB size limit',
  ),
});

const attachmentsArraySchema = z
  .array(attachmentItemSchema)
  .max(MAX_ANNOUNCEMENT_ATTACHMENTS, `You can attach at most ${MAX_ANNOUNCEMENT_ATTACHMENTS} files.`);

function getUserProjectIds(user: { assignedProjects?: Array<{ projectId: string }>; projectIds?: string[] }): string[] {
  if (Array.isArray(user.projectIds)) return user.projectIds;
  return (user.assignedProjects || []).map((ap) => ap.projectId);
}

export async function announcementRoutes(app: FastifyInstance) {

  // 0a. Upload Announcement / Policy Attachment (Admin only, PDF/PNG/JPG/JPEG, max 10 MB, non-empty)
  app.post(
    '/api/announcements/upload',
    { bodyLimit: 15 * 1024 * 1024 },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const user = await resolveUserFromRequest(request);
      if (!user) {
        return reply.status(401).send({ error: 'Authentication required.' });
      }
      if (user.role !== UserRole.ADMIN) {
        return reply.status(403).send({ error: 'Access denied: Only studio Admins can upload attachments.' });
      }

      const uploadSchema = z.object({
        filename: z.string().min(1, 'Filename is required').max(255),
        mimeType: z.string().optional(),
        contentBase64: z.string().min(1, 'File content is required'),
      });

      const parsed = uploadSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid upload payload.' });
      }

      const { filename, mimeType, contentBase64 } = parsed.data;
      const resolvedMime = resolveAllowedAttachmentMime(filename, mimeType);
      if (!resolvedMime) {
        return reply.status(400).send({
          error: 'Unsupported file type. Only PDF, PNG, JPG, and JPEG files are allowed.',
        });
      }

      const rawBase64 = contentBase64.includes(',') ? contentBase64.split(',').pop() || '' : contentBase64;
      const buffer = Buffer.from(rawBase64, 'base64');
      if (buffer.length <= 0) {
        return reply.status(400).send({ error: 'Empty (0 KB) files cannot be uploaded.' });
      }
      if (buffer.length > MAX_ATTACHMENT_SIZE_BYTES) {
        return reply.status(400).send({ error: 'File size exceeds the maximum 10 MB limit.' });
      }

      const safeBaseName = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '_');
      const fileKey = `announcements/${Date.now()}_${safeBaseName}`;
      const saved = await storageService.saveFile(fileKey, buffer);

      return {
        success: true,
        attachment: {
          key: fileKey,
          name: path.basename(filename),
          mimeType: resolvedMime,
          sizeBytes: saved.sizeBytes,
        },
      };
    },
  );

  // 0b. Stream / Download Announcement or Policy Attachment (Authenticated users)
  app.get(
    '/api/announcements/file',
    async (
      request: FastifyRequest<{ Querystring: { key?: string; download?: string; token?: string } }>,
      reply: FastifyReply,
    ) => {
      if (!request.headers.authorization && request.query.token) {
        request.headers.authorization = `Bearer ${request.query.token}`;
      }
      const user = await resolveUserFromRequest(request);
      if (!user) {
        return reply.status(401).send({ error: 'Authentication required.' });
      }

      const key = request.query.key?.trim();
      if (!key || !isValidAnnouncementFileKey(key)) {
        return reply.status(400).send({ error: 'Invalid or missing attachment key.' });
      }

      if (user.role !== UserRole.ADMIN) {
        const userProjectIds = getUserProjectIds(user);
        const [announcements, policies] = await Promise.all([
          prisma.announcement.findMany({
            select: { audience: true, audiences: true, projectIds: true, attachments: true, isDraft: true, isWithdrawn: true },
          }),
          prisma.studioPolicy.findMany({
            select: { isWithdrawn: true, audiences: true, projectIds: true, attachments: true },
          }),
        ]);
        const visibleInAnnouncement = announcements.some(
          (a) =>
            !a.isDraft &&
            !a.isWithdrawn &&
            canUserReadAnnouncement(user.role, a.audience, a.audiences, a.projectIds, userProjectIds) &&
            sanitizeStoredAttachments(a.attachments).some((att) => att.key === key),
        );
        const visibleInPolicy = policies.some(
          (p) =>
            !p.isWithdrawn &&
            canUserReadAnnouncement(user.role, 'ALL', p.audiences, p.projectIds, userProjectIds) &&
            sanitizeStoredAttachments(p.attachments).some((att) => att.key === key),
        );
        if (!visibleInAnnouncement && !visibleInPolicy) {
          return reply.status(403).send({ error: 'Access denied: You do not have permission to access this attachment.' });
        }
      }

      const fileBuffer = await storageService.readFile(key);
      if (!fileBuffer) {
        return reply.status(404).send({ error: 'Attachment file not found in storage.' });
      }

      const fileName = path.basename(key).replace(/^\d{10,}_/, '');
      const mimeType = resolveAllowedAttachmentMime(key) || 'application/octet-stream';
      const disposition = request.query.download === '1' ? 'attachment' : 'inline';
      setFileStreamingHeaders(reply, {
        mimeType,
        disposition,
        fileName,
      });
      return reply.send(fileBuffer);
    },
  );

  // 1. List Announcements for authenticated user based on audience
  app.get('/api/announcements', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }

    const announcements = await prisma.announcement.findMany({
      include: {
        publisher: {
          select: { id: true, fullName: true, role: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const userProjectIds = getUserProjectIds(user);
    const visibleAnnouncements = announcements.filter((a) => {
      if (user.role !== UserRole.ADMIN && (a.isDraft || a.isWithdrawn)) return false;
      return canUserReadAnnouncement(user.role, a.audience, a.audiences, a.projectIds, userProjectIds);
    });

    const allProjectIds = Array.from(
      new Set(visibleAnnouncements.flatMap((a) => normalizeAnnouncementProjectIds(a.projectIds))),
    );

    const projectMap = new Map<string, { id: string; projectCode: string; name: string }>();
    if (allProjectIds.length > 0) {
      const projects = await prisma.project.findMany({
        where: { id: { in: allProjectIds } },
        select: { id: true, projectCode: true, name: true },
      });
      for (const proj of projects) {
        projectMap.set(proj.id, proj);
      }
    }

    return visibleAnnouncements.map((a) => {
      const scopedProjectIds = normalizeAnnouncementProjectIds(a.projectIds);
      return {
        id: a.id,
        title: a.title,
        body: a.body,
        audience: a.audience,
        audiences:
          Array.isArray(a.audiences) && a.audiences.length > 0
            ? (a.audiences as string[])
            : [a.audience],
        projectIds: scopedProjectIds,
        assignedProjects: scopedProjectIds
          .map((pid) => projectMap.get(pid))
          .filter((p): p is { id: string; projectCode: string; name: string } => Boolean(p)),
        attachments: sanitizeStoredAttachments(a.attachments),
        isDraft: Boolean(a.isDraft),
        isWithdrawn: a.isWithdrawn,
        publisherName: a.publisherName,
        publisherRole: a.publisherRole,
        createdAt: a.createdAt,
        updatedAt: a.updatedAt,
      };
    });
  });

  // 2. Publish New Announcement (Admin only)
  app.post('/api/announcements', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== UserRole.ADMIN) {
      return reply.status(403).send({ error: 'Access denied: Only studio Admins can publish announcements.' });
    }

    const schema = z.object({
      title: z.string().min(2, 'Title is required (min 2 characters)'),
      body: z.string().optional(),
      audience: z.enum(['ALL', 'STAFF', 'CLIENT_LEADERS', 'CLIENT_VIEWERS', 'AGENCIES']).optional().default('ALL'),
      audiences: z.array(z.enum(['ALL', 'STAFF', 'CLIENT_LEADERS', 'CLIENT_VIEWERS', 'AGENCIES'])).min(1).optional(),
      projectIds: z.array(z.string().min(1)).optional(),
      attachments: attachmentsArraySchema.optional().default([]),
      isDraft: z.boolean().optional().default(false),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid announcement parameters' });
    }

    const { title, body, audience, audiences, attachments, isDraft } = parsed.data;
    const normalized = normalizeAnnouncementAudiences(audience, audiences);
    const scopedProjectIds = normalizeAnnouncementProjectIds(parsed.data.projectIds);

    const announcement = await prisma.announcement.create({
      data: {
        title: title.trim(),
        body: body?.trim() || null,
        audience: normalized.primary as AnnouncementAudience,
        audiences: normalized.list,
        projectIds: scopedProjectIds.length > 0 ? scopedProjectIds : Prisma.DbNull,
        attachments: attachments && attachments.length > 0 ? attachments : undefined,
        isDraft: Boolean(isDraft),
        publisherId: user.id,
        publisherName: user.fullName,
        publisherRole: user.role,
      },
    });

    // Notify targeted users only when published (not when saved as draft)
    if (!isDraft) try {
      const roleSet = new Set<UserRole>([UserRole.ADMIN]);
      if (normalized.list.includes('ALL')) {
        roleSet.add(UserRole.STAFF);
        roleSet.add(UserRole.CLIENT_LEADER);
        roleSet.add(UserRole.CLIENT_VIEWER);
        roleSet.add(UserRole.AGENCY);
      } else {
        if (normalized.list.includes('STAFF')) roleSet.add(UserRole.STAFF);
        if (normalized.list.includes('CLIENT_LEADERS')) roleSet.add(UserRole.CLIENT_LEADER);
        if (normalized.list.includes('CLIENT_VIEWERS')) roleSet.add(UserRole.CLIENT_VIEWER);
        if (normalized.list.includes('AGENCIES')) roleSet.add(UserRole.AGENCY);
      }
      const recipientRoles = Array.from(roleSet);
      const nonAdminRoles = recipientRoles.filter((r) => r !== UserRole.ADMIN);

      const scopedOrConditions: Prisma.UserWhereInput[] = [{ role: UserRole.ADMIN }];
      if (nonAdminRoles.length > 0) {
        scopedOrConditions.push({
          role: { in: nonAdminRoles },
          assignedProjects: { some: { projectId: { in: scopedProjectIds } } },
        });
      }
      if (nonAdminRoles.includes(UserRole.STAFF)) {
        scopedOrConditions.push({
          role: UserRole.STAFF,
          assignedProjects: { none: {} },
        });
      }

      const whereClause: Prisma.UserWhereInput =
        scopedProjectIds.length > 0
          ? {
              status: 'ACTIVE',
              OR: scopedOrConditions,
            }
          : { role: { in: recipientRoles }, status: 'ACTIVE' };

      const recipients = await prisma.user.findMany({
        where: whereClause,
        select: { id: true },
      });

      if (recipients.length > 0) {
        await prisma.notification.createMany({
          data: recipients.map(r => ({
            recipientId: r.id,
            category: 'ANNOUNCEMENT',
            title: `Announcement: ${announcement.title}`,
            message: announcement.body || `New circular published for ${audience.toLowerCase()}`,
            deepLink: '/announcements',
          })),
        });

        // Enqueue Web Push notification jobs into BullMQ push-retry-queue
        await notificationQueueService.enqueueBatchPushNotifications(
          recipients.map(r => ({
            recipientId: r.id,
            title: `Announcement: ${announcement.title}`,
            rawBody: announcement.body || `New circular published for ${audience.toLowerCase()}`,
            projectCode: 'GENERAL',
            attempt: 0,
          }))
        );
      }
    } catch (notifErr) {
      console.error('[Announcements] Failed to create notifications:', notifErr);
    }

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: isDraft ? 'SAVE_ANNOUNCEMENT_DRAFT' : 'PUBLISH_ANNOUNCEMENT',
      entityType: 'ANNOUNCEMENT',
      entityId: announcement.id,
      newData: { title: announcement.title, audience: announcement.audience, isDraft: Boolean(isDraft) },
    });

    return {
      success: true,
      announcement,
    };
  });

  // 3. Withdraw Announcement (Admin only)
  app.patch('/api/announcements/:id/withdraw', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== UserRole.ADMIN) {
      return reply.status(403).send({ error: 'Access denied: Only studio Admins can withdraw announcements.' });
    }

    const existing = await prisma.announcement.findUnique({ where: { id: request.params.id } });
    if (!existing) {
      return reply.status(404).send({ error: 'Announcement not found.' });
    }

    const updated = await prisma.announcement.update({
      where: { id: existing.id },
      data: { isWithdrawn: true },
    });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'WITHDRAW_ANNOUNCEMENT',
      entityType: 'ANNOUNCEMENT',
      entityId: updated.id,
      oldData: { isWithdrawn: existing.isWithdrawn },
      newData: { isWithdrawn: true },
    });

    return {
      success: true,
      announcement: updated,
    };
  });

  // 3b. Update Announcement (Admin only)
  app.patch('/api/announcements/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== UserRole.ADMIN) {
      return reply.status(403).send({ error: 'Access denied: Only studio Admins can update announcements.' });
    }

    const existing = await prisma.announcement.findUnique({ where: { id: request.params.id } });
    if (!existing) {
      return reply.status(404).send({ error: 'Announcement not found.' });
    }

    const schema = z.object({
      title: z.string().min(2).optional(),
      body: z.string().nullable().optional(),
      audience: z.enum(['ALL', 'STAFF', 'CLIENT_LEADERS', 'CLIENT_VIEWERS', 'AGENCIES']).optional(),
      audiences: z.array(z.enum(['ALL', 'STAFF', 'CLIENT_LEADERS', 'CLIENT_VIEWERS', 'AGENCIES'])).min(1).optional(),
      projectIds: z.array(z.string().min(1)).optional(),
      attachments: attachmentsArraySchema.optional(),
      isDraft: z.boolean().optional(),
      isWithdrawn: z.boolean().optional(),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid announcement update' });
    }

    const normalizedUpdate =
      parsed.data.audience !== undefined || parsed.data.audiences !== undefined
        ? normalizeAnnouncementAudiences(parsed.data.audience, parsed.data.audiences)
        : null;
    const normalizedProjectIdsUpdate =
      parsed.data.projectIds !== undefined ? normalizeAnnouncementProjectIds(parsed.data.projectIds) : null;

    const updated = await prisma.announcement.update({
      where: { id: existing.id },
      data: {
        ...(parsed.data.title !== undefined ? { title: parsed.data.title.trim() } : {}),
        ...(parsed.data.body !== undefined ? { body: parsed.data.body } : {}),
        ...(normalizedUpdate
          ? {
              audience: normalizedUpdate.primary as AnnouncementAudience,
              audiences: normalizedUpdate.list,
            }
          : {}),
        ...(normalizedProjectIdsUpdate !== null
          ? {
              projectIds: normalizedProjectIdsUpdate.length > 0 ? normalizedProjectIdsUpdate : Prisma.DbNull,
            }
          : {}),
        ...(parsed.data.attachments !== undefined ? { attachments: parsed.data.attachments } : {}),
        ...(parsed.data.isDraft !== undefined ? { isDraft: parsed.data.isDraft } : {}),
        ...(parsed.data.isWithdrawn !== undefined ? { isWithdrawn: parsed.data.isWithdrawn } : {}),
      },
    });

    // If publishing a previously saved draft, notify targeted users now
    if (existing.isDraft && parsed.data.isDraft === false && !updated.isWithdrawn) {
      try {
        const effAud = normalizeAnnouncementAudiences(updated.audience, updated.audiences);
        const effProjects = normalizeAnnouncementProjectIds(updated.projectIds);
        const roleSet = new Set<UserRole>([UserRole.ADMIN]);
        if (effAud.list.includes('ALL')) {
          roleSet.add(UserRole.STAFF);
          roleSet.add(UserRole.CLIENT_LEADER);
          roleSet.add(UserRole.CLIENT_VIEWER);
          roleSet.add(UserRole.AGENCY);
        } else {
          if (effAud.list.includes('STAFF')) roleSet.add(UserRole.STAFF);
          if (effAud.list.includes('CLIENT_LEADERS')) roleSet.add(UserRole.CLIENT_LEADER);
          if (effAud.list.includes('CLIENT_VIEWERS')) roleSet.add(UserRole.CLIENT_VIEWER);
          if (effAud.list.includes('AGENCIES')) roleSet.add(UserRole.AGENCY);
        }
        const activeUsers = await prisma.user.findMany({
          where: { status: 'ACTIVE', role: { in: Array.from(roleSet) } },
          select: { id: true, role: true, assignedProjects: { select: { projectId: true } } },
        });
        const recipients = activeUsers.filter((u) => {
          if (u.role === UserRole.ADMIN) return true;
          const projIds = (u.assignedProjects || []).map((ap) => ap.projectId);
          return canUserReadAnnouncement(u.role, updated.audience, effAud.list, effProjects, projIds);
        });
        if (recipients.length > 0) {
          await prisma.notification.createMany({
            data: recipients.map((r) => ({
              recipientId: r.id,
              category: 'ANNOUNCEMENT',
              title: `Announcement: ${updated.title}`,
              message: updated.body || 'New announcement published.',
              deepLink: '/announcements',
            })),
          });
          await notificationQueueService.enqueueBatchPushNotifications(
            recipients.map((r) => ({
              recipientId: r.id,
              title: `Announcement: ${updated.title}`,
              rawBody: updated.body || 'New announcement published.',
              projectCode: 'GENERAL',
              attempt: 0,
            })),
          );
        }
      } catch (notifErr) {
        console.error('[Announcements] Failed to notify on draft publish:', notifErr);
      }
    }

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action:
        existing.isDraft && parsed.data.isDraft === false
          ? 'PUBLISH_ANNOUNCEMENT_DRAFT'
          : existing.isWithdrawn && parsed.data.isWithdrawn === false
            ? 'REPUBLISH_ANNOUNCEMENT'
            : 'UPDATE_ANNOUNCEMENT',
      entityType: 'ANNOUNCEMENT',
      entityId: updated.id,
      oldData: { title: existing.title, audience: existing.audience, isDraft: existing.isDraft, isWithdrawn: existing.isWithdrawn },
      newData: { title: updated.title, audience: updated.audience, isDraft: updated.isDraft, isWithdrawn: updated.isWithdrawn },
    });

    return {
      success: true,
      announcement: updated,
    };
  });

  // 4. Delete Announcement (Admin only)
  app.delete('/api/announcements/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== UserRole.ADMIN) {
      return reply.status(403).send({ error: 'Access denied: Only studio Admins can delete announcements.' });
    }

    const existing = await prisma.announcement.findUnique({ where: { id: request.params.id } });
    if (!existing) {
      return reply.status(404).send({ error: 'Announcement not found.' });
    }

    await prisma.announcement.delete({ where: { id: existing.id } });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'DELETE_ANNOUNCEMENT',
      entityType: 'ANNOUNCEMENT',
      entityId: existing.id,
      oldData: { title: existing.title, audience: existing.audience },
    });

    return {
      success: true,
      message: 'Announcement deleted successfully.',
    };
  });

  // 5. List Policies for authenticated users (Admin, Staff, Clients & Agencies)
  app.get('/api/policies', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }

    const policies = await prisma.studioPolicy.findMany({
      include: {
        acknowledgments: {
          where: { userId: user.id },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const userProjectIds = getUserProjectIds(user);
    const visiblePolicies = policies.filter((p) => {
      if (user.role === UserRole.ADMIN) return true;
      if (p.isWithdrawn) return false;
      return canUserReadAnnouncement(user.role, 'ALL', p.audiences, p.projectIds, userProjectIds);
    });

    const allProjectIds = Array.from(
      new Set(visiblePolicies.flatMap((p) => normalizeAnnouncementProjectIds(p.projectIds))),
    );
    const projectMap = new Map<string, { id: string; projectCode: string; name: string }>();
    if (allProjectIds.length > 0 && typeof prisma.project?.findMany === 'function') {
      const projects = await prisma.project.findMany({
        where: { id: { in: allProjectIds } },
        select: { id: true, projectCode: true, name: true },
      });
      for (const proj of projects) {
        projectMap.set(proj.id, proj);
      }
    }

    return visiblePolicies.map((p) => {
      const normalizedAud = normalizeAnnouncementAudiences('ALL', p.audiences);
      const scopedProjectIds = normalizeAnnouncementProjectIds(p.projectIds);
      const assignedProjects = scopedProjectIds
        .map((pid) => projectMap.get(pid))
        .filter((proj): proj is { id: string; projectCode: string; name: string } => Boolean(proj));
      return {
        id: p.id,
        title: p.title,
        content: p.content,
        audiences: normalizedAud.list,
        projectIds: scopedProjectIds,
        projects: assignedProjects,
        assignedProjects,
        attachments: sanitizeStoredAttachments(p.attachments),
        isWithdrawn: p.isWithdrawn,
        publisherName: p.publisherName,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
        isAcknowledged: p.acknowledgments.length > 0,
        acknowledgedAt: p.acknowledgments[0]?.acknowledgedAt || null,
      };
    });
  });

  // 6. Publish Studio Policy (Admin only)
  app.post('/api/policies', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== UserRole.ADMIN) {
      return reply.status(403).send({ error: 'Access denied: Only studio Admins can publish studio policies.' });
    }

    const schema = z.object({
      title: z.string().min(2, 'Policy title is required'),
      content: z.string().optional().nullable(),
      audiences: z.array(z.enum(['ALL', 'STAFF', 'CLIENT_LEADERS', 'CLIENT_VIEWERS', 'AGENCIES'])).min(1).optional(),
      projectIds: z.array(z.string().min(1)).optional(),
      attachments: attachmentsArraySchema.optional().default([]),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid policy parameters' });
    }

    const normalizedAud = normalizeAnnouncementAudiences('ALL', parsed.data.audiences);
    const scopedProjectIds = normalizeAnnouncementProjectIds(parsed.data.projectIds);

    const policy = await prisma.studioPolicy.create({
      data: {
        title: parsed.data.title.trim(),
        content: parsed.data.content?.trim() || null,
        audiences: normalizedAud.list,
        projectIds: scopedProjectIds.length > 0 ? scopedProjectIds : Prisma.DbNull,
        attachments: parsed.data.attachments.length > 0 ? parsed.data.attachments : undefined,
        publisherId: user.id,
        publisherName: user.fullName,
      },
    });

    // Notify eligible active users matching audience & project scope
    try {
      const activeUsers = await prisma.user.findMany({
        where: { status: 'ACTIVE' },
        select: {
          id: true,
          role: true,
          assignedProjects: { select: { projectId: true } },
        },
      });
      const eligibleUsers = activeUsers.filter((u) => {
        if (u.role === UserRole.ADMIN) return true;
        const projIds = (u.assignedProjects || []).map((ap) => ap.projectId);
        return canUserReadAnnouncement(u.role, 'ALL', normalizedAud.list, scopedProjectIds, projIds);
      });
      if (eligibleUsers.length > 0) {
        await prisma.notification.createMany({
          data: eligibleUsers.map((u) => ({
            recipientId: u.id,
            category: 'POLICY',
            title: `Studio Policy: ${policy.title}`,
            message: `A new policy document has been published. Please review and acknowledge.`,
            deepLink: '/policies',
          })),
        });

        await notificationQueueService.enqueueBatchPushNotifications(
          eligibleUsers.map((u) => ({
            recipientId: u.id,
            title: `Studio Policy: ${policy.title}`,
            rawBody: `A new policy document has been published. Please review and acknowledge.`,
            projectCode: 'STUDIO',
            attempt: 0,
          }))
        );
      }
    } catch (notifErr) {
      console.error('[Policies] Failed to create notifications:', notifErr);
    }

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'PUBLISH_POLICY',
      entityType: 'STUDIO_POLICY',
      entityId: policy.id,
      newData: { title: policy.title, audiences: normalizedAud.list, projectIds: scopedProjectIds },
    });

    return {
      success: true,
      policy: {
        ...policy,
        audiences: normalizedAud.list,
        projectIds: scopedProjectIds,
        attachments: sanitizeStoredAttachments(policy.attachments),
      },
    };
  });

  // 7. Withdraw Studio Policy (Admin only)
  app.patch('/api/policies/:id/withdraw', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== UserRole.ADMIN) {
      return reply.status(403).send({ error: 'Access denied: Only studio Admins can withdraw policies.' });
    }

    const existing = await prisma.studioPolicy.findUnique({ where: { id: request.params.id } });
    if (!existing) {
      return reply.status(404).send({ error: 'Policy not found.' });
    }

    const updated = await prisma.studioPolicy.update({
      where: { id: existing.id },
      data: { isWithdrawn: true },
    });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'WITHDRAW_POLICY',
      entityType: 'STUDIO_POLICY',
      entityId: updated.id,
      oldData: { isWithdrawn: existing.isWithdrawn },
      newData: { isWithdrawn: true },
    });

    return {
      success: true,
      policy: updated,
    };
  });

  // 7b. Update / Republish Studio Policy (Admin only)
  app.patch('/api/policies/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== UserRole.ADMIN) {
      return reply.status(403).send({ error: 'Access denied: Only studio Admins can update policies.' });
    }

    const existing = await prisma.studioPolicy.findUnique({ where: { id: request.params.id } });
    if (!existing) {
      return reply.status(404).send({ error: 'Policy not found.' });
    }

    const schema = z.object({
      title: z.string().min(2).optional(),
      content: z.string().nullable().optional(),
      audiences: z.array(z.enum(['ALL', 'STAFF', 'CLIENT_LEADERS', 'CLIENT_VIEWERS', 'AGENCIES'])).min(1).optional(),
      projectIds: z.array(z.string().min(1)).optional(),
      attachments: attachmentsArraySchema.optional(),
      isWithdrawn: z.boolean().optional(),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid policy update' });
    }

    const nextAudiences = parsed.data.audiences
      ? normalizeAnnouncementAudiences('ALL', parsed.data.audiences).list
      : undefined;
    const nextProjectIds = parsed.data.projectIds !== undefined
      ? normalizeAnnouncementProjectIds(parsed.data.projectIds)
      : undefined;

    const updated = await prisma.studioPolicy.update({
      where: { id: existing.id },
      data: {
        ...(parsed.data.title !== undefined ? { title: parsed.data.title.trim() } : {}),
        ...(parsed.data.content !== undefined ? { content: parsed.data.content } : {}),
        ...(nextAudiences !== undefined ? { audiences: nextAudiences } : {}),
        ...(nextProjectIds !== undefined
          ? { projectIds: nextProjectIds.length > 0 ? nextProjectIds : Prisma.DbNull }
          : {}),
        ...(parsed.data.attachments !== undefined ? { attachments: parsed.data.attachments } : {}),
        ...(parsed.data.isWithdrawn !== undefined ? { isWithdrawn: parsed.data.isWithdrawn } : {}),
      },
    });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action:
        parsed.data.isWithdrawn === false && existing.isWithdrawn
          ? 'REPUBLISH_POLICY'
          : 'UPDATE_POLICY',
      entityType: 'STUDIO_POLICY',
      entityId: updated.id,
      oldData: {
        title: existing.title,
        isWithdrawn: existing.isWithdrawn,
        audiences: existing.audiences,
        projectIds: existing.projectIds,
      },
      newData: {
        title: updated.title,
        isWithdrawn: updated.isWithdrawn,
        audiences: updated.audiences,
        projectIds: updated.projectIds,
      },
    });

    return {
      success: true,
      policy: {
        ...updated,
        audiences: normalizeAnnouncementAudiences('ALL', updated.audiences).list,
        projectIds: normalizeAnnouncementProjectIds(updated.projectIds),
        attachments: sanitizeStoredAttachments(updated.attachments),
      },
    };
  });

  // 7c. Delete Studio Policy (Admin only)
  app.delete('/api/policies/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== UserRole.ADMIN) {
      return reply.status(403).send({ error: 'Access denied: Only studio Admins can delete policies.' });
    }

    const existing = await prisma.studioPolicy.findUnique({ where: { id: request.params.id } });
    if (!existing) {
      return reply.status(404).send({ error: 'Policy not found.' });
    }

    await prisma.studioPolicy.delete({ where: { id: existing.id } });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'DELETE_POLICY',
      entityType: 'STUDIO_POLICY',
      entityId: existing.id,
      oldData: { title: existing.title, isWithdrawn: existing.isWithdrawn },
    });

    return {
      success: true,
      message: 'Policy deleted successfully.',
    };
  });

  // 8. Acknowledge Policy (Staff & Clients)
  app.post('/api/policies/:id/acknowledge', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }

    const policy = await prisma.studioPolicy.findUnique({ where: { id: request.params.id } });
    if (!policy) {
      return reply.status(404).send({ error: 'Policy not found.' });
    }
    if (policy.isWithdrawn) {
      return reply.status(400).send({ error: 'Cannot acknowledge a withdrawn policy.' });
    }
    if (
      user.role !== UserRole.ADMIN &&
      !canUserReadAnnouncement(user.role, 'ALL', policy.audiences, policy.projectIds, getUserProjectIds(user))
    ) {
      return reply.status(403).send({ error: 'Access denied: You do not have access to this policy.' });
    }

    const ack = await prisma.policyAcknowledgment.upsert({
      where: {
        policyId_userId: {
          policyId: policy.id,
          userId: user.id,
        },
      },
      create: {
        policyId: policy.id,
        userId: user.id,
      },
      update: {
        acknowledgedAt: new Date(),
      },
    });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'ACKNOWLEDGE_POLICY',
      entityType: 'POLICY_ACKNOWLEDGMENT',
      entityId: ack.id,
      newData: { policyId: policy.id, acknowledgedAt: ack.acknowledgedAt },
    });

    return {
      success: true,
      acknowledgedAt: ack.acknowledgedAt,
      message: 'Policy acknowledged successfully.',
    };
  });
}
