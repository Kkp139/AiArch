import Fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const store: Array<{
  id: string;
  title: string;
  notes: string | null;
  projectId: string | null;
  dueAt: Date;
  priority: 'HIGH' | 'MEDIUM' | 'NORMAL';
  isCompleted: boolean;
  completedAt: Date | null;
  createdById: string;
  createdAt: Date;
  updatedAt: Date;
  project: null;
  createdBy: { id: string; fullName: string };
}> = [];

let currentUser: { id: string; fullName: string; role: string } | null = null;

vi.mock('../src/lib/auth-guard', () => ({
  resolveUserFromRequest: vi.fn(async () => currentUser),
}));

vi.mock('../src/lib/audit.service', () => ({
  recordAuditLog: vi.fn(async () => undefined),
}));

vi.mock('../src/lib/prisma', () => ({
  prisma: {
    adminReminder: {
      findMany: vi.fn(async ({ where }: any) => {
        return store.filter((r) => {
          if (where?.createdById && r.createdById !== where.createdById) return false;
          if (where?.isCompleted !== undefined && r.isCompleted !== where.isCompleted) return false;
          if (where?.priority && r.priority !== where.priority) return false;
          return true;
        });
      }),
      create: vi.fn(async ({ data }: any) => {
        const now = new Date();
        const item = {
          id: `rem-${store.length + 1}`,
          title: data.title,
          notes: data.notes ?? null,
          projectId: data.projectId ?? null,
          dueAt: data.dueAt,
          priority: data.priority || 'NORMAL',
          isCompleted: false,
          completedAt: null,
          createdById: data.createdById,
          createdAt: now,
          updatedAt: now,
          project: null,
          createdBy: {
            id: data.createdById,
            fullName: data.createdById === 'admin-a' ? 'Admin A' : 'Admin B',
          },
        };
        store.push(item);
        return item;
      }),
      findUnique: vi.fn(async ({ where }: any) => {
        return store.find((r) => r.id === where?.id) || null;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const idx = store.findIndex((r) => r.id === where?.id);
        if (idx === -1) return null;
        store[idx] = { ...store[idx], ...data, updatedAt: new Date() };
        return store[idx];
      }),
      delete: vi.fn(async ({ where }: any) => {
        const idx = store.findIndex((r) => r.id === where?.id);
        if (idx === -1) return null;
        const [removed] = store.splice(idx, 1);
        return removed;
      }),
    },
    project: {
      findFirst: vi.fn(async () => null),
    },
  },
}));

import { reminderRoutes } from '../src/modules/reminders/reminders.controller';

describe('Per-Admin Reminder Isolation (/api/reminders)', () => {
  beforeEach(() => {
    store.length = 0;
    currentUser = null;
  });

  async function createTestApp() {
    const app = Fastify();
    await reminderRoutes(app);
    return app;
  }

  it('blocks unauthenticated (401) and non-admin (403) access across all endpoints', async () => {
    const app = await createTestApp();

    const unauth = await app.inject({ method: 'GET', url: '/api/reminders' });
    expect(unauth.statusCode).toBe(401);

    for (const role of ['STAFF', 'CLIENT_LEADER', 'CLIENT_VIEWER']) {
      currentUser = { id: `user-${role}`, fullName: role, role };
      expect((await app.inject({ method: 'GET', url: '/api/reminders' })).statusCode).toBe(403);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/api/reminders',
            payload: { title: 'Test', dueAt: new Date(Date.now() + 3600_000).toISOString() },
          })
        ).statusCode,
      ).toBe(403);
      expect(
        (await app.inject({ method: 'PATCH', url: '/api/reminders/rem-1', payload: { isCompleted: true } }))
          .statusCode,
      ).toBe(403);
      expect((await app.inject({ method: 'DELETE', url: '/api/reminders/rem-1' })).statusCode).toBe(403);
    }

    await app.close();
  });

  it('isolates reminders per Admin: Admin A and Admin B only see and manage their own reminders', async () => {
    const app = await createTestApp();
    const futureIso = new Date(Date.now() + 7200_000).toISOString();

    // Admin A creates a reminder
    currentUser = { id: 'admin-a', fullName: 'Admin A', role: 'ADMIN' };
    const createA = await app.inject({
      method: 'POST',
      url: '/api/reminders',
      payload: { title: 'Admin A Private Call', dueAt: futureIso, priority: 'HIGH' },
    });
    expect(createA.statusCode).toBe(200);
    const remAId = createA.json().reminder.id;

    // Admin B creates a reminder
    currentUser = { id: 'admin-b', fullName: 'Admin B', role: 'ADMIN' };
    const createB = await app.inject({
      method: 'POST',
      url: '/api/reminders',
      payload: { title: 'Admin B Site Visit', dueAt: futureIso, priority: 'NORMAL' },
    });
    expect(createB.statusCode).toBe(200);
    const remBId = createB.json().reminder.id;

    // Admin A only sees Admin A's reminder
    currentUser = { id: 'admin-a', fullName: 'Admin A', role: 'ADMIN' };
    const listA = await app.inject({ method: 'GET', url: '/api/reminders' });
    expect(listA.statusCode).toBe(200);
    expect(listA.json().reminders.map((r: any) => r.id)).toEqual([remAId]);
    expect(listA.json().summary.total).toBe(1);

    // Admin B only sees Admin B's reminder
    currentUser = { id: 'admin-b', fullName: 'Admin B', role: 'ADMIN' };
    const listB = await app.inject({ method: 'GET', url: '/api/reminders' });
    expect(listB.statusCode).toBe(200);
    expect(listB.json().reminders.map((r: any) => r.id)).toEqual([remBId]);
    expect(listB.json().summary.total).toBe(1);

    // Negative: Admin B cannot PATCH or DELETE Admin A's reminder
    const crossPatch = await app.inject({
      method: 'PATCH',
      url: `/api/reminders/${remAId}`,
      payload: { isCompleted: true },
    });
    expect(crossPatch.statusCode).toBe(403);

    const crossDelete = await app.inject({
      method: 'DELETE',
      url: `/api/reminders/${remAId}`,
    });
    expect(crossDelete.statusCode).toBe(403);
    expect(store.find((r) => r.id === remAId)?.isCompleted).toBe(false);

    // Positive: Admin A can PATCH and DELETE their own reminder
    currentUser = { id: 'admin-a', fullName: 'Admin A', role: 'ADMIN' };
    const ownPatch = await app.inject({
      method: 'PATCH',
      url: `/api/reminders/${remAId}`,
      payload: { isCompleted: true },
    });
    expect(ownPatch.statusCode).toBe(200);
    expect(ownPatch.json().reminder.isCompleted).toBe(true);

    const ownDelete = await app.inject({
      method: 'DELETE',
      url: `/api/reminders/${remAId}`,
    });
    expect(ownDelete.statusCode).toBe(200);
    expect(store.find((r) => r.id === remAId)).toBeUndefined();

    // Admin B's reminder is still intact
    expect(store.find((r) => r.id === remBId)).toBeDefined();

    await app.close();
  });

  it('rejects past dueAt date/time with 400', async () => {
    const app = await createTestApp();
    currentUser = { id: 'admin-a', fullName: 'Admin A', role: 'ADMIN' };

    const pastIso = new Date(Date.now() - 3600_000).toISOString();
    const res = await app.inject({
      method: 'POST',
      url: '/api/reminders',
      payload: { title: 'Past Reminder', dueAt: pastIso },
    });
    expect(res.statusCode).toBe(400);

    await app.close();
  });
});
