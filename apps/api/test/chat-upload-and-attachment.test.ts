import Fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const savedFiles = new Map<string, Buffer>();
const messagesStore: any[] = [];
let activeUser: { id: string; fullName: string; role: string } | null = null;

vi.mock('../src/lib/auth-guard', () => ({
  resolveUserFromRequest: vi.fn(async () => activeUser),
  userHasProjectAccess: vi.fn(() => true),
}));

vi.mock('../src/lib/socket', () => ({
  getSocketServer: vi.fn(() => null),
}));

vi.mock('../src/services/notification.service', () => ({
  createNotificationsForUsers: vi.fn(async () => undefined),
}));

vi.mock('../src/services/storage.service', () => ({
  storageService: {
    saveFile: vi.fn(async (key: string, buf: Buffer) => {
      savedFiles.set(key, buf);
      return { key, sizeBytes: buf.length };
    }),
    readFile: vi.fn(async (key: string) => savedFiles.get(key) || null),
  },
}));

vi.mock('../src/lib/prisma', () => ({
  prisma: {
    project: {
      findFirst: vi.fn(async ({ where }: any) => ({
        id: 'proj-1',
        projectCode: where?.OR?.[1]?.projectCode || 'AF-01',
        name: 'Antilla',
        status: 'ACTIVE',
      })),
    },
    chatMessage: {
      findMany: vi.fn(async () => messagesStore),
      create: vi.fn(async ({ data }: any) => {
        const created = {
          id: `msg-${messagesStore.length + 1}`,
          ...data,
          createdAt: new Date(),
          sender: { fullName: activeUser?.fullName || 'Admin', role: activeUser?.role || 'ADMIN' },
        };
        messagesStore.push(created);
        return created;
      }),
    },
    projectAssignment: {
      findMany: vi.fn(async () => []),
    },
    user: {
      findMany: vi.fn(async () => []),
    },
  },
}));

import { resolveUserFromRequest, userHasProjectAccess } from '../src/lib/auth-guard';
import { chatRoutes } from '../src/modules/chat/chat.controller';

describe('Chat Fast Storage Upload & Attachment Streaming API', () => {
  beforeEach(() => {
    savedFiles.clear();
    messagesStore.length = 0;
    activeUser = { id: 'admin-1', fullName: 'Faraz Bhai', role: 'ADMIN' };
  });

  async function buildApp() {
    const app = Fastify();
    await app.register(chatRoutes);
    return app;
  }

  it('enforces 401/403 RBAC on upload and attachment endpoints', async () => {
    const app = await buildApp();

    activeUser = null;
    const unauth = await app.inject({
      method: 'POST',
      url: '/api/chat/projects/AF-01/upload',
      payload: { fileName: 'plan.png', contentBase64: Buffer.from('abc').toString('base64') },
    });
    expect(unauth.statusCode).toBe(401);

    for (const role of ['STAFF', 'CLIENT_VIEWER']) {
      activeUser = { id: `u-${role}`, fullName: role, role };
      const res = await app.inject({
        method: 'POST',
        url: '/api/chat/projects/AF-01/upload',
        payload: { fileName: 'plan.png', contentBase64: Buffer.from('abc').toString('base64') },
      });
      expect(res.statusCode).toBe(403);
    }
  });

  it('rejects 0-byte, >10MB, unsupported extension, and path traversal, while saving & serving 100% original bytes', async () => {
    const app = await buildApp();

    const zeroRes = await app.inject({
      method: 'POST',
      url: '/api/chat/projects/AF-01/upload',
      payload: { fileName: 'empty.png', contentBase64: '' },
    });
    expect(zeroRes.statusCode).toBe(400);

    const badExt = await app.inject({
      method: 'POST',
      url: '/api/chat/projects/AF-01/upload',
      payload: { fileName: 'script.exe', contentBase64: Buffer.from('abc').toString('base64') },
    });
    expect(badExt.statusCode).toBe(400);

    const overLimit = await app.inject({
      method: 'POST',
      url: '/api/chat/projects/AF-01/upload',
      payload: {
        fileName: 'huge.pdf',
        contentBase64: Buffer.alloc(10 * 1024 * 1024 + 1, 1).toString('base64'),
      },
    });
    expect(overLimit.statusCode).toBe(400);

    const traversal = await app.inject({
      method: 'GET',
      url: '/api/chat/attachment?key=chat/AF-01/../secret.txt',
    });
    expect(traversal.statusCode).toBe(400);

    // Valid 100% original upload -> message save -> stream content
    const originalBytes = Buffer.from('original-high-res-png-bytes');
    const upRes = await app.inject({
      method: 'POST',
      url: '/api/chat/projects/AF-01/upload',
      payload: { fileName: 'render.png', contentBase64: originalBytes.toString('base64') },
    });
    expect(upRes.statusCode).toBe(201);
    const { attachmentKey, attachmentUrl } = upRes.json();
    expect(attachmentKey).toMatch(/^chat\/AF-01\//);
    expect(attachmentUrl).toContain('/api/chat/attachment?key=');

    const streamRes = await app.inject({ method: 'GET', url: attachmentUrl });
    expect(streamRes.statusCode).toBe(200);
    expect(Buffer.from(streamRes.rawPayload).equals(originalBytes)).toBe(true);
  });

  it('blocks cross-project IDOR on GET /api/chat/attachment when CLIENT_LEADER lacks project access', async () => {
    const app = await buildApp();
    activeUser = { id: 'cl-1', fullName: 'Client Leader', role: 'CLIENT_LEADER' };
    vi.mocked(userHasProjectAccess).mockReturnValueOnce(false);
    savedFiles.set('chat/OTHER_PROJ/secret.png', Buffer.from('secret'));

    const res = await app.inject({
      method: 'GET',
      url: '/api/chat/attachment?key=chat%2FOTHER_PROJ%2Fsecret.png',
    });
    expect(res.statusCode).toBe(403);
  });
});
