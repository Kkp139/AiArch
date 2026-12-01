import Fastify from 'fastify';
import { expect, it, vi } from 'vitest';
import { chatRoutes } from '../src/modules/chat/chat.controller';

const db = vi.hoisted(() => ({
  findProject: vi.fn(),
  createMessage: vi.fn(),
  findMessages: vi.fn(),
}));

vi.mock('../src/lib/prisma', () => ({
  prisma: {
    project: { findFirst: db.findProject },
    chatMessage: { create: db.createMessage, findMany: db.findMessages },
  },
}));
vi.mock('../src/lib/auth-guard', () => ({
  resolveUserFromRequest: async () => ({ id: 'admin', role: 'ADMIN' }),
  userHasProjectAccess: () => true,
}));
vi.mock('../src/gateway/socket.gateway', () => ({ getSocketIO: () => undefined }));

it('accepts a PDF data URL above the default server limit and returns the saved message in history', async () => {
  const attachmentKey = `data:application/pdf;base64,${Buffer.alloc(2 * 1024 * 1024).toString('base64')}`;
  db.findProject.mockResolvedValue({ id: 'project-id', projectCode: 'P01', status: 'ACTIVE' });
  db.createMessage.mockImplementation(async ({ data }) => ({
    ...data,
    id: 'message-id',
    sender: { fullName: 'Studio Admin', role: 'ADMIN' },
    createdAt: new Date('2026-12-01T00:00:00Z'),
  }));
  const app = Fastify();
  await app.register(chatRoutes);
  const url = '/api/chat/projects/P01/messages';
  try {
    const response = await app.inject({ method: 'POST', url, payload: { messageText: 'Please review', attachmentKey } });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ id: 'message-id', text: 'Please review' });
    expect(response.json().attachmentUrl === attachmentKey).toBe(true);
    db.findMessages.mockResolvedValue([await db.createMessage.mock.results[0].value]);

    const history = await app.inject({ method: 'GET', url });
    expect(history.statusCode).toBe(200);
    expect(history.json()).toHaveLength(1);
    expect(history.json()[0]).toMatchObject({ id: 'message-id', text: 'Please review' });
  } finally {
    await app.close();
  }
});
