import Fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface MockUser {
  id: string;
  username: string;
  fullName: string;
  role: 'ADMIN' | 'STAFF' | 'CLIENT_LEADER' | 'CLIENT_VIEWER';
  status: 'ACTIVE' | 'DEACTIVATED';
  isMainAdmin: boolean;
  setupToken: string | null;
  setupTokenExpiresAt: Date | null;
}

const usersStore: MockUser[] = [];
let activeActor: MockUser | null = null;

vi.mock('../src/lib/auth-guard', () => ({
  resolveUserFromRequest: vi.fn(async () => activeActor),
  userHasProjectAccess: vi.fn(() => true),
}));

vi.mock('../src/lib/audit.service', () => ({
  recordAuditLog: vi.fn(async () => undefined),
}));

vi.mock('../src/lib/prisma', () => ({
  prisma: {
    user: {
      count: vi.fn(async ({ where }: any) => {
        return usersStore.filter((u) => {
          if (where?.role && u.role !== where.role) return false;
          if (where?.status && u.status !== where.status) return false;
          return true;
        }).length;
      }),
      findUnique: vi.fn(async ({ where }: any) => {
        return usersStore.find((u) => u.id === where?.id) || null;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const idx = usersStore.findIndex((u) => u.id === where?.id);
        if (idx === -1) return null;
        usersStore[idx] = { ...usersStore[idx], ...data };
        return usersStore[idx];
      }),
    },
  },
}));

import { authRoutes, isMainAdminAccount } from '../src/modules/auth/auth.controller';

describe('Seeded Admin Protection & Account Deletion RBAC', () => {
  const seededMainAdmin: MockUser = {
    id: 'u-main',
    username: 'farazbhai',
    fullName: 'Faraz Bhai',
    role: 'ADMIN',
    status: 'ACTIVE',
    isMainAdmin: true,
    setupToken: null,
    setupTokenExpiresAt: null,
  };
  const adminB: MockUser = {
    id: 'u-admin-b',
    username: 'admin_b',
    fullName: 'Admin B',
    role: 'ADMIN',
    status: 'ACTIVE',
    isMainAdmin: false,
    setupToken: null,
    setupTokenExpiresAt: null,
  };
  const adminC: MockUser = {
    id: 'u-admin-c',
    username: 'admin_c',
    fullName: 'Admin C',
    role: 'ADMIN',
    status: 'ACTIVE',
    isMainAdmin: false,
    setupToken: null,
    setupTokenExpiresAt: null,
  };
  const staffUser: MockUser = {
    id: 'u-staff',
    username: 'staff_1',
    fullName: 'Staff One',
    role: 'STAFF',
    status: 'ACTIVE',
    isMainAdmin: false,
    setupToken: null,
    setupTokenExpiresAt: null,
  };
  const leaderUser: MockUser = {
    id: 'u-leader',
    username: 'leader_1',
    fullName: 'Client Leader',
    role: 'CLIENT_LEADER',
    status: 'ACTIVE',
    isMainAdmin: false,
    setupToken: null,
    setupTokenExpiresAt: null,
  };
  const viewerUser: MockUser = {
    id: 'u-viewer',
    username: 'viewer_1',
    fullName: 'Client Viewer',
    role: 'CLIENT_VIEWER',
    status: 'ACTIVE',
    isMainAdmin: false,
    setupToken: null,
    setupTokenExpiresAt: null,
  };

  beforeEach(() => {
    usersStore.length = 0;
    usersStore.push(
      { ...seededMainAdmin },
      { ...adminB },
      { ...adminC },
      { ...staffUser },
      { ...leaderUser },
      { ...viewerUser },
    );
    activeActor = null;
  });

  it('isMainAdminAccount protects any seeded Admin regardless of username (e.g., farazbhai)', () => {
    expect(isMainAdminAccount({ username: 'farazbhai', role: 'ADMIN', isMainAdmin: true })).toBe(true);
    expect(isMainAdminAccount({ username: 'admin', role: 'ADMIN', isMainAdmin: false })).toBe(true);
    expect(isMainAdminAccount({ username: 'admin_b', role: 'ADMIN', isMainAdmin: false })).toBe(false);
    expect(isMainAdminAccount({ username: 'farazbhai', role: 'STAFF', isMainAdmin: true })).toBe(false);
  });

  it('allows Staff, Client Leader, Client Viewer, and non-seeded Admin to self-delete, but blocks seeded Admin', async () => {
    const app = Fastify();
    await authRoutes(app);

    // Seeded Main Admin ("farazbhai") is blocked from self-delete
    activeActor = usersStore[0];
    const mainSelf = await app.inject({ method: 'DELETE', url: '/api/auth/me' });
    expect(mainSelf.statusCode).toBe(403);

    // Staff, Client Leader, Client Viewer, and non-seeded Admin B can self-delete
    for (const id of ['u-staff', 'u-leader', 'u-viewer', 'u-admin-b']) {
      activeActor = usersStore.find((u) => u.id === id)!;
      const res = await app.inject({ method: 'DELETE', url: '/api/auth/me' });
      expect(res.statusCode).toBe(200);
      expect(res.json().gracePeriodDays).toBe(15);
    }

    await app.close();
  });

  it('blocks deleting seeded Admin, blocks Admin B from deleting Admin C, and allows Main Admin to delete Admin C', async () => {
    const app = Fastify();
    await authRoutes(app);

    // Admin B cannot delete Seeded Main Admin ("farazbhai")
    activeActor = usersStore.find((u) => u.id === 'u-admin-b')!;
    const delMain = await app.inject({ method: 'DELETE', url: '/api/auth/users/u-main' });
    expect(delMain.statusCode).toBe(403);

    // Admin B cannot delete Admin C
    const delAdminCByB = await app.inject({ method: 'DELETE', url: '/api/auth/users/u-admin-c' });
    expect(delAdminCByB.statusCode).toBe(403);

    // Admin B CAN delete Staff, Client Leader, and Client Viewer
    for (const targetId of ['u-staff', 'u-leader', 'u-viewer']) {
      const res = await app.inject({ method: 'DELETE', url: `/api/auth/users/${targetId}` });
      expect(res.statusCode).toBe(200);
    }

    // Seeded Main Admin ("farazbhai") CAN delete Admin C
    activeActor = usersStore.find((u) => u.id === 'u-main')!;
    const delAdminCByMain = await app.inject({ method: 'DELETE', url: '/api/auth/users/u-admin-c' });
    expect(delAdminCByMain.statusCode).toBe(200);

    await app.close();
  });
});
