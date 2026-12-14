import Fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const attendanceStore: any[] = [];
const regStore: any[] = [];
let activeUser: { id: string; fullName: string; role: string } | null = null;

vi.mock('../src/lib/auth-guard', () => ({
  resolveUserFromRequest: vi.fn(async () => activeUser),
  userHasProjectAccess: vi.fn(() => true),
}));

vi.mock('../src/lib/audit.service', () => ({
  recordAuditLog: vi.fn(async () => undefined),
}));

vi.mock('../src/services/notification.service', () => ({
  createNotificationsForUsers: vi.fn(async () => undefined),
}));

vi.mock('../src/lib/prisma', () => ({
  prisma: {
    holiday: {
      findFirst: vi.fn(async () => null),
    },
    notification: {
      create: vi.fn(async () => ({ id: 'notif-1' })),
    },
    studioSetting: {
      findUnique: vi.fn(async () => ({
        geofenceEnabled: false,
        updateTriggerMode: 'FIXED_SLOTS',
        fixedUpdateSlots: ['10:30 AM - 1:30 PM'],
      })),
    },
    attendanceRegularization: {
      findFirst: vi.fn(async () => null),
      findUnique: vi.fn(async ({ where }: any) => regStore.find((r) => r.id === where.id) || null),
      update: vi.fn(async ({ where, data }: any) => {
        const idx = regStore.findIndex((r) => r.id === where.id);
        if (idx !== -1) regStore[idx] = { ...regStore[idx], ...data };
        return regStore[idx];
      }),
    },
    attendance: {
      findFirst: vi.fn(async ({ where }: any) => {
        return (
          attendanceStore.find((a) => {
            if (where?.userId && a.userId !== where.userId) return false;
            if (where?.clockOutAt === null && a.clockOutAt !== null) return false;
            if (where?.clockInAt?.lt && !(a.clockInAt < where.clockInAt.lt)) return false;
            if (where?.clockInAt?.gte && !(a.clockInAt >= where.clockInAt.gte)) return false;
            if (where?.clockInAt?.lte && !(a.clockInAt <= where.clockInAt.lte)) return false;
            return true;
          }) || null
        );
      }),
      findUnique: vi.fn(async ({ where }: any) => attendanceStore.find((a) => a.id === where.id) || null),
      create: vi.fn(async ({ data }: any) => {
        const created = { id: `att-${attendanceStore.length + 1}`, clockOutAt: null, ...data };
        attendanceStore.push(created);
        return created;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const idx = attendanceStore.findIndex((a) => a.id === where.id);
        if (idx !== -1) attendanceStore[idx] = { ...attendanceStore[idx], ...data };
        return attendanceStore[idx];
      }),
    },
    $transaction: vi.fn(async (cb: any) =>
      cb({
        attendanceRegularization: {
          update: vi.fn(async ({ where, data }: any) => {
            const idx = regStore.findIndex((r) => r.id === where.id);
            if (idx !== -1) regStore[idx] = { ...regStore[idx], ...data };
            return regStore[idx];
          }),
        },
        attendance: {
          findFirst: vi.fn(async ({ where }: any) =>
            attendanceStore.find(
              (a) =>
                a.userId === where.userId &&
                a.clockOutAt === null &&
                a.clockInAt >= where.clockInAt.gte &&
                a.clockInAt <= where.clockInAt.lte,
            ) || null,
          ),
          update: vi.fn(async ({ where, data }: any) => {
            const idx = attendanceStore.findIndex((a) => a.id === where.id);
            if (idx !== -1) attendanceStore[idx] = { ...attendanceStore[idx], ...data };
            return attendanceStore[idx];
          }),
        },
      }),
    ),
  },
}));

import { attendanceRoutes } from '../src/modules/attendance/attendance.controller';

describe('Previous-Day Missing Clock-Out Blocks Next-Day Clock-In', () => {
  beforeEach(() => {
    attendanceStore.length = 0;
    regStore.length = 0;
    activeUser = { id: 'staff-1', fullName: 'Adnan', role: 'STAFF' };
  });

  async function buildApp() {
    const app = Fastify();
    await app.register(attendanceRoutes);
    return app;
  }

  it('N1/N2: blocks today Clock-In (403) when a past day has clockOutAt: null and surfaces it in /status', async () => {
    const app = await buildApp();
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
    attendanceStore.push({
      id: 'att-prev',
      userId: 'staff-1',
      clockInAt: yesterday,
      clockOutAt: null,
    });

    const statusRes = await app.inject({ method: 'GET', url: '/api/attendance/status' });
    expect(statusRes.statusCode).toBe(200);
    expect(statusRes.json().isClockedIn).toBe(false);
    expect(statusRes.json().pendingPreviousSession).toBeTruthy();
    expect(statusRes.json().pendingPreviousSession.id).toBe('att-prev');

    const clockInRes = await app.inject({
      method: 'POST',
      url: '/api/attendance/clock-in',
      payload: { lat: 23.0225, lng: 72.5714 },
    });
    expect(clockInRes.statusCode).toBe(403);
    expect(clockInRes.json().error).toContain('missing Clock-Out');
  });

  it('P1/P3: allows Clock-In once previous session is closed via Approved Regularization', async () => {
    const app = await buildApp();
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    attendanceStore.push({
      id: 'att-old',
      userId: 'staff-1',
      clockInAt: twoDaysAgo,
      clockOutAt: null,
    });
    regStore.push({
      id: 'reg-1',
      userId: 'staff-1',
      attendanceId: null,
      requestType: 'REGULARIZATION',
      targetDate: twoDaysAgo,
      requestedClockIn: null,
      requestedClockOut: new Date(twoDaysAgo.getTime() + 8 * 60 * 60 * 1000),
      reason: 'Forgot to clock out',
      status: 'PENDING',
    });

    // Blocked while open
    const blocked = await app.inject({
      method: 'POST',
      url: '/api/attendance/clock-in',
      payload: { lat: 23.0225, lng: 72.5714 },
    });
    expect(blocked.statusCode).toBe(403);

    // Admin approves MISSED_CLOCK_OUT Regularization -> closes att-old
    activeUser = { id: 'admin-1', fullName: 'Faraz Bhai', role: 'ADMIN' };
    const approveRes = await app.inject({
      method: 'POST',
      url: '/api/attendance/regularizations/reg-1/review',
      payload: { decision: 'APPROVED' },
    });
    expect(approveRes.statusCode).toBe(200);
    expect(attendanceStore[0].clockOutAt).toBeTruthy();

    // Now Staff can clock in today
    activeUser = { id: 'staff-1', fullName: 'Adnan', role: 'STAFF' };
    const statusRes = await app.inject({ method: 'GET', url: '/api/attendance/status' });
    expect(statusRes.json().pendingPreviousSession).toBeNull();

    const okClockIn = await app.inject({
      method: 'POST',
      url: '/api/attendance/clock-in',
      payload: { lat: 23.0225, lng: 72.5714 },
    });
    expect(okClockIn.statusCode).toBe(200);
    expect(okClockIn.json().success).toBe(true);
  });
});
