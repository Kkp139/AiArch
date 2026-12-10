import Fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const usersStore = [
  {
    id: 'u-admin',
    username: 'farazbhai',
    fullName: 'Faraz Bhai',
    mobile: '+91 98251 00001',
    email: 'admin@studio.in',
    role: 'ADMIN',
    status: 'ACTIVE',
    isMainAdmin: true,
    setupToken: null as string | null,
  },
  {
    id: 'u-staff',
    username: 'staff_1',
    fullName: 'Staff One',
    mobile: '+91 98251 00002',
    email: 'old@studio.in' as string | null,
    role: 'STAFF',
    status: 'ACTIVE',
    isMainAdmin: false,
    setupToken: null as string | null,
  },
];

let activeUser: any = null;

vi.mock('../src/lib/auth-guard', () => ({
  resolveUserFromRequest: vi.fn(async () => activeUser),
  userHasProjectAccess: vi.fn(() => true),
}));

vi.mock('../src/lib/audit.service', () => ({
  recordAuditLog: vi.fn(async () => undefined),
}));

vi.mock('../src/lib/prisma', () => ({
  prisma: {
    user: {
      findUnique: vi.fn(async ({ where }: any) => usersStore.find((u) => u.id === where?.id) || null),
      update: vi.fn(async ({ where, data }: any) => {
        const idx = usersStore.findIndex((u) => u.id === where?.id);
        if (idx === -1) return null;
        usersStore[idx] = { ...usersStore[idx], ...data };
        return usersStore[idx];
      }),
    },
  },
}));

import { authRoutes } from '../src/modules/auth/auth.controller';

describe('User Email Edit & Admin-Only Password Change RBAC', () => {
  beforeEach(() => {
    activeUser = null;
    usersStore[1].email = 'old@studio.in';
  });

  it('allows Admin to update and clear user email, rejects invalid email (400) and non-Admin (403)', async () => {
    const app = Fastify();
    await authRoutes(app);

    // Non-admin blocked
    activeUser = usersStore[1];
    const staffAttempt = await app.inject({
      method: 'PATCH',
      url: '/api/auth/users/u-staff',
      payload: { email: 'new@studio.in' },
    });
    expect(staffAttempt.statusCode).toBe(403);

    // Admin invalid email rejected
    activeUser = usersStore[0];
    const badEmail = await app.inject({
      method: 'PATCH',
      url: '/api/auth/users/u-staff',
      payload: { email: 'not-an-email' },
    });
    expect(badEmail.statusCode).toBe(400);

    // Admin valid email update (lowercased)
    const okEmail = await app.inject({
      method: 'PATCH',
      url: '/api/auth/users/u-staff',
      payload: { email: '  Staff.New@Studio.IN  ' },
    });
    expect(okEmail.statusCode).toBe(200);
    expect(okEmail.json().user.email).toBe('staff.new@studio.in');

    // Admin clear email with empty string -> null
    const clearEmail = await app.inject({
      method: 'PATCH',
      url: '/api/auth/users/u-staff',
      payload: { email: '' },
    });
    expect(clearEmail.statusCode).toBe(200);
    expect(clearEmail.json().user.email).toBeNull();

    await app.close();
  });

  it('blocks Staff, Client Leader, and Client Viewer from changing their own password (403)', async () => {
    const app = Fastify();
    await authRoutes(app);

    const unauth = await app.inject({
      method: 'POST',
      url: '/api/auth/change-password',
      payload: { currentPassword: 'old', newPassword: 'NewPassword123' },
    });
    expect(unauth.statusCode).toBe(401);

    for (const role of ['STAFF', 'CLIENT_LEADER', 'CLIENT_VIEWER']) {
      activeUser = { id: `u-${role}`, role, status: 'ACTIVE' };
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/change-password',
        payload: { currentPassword: 'old', newPassword: 'NewPassword123' },
      });
      expect(res.statusCode).toBe(403);
    }

    await app.close();
  });
});
