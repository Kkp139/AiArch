import Fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const targetsStore = new Map<string, any>();
const notesStore: any[] = [];
const notificationsCreated: any[] = [];
const auditLogs: any[] = [];
const usersList = [
  { id: 'admin-1', fullName: 'Faraz Ahmed', username: 'faraz', role: 'ADMIN', status: 'ACTIVE' },
  { id: 'staff-1', fullName: 'Adnan', username: 'adnan', role: 'STAFF', status: 'ACTIVE' },
  { id: 'client-1', fullName: 'Client A', username: 'clienta', role: 'CLIENT_LEADER', status: 'ACTIVE' },
  { id: 'staff-off', fullName: 'Inactive', username: 'old', role: 'STAFF', status: 'DEACTIVATED' },
];
let currentUser: any = null;

vi.mock('../src/lib/auth-guard', () => ({
  resolveUserFromRequest: vi.fn(async () => currentUser),
}));

vi.mock('../src/lib/audit.service', () => ({
  recordAuditLog: vi.fn(async (e: any) => {
    auditLogs.push(e);
  }),
}));

vi.mock('../src/lib/prisma', () => ({
  prisma: {
    user: {
      findMany: vi.fn(async ({ where }: any) => {
        return usersList.filter((u) => {
          if (where?.id?.in && !where.id.in.includes(u.id)) return false;
          if (where?.status && u.status !== where.status) return false;
          if (where?.role?.in && !where.role.in.includes(u.role)) return false;
          return true;
        });
      }),
    },
    staffTarget: {
      findMany: vi.fn(async () => Array.from(targetsStore.values())),
      findFirst: vi.fn(async () => null),
      findUnique: vi.fn(async ({ where }: any) => targetsStore.get(where.id) || null),
      create: vi.fn(async ({ data }: any) => {
        const id = `tgt-${targetsStore.size + 1}`;
        const item = {
          id,
          title: data.title,
          description: data.description ?? null,
          category: data.category ?? null,
          priority: data.priority || 'MEDIUM',
          startDate: data.startDate ?? null,
          dueDate: data.dueDate,
          status: data.status,
          attachments: data.attachments ?? [],
          createdById: data.createdById,
          creator: { id: data.createdById, fullName: 'Faraz Ahmed' },
          approver: null,
          assignedStaff: (data.assignedStaff?.create || []).map((s: any) => {
            const u = usersList.find((x) => x.id === s.staffId) || { id: s.staffId, fullName: s.staffId, username: s.staffId, role: 'STAFF' };
            return { staffId: s.staffId, staff: u };
          }),
          assignedProjects: [],
          notes: [],
          createdAt: new Date(),
        };
        targetsStore.set(id, item);
        return item;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const existing = targetsStore.get(where.id);
        if (!existing) return null;
        const updated = { ...existing, ...data };
        targetsStore.set(where.id, updated);
        return updated;
      }),
    },
    targetNote: {
      create: vi.fn(async ({ data }: any) => {
        const note = {
          id: `note-${notesStore.length + 1}`,
          targetId: data.targetId,
          authorId: data.authorId,
          note: data.note,
          createdAt: new Date(),
          author: usersList.find((u) => u.id === data.authorId) || { id: data.authorId, fullName: 'User', role: 'STAFF' },
        };
        notesStore.push(note);
        return note;
      }),
    },
    notification: {
      createMany: vi.fn(async ({ data }: any) => {
        notificationsCreated.push(...data);
        return { count: data.length };
      }),
    },
  },
}));

import { targetRoutes } from '../src/modules/targets/targets.controller';

describe('Phase 3 Targets API: Category/Priority, Admin+Staff validation, Reschedule PATCH, Notes', () => {
  beforeEach(() => {
    targetsStore.clear();
    notesStore.length = 0;
    notificationsCreated.length = 0;
    auditLogs.length = 0;
    currentUser = null;
  });

  async function makeApp() {
    const app = Fastify();
    await targetRoutes(app);
    return app;
  }

  it('allows assigning both ADMIN & STAFF, rejects inactive/client IDs and invalid calendar dates', async () => {
    const app = await makeApp();
    currentUser = { id: 'admin-1', fullName: 'Faraz Ahmed', role: 'ADMIN' };

    const futureDue = '2027-02-20';

    // Invalid calendar date
    expect(
      (await app.inject({
        method: 'POST',
        url: '/api/targets',
        payload: { title: 'Bad Date Target', dueDate: '2027-02-30', staffIds: ['staff-1'] },
      })).statusCode,
    ).toBe(400);

    // Reject client or deactivated user
    expect(
      (await app.inject({
        method: 'POST',
        url: '/api/targets',
        payload: { title: 'Bad Assignee', dueDate: futureDue, staffIds: ['client-1'] },
      })).statusCode,
    ).toBe(400);
    expect(
      (await app.inject({
        method: 'POST',
        url: '/api/targets',
        payload: { title: 'Inactive Assignee', dueDate: futureDue, staffIds: ['staff-off'] },
      })).statusCode,
    ).toBe(400);

    // Valid create with ADMIN + STAFF, category, priority, startDate column (no [[START_DATE:]] tag in description)
    const okRes = await app.inject({
      method: 'POST',
      url: '/api/targets',
      payload: {
        title: 'Electrical Coordination',
        description: 'Finalize conduit drops',
        category: 'MEP Coordination',
        priority: 'HIGH',
        startDate: '2027-02-10',
        dueDate: futureDue,
        staffIds: ['staff-1', 'admin-1'],
      },
    });
    expect(okRes.statusCode).toBe(200);
    const created = okRes.json().target;
    expect(created.description).toBe('Finalize conduit drops');
    expect(created.category).toBe('MEP Coordination');
    expect(created.priority).toBe('HIGH');

    // Reschedule via PATCH /api/targets/:id
    const badWhitespaceTitle = await app.inject({
      method: 'PATCH',
      url: `/api/targets/${created.id}`,
      payload: { title: '   ' },
    });
    expect(badWhitespaceTitle.statusCode).toBe(400);

    const badBeforeStart = await app.inject({
      method: 'PATCH',
      url: `/api/targets/${created.id}`,
      payload: { dueDate: '2027-02-05' },
    });
    expect(badBeforeStart.statusCode).toBe(400);

    const badResched = await app.inject({
      method: 'PATCH',
      url: `/api/targets/${created.id}`,
      payload: { dueDate: '2020-01-01' },
    });
    expect(badResched.statusCode).toBe(400);

    const okResched = await app.inject({
      method: 'PATCH',
      url: `/api/targets/${created.id}`,
      payload: { dueDate: '2027-03-01' },
    });
    expect(okResched.statusCode).toBe(200);
    expect(auditLogs.some((l) => l.action === 'RESCHEDULE_TARGET')).toBe(true);

    // Staff cannot reschedule
    currentUser = { id: 'staff-1', fullName: 'Adnan', role: 'STAFF' };
    expect(
      (await app.inject({
        method: 'PATCH',
        url: `/api/targets/${created.id}`,
        payload: { dueDate: '2027-03-10' },
      })).statusCode,
    ).toBe(403);

    // Assigned Staff can add note; empty note rejected 400
    expect(
      (await app.inject({
        method: 'POST',
        url: `/api/targets/${created.id}/notes`,
        payload: { note: '   ' },
      })).statusCode,
    ).toBe(400);

    const noteRes = await app.inject({
      method: 'POST',
      url: `/api/targets/${created.id}/notes`,
      payload: { note: 'Checking duct sleeves with MEP today.' },
    });
    expect(noteRes.statusCode).toBe(200);
    expect(noteRes.json().note.note).toBe('Checking duct sleeves with MEP today.');

    // Client forbidden from notes
    currentUser = { id: 'client-1', fullName: 'Client A', role: 'CLIENT_LEADER' };
    expect(
      (await app.inject({
        method: 'POST',
        url: `/api/targets/${created.id}/notes`,
        payload: { note: 'Sneaky note' },
      })).statusCode,
    ).toBe(403);

    await app.close();
  });
});
