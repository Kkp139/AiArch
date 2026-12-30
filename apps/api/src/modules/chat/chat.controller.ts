import path from 'path';
import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { UserRole } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { resolveUserFromRequest, userHasProjectAccess } from '../../lib/auth-guard';
import { getSocketIO } from '../../gateway/socket.gateway';
import { notificationQueueService } from '../../lib/queue.service';
import { setFileStreamingHeaders } from '../../lib/file-headers';
import { storageService } from '../../services/storage.service';

const MAX_CHAT_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const CHAT_ATTACHMENT_MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.pdf': 'application/pdf',
  '.webm': 'audio/webm',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

function getChatAttachmentMime(fileNameOrKey: string): string | null {
  const ext = path.extname(fileNameOrKey).toLowerCase();
  return CHAT_ATTACHMENT_MIME_BY_EXT[ext] ?? null;
}

function formatAttachmentUrl(attachmentKey: string | null | undefined): string | undefined {
  if (!attachmentKey) return undefined;
  if (
    attachmentKey.startsWith('data:') ||
    attachmentKey.startsWith('http://') ||
    attachmentKey.startsWith('https://')
  ) {
    return attachmentKey;
  }
  if (attachmentKey.startsWith('chat/')) {
    return `/api/chat/attachment?key=${encodeURIComponent(attachmentKey)}`;
  }
  const bucket = process.env.S3_BUCKET_NAME || 'afdesign-vault-prod';
  return `https://${bucket}.r2.cloudflarestorage.com/${attachmentKey}`;
}

export async function chatRoutes(app: FastifyInstance) {
  // List Chat Threads with metadata (last message, unread count, pin/favourite prefs)
  app.get('/api/chat/threads', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN' && user.role !== 'CLIENT_LEADER') {
      return reply.status(403).send({
        error: 'Forbidden: Project chat is strictly restricted to Studio Admins and assigned Client Leaders.',
      });
    }

    const projectWhere: any =
      user.role === 'ADMIN'
        ? {}
        : {
            status: 'ACTIVE',
            assignments: { some: { userId: user.id } },
          };

    const [projects, prefs, unreadNotifs] = await Promise.all([
      prisma.project.findMany({
        where: projectWhere,
        select: {
          id: true,
          projectCode: true,
          name: true,
          status: true,
          assignments: {
            where: { user: { role: UserRole.CLIENT_LEADER, status: 'ACTIVE' } },
            select: { user: { select: { fullName: true } } },
            take: 1,
          },
          chatMessages: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: {
              messageText: true,
              attachmentKey: true,
              createdAt: true,
              sender: { select: { fullName: true, role: true } },
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
      }),
      typeof prisma.chatThreadPreference?.findMany === 'function'
        ? prisma.chatThreadPreference.findMany({ where: { userId: user.id } })
        : Promise.resolve([]),
      typeof prisma.notification?.findMany === 'function'
        ? prisma.notification.findMany({
            where: { recipientId: user.id, category: 'CHAT', isRead: false },
            select: { projectId: true },
          })
        : Promise.resolve([]),
    ]);

    const prefMap = new Map<string, { isPinned: boolean; isFavourite: boolean; lastReadAt: Date | null }>();
    for (const p of prefs) {
      prefMap.set(p.projectId, {
        isPinned: Boolean(p.isPinned),
        isFavourite: Boolean(p.isFavourite),
        lastReadAt: p.lastReadAt || null,
      });
    }

    const unreadByProject = new Map<string, number>();
    for (const n of unreadNotifs) {
      if (!n.projectId) continue;
      unreadByProject.set(n.projectId, (unreadByProject.get(n.projectId) || 0) + 1);
    }

    const threads = projects.map((proj) => {
      const latest = proj.chatMessages[0];
      const pref = prefMap.get(proj.id);
      const clientLeaderName = proj.assignments?.[0]?.user?.fullName || undefined;
      const lastText = latest
        ? latest.messageText?.trim() || (latest.attachmentKey ? 'Attachment shared' : '')
        : '';
      return {
        id: proj.id,
        projectCode: proj.projectCode,
        projectName: proj.name,
        clientName: clientLeaderName,
        projectStatus: proj.status,
        lastMessage: lastText || undefined,
        lastMessageTime: latest ? latest.createdAt.toISOString() : undefined,
        lastSenderRole: latest?.sender?.role || undefined,
        unreadCount: unreadByProject.get(proj.id) || 0,
        isPinned: pref?.isPinned || false,
        isFavourite: pref?.isFavourite || false,
      };
    });

    threads.sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      const tA = a.lastMessageTime ? new Date(a.lastMessageTime).getTime() : 0;
      const tB = b.lastMessageTime ? new Date(b.lastMessageTime).getTime() : 0;
      return tB - tA;
    });

    return { threads };
  });

  // Update per-user Chat Thread Preference (Pin, Favourite, Mark Read)
  app.patch('/api/chat/threads/:projectCode/preferences', async (
    request: FastifyRequest<{ Params: { projectCode: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN' && user.role !== 'CLIENT_LEADER') {
      return reply.status(403).send({ error: 'Forbidden: Chat access restricted.' });
    }

    const { projectCode } = request.params;
    if (!userHasProjectAccess(user, projectCode)) {
      return reply.status(403).send({ error: 'Access denied: You are not assigned to this project.' });
    }

    const project = await prisma.project.findFirst({
      where: { OR: [{ id: projectCode }, { projectCode }] },
      select: { id: true, projectCode: true },
    });
    if (!project) {
      return reply.status(404).send({ error: 'Project not found.' });
    }

    const schema = z.object({
      isPinned: z.boolean().optional(),
      isFavourite: z.boolean().optional(),
      markRead: z.boolean().optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid preference payload.' });
    }

    const updateData: any = {};
    if (parsed.data.isPinned !== undefined) updateData.isPinned = parsed.data.isPinned;
    if (parsed.data.isFavourite !== undefined) updateData.isFavourite = parsed.data.isFavourite;
    if (parsed.data.markRead) updateData.lastReadAt = new Date();

    const pref = await prisma.chatThreadPreference.upsert({
      where: { userId_projectId: { userId: user.id, projectId: project.id } },
      create: {
        userId: user.id,
        projectId: project.id,
        isPinned: parsed.data.isPinned ?? false,
        isFavourite: parsed.data.isFavourite ?? false,
        lastReadAt: parsed.data.markRead ? new Date() : null,
      },
      update: updateData,
    });

    if (parsed.data.markRead && typeof prisma.notification?.updateMany === 'function') {
      await prisma.notification.updateMany({
        where: { recipientId: user.id, projectId: project.id, category: 'CHAT', isRead: false },
        data: { isRead: true },
      });
    }

    return {
      success: true,
      preference: {
        projectCode: project.projectCode,
        isPinned: pref.isPinned,
        isFavourite: pref.isFavourite,
        lastReadAt: pref.lastReadAt ? pref.lastReadAt.toISOString() : null,
      },
    };
  });

  // Get Chat History for a Project (Admin, assigned Client Leader, assigned Client Viewer; Staff strictly 403)
  app.get('/api/chat/projects/:projectCode/messages', async (
    request: FastifyRequest<{ Params: { projectCode: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required. Please sign in to access project chat.' });
    }

    if (user.role !== 'ADMIN' && user.role !== 'CLIENT_LEADER') {
      return reply.status(403).send({
        error: 'Forbidden: Project chat is strictly restricted to Studio Admins and assigned Client Leaders.',
      });
    }

    const { projectCode } = request.params;
    if (!userHasProjectAccess(user, projectCode)) {
      return reply.status(403).send({ error: 'Access denied: You are not assigned to this project.' });
    }

    const project = await prisma.project.findFirst({
      where: {
        OR: [{ id: projectCode }, { projectCode }],
      },
    });

    if (!project) {
      return reply.status(404).send({ error: 'Project not found.' });
    }

    if (user.role !== 'ADMIN' && project.status === 'INACTIVE') {
      return reply.status(403).send({ error: 'Access denied: Inactive projects are not accessible to client accounts.' });
    }

    const messages = await prisma.chatMessage.findMany({
      where: { projectId: project.id },
      include: {
        sender: {
          select: { id: true, fullName: true, role: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    return messages.map((m) => ({
      id: m.id,
      projectId: m.projectId,
      senderId: m.senderId,
      senderName: m.sender.fullName,
      senderRole: m.sender.role,
      text: m.messageText,
      attachmentUrl: formatAttachmentUrl(m.attachmentKey),
      createdAt: m.createdAt,
    }));
  });

  // Send Chat Message (Broadcasts via Socket.io if active)
  app.post('/api/chat/projects/:projectCode/messages', {
    // Data URLs encode binary attachments as base64, adding about one-third to their size.
    bodyLimit: 14 * 1024 * 1024,
  }, async (
    request: FastifyRequest<{ Params: { projectCode: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }

    if (user.role !== 'ADMIN' && user.role !== 'CLIENT_LEADER') {
      return reply.status(403).send({
        error: 'Forbidden: Project chat is strictly restricted to Studio Admins and assigned Client Leaders.',
      });
    }

    const { projectCode } = request.params;
    if (!userHasProjectAccess(user, projectCode)) {
      return reply.status(403).send({ error: 'Access denied: You are not assigned to this project.' });
    }

    const project = await prisma.project.findFirst({
      where: {
        OR: [{ id: projectCode }, { projectCode }],
      },
    });

    if (!project) {
      return reply.status(404).send({ error: 'Project not found.' });
    }

    if (user.role !== 'ADMIN' && project.status === 'INACTIVE') {
      return reply.status(403).send({ error: 'Access denied: Inactive projects are not accessible to client accounts.' });
    }

    const schema = z.object({
      messageText: z.string().optional().default(''),
      attachmentKey: z.string().optional(),
    }).refine(
      (data) => data.messageText.trim().length > 0 || Boolean(data.attachmentKey && data.attachmentKey.trim().length > 0),
      { message: 'Message text or attachment is required' }
    );

    const body = schema.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({ error: body.error.errors[0]?.message || 'Invalid message payload' });
    }

    const attachmentKey = body.data.attachmentKey?.trim() || undefined;
    if (attachmentKey) {
      if (
        !attachmentKey.startsWith(`chat/${project.projectCode}/`) ||
        attachmentKey.includes('..') ||
        attachmentKey.includes('\\') ||
        !getChatAttachmentMime(attachmentKey)
      ) {
        return reply.status(400).send({ error: 'Invalid chat attachment key.' });
      }
    }

    const message = await prisma.chatMessage.create({
      data: {
        projectId: project.id,
        senderId: user.id,
        messageText: body.data.messageText.trim(),
        attachmentKey,
      },
      include: {
        sender: true,
      },
    });

    const formattedMessage = {
      id: message.id,
      projectId: message.projectId,
      projectCode: project.projectCode,
      senderId: message.senderId,
      senderName: message.sender.fullName,
      senderRole: message.sender.role,
      text: message.messageText,
      attachmentUrl: formatAttachmentUrl(message.attachmentKey),
      createdAt: message.createdAt,
    };

    const io = getSocketIO();
    if (io) {
      io.to(`project:${project.id}`).emit('new_message', formattedMessage);
      io.to(`project:${project.projectCode}`).emit('new_message', formattedMessage);
    }

    // Notify all other active Admins and assigned active Client Leaders (no sender, no Staff/Client Viewer, no inactive client alerts)
    try {
      const [activeAdmins, assignedLeaders] = await Promise.all([
        prisma.user.findMany({
          where: { role: UserRole.ADMIN, status: 'ACTIVE' },
          select: { id: true },
        }),
        project.status === 'ACTIVE'
          ? prisma.projectAssignment.findMany({
              where: {
                projectId: project.id,
                user: { role: UserRole.CLIENT_LEADER, status: 'ACTIVE' },
              },
              select: { userId: true },
            })
          : Promise.resolve([]),
      ]);

      const recipientIds = Array.from(
        new Set([
          ...activeAdmins.map((a) => a.id),
          ...assignedLeaders.map((l) => l.userId),
        ])
      ).filter((id) => id !== user.id);

      if (recipientIds.length > 0) {
        const preview = body.data.messageText.trim()
          ? body.data.messageText.trim().slice(0, 100)
          : 'Sent an attachment';
        const title = `New message in ${project.name}`;
        const bodyText = `${user.fullName}: ${preview}`;

        await prisma.notification.createMany({
          data: recipientIds.map((recipientId) => ({
            recipientId,
            projectId: project.id,
            category: 'CHAT',
            title,
            message: bodyText,
            deepLink: '/chat',
          })),
        });

        await Promise.all(
          recipientIds.map((recipientId) =>
            notificationQueueService.enqueuePushNotification({
              recipientId,
              title,
              rawBody: bodyText,
              projectCode: project.projectCode,
            })
          )
        );
      }
    } catch (err) {
      console.error('[Chat] Failed to send chat notifications:', err);
    }

    return formattedMessage;
  });

  // Upload Chat Attachment (Admin or assigned Client Leader)
  app.post('/api/chat/projects/:projectCode/upload', {
    bodyLimit: 15 * 1024 * 1024,
  }, async (
    request: FastifyRequest<{ Params: { projectCode: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required. Please sign in to access project chat.' });
    }

    if (user.role !== 'ADMIN' && user.role !== 'CLIENT_LEADER') {
      return reply.status(403).send({
        error: 'Forbidden: Project chat is strictly restricted to Studio Admins and assigned Client Leaders.',
      });
    }

    const { projectCode } = request.params;
    if (!userHasProjectAccess(user, projectCode)) {
      return reply.status(403).send({ error: 'Access denied: You are not assigned to this project.' });
    }

    const project = await prisma.project.findFirst({
      where: {
        OR: [{ id: projectCode }, { projectCode }],
      },
    });

    if (!project) {
      return reply.status(404).send({ error: 'Project not found.' });
    }

    if (user.role !== 'ADMIN' && project.status === 'INACTIVE') {
      return reply.status(403).send({ error: 'Access denied: Inactive projects are not accessible to client accounts.' });
    }

    const uploadSchema = z.object({
      fileName: z.string().trim().min(1, 'File name is required').max(255),
      contentBase64: z.string().min(1, 'File content is required'),
    });

    const parsed = uploadSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid upload payload.' });
    }

    const { fileName, contentBase64 } = parsed.data;
    if (!getChatAttachmentMime(fileName)) {
      return reply.status(400).send({
        error: 'Unsupported file type. Allowed extensions: .png, .jpg, .jpeg, .webp, .gif, .pdf, .webm, .ogg, .m4a, .mp3, .wav.',
      });
    }

    const rawBase64 = contentBase64.includes(',') ? contentBase64.split(',').pop() || '' : contentBase64;
    const buffer = Buffer.from(rawBase64, 'base64');
    if (buffer.length <= 0) {
      return reply.status(400).send({ error: 'Empty (0 KB) files cannot be uploaded.' });
    }
    if (buffer.length > MAX_CHAT_ATTACHMENT_BYTES) {
      return reply.status(400).send({ error: 'File size exceeds the maximum 10 MB limit.' });
    }

    const safeName = path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, '_');
    const fileKey = `chat/${project.projectCode}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${safeName}`;
    await storageService.saveFile(fileKey, buffer);

    return reply.status(201).send({
      attachmentKey: fileKey,
      attachmentUrl: formatAttachmentUrl(fileKey),
      fileName: safeName,
      fileSizeBytes: buffer.length,
    });
  });

  // Stream / Download Chat Attachment (Admin or Client Leader)
  app.get('/api/chat/attachment', async (
    request: FastifyRequest<{ Querystring: { key?: string; download?: string; token?: string } }>,
    reply: FastifyReply
  ) => {
    if (!request.headers.authorization && request.query.token) {
      request.headers.authorization = `Bearer ${request.query.token}`;
    }

    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }

    if (user.role !== 'ADMIN' && user.role !== 'CLIENT_LEADER') {
      return reply.status(403).send({
        error: 'Forbidden: Project chat attachments are restricted to Studio Admins and Client Leaders.',
      });
    }

    const key = request.query.key?.trim();
    if (!key || !key.startsWith('chat/') || key.includes('..') || key.includes('\\')) {
      return reply.status(400).send({ error: 'Invalid or missing attachment key.' });
    }

    const parts = key.split('/');
    const keyProjectCode = parts[1];
    if (!keyProjectCode) {
      return reply.status(400).send({ error: 'Invalid attachment project scope.' });
    }

    const project = await prisma.project.findFirst({
      where: {
        OR: [{ id: keyProjectCode }, { projectCode: keyProjectCode }],
      },
    });
    if (!project) {
      return reply.status(404).send({ error: 'Project not found for attachment.' });
    }
    if (project.status !== 'ACTIVE' && user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Project is inactive. Chat attachments are archived.' });
    }
    if (!userHasProjectAccess(user, project.projectCode)) {
      return reply.status(403).send({ error: 'Forbidden: You do not have access to this project chat attachment.' });
    }

    const fileBuffer = await storageService.readFile(key);
    if (!fileBuffer) {
      return reply.status(404).send({ error: 'Attachment file not found in storage.' });
    }

    const fileName = path.basename(key).replace(/^\d{10,}_[a-z0-9]+_/, '');
    const mimeType = getChatAttachmentMime(key) || 'application/octet-stream';
    const disposition = request.query.download === '1' ? 'attachment' : 'inline';

    setFileStreamingHeaders(reply, {
      mimeType,
      disposition,
      fileName,
    });
    return reply.send(fileBuffer);
  });
}
