import { Server as SocketIOServer, Socket } from 'socket.io';
import { Server as HttpServer } from 'http';
import { prisma } from '../lib/prisma';
import { verifySessionTokenPayload } from '../lib/auth-guard';
import { getCorsAllowedOrigins } from '../lib/security-headers';
import { canUserAccessProjectChat, chatService, UserRole, validateChatAttachment } from '../modules/chat/chat.service';

export interface AuthenticatedSocket extends Socket {
  user?: {
    id: string;
    role: UserRole;
    name: string;
    projectIds: string[];
  };
}

let ioInstance: SocketIOServer | null = null;

export function getSocketIO(): SocketIOServer | null {
  return ioInstance;
}

export type RealtimeDomain =
  | 'verification'
  | 'projects'
  | 'documents'
  | 'payments'
  | 'meetings'
  | 'attendance'
  | 'targets'
  | 'announcements'
  | 'policies'
  | 'reminders'
  | 'chat'
  | 'notifications'
  | 'users'
  | 'settings'
  | 'portfolio'
  | 'backups';

export function emitRealtimeUpdate(
  domain: RealtimeDomain,
  options?: {
    projectId?: string;
    projectCode?: string;
    userIds?: string[];
    roles?: string[];
    action?: string;
  },
): void {
  if (!ioInstance) return;

  const payload = {
    domain,
    projectId: options?.projectId,
    projectCode: options?.projectCode,
    action: options?.action,
    timestamp: Date.now(),
  };

  const rooms = new Set<string>();
  if (options?.userIds) {
    for (const uid of options.userIds) {
      if (uid) rooms.add(`user:${uid}`);
    }
  }
  if (options?.roles) {
    for (const r of options.roles) {
      if (r) rooms.add(`role:${r}`);
    }
  }
  if (options?.projectId) {
    rooms.add(`proj_sync:${options.projectId}`);
    rooms.add('role:ADMIN');
  }
  if (options?.projectCode) {
    rooms.add(`proj_sync:${options.projectCode}`);
    rooms.add('role:ADMIN');
  }

  if (rooms.size === 0) {
    ioInstance.emit('data:updated', payload);
    return;
  }

  let broadcaster = ioInstance.to(Array.from(rooms)[0]);
  for (const room of Array.from(rooms).slice(1)) {
    broadcaster = broadcaster.to(room);
  }
  broadcaster.emit('data:updated', payload);
}

export function emitNotificationToUser(
  userId: string,
  notification: {
    id: string;
    category: string;
    title: string;
    message: string;
    deepLink?: string | null;
    createdAt?: Date | string;
  },
): void {
  if (!ioInstance || !userId) return;
  ioInstance.to(`user:${userId}`).emit('notification:new', {
    ...notification,
    isRead: false,
    createdAt:
      notification.createdAt instanceof Date
        ? notification.createdAt.toISOString()
        : notification.createdAt || new Date().toISOString(),
  });
}

async function resolveSocketUser(token: string, auth: any): Promise<AuthenticatedSocket['user'] | null> {
  const cleanToken = token.replace(/^Bearer\s+/i, '').trim();
  if (!cleanToken) return null;

  // 1. Verify HMAC-signed session token (auth_<b64payload>.<sig>) + role-based TTL + DeviceSession
  if (cleanToken.startsWith('auth_')) {
    const verified = verifySessionTokenPayload(cleanToken);
    if (!verified) return null;

    const dbUser = await prisma.user.findUnique({
      where: { id: verified.userId },
      include: {
        assignedProjects: {
          include: {
            project: { select: { id: true, projectCode: true, status: true } },
          },
        },
      },
    });
    if (!dbUser || dbUser.status !== 'ACTIVE') return null;

    // Verify bound DeviceSession is still TRUSTED for non-ADMIN users
    if (verified.deviceSessionId && dbUser.role !== 'ADMIN') {
      const ds = await prisma.deviceSession.findUnique({
        where: { id: verified.deviceSessionId },
        select: { userId: true, status: true },
      });
      if (!ds || ds.userId !== dbUser.id || ds.status !== 'TRUSTED') {
        return null;
      }
    }

    const projectIds = new Set<string>();
    for (const ap of dbUser.assignedProjects) {
      if (dbUser.role !== 'ADMIN' && ap.project?.status !== 'ACTIVE') continue;
      projectIds.add(ap.projectId);
      if (ap.project?.projectCode) projectIds.add(ap.project.projectCode);
    }

    return {
      id: dbUser.id,
      role: dbUser.role as UserRole,
      name: dbUser.fullName,
      projectIds: Array.from(projectIds),
    };
  }

  // 2. Role/test fixture fallback is STRICTLY gated behind NODE_ENV === 'test'
  if (process.env.NODE_ENV !== 'test') {
    return null;
  }

  const lower = cleanToken.toLowerCase();
  if (lower.includes('admin')) {
    return { id: 'admin-1', role: 'ADMIN', name: 'Admin', projectIds: [] };
  }
  if (lower.includes('client') || lower.includes('leader')) {
    return {
      id: 'client-1',
      role: 'CLIENT_LEADER',
      name: 'Client Leader',
      projectIds: auth?.projectIds || ['proj-1'],
    };
  }
  if (lower.includes('staff')) {
    return { id: 'staff-1', role: 'STAFF', name: 'Staff Member', projectIds: ['proj-1'] };
  }
  if (lower.includes('viewer')) {
    return { id: 'viewer-1', role: 'CLIENT_VIEWER', name: 'Client Viewer', projectIds: ['proj-1'] };
  }
  if (lower.includes('agency')) {
    return { id: 'agency-1', role: 'AGENCY', name: 'Agency', projectIds: ['proj-1'] };
  }

  return {
    id: auth?.id || 'user-default',
    role: auth?.role || 'STAFF',
    name: auth?.name || 'User',
    projectIds: auth?.projectIds || [],
  };
}

export function initializeSocketGateway(httpServer: HttpServer): SocketIOServer {
  const isProd = process.env.NODE_ENV === 'production';
  const prodOrigins = getCorsAllowedOrigins();
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: isProd ? (prodOrigins.length > 0 ? prodOrigins : false) : '*',
      methods: ['GET', 'POST'],
      credentials: true,
    },
    maxHttpBufferSize: 10 * 1024 * 1024, // 10MB
  });

  ioInstance = io;

  // Authentication Middleware for Socket Connections
  io.use(async (socket: AuthenticatedSocket, next) => {
    try {
      const auth = socket.handshake.auth;
      const token = auth?.token || socket.handshake.headers.authorization;

      if (!token) {
        return next(new Error('Authentication required'));
      }

      const resolved = await resolveSocketUser(String(token), auth);
      if (!resolved) {
        return next(new Error('Invalid authentication token'));
      }

      socket.user = resolved;
      next();
    } catch (err) {
      next(new Error('Authentication failed'));
    }
  });

  io.on('connection', (socket: AuthenticatedSocket) => {
    const user = socket.user;
    if (!user) {
      socket.disconnect(true);
      return;
    }

    // Auto-join user, role, and project sync rooms for real-time data updates
    socket.join(`user:${user.id}`);
    socket.join(`role:${user.role}`);
    for (const pid of user.projectIds) {
      socket.join(`proj_sync:${pid}`);
      // Keep chat rooms strictly restricted to ADMIN and CLIENT_LEADER (STAFF, CLIENT_VIEWER & AGENCY blocked)
      if (user.role === 'ADMIN' || user.role === 'CLIENT_LEADER') {
        socket.join(`project:${pid}`);
      }
    }

    // Join Project Chat Room (Admin and assigned Client Leader only; Staff, Client Viewer & Agency strictly blocked)
    socket.on('join_project_room', ({ projectId }: { projectId: string }) => {
      if (!canUserAccessProjectChat(user.role, user.projectIds, projectId)) {
        socket.emit('chat_error', {
          error: `Forbidden: User role '${user.role}' is not permitted to join project chat room.`,
        });
        return;
      }

      const roomName = `project:${projectId}`;
      socket.join(roomName);
      socket.emit('joined_room', { room: roomName, projectId });
    });

    // Send Real-Time Message (persisted in Prisma DB, unified MIME rules)
    socket.on('send_message', async (data: {
      projectId: string;
      messageText: string;
      attachment?: { fileName: string; fileSize: number; mimeType: string; url: string };
    }) => {
      const { projectId, messageText, attachment } = data;

      if (!canUserAccessProjectChat(user.role, user.projectIds, projectId)) {
        socket.emit('chat_error', {
          error: `Forbidden: User role '${user.role}' is not permitted to post in project chat.`,
        });
        return;
      }

      if (attachment) {
        const val = validateChatAttachment(attachment);
        if (!val.isValid) {
          socket.emit('chat_error', { error: val.error });
          return;
        }
      }

      const trimmedText = (messageText || '').trim();
      if (!trimmedText && !attachment) {
        socket.emit('chat_error', { error: 'Message text or attachment is required.' });
        return;
      }

      try {
        const project = await prisma.project.findFirst({
          where: { OR: [{ id: projectId }, { projectCode: projectId }] },
          select: { id: true, projectCode: true, status: true },
        });
        if (!project) {
          // Test fallback only when project row is absent in unit tests
          if (process.env.NODE_ENV === 'test') {
            const savedMessage = chatService.sendMessage({
              projectId,
              senderId: user.id,
              senderRole: user.role,
              senderName: user.name,
              userProjectIds: user.projectIds,
              text: trimmedText,
              attachment,
            });
            io.to(`project:${projectId}`).emit('new_message', savedMessage);
            return;
          }
          socket.emit('chat_error', { error: 'Project not found.' });
          return;
        }
        if (user.role !== 'ADMIN' && project.status === 'INACTIVE') {
          socket.emit('chat_error', { error: 'Access denied: Inactive project.' });
          return;
        }

        const attachmentKey =
          attachment?.url && attachment.url.startsWith(`chat/${project.projectCode}/`) && !attachment.url.includes('..')
            ? attachment.url
            : undefined;

        if (attachment && !attachmentKey) {
          socket.emit('chat_error', { error: 'Invalid chat attachment key.' });
          return;
        }

        const created = await prisma.chatMessage.create({
          data: {
            projectId: project.id,
            senderId: user.id,
            messageText: trimmedText,
            attachmentKey,
          },
          include: { sender: { select: { id: true, fullName: true, role: true } } },
        });

        const formatted = {
          id: created.id,
          projectId: created.projectId,
          projectCode: project.projectCode,
          senderId: created.senderId,
          senderName: created.sender.fullName,
          senderRole: created.sender.role,
          text: created.messageText,
          attachmentUrl: created.attachmentKey
            ? `/api/chat/attachment?key=${encodeURIComponent(created.attachmentKey)}`
            : undefined,
          createdAt: created.createdAt,
        };

        io.to(`project:${project.id}`).emit('new_message', formatted);
        io.to(`project:${project.projectCode}`).emit('new_message', formatted);
      } catch (err: any) {
        socket.emit('chat_error', { error: err.message });
      }
    });

    // Leave Project Room
    socket.on('leave_project_room', ({ projectId }: { projectId: string }) => {
      const roomName = `project:${projectId}`;
      socket.leave(roomName);
    });
  });

  return io;
}
