import Fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type MockUser = {
  id: string;
  fullName: string;
  role: 'ADMIN' | 'CLIENT_LEADER' | 'CLIENT_VIEWER' | 'STAFF';
  status?: string;
  email?: string;
  assignedProjects?: Array<{ projectId: string }>;
};

type MockMeeting = {
  id: string;
  projectId: string | null;
  bookingDate: Date;
  slot: 'SLOT_12_00_13_30' | 'SLOT_16_00_17_30' | 'SLOT_18_00_19_30';
  type: 'OFFICE_MEETING';
  status: 'REQUESTED' | 'CONFIRMED' | 'REJECTED' | 'RESCHEDULE_PENDING' | 'CANCELLED';
  notes: string | null;
  requestedBy: string;
  approvedBy: string | null;
  hostAdminId: string | null;
  replacesMeetingId: string | null;
  createdAt: Date;
  updatedAt: Date;
};

const users: MockUser[] = [
  { id: 'admin-a', fullName: 'Admin Alpha', role: 'ADMIN', status: 'ACTIVE', email: 'a@studio.test' },
  { id: 'admin-b', fullName: 'Admin Beta', role: 'ADMIN', status: 'ACTIVE', email: 'b@studio.test' },
  { id: 'admin-c', fullName: 'Admin Gamma', role: 'ADMIN', status: 'ACTIVE', email: 'c@studio.test' },
  {
    id: 'client-1',
    fullName: 'Client Leader One',
    role: 'CLIENT_LEADER',
    status: 'ACTIVE',
    email: 'client1@client.test',
    assignedProjects: [{ projectId: 'proj-1' }],
  },
  { id: 'staff-1', fullName: 'Staff One', role: 'STAFF', status: 'ACTIVE' },
  { id: 'viewer-1', fullName: 'Viewer One', role: 'CLIENT_VIEWER', status: 'ACTIVE' },
];

const projects = [
  {
    id: 'proj-1',
    projectCode: 'PRJ-001',
    name: 'Skyline Villa',
    status: 'ACTIVE',
    allowClientMeetings: true,
  },
];

const meetingsStore: MockMeeting[] = [];
const notificationsStore: Array<{
  id: string;
  recipientId: string;
  projectId: string | null;
  category: string;
  title: string;
  message: string;
  deepLink: string;
  createdAt: Date;
}> = [];
const pushJobs: Array<{ recipientId: string; title: string; rawBody: string; projectCode: string }> = [];
const realtimeEvents: Array<{ domain: string; options: any }> = [];

let currentUser: MockUser | null = null;

vi.mock('../src/lib/auth-guard', () => ({
  resolveUserFromRequest: vi.fn(async () => currentUser),
  userHasProjectAccess: vi.fn((user: MockUser, projectId: string) => {
    if (user.role === 'ADMIN') return true;
    return (user.assignedProjects || []).some((ap) => ap.projectId === projectId);
  }),
}));

vi.mock('../src/lib/audit.service', () => ({
  recordAuditLog: vi.fn(async () => undefined),
}));

vi.mock('../src/lib/email.service', () => ({
  sendMeetingConfirmationEmail: vi.fn(async () => undefined),
}));

vi.mock('../src/modules/attendance/holiday.service', () => ({
  findHolidayForDate: vi.fn(async () => null),
}));

vi.mock('../src/lib/queue.service', () => ({
  notificationQueueService: {
    enqueuePushNotification: vi.fn(async (job: any) => {
      pushJobs.push(job);
      return { success: true, enqueued: true, inMemory: true };
    }),
  },
}));

vi.mock('../src/gateway/socket.gateway', () => ({
  emitNotificationToUser: vi.fn(),
  emitRealtimeUpdate: vi.fn((domain: string, options: any) => {
    realtimeEvents.push({ domain, options });
  }),
}));

function hydrateMeeting(m: MockMeeting) {
  const project = m.projectId ? projects.find((p) => p.id === m.projectId) || null : null;
  const requester = users.find((u) => u.id === m.requestedBy) || {
    id: m.requestedBy,
    fullName: 'Unknown',
    role: 'CLIENT_LEADER',
    email: null,
  };
  const approver = m.approvedBy ? users.find((u) => u.id === m.approvedBy) || null : null;
  const hostAdmin = m.hostAdminId ? users.find((u) => u.id === m.hostAdminId) || null : null;
  return {
    ...m,
    project,
    requester,
    approver,
    hostAdmin,
  };
}

vi.mock('../src/lib/prisma', () => ({
  prisma: {
    user: {
      findMany: vi.fn(async ({ where }: any = {}) => {
        return users.filter((u) => {
          if (where?.role && u.role !== where.role) return false;
          if (where?.status && u.status !== where.status) return false;
          if (where?.id?.in && !where.id.in.includes(u.id)) return false;
          return true;
        });
      }),
      findFirst: vi.fn(async () => null),
    },
    project: {
      findFirst: vi.fn(async ({ where }: any) => {
        const orList = where?.OR || [];
        return (
          projects.find((p) =>
            orList.some((cond: any) => (cond.id && p.id === cond.id) || (cond.projectCode && p.projectCode === cond.projectCode)),
          ) || null
        );
      }),
    },
    projectAssignment: {
      findMany: vi.fn(async ({ where }: any) => {
        const projIds: string[] = where?.projectId?.in || [];
        return users
          .filter(
            (u) =>
              u.role === 'CLIENT_LEADER' &&
              (u.assignedProjects || []).some((ap) => projIds.includes(ap.projectId)),
          )
          .map((u) => ({ userId: u.id }));
      }),
    },
    notification: {
      create: vi.fn(async ({ data }: any) => {
        const notif = {
          id: `notif-${notificationsStore.length + 1}`,
          recipientId: data.recipientId,
          projectId: data.projectId ?? null,
          category: data.category,
          title: data.title,
          message: data.message,
          deepLink: data.deepLink || '/meetings',
          createdAt: new Date(),
        };
        notificationsStore.push(notif);
        return notif;
      }),
      createMany: vi.fn(async ({ data }: any) => {
        for (const item of data || []) {
          notificationsStore.push({
            id: `notif-${notificationsStore.length + 1}`,
            recipientId: item.recipientId,
            projectId: item.projectId ?? null,
            category: item.category,
            title: item.title,
            message: item.message,
            deepLink: item.deepLink || '/meetings',
            createdAt: new Date(),
          });
        }
        return { count: (data || []).length };
      }),
    },
    meeting: {
      findMany: vi.fn(async ({ where }: any = {}) => {
        const filtered = meetingsStore.filter((m) => {
          if (where?.id?.not && m.id === where.id.not) return false;
          if (where?.slot && m.slot !== where.slot) return false;
          if (where?.status) {
            if (typeof where.status === 'string' && m.status !== where.status) return false;
            if (where.status?.in && !where.status.in.includes(m.status)) return false;
          }
          if (where?.bookingDate) {
            const mDate = m.bookingDate.toISOString().split('T')[0];
            if (where.bookingDate instanceof Date) {
              if (mDate !== where.bookingDate.toISOString().split('T')[0]) return false;
            } else if (where.bookingDate.gte || where.bookingDate.lte) {
              const gte = where.bookingDate.gte?.toISOString().split('T')[0];
              const lte = where.bookingDate.lte?.toISOString().split('T')[0];
              if (gte && mDate < gte) return false;
              if (lte && mDate > lte) return false;
            }
          }
          if (where?.projectId && m.projectId !== where.projectId) return false;
          if (where?.OR) {
            const matchesOr = where.OR.some((cond: any) => {
              if (cond.requestedBy && m.requestedBy === cond.requestedBy) return true;
              if (cond.projectId?.in && m.projectId && cond.projectId.in.includes(m.projectId)) return true;
              return false;
            });
            if (!matchesOr) return false;
          }
          return true;
        });
        return filtered.map(hydrateMeeting);
      }),
      findUnique: vi.fn(async ({ where }: any) => {
        const found = meetingsStore.find((m) => m.id === where?.id);
        return found ? hydrateMeeting(found) : null;
      }),
      create: vi.fn(async ({ data }: any) => {
        const now = new Date();
        const created: MockMeeting = {
          id: `meet-${meetingsStore.length + 1}`,
          projectId: data.projectId ?? null,
          bookingDate: data.bookingDate,
          slot: data.slot,
          type: data.type || 'OFFICE_MEETING',
          status: data.status || 'REQUESTED',
          notes: data.notes ?? null,
          requestedBy: data.requestedBy,
          approvedBy: data.approvedBy ?? null,
          hostAdminId: data.hostAdminId ?? null,
          replacesMeetingId: data.replacesMeetingId ?? null,
          createdAt: now,
          updatedAt: now,
        };
        meetingsStore.push(created);
        return hydrateMeeting(created);
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const idx = meetingsStore.findIndex((m) => m.id === where?.id);
        if (idx === -1) throw new Error('Meeting not found');
        meetingsStore[idx] = {
          ...meetingsStore[idx],
          ...data,
          updatedAt: new Date(),
        };
        return hydrateMeeting(meetingsStore[idx]);
      }),
    },
    $transaction: vi.fn(async (cb: any) => {
      return cb({
        meeting: {
          update: vi.fn(async ({ where, data }: any) => {
            const idx = meetingsStore.findIndex((m) => m.id === where?.id);
            if (idx === -1) throw new Error('Meeting not found');
            meetingsStore[idx] = {
              ...meetingsStore[idx],
              ...data,
              updatedAt: new Date(),
            };
            return hydrateMeeting(meetingsStore[idx]);
          }),
        },
      });
    }),
  },
}));

import { meetingRoutes } from '../src/modules/meetings/meetings.controller';

function futureDateStr(weekdayIndex: number): string {
  let remaining = Math.max(1, weekdayIndex);
  let d = new Date();
  while (remaining > 0) {
    d = new Date(d.getTime() + 86400000);
    const iso = d.toISOString().split('T')[0];
    const day = new Date(`${iso}T12:00:00Z`).getUTCDay();
    if (day !== 0 && day !== 6) {
      remaining--;
    }
  }
  return d.toISOString().split('T')[0];
}

function nextWeekendDateStr(): string {
  let d = new Date();
  for (let i = 1; i <= 7; i++) {
    d = new Date(d.getTime() + 86400000);
    const iso = d.toISOString().split('T')[0];
    const day = new Date(`${iso}T12:00:00Z`).getUTCDay();
    if (day === 0 || day === 6) return iso;
  }
  return d.toISOString().split('T')[0];
}

describe('Per-Admin Meeting Visibility, Multi-Admin Approval & Busy Slots', () => {
  beforeEach(() => {
    meetingsStore.length = 0;
    notificationsStore.length = 0;
    pushJobs.length = 0;
    realtimeEvents.length = 0;
    currentUser = null;
  });

  async function createTestApp() {
    const app = Fastify();
    await meetingRoutes(app);
    return app;
  }

  it('enforces solo Admin isolation and shared 2-Admin visibility with enriched metadata', async () => {
    const app = await createTestApp();
    const date1 = futureDateStr(2);
    const date2 = futureDateStr(3);

    meetingsStore.push(
      {
        id: 'm-solo-a',
        projectId: 'proj-1',
        bookingDate: new Date(date1),
        slot: 'SLOT_12_00_13_30',
        type: 'OFFICE_MEETING',
        status: 'REQUESTED',
        notes: JSON.stringify({
          agenda: 'Solo A',
          hostAdminIds: ['admin-a'],
          adminApprovals: { 'admin-a': 'PENDING' },
        }),
        requestedBy: 'client-1',
        approvedBy: null,
        hostAdminId: 'admin-a',
        replacesMeetingId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: 'm-solo-b',
        projectId: 'proj-1',
        bookingDate: new Date(date1),
        slot: 'SLOT_16_00_17_30',
        type: 'OFFICE_MEETING',
        status: 'CONFIRMED',
        notes: JSON.stringify({
          agenda: 'Solo B',
          hostAdminIds: ['admin-b'],
        }),
        requestedBy: 'client-1',
        approvedBy: 'admin-b',
        hostAdminId: 'admin-b',
        replacesMeetingId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: 'm-shared-ab',
        projectId: 'proj-1',
        bookingDate: new Date(date2),
        slot: 'SLOT_18_00_19_30',
        type: 'OFFICE_MEETING',
        status: 'REQUESTED',
        notes: JSON.stringify({
          agenda: 'Shared AB',
          hostAdminIds: ['admin-a', 'admin-b'],
          adminApprovals: { 'admin-a': 'APPROVED', 'admin-b': 'PENDING' },
        }),
        requestedBy: 'client-1',
        approvedBy: null,
        hostAdminId: 'admin-a',
        replacesMeetingId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: 'm-legacy',
        projectId: 'proj-1',
        bookingDate: new Date(date2),
        slot: 'SLOT_12_00_13_30',
        type: 'OFFICE_MEETING',
        status: 'CONFIRMED',
        notes: 'Legacy unassigned note',
        requestedBy: 'client-1',
        approvedBy: null,
        hostAdminId: null,
        replacesMeetingId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    );

    // Admin A sees solo-a, shared-ab, legacy (NOT solo-b)
    currentUser = users[0];
    const resA = await app.inject({ method: 'GET', url: '/api/meetings' });
    expect(resA.statusCode).toBe(200);
    const listA = resA.json();
    expect(listA.map((m: any) => m.id)).toEqual(['m-solo-a', 'm-shared-ab', 'm-legacy']);

    const sharedForA = listA.find((m: any) => m.id === 'm-shared-ab');
    expect(sharedForA.hostAdminIds).toEqual(['admin-a', 'admin-b']);
    expect(sharedForA.hostAdminNames).toEqual({
      'admin-a': 'Admin Alpha',
      'admin-b': 'Admin Beta',
    });
    expect(sharedForA.adminApprovals).toEqual({ 'admin-a': 'APPROVED', 'admin-b': 'PENDING' });
    expect(sharedForA.approvalProgress).toEqual({
      approvedCount: 1,
      totalCount: 2,
      pendingAdminIds: ['admin-b'],
      approvedAdminIds: ['admin-a'],
    });
    expect(sharedForA.canCurrentAdminApprove).toBe(false);

    // Admin B sees solo-b, shared-ab, legacy (NOT solo-a)
    currentUser = users[1];
    const resB = await app.inject({ method: 'GET', url: '/api/meetings' });
    expect(resB.statusCode).toBe(200);
    const listB = resB.json();
    expect(listB.map((m: any) => m.id)).toEqual(['m-solo-b', 'm-shared-ab', 'm-legacy']);

    const sharedForB = listB.find((m: any) => m.id === 'm-shared-ab');
    expect(sharedForB.canCurrentAdminApprove).toBe(true);
    const soloB = listB.find((m: any) => m.id === 'm-solo-b');
    expect(soloB.adminApprovals).toEqual({ 'admin-b': 'APPROVED' });
    expect(soloB.canCurrentAdminApprove).toBe(false);

    // Admin C sees only legacy unassigned
    currentUser = users[2];
    const resC = await app.inject({ method: 'GET', url: '/api/meetings' });
    expect(resC.statusCode).toBe(200);
    expect(resC.json().map((m: any) => m.id)).toEqual(['m-legacy']);
  });

  it('GET /api/meetings/busy-slots enforces RBAC and returns anonymized slots with zero leakage', async () => {
    const app = await createTestApp();
    const date1 = futureDateStr(2);

    meetingsStore.push(
      {
        id: 'm-active',
        projectId: 'proj-1',
        bookingDate: new Date(date1),
        slot: 'SLOT_12_00_13_30',
        type: 'OFFICE_MEETING',
        status: 'CONFIRMED',
        notes: JSON.stringify({
          agenda: 'Secret Client Budget Discussion',
          hostAdminIds: ['admin-a', 'admin-b'],
        }),
        requestedBy: 'client-1',
        approvedBy: 'admin-a',
        hostAdminId: 'admin-a',
        replacesMeetingId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: 'm-cancelled',
        projectId: 'proj-1',
        bookingDate: new Date(date1),
        slot: 'SLOT_16_00_17_30',
        type: 'OFFICE_MEETING',
        status: 'CANCELLED',
        notes: JSON.stringify({ hostAdminIds: ['admin-a'] }),
        requestedBy: 'client-1',
        approvedBy: null,
        hostAdminId: 'admin-a',
        replacesMeetingId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    );

    // Unauthenticated -> 401
    expect((await app.inject({ method: 'GET', url: '/api/meetings/busy-slots' })).statusCode).toBe(401);

    // STAFF & CLIENT_VIEWER -> 403
    currentUser = users[4];
    expect((await app.inject({ method: 'GET', url: '/api/meetings/busy-slots' })).statusCode).toBe(403);
    currentUser = users[5];
    expect((await app.inject({ method: 'GET', url: '/api/meetings/busy-slots' })).statusCode).toBe(403);

    // CLIENT_LEADER -> 200 with zero leakage
    currentUser = users[3];
    const res = await app.inject({
      method: 'GET',
      url: `/api/meetings/busy-slots?date=${date1}&hostAdminIds=admin-a`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toEqual({
      busySlots: [{ date: date1, slot: '12:00–12:30', hostAdminId: 'admin-a' }],
    });
    expect(JSON.stringify(body)).not.toContain('Secret Client Budget Discussion');
    expect(JSON.stringify(body)).not.toContain('PRJ-001');
    expect(JSON.stringify(body)).not.toContain('client-1');
  });

  it('CLIENT_LEADER request notifies ONLY selected hosts and requires 2/2 multi-admin approval (1/2 -> 2/2)', async () => {
    const app = await createTestApp();
    const date1 = futureDateStr(3);
    const date2 = futureDateStr(4);

    // Existing confirmed meeting that will be replaced via reschedule later
    meetingsStore.push({
      id: 'm-old',
      projectId: 'proj-1',
      bookingDate: new Date(date1),
      slot: 'SLOT_12_00_13_30',
      type: 'OFFICE_MEETING',
      status: 'CONFIRMED',
      notes: JSON.stringify({ hostAdminIds: ['admin-a', 'admin-b'] }),
      requestedBy: 'client-1',
      approvedBy: 'admin-a',
      hostAdminId: 'admin-a',
      replacesMeetingId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Client requests meeting with admin-a and admin-b (NOT admin-c)
    currentUser = users[3];
    const reqRes = await app.inject({
      method: 'POST',
      url: '/api/meetings/request',
      payload: {
        projectCode: 'PRJ-001',
        bookingDate: date2,
        slot: '16:00–17:30',
        agenda: 'Design Sign-Off',
        hostAdminIds: ['admin-a', 'admin-b'],
      },
    });
    expect(reqRes.statusCode).toBe(200);
    const createdId = reqRes.json().meeting.id;
    expect(reqRes.json().meeting.status).toBe('REQUESTED');

    // Only admin-a and admin-b notified (NOT admin-c)
    const requestRecipients = notificationsStore.map((n) => n.recipientId);
    expect(requestRecipients.sort()).toEqual(['admin-a', 'admin-b']);
    expect(requestRecipients).not.toContain('admin-c');
    expect(pushJobs.map((p) => p.recipientId).sort()).toEqual(['admin-a', 'admin-b']);

    // Unselected Admin C cannot approve -> 403
    currentUser = users[2];
    const unauthApprove = await app.inject({ method: 'POST', url: `/api/meetings/${createdId}/approve` });
    expect(unauthApprove.statusCode).toBe(403);

    // Admin A approves (1/2) -> remains REQUESTED, notifies Admin B + Client Leader
    notificationsStore.length = 0;
    pushJobs.length = 0;
    currentUser = users[0];
    const approve1 = await app.inject({ method: 'POST', url: `/api/meetings/${createdId}/approve` });
    expect(approve1.statusCode).toBe(200);
    const body1 = approve1.json();
    expect(body1.allApproved).toBe(false);
    expect(body1.meeting.status).toBe('REQUESTED');
    expect(body1.approvalProgress).toEqual({
      approvedCount: 1,
      totalCount: 2,
      pendingAdminIds: ['admin-b'],
      approvedAdminIds: ['admin-a'],
    });
    expect(notificationsStore.map((n) => n.recipientId).sort()).toEqual(['admin-b', 'client-1']);
    expect(notificationsStore.every((n) => n.message.includes('1/2 Admin approvals received'))).toBe(true);

    // Admin B approves (2/2) -> becomes CONFIRMED, notifies Client Leader + Admin A
    notificationsStore.length = 0;
    pushJobs.length = 0;
    currentUser = users[1];
    const approve2 = await app.inject({ method: 'POST', url: `/api/meetings/${createdId}/approve` });
    expect(approve2.statusCode).toBe(200);
    const body2 = approve2.json();
    expect(body2.allApproved).toBe(true);
    expect(body2.meeting.status).toBe('CONFIRMED');
    expect(body2.adminApprovals).toEqual({ 'admin-a': 'APPROVED', 'admin-b': 'APPROVED' });
    expect(notificationsStore.map((n) => n.recipientId).sort()).toEqual(['admin-a', 'client-1']);
    expect(notificationsStore.every((n) => n.title === 'Meeting Confirmed')).toBe(true);
  });

  it('ADMIN direct schedule creates CONFIRMED meeting with APPROVED approvals and notifies Client Leader + co-hosts', async () => {
    const app = await createTestApp();
    const date1 = futureDateStr(5);

    currentUser = users[0]; // admin-a
    const res = await app.inject({
      method: 'POST',
      url: '/api/meetings/request',
      payload: {
        projectCode: 'PRJ-001',
        bookingDate: date1,
        slot: '18:00–19:30',
        agenda: 'Direct Studio Sync',
        hostAdminIds: ['admin-a', 'admin-b'],
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().meeting.status).toBe('CONFIRMED');

    const stored = meetingsStore.find((m) => m.id === res.json().meeting.id)!;
    const parsedNotes = JSON.parse(stored.notes!);
    expect(parsedNotes.adminApprovals).toEqual({
      'admin-a': 'APPROVED',
      'admin-b': 'APPROVED',
    });

    // Notifies client-1 and co-host admin-b (not self admin-a, not unrelated admin-c)
    const recipients = notificationsStore.map((n) => n.recipientId).sort();
    expect(recipients).toEqual(['admin-b', 'client-1']);
    expect(pushJobs.map((p) => p.recipientId).sort()).toEqual(['admin-b', 'client-1']);
  });

  it('enforces host authorization on cancel/reschedule and allows 1 host Admin to immediately cancel or reschedule', async () => {
    const app = await createTestApp();
    const date1 = futureDateStr(3);
    const date2 = futureDateStr(4);

    meetingsStore.push({
      id: 'm-shared',
      projectId: 'proj-1',
      bookingDate: new Date(date1),
      slot: 'SLOT_12_00_13_30',
      type: 'OFFICE_MEETING',
      status: 'CONFIRMED',
      notes: JSON.stringify({ hostAdminIds: ['admin-a', 'admin-b'] }),
      requestedBy: 'client-1',
      approvedBy: 'admin-a',
      hostAdminId: 'admin-a',
      replacesMeetingId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Unselected Admin C -> 403 on reschedule and cancel
    currentUser = users[2];
    const reschC = await app.inject({
      method: 'POST',
      url: '/api/meetings/m-shared/reschedule',
      payload: { bookingDate: date2, slot: '16:00–17:30' },
    });
    expect(reschC.statusCode).toBe(403);

    const cancelC = await app.inject({ method: 'POST', url: '/api/meetings/m-shared/cancel' });
    expect(cancelC.statusCode).toBe(403);

    // Host Admin A reschedules -> immediately creates RESCHEDULE_PENDING
    currentUser = users[0];
    const reschA = await app.inject({
      method: 'POST',
      url: '/api/meetings/m-shared/reschedule',
      payload: { bookingDate: date2, slot: '16:00–17:30' },
    });
    expect(reschA.statusCode).toBe(200);
    expect(reschA.json().meeting.status).toBe('RESCHEDULE_PENDING');

    // Host Admin B cancels m-shared -> immediately CANCELLED
    currentUser = users[1];
    const cancelB = await app.inject({ method: 'POST', url: '/api/meetings/m-shared/cancel' });
    expect(cancelB.statusCode).toBe(200);
    expect(cancelB.json().status).toBe('CANCELLED');
    expect(meetingsStore.find((m) => m.id === 'm-shared')?.status).toBe('CANCELLED');
  });

  it('guards duplicate /approve (idempotent at 1/2, 409 on CONFIRMED) and handles /reject RBAC + co-host notification', async () => {
    const app = await createTestApp();
    const date1 = futureDateStr(5);

    meetingsStore.push({
      id: 'm-dup',
      projectId: 'proj-1',
      bookingDate: new Date(date1),
      slot: 'SLOT_10_00_11_30',
      type: 'OFFICE_MEETING',
      status: 'REQUESTED',
      notes: JSON.stringify({ hostAdminIds: ['admin-a', 'admin-b'] }),
      requestedBy: 'client-1',
      approvedBy: null,
      hostAdminId: 'admin-a',
      replacesMeetingId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Admin A approves once -> 1/2
    currentUser = users[0];
    const app1 = await app.inject({ method: 'POST', url: '/api/meetings/m-dup/approve' });
    expect(app1.statusCode).toBe(200);
    expect(app1.json().allApproved).toBe(false);
    const notifCountAfterFirst = notificationsStore.length;

    // Admin A retries approve -> idempotent 200 without duplicate notifications
    const app1Retry = await app.inject({ method: 'POST', url: '/api/meetings/m-dup/approve' });
    expect(app1Retry.statusCode).toBe(200);
    expect(app1Retry.json().alreadyApproved).toBe(true);
    expect(notificationsStore.length).toBe(notifCountAfterFirst);

    // Admin B approves -> CONFIRMED
    currentUser = users[1];
    const app2 = await app.inject({ method: 'POST', url: '/api/meetings/m-dup/approve' });
    expect(app2.statusCode).toBe(200);
    expect(app2.json().allApproved).toBe(true);

    // Approving an already CONFIRMED meeting -> 409
    const appAfterConfirm = await app.inject({ method: 'POST', url: '/api/meetings/m-dup/approve' });
    expect(appAfterConfirm.statusCode).toBe(409);

    // Rejecting a CONFIRMED meeting -> 400
    const rejectConfirmed = await app.inject({
      method: 'POST',
      url: '/api/meetings/m-dup/reject',
      payload: { reason: 'Too late' },
    });
    expect(rejectConfirmed.statusCode).toBe(400);

    // New 2-admin REQUESTED meeting for reject tests
    meetingsStore.push({
      id: 'm-rej',
      projectId: 'proj-1',
      bookingDate: new Date(futureDateStr(6)),
      slot: 'SLOT_12_00_13_30',
      type: 'OFFICE_MEETING',
      status: 'REQUESTED',
      notes: JSON.stringify({ hostAdminIds: ['admin-a', 'admin-b'] }),
      requestedBy: 'client-1',
      approvedBy: null,
      hostAdminId: 'admin-a',
      replacesMeetingId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Unselected Admin C cannot reject -> 403
    currentUser = users[2];
    const rejC = await app.inject({ method: 'POST', url: '/api/meetings/m-rej/reject' });
    expect(rejC.statusCode).toBe(403);

    // Host Admin B rejects -> 200 and notifies client-1 + co-host admin-a
    notificationsStore.length = 0;
    currentUser = users[1];
    const rejB = await app.inject({
      method: 'POST',
      url: '/api/meetings/m-rej/reject',
      payload: { reason: 'Slot unavailable' },
    });
    expect(rejB.statusCode).toBe(200);
    expect(rejB.json().status).toBe('REJECTED');
    expect(notificationsStore.map((n) => n.recipientId).sort()).toEqual(['admin-a', 'client-1']);

    // Already REJECTED -> 400
    const rejAgain = await app.inject({ method: 'POST', url: '/api/meetings/m-rej/reject' });
    expect(rejAgain.statusCode).toBe(400);
  });

  it('enforces per-Admin booking conflict isolation and RESCHEDULE_PENDING quorum before cancelling original', async () => {
    const app = await createTestApp();
    const date1 = futureDateStr(3);
    const date2 = futureDateStr(4);

    // Admin A is CONFIRMED on date1 SLOT_12_00_13_30
    meetingsStore.push({
      id: 'm-orig',
      projectId: 'proj-1',
      bookingDate: new Date(date1),
      slot: 'SLOT_12_00_13_30',
      type: 'OFFICE_MEETING',
      status: 'CONFIRMED',
      notes: JSON.stringify({ hostAdminIds: ['admin-a'] }),
      requestedBy: 'client-1',
      approvedBy: 'admin-a',
      hostAdminId: 'admin-a',
      replacesMeetingId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Client Leader requests same slot with Admin A -> 409 conflict
    currentUser = users[3];
    const conflictReq = await app.inject({
      method: 'POST',
      url: '/api/meetings/request',
      payload: {
        projectCode: 'PRJ-001',
        bookingDate: date1,
        slot: '12:00–13:30',
        type: 'OFFICE_MEETING',
        agenda: 'Should conflict for Admin A',
        hostAdminIds: ['admin-a'],
      },
    });
    expect(conflictReq.statusCode).toBe(409);

    // Client Leader requests SAME slot with Admin B -> 200 OK (isolated per-Admin slots!)
    const okReq = await app.inject({
      method: 'POST',
      url: '/api/meetings/request',
      payload: {
        projectCode: 'PRJ-001',
        bookingDate: date1,
        slot: '12:00–13:30',
        type: 'OFFICE_MEETING',
        agenda: 'Free for Admin B',
        hostAdminIds: ['admin-b'],
      },
    });
    expect(okReq.statusCode).toBe(200);

    // RESCHEDULE_PENDING 2-admin quorum: original stays CONFIRMED at 1/2, CANCELLED only at 2/2
    meetingsStore.push({
      id: 'm-resch-2',
      projectId: 'proj-1',
      bookingDate: new Date(date2),
      slot: 'SLOT_16_00_17_30',
      type: 'OFFICE_MEETING',
      status: 'RESCHEDULE_PENDING',
      notes: JSON.stringify({ hostAdminIds: ['admin-a', 'admin-b'] }),
      requestedBy: 'client-1',
      approvedBy: null,
      hostAdminId: 'admin-a',
      replacesMeetingId: 'm-orig',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    currentUser = users[0];
    const r1 = await app.inject({ method: 'POST', url: '/api/meetings/m-resch-2/approve' });
    expect(r1.statusCode).toBe(200);
    expect(r1.json().allApproved).toBe(false);
    expect(meetingsStore.find((m) => m.id === 'm-orig')?.status).toBe('CONFIRMED');

    currentUser = users[1];
    const r2 = await app.inject({ method: 'POST', url: '/api/meetings/m-resch-2/approve' });
    expect(r2.statusCode).toBe(200);
    expect(r2.json().allApproved).toBe(true);
    expect(meetingsStore.find((m) => m.id === 'm-orig')?.status).toBe('CANCELLED');
  });

  it('blocks CLIENT_LEADER on weekends (while allowing ADMIN) and locks CLIENT_LEADER reschedule/cancel after CONFIRMED', async () => {
    const app = await createTestApp();
    const weekend = nextWeekendDateStr();

    // Client Leader sees all 3 slots as busy on weekend
    currentUser = users[3];
    const busyRes = await app.inject({
      method: 'GET',
      url: `/api/meetings/busy-slots?date=${weekend}&hostAdminIds=admin-a`,
    });
    expect(busyRes.statusCode).toBe(200);
    expect(busyRes.json().busySlots.map((b: any) => b.slot).sort()).toEqual([
      '12:00–12:30',
      '16:00–16:30',
      '18:00–18:30',
    ]);

    // Client Leader request on weekend -> 400
    const clientWknd = await app.inject({
      method: 'POST',
      url: '/api/meetings/request',
      payload: {
        projectCode: 'PRJ-001',
        bookingDate: weekend,
        slot: '12:00–12:30',
        type: 'OFFICE_MEETING',
        agenda: 'Weekend attempt',
        hostAdminIds: ['admin-a'],
      },
    });
    expect(clientWknd.statusCode).toBe(400);

    // Admin CAN schedule on weekend -> 200 CONFIRMED
    currentUser = users[0];
    const adminWknd = await app.inject({
      method: 'POST',
      url: '/api/meetings/request',
      payload: {
        projectCode: 'PRJ-001',
        bookingDate: weekend,
        slot: '12:00–12:30',
        type: 'OFFICE_MEETING',
        agenda: 'Admin weekend session',
        hostAdminIds: ['admin-a'],
      },
    });
    expect(adminWknd.statusCode).toBe(200);
    const confirmedId = adminWknd.json().meeting.id;

    // Client Leader CANNOT reschedule or cancel a CONFIRMED meeting -> 403
    currentUser = users[3];
    const clientResch = await app.inject({
      method: 'POST',
      url: `/api/meetings/${confirmedId}/reschedule`,
      payload: { bookingDate: futureDateStr(2), slot: '16:00–16:30' },
    });
    expect(clientResch.statusCode).toBe(403);

    const clientCancel = await app.inject({
      method: 'POST',
      url: `/api/meetings/${confirmedId}/cancel`,
    });
    expect(clientCancel.statusCode).toBe(403);
  });
});
