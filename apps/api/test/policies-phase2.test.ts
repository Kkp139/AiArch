import Fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const policiesStore: any[] = [];
const acksStore: any[] = [];
const usersStore = [
  { id: 'admin-1', role: 'ADMIN', status: 'ACTIVE', assignedProjects: [] },
  { id: 'staff-1', role: 'STAFF', status: 'ACTIVE', assignedProjects: [{ projectId: 'proj-1' }] },
  { id: 'client-1', role: 'CLIENT_LEADER', status: 'ACTIVE', assignedProjects: [{ projectId: 'proj-2' }] },
  { id: 'agency-1', role: 'AGENCY', status: 'ACTIVE', assignedProjects: [{ projectId: 'proj-1' }] },
];
const auditLogs: any[] = [];
const notificationsCreated: any[] = [];
let currentUser: any = null;

vi.mock('../src/lib/auth-guard', () => ({
  resolveUserFromRequest: vi.fn(async () => currentUser),
}));

vi.mock('../src/lib/audit.service', () => ({
  recordAuditLog: vi.fn(async (entry: any) => {
    auditLogs.push(entry);
  }),
}));

vi.mock('../src/lib/queue.service', () => ({
  notificationQueueService: {
    enqueueBatchPushNotifications: vi.fn(async () => ({ success: true, count: 0 })),
  },
}));

vi.mock('../src/lib/prisma', () => ({
  prisma: {
    studioPolicy: {
      findMany: vi.fn(async () =>
        policiesStore.map((p) => ({
          ...p,
          acknowledgments: acksStore.filter((a) => a.policyId === p.id && a.userId === currentUser?.id),
        })),
      ),
      findUnique: vi.fn(async ({ where }: any) => policiesStore.find((p) => p.id === where.id) || null),
      create: vi.fn(async ({ data }: any) => {
        const now = new Date();
        const item = {
          id: `pol-${policiesStore.length + 1}`,
          title: data.title,
          content: data.content ?? null,
          audiences: data.audiences ?? ['ALL'],
          projectIds: data.projectIds === undefined || data.projectIds === null ? null : data.projectIds,
          attachments: data.attachments ?? [],
          publisherId: data.publisherId,
          publisherName: data.publisherName,
          isWithdrawn: false,
          createdAt: now,
          updatedAt: now,
        };
        policiesStore.push(item);
        return item;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const idx = policiesStore.findIndex((p) => p.id === where.id);
        if (idx === -1) return null;
        policiesStore[idx] = { ...policiesStore[idx], ...data, updatedAt: new Date() };
        return policiesStore[idx];
      }),
      delete: vi.fn(async ({ where }: any) => {
        const idx = policiesStore.findIndex((p) => p.id === where.id);
        if (idx === -1) return null;
        const [removed] = policiesStore.splice(idx, 1);
        return removed;
      }),
    },
    policyAcknowledgment: {
      upsert: vi.fn(async ({ create }: any) => {
        const existing = acksStore.find(
          (a) => a.policyId === create.policyId && a.userId === create.userId,
        );
        if (existing) return existing;
        const ack = { id: `ack-${acksStore.length + 1}`, ...create, acknowledgedAt: new Date() };
        acksStore.push(ack);
        return ack;
      }),
    },
    project: {
      findMany: vi.fn(async ({ where }: any) => {
        const all = [
          { id: 'proj-1', projectCode: 'AF-RAS', name: 'Ras Hotel' },
          { id: 'proj-2', projectCode: 'AF-VIL', name: 'Villa Nova' },
        ];
        return where?.id?.in ? all.filter((p) => where.id.in.includes(p.id)) : all;
      }),
    },
    user: {
      findMany: vi.fn(async () => usersStore),
    },
    notification: {
      createMany: vi.fn(async ({ data }: any) => {
        notificationsCreated.push(...data);
        return { count: data.length };
      }),
    },
  },
}));

import { announcementRoutes } from '../src/modules/announcements/announcements.controller';

describe('Policies Phase 2 API (audiences, projectIds, withdraw/republish, delete)', () => {
  beforeEach(() => {
    policiesStore.length = 0;
    acksStore.length = 0;
    auditLogs.length = 0;
    notificationsCreated.length = 0;
    currentUser = null;
  });

  async function makeApp() {
    const app = Fastify();
    await announcementRoutes(app);
    return app;
  }

  it('scopes policies by audience & projectIds and notifies only eligible users', async () => {
    const app = await makeApp();

    currentUser = { id: 'admin-1', fullName: 'Admin', role: 'ADMIN', projectIds: [] };
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/policies',
      payload: {
        title: 'Site Safety Policy',
        content: 'Safety rules for Ras Hotel',
        audiences: ['STAFF', 'AGENCIES'],
        projectIds: ['proj-1'],
      },
    });
    expect(createRes.statusCode).toBe(200);
    const polId = createRes.json().policy.id;

    // Only admin-1, staff-1, and agency-1 should be notified (not client-1)
    expect(notificationsCreated.map((n) => n.recipientId).sort()).toEqual([
      'admin-1',
      'agency-1',
      'staff-1',
    ]);

    // Staff assigned to proj-1 sees policy with resolved project code
    currentUser = { id: 'staff-1', fullName: 'Staff', role: 'STAFF', projectIds: ['proj-1'] };
    const staffList = await app.inject({ method: 'GET', url: '/api/policies' });
    expect(staffList.json()).toHaveLength(1);
    expect(staffList.json()[0].projects[0].projectCode).toBe('AF-RAS');

    // Client leader on proj-2 cannot see or acknowledge it
    currentUser = { id: 'client-1', fullName: 'Client', role: 'CLIENT_LEADER', projectIds: ['proj-2'] };
    const clientList = await app.inject({ method: 'GET', url: '/api/policies' });
    expect(clientList.json()).toHaveLength(0);

    const forbiddenAck = await app.inject({ method: 'POST', url: `/api/policies/${polId}/acknowledge` });
    expect(forbiddenAck.statusCode).toBe(403);

    // Agency on proj-1 sees and can acknowledge it
    currentUser = { id: 'agency-1', fullName: 'Agency', role: 'AGENCY', projectIds: ['proj-1'] };
    const agencyList = await app.inject({ method: 'GET', url: '/api/policies' });
    expect(agencyList.json()).toHaveLength(1);
    const okAck = await app.inject({ method: 'POST', url: `/api/policies/${polId}/acknowledge` });
    expect(okAck.statusCode).toBe(200);

    await app.close();
  });

  it('supports Withdraw, Republish, and Admin-only DELETE with audit logs', async () => {
    const app = await makeApp();

    currentUser = { id: 'admin-1', fullName: 'Admin', role: 'ADMIN', projectIds: [] };
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/policies',
      payload: { title: 'Office Hours Policy', content: '9 AM to 6 PM' },
    });
    const polId = createRes.json().policy.id;

    // Withdraw
    const withdrawRes = await app.inject({ method: 'PATCH', url: `/api/policies/${polId}/withdraw` });
    expect(withdrawRes.statusCode).toBe(200);
    expect(withdrawRes.json().policy.isWithdrawn).toBe(true);

    // Non-admin cannot see or acknowledge withdrawn policy
    currentUser = { id: 'staff-1', fullName: 'Staff', role: 'STAFF', projectIds: [] };
    expect((await app.inject({ method: 'GET', url: '/api/policies' })).json()).toHaveLength(0);
    expect((await app.inject({ method: 'POST', url: `/api/policies/${polId}/acknowledge` })).statusCode).toBe(400);
    expect((await app.inject({ method: 'DELETE', url: `/api/policies/${polId}` })).statusCode).toBe(403);

    // Admin republishes
    currentUser = { id: 'admin-1', fullName: 'Admin', role: 'ADMIN', projectIds: [] };
    const republishRes = await app.inject({
      method: 'PATCH',
      url: `/api/policies/${polId}`,
      payload: { isWithdrawn: false },
    });
    expect(republishRes.statusCode).toBe(200);
    expect(republishRes.json().policy.isWithdrawn).toBe(false);
    expect(auditLogs.some((l) => l.action === 'REPUBLISH_POLICY')).toBe(true);

    // Delete 404 on unknown
    expect((await app.inject({ method: 'DELETE', url: '/api/policies/missing-id' })).statusCode).toBe(404);

    // Delete 200 on existing
    const delRes = await app.inject({ method: 'DELETE', url: `/api/policies/${polId}` });
    expect(delRes.statusCode).toBe(200);
    expect(auditLogs.some((l) => l.action === 'DELETE_POLICY')).toBe(true);
    expect(policiesStore).toHaveLength(0);

    await app.close();
  });
});
