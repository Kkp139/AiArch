import Fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { validateChatAttachment } from '../src/modules/chat/chat.service';

const prefsStore = new Map<string, any>();
const notifsUpdated: any[] = [];
let currentUser: any = null;

vi.mock('../src/lib/auth-guard', () => ({
  resolveUserFromRequest: vi.fn(async () => currentUser),
  userHasProjectAccess: vi.fn((user: any, code: string) => {
    if (user.role === 'ADMIN') return true;
    return (user.projectIds || []).includes(code);
  }),
}));

vi.mock('../src/gateway/socket.gateway', () => ({
  getSocketIO: vi.fn(() => null),
}));

vi.mock('../src/lib/queue.service', () => ({
  notificationQueueService: {
    enqueuePushNotification: vi.fn(async () => ({ success: true })),
  },
}));

vi.mock('../src/lib/prisma', () => ({
  prisma: {
    project: {
      findMany: vi.fn(async () => [
        {
          id: 'proj-1',
          projectCode: 'AF-RAS',
          name: 'Ras Hotel',
          status: 'ACTIVE',
          assignments: [{ user: { fullName: 'Aabidali Patel' } }],
          chatMessages: [
            {
              messageText: 'Reference shared',
              attachmentKey: null,
              createdAt: new Date('2026-12-30T10:00:00Z'),
              sender: { fullName: 'Aabidali Patel', role: 'CLIENT_LEADER' },
            },
          ],
        },
        {
          id: 'proj-2',
          projectCode: 'AF-VIL',
          name: 'Villa Nova',
          status: 'ACTIVE',
          assignments: [{ user: { fullName: 'Client B' } }],
          chatMessages: [],
        },
      ]),
      findFirst: vi.fn(async ({ where }: any) => {
        const match = where?.OR?.some((o: any) => o.id === 'AF-RAS' || o.projectCode === 'AF-RAS');
        return match ? { id: 'proj-1', projectCode: 'AF-RAS', name: 'Ras Hotel', status: 'ACTIVE' } : null;
      }),
    },
    chatThreadPreference: {
      findMany: vi.fn(async () => Array.from(prefsStore.values())),
      upsert: vi.fn(async ({ where, create, update }: any) => {
        const key = `${where.userId_projectId.userId}:${where.userId_projectId.projectId}`;
        const existing = prefsStore.get(key);
        const next = existing ? { ...existing, ...update } : { ...create };
        prefsStore.set(key, next);
        return next;
      }),
    },
    notification: {
      findMany: vi.fn(async () => [{ projectId: 'proj-1' }, { projectId: 'proj-1' }]),
      updateMany: vi.fn(async ({ where }: any) => {
        notifsUpdated.push(where);
        return { count: 2 };
      }),
    },
  },
}));

import { chatRoutes } from '../src/modules/chat/chat.controller';

describe('Phase 4 Chats API & Unified MIME Validation', () => {
  beforeEach(() => {
    prefsStore.clear();
    notifsUpdated.length = 0;
    currentUser = null;
  });

  it('unifies chat MIME rules: rejects SVG (XSS), allows PDF & voice-note audio', () => {
    expect(validateChatAttachment({ fileName: 'xss.svg', fileSize: 1024, mimeType: 'image/svg+xml' }).isValid).toBe(false);
    expect(validateChatAttachment({ fileName: 'plan.pdf', fileSize: 2048, mimeType: 'application/pdf' }).isValid).toBe(true);
    expect(validateChatAttachment({ fileName: 'note.webm', fileSize: 4096, mimeType: 'audio/webm' }).isValid).toBe(true);
    expect(validateChatAttachment({ fileName: 'note.m4a', fileSize: 4096, mimeType: 'audio/mp4' }).isValid).toBe(true);
  });

  it('supports GET /api/chat/threads, Pin/Favourite/MarkRead preferences, and strict RBAC', async () => {
    const app = Fastify();
    await chatRoutes(app);

    // Unauthenticated 401
    expect((await app.inject({ method: 'GET', url: '/api/chat/threads' })).statusCode).toBe(401);

    // Staff/Viewer/Agency 403
    for (const role of ['STAFF', 'CLIENT_VIEWER', 'AGENCY']) {
      currentUser = { id: `u-${role}`, role, projectIds: ['AF-RAS'] };
      expect((await app.inject({ method: 'GET', url: '/api/chat/threads' })).statusCode).toBe(403);
      expect(
        (await app.inject({ method: 'PATCH', url: '/api/chat/threads/AF-RAS/preferences', payload: { isPinned: true } })).statusCode,
      ).toBe(403);
    }

    // Admin lists threads with unread count & updates preferences
    currentUser = { id: 'admin-1', role: 'ADMIN', projectIds: [] };
    const list1 = await app.inject({ method: 'GET', url: '/api/chat/threads' });
    expect(list1.statusCode).toBe(200);
    expect(list1.json().threads[0].projectCode).toBe('AF-RAS');
    expect(list1.json().threads[0].unreadCount).toBe(2);

    const pinRes = await app.inject({
      method: 'PATCH',
      url: '/api/chat/threads/AF-RAS/preferences',
      payload: { isPinned: true, isFavourite: true, markRead: true },
    });
    expect(pinRes.statusCode).toBe(200);
    expect(pinRes.json().preference.isPinned).toBe(true);
    expect(pinRes.json().preference.isFavourite).toBe(true);
    expect(notifsUpdated).toHaveLength(1);

    // Unassigned Client Leader gets 403
    currentUser = { id: 'cl-2', role: 'CLIENT_LEADER', projectIds: ['AF-VIL'] };
    expect(
      (await app.inject({ method: 'PATCH', url: '/api/chat/threads/AF-RAS/preferences', payload: { isPinned: true } })).statusCode,
    ).toBe(403);

    await app.close();
  });
});
