import Fastify from 'fastify';
import { Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  canUserReadAnnouncement,
  normalizeAnnouncementProjectIds,
} from '../src/modules/announcements/announcements.service';

const mocks = vi.hoisted(() => ({
  currentUser: null as any,
  announcementFindMany: vi.fn(),
  announcementFindUnique: vi.fn(),
  announcementCreate: vi.fn(),
  announcementUpdate: vi.fn(),
  studioPolicyFindMany: vi.fn(),
  projectFindMany: vi.fn(),
  userFindMany: vi.fn(),
  notificationCreateMany: vi.fn(),
  enqueueBatchPushNotifications: vi.fn(),
  recordAuditLog: vi.fn(),
  storageReadFile: vi.fn(),
}));

vi.mock('../src/lib/auth-guard', () => ({
  resolveUserFromRequest: vi.fn(async () => mocks.currentUser),
}));

vi.mock('../src/lib/prisma', () => ({
  prisma: {
    announcement: {
      findMany: mocks.announcementFindMany,
      findUnique: mocks.announcementFindUnique,
      create: mocks.announcementCreate,
      update: mocks.announcementUpdate,
    },
    studioPolicy: {
      findMany: mocks.studioPolicyFindMany,
    },
    project: {
      findMany: mocks.projectFindMany,
    },
    user: {
      findMany: mocks.userFindMany,
    },
    notification: {
      createMany: mocks.notificationCreateMany,
    },
  },
}));

vi.mock('../src/lib/queue.service', () => ({
  notificationQueueService: {
    enqueueBatchPushNotifications: mocks.enqueueBatchPushNotifications,
  },
}));

vi.mock('../src/lib/audit.service', () => ({
  recordAuditLog: mocks.recordAuditLog,
}));

vi.mock('../src/services/storage.service', () => ({
  storageService: {
    readFile: mocks.storageReadFile,
    saveFile: vi.fn(),
  },
}));

import { announcementRoutes } from '../src/modules/announcements/announcements.controller';

describe('Project-Scoped Announcements', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.currentUser = null;
    mocks.studioPolicyFindMany.mockResolvedValue([]);
    mocks.projectFindMany.mockResolvedValue([]);
    mocks.userFindMany.mockResolvedValue([]);
    mocks.notificationCreateMany.mockResolvedValue({ count: 0 });
    mocks.enqueueBatchPushNotifications.mockResolvedValue(undefined);
    mocks.recordAuditLog.mockResolvedValue(undefined);
  });

  describe('Service Helpers', () => {
    it('normalizes and deduplicates non-empty trimmed projectIds', () => {
      expect(normalizeAnnouncementProjectIds(undefined)).toEqual([]);
      expect(normalizeAnnouncementProjectIds(null)).toEqual([]);
      expect(normalizeAnnouncementProjectIds('proj-antilla')).toEqual([]);
      expect(
        normalizeAnnouncementProjectIds([' proj-antilla ', '', '   ', 'proj-antilla', 'proj-other', 123]),
      ).toEqual(['proj-antilla', 'proj-other']);
    });

    it('allows studio-wide announcements (projectIds: []) for matching roles across all projects', () => {
      expect(canUserReadAnnouncement('CLIENT_LEADER', 'CLIENT_LEADERS', ['CLIENT_LEADERS'], [], ['proj-other'])).toBe(true);
      expect(canUserReadAnnouncement('STAFF', 'ALL', ['ALL'], null, [])).toBe(true);
      expect(canUserReadAnnouncement('STAFF', 'CLIENT_LEADERS', ['CLIENT_LEADERS'], [], ['proj-antilla'])).toBe(false);
    });

    it('restricts project-scoped announcements to matching role AND assigned project (Admin always allowed)', () => {
      const scoped = ['proj-antilla'];
      const audiences = ['CLIENT_LEADERS'];

      expect(canUserReadAnnouncement('CLIENT_LEADER', 'CLIENT_LEADERS', audiences, scoped, ['proj-antilla'])).toBe(true);
      expect(canUserReadAnnouncement('STAFF', 'CLIENT_LEADERS', audiences, scoped, ['proj-antilla'])).toBe(false);
      expect(canUserReadAnnouncement('CLIENT_LEADER', 'CLIENT_LEADERS', audiences, scoped, ['proj-other'])).toBe(false);
      expect(canUserReadAnnouncement('CLIENT_LEADER', 'CLIENT_LEADERS', audiences, scoped, [])).toBe(false);
      expect(canUserReadAnnouncement('ADMIN', 'CLIENT_LEADERS', audiences, scoped, [])).toBe(true);
    });
  });

  describe('HTTP Routes: GET /api/announcements & GET /api/announcements/file', () => {
    const studioWideAnnouncement = {
      id: 'ann-studio',
      title: 'Studio Holiday',
      body: 'Closed on Friday',
      audience: 'ALL',
      audiences: ['ALL'],
      projectIds: null,
      attachments: [],
      isWithdrawn: false,
      publisherName: 'Studio Admin',
      publisherRole: 'ADMIN',
      createdAt: new Date('2026-12-01T10:00:00Z'),
      updatedAt: new Date('2026-12-01T10:00:00Z'),
    };

    const antillaScopedAnnouncement = {
      id: 'ann-antilla',
      title: 'Antilla Site Visit',
      body: 'Client leader walkthrough',
      audience: 'CLIENT_LEADERS',
      audiences: ['CLIENT_LEADERS'],
      projectIds: ['proj-antilla'],
      attachments: [
        {
          key: 'announcements/1733900000_antilla_brief.pdf',
          name: 'antilla_brief.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 1024,
        },
      ],
      isWithdrawn: false,
      publisherName: 'Studio Admin',
      publisherRole: 'ADMIN',
      createdAt: new Date('2026-12-02T10:00:00Z'),
      updatedAt: new Date('2026-12-02T10:00:00Z'),
    };

    it('filters GET /api/announcements by role and projectIds and enriches assignedProjects', async () => {
      mocks.announcementFindMany.mockResolvedValue([antillaScopedAnnouncement, studioWideAnnouncement]);
      mocks.projectFindMany.mockResolvedValue([
        { id: 'proj-antilla', projectCode: 'ANT-01', name: 'Antilla Tower' },
      ]);

      const app = Fastify();
      await app.register(announcementRoutes);

      try {
        // 1. CLIENT_LEADER on proj-antilla sees both studio-wide and Antilla-scoped announcements
        mocks.currentUser = {
          id: 'u-leader-antilla',
          role: 'CLIENT_LEADER',
          assignedProjects: [{ id: 'ap-1', projectId: 'proj-antilla' }],
        };
        const resLeaderAntilla = await app.inject({ method: 'GET', url: '/api/announcements' });
        expect(resLeaderAntilla.statusCode).toBe(200);
        const bodyLeaderAntilla = resLeaderAntilla.json();
        expect(bodyLeaderAntilla.map((a: any) => a.id)).toEqual(['ann-antilla', 'ann-studio']);
        expect(bodyLeaderAntilla[0].projectIds).toEqual(['proj-antilla']);
        expect(bodyLeaderAntilla[0].assignedProjects).toEqual([
          { id: 'proj-antilla', projectCode: 'ANT-01', name: 'Antilla Tower' },
        ]);
        expect(bodyLeaderAntilla[1].projectIds).toEqual([]);
        expect(bodyLeaderAntilla[1].assignedProjects).toEqual([]);

        // 2. STAFF on proj-antilla sees ONLY studio-wide (audience mismatch on ann-antilla)
        mocks.currentUser = {
          id: 'u-staff-antilla',
          role: 'STAFF',
          assignedProjects: [{ id: 'ap-2', projectId: 'proj-antilla' }],
        };
        const resStaffAntilla = await app.inject({ method: 'GET', url: '/api/announcements' });
        expect(resStaffAntilla.statusCode).toBe(200);
        expect(resStaffAntilla.json().map((a: any) => a.id)).toEqual(['ann-studio']);

        // 3. CLIENT_LEADER on proj-other sees ONLY studio-wide (project mismatch on ann-antilla)
        mocks.currentUser = {
          id: 'u-leader-other',
          role: 'CLIENT_LEADER',
          assignedProjects: [{ id: 'ap-3', projectId: 'proj-other' }],
        };
        const resLeaderOther = await app.inject({ method: 'GET', url: '/api/announcements' });
        expect(resLeaderOther.statusCode).toBe(200);
        expect(resLeaderOther.json().map((a: any) => a.id)).toEqual(['ann-studio']);

        // 4. ADMIN always sees all announcements even with no assignedProjects
        mocks.currentUser = {
          id: 'u-admin',
          role: 'ADMIN',
          assignedProjects: [],
        };
        const resAdmin = await app.inject({ method: 'GET', url: '/api/announcements' });
        expect(resAdmin.statusCode).toBe(200);
        expect(resAdmin.json().map((a: any) => a.id)).toEqual(['ann-antilla', 'ann-studio']);
      } finally {
        await app.close();
      }
    });

    it('IDOR: GET /api/announcements/file blocks CLIENT_LEADER on proj-other with 403 and allows proj-antilla', async () => {
      mocks.announcementFindMany.mockResolvedValue([antillaScopedAnnouncement]);
      mocks.storageReadFile.mockResolvedValue(Buffer.from('%PDF-1.4 mock'));

      const app = Fastify();
      await app.register(announcementRoutes);
      const fileKey = 'announcements/1733900000_antilla_brief.pdf';

      try {
        // Blocked: CLIENT_LEADER on proj-other
        mocks.currentUser = {
          id: 'u-leader-other',
          role: 'CLIENT_LEADER',
          assignedProjects: [{ id: 'ap-3', projectId: 'proj-other' }],
        };
        const resForbidden = await app.inject({
          method: 'GET',
          url: `/api/announcements/file?key=${encodeURIComponent(fileKey)}`,
        });
        expect(resForbidden.statusCode).toBe(403);
        expect(mocks.storageReadFile).not.toHaveBeenCalled();

        // Allowed: CLIENT_LEADER on proj-antilla
        mocks.currentUser = {
          id: 'u-leader-antilla',
          role: 'CLIENT_LEADER',
          assignedProjects: [{ id: 'ap-1', projectId: 'proj-antilla' }],
        };
        const resAllowed = await app.inject({
          method: 'GET',
          url: `/api/announcements/file?key=${encodeURIComponent(fileKey)}`,
        });
        expect(resAllowed.statusCode).toBe(200);
        expect(mocks.storageReadFile).toHaveBeenCalledWith(fileKey);
      } finally {
        await app.close();
      }
    });
  });

  describe('HTTP Routes: POST & PATCH /api/announcements', () => {
    it('POST /api/announcements scopes notifications & push to ADMINs + users assigned to proj-antilla', async () => {
      mocks.currentUser = {
        id: 'u-admin',
        fullName: 'Studio Admin',
        role: 'ADMIN',
        assignedProjects: [],
      };
      mocks.announcementCreate.mockResolvedValue({
        id: 'ann-new',
        title: 'Antilla Milestone',
        body: 'Slab casting tomorrow',
        audience: 'CLIENT_LEADERS',
        audiences: ['CLIENT_LEADERS'],
        projectIds: ['proj-antilla'],
        attachments: null,
        publisherId: 'u-admin',
        publisherName: 'Studio Admin',
        publisherRole: 'ADMIN',
        isWithdrawn: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      mocks.userFindMany.mockResolvedValue([
        { id: 'u-admin' },
        { id: 'u-leader-antilla' },
      ]);

      const app = Fastify();
      await app.register(announcementRoutes);

      try {
        const res = await app.inject({
          method: 'POST',
          url: '/api/announcements',
          payload: {
            title: 'Antilla Milestone',
            body: 'Slab casting tomorrow',
            audiences: ['CLIENT_LEADERS'],
            projectIds: ['proj-antilla', ' proj-antilla '],
          },
        });

        expect(res.statusCode).toBe(200);
        expect(mocks.announcementCreate).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              projectIds: ['proj-antilla'],
            }),
          }),
        );

        // Verify prisma.user.findMany scopes non-Admin recipients to assignedProjects in ['proj-antilla']
        expect(mocks.userFindMany).toHaveBeenCalledWith({
          where: {
            status: 'ACTIVE',
            OR: [
              { role: 'ADMIN' },
              {
                role: { in: ['CLIENT_LEADER'] },
                assignedProjects: { some: { projectId: { in: ['proj-antilla'] } } },
              },
            ],
          },
          select: { id: true },
        });

        expect(mocks.notificationCreateMany).toHaveBeenCalledWith({
          data: expect.arrayContaining([
            expect.objectContaining({ recipientId: 'u-admin' }),
            expect.objectContaining({ recipientId: 'u-leader-antilla' }),
          ]),
        });
        expect(mocks.notificationCreateMany.mock.calls[0][0].data).toHaveLength(2);

        expect(mocks.enqueueBatchPushNotifications).toHaveBeenCalledWith(
          expect.arrayContaining([
            expect.objectContaining({ recipientId: 'u-admin' }),
            expect.objectContaining({ recipientId: 'u-leader-antilla' }),
          ]),
        );
        expect(mocks.enqueueBatchPushNotifications.mock.calls[0][0]).toHaveLength(2);
      } finally {
        await app.close();
      }
    });

    it('POST & PATCH /api/announcements store Prisma.DbNull when projectIds is empty', async () => {
      mocks.currentUser = {
        id: 'u-admin',
        fullName: 'Studio Admin',
        role: 'ADMIN',
        assignedProjects: [],
      };
      mocks.announcementCreate.mockResolvedValue({
        id: 'ann-studio-2',
        title: 'Studio Update',
        body: null,
        audience: 'ALL',
        audiences: ['ALL'],
        projectIds: null,
        publisherId: 'u-admin',
        publisherName: 'Studio Admin',
        publisherRole: 'ADMIN',
        isWithdrawn: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      mocks.announcementFindUnique.mockResolvedValue({
        id: 'ann-studio-2',
        title: 'Studio Update',
        audience: 'ALL',
        isWithdrawn: false,
      });
      mocks.announcementUpdate.mockResolvedValue({
        id: 'ann-studio-2',
        title: 'Studio Update',
        audience: 'ALL',
        projectIds: ['proj-antilla'],
        isWithdrawn: false,
      });

      const app = Fastify();
      await app.register(announcementRoutes);

      try {
        const createRes = await app.inject({
          method: 'POST',
          url: '/api/announcements',
          payload: {
            title: 'Studio Update',
            projectIds: [],
          },
        });
        expect(createRes.statusCode).toBe(200);
        expect(mocks.announcementCreate).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              projectIds: Prisma.DbNull,
            }),
          }),
        );

        const patchRes = await app.inject({
          method: 'PATCH',
          url: '/api/announcements/ann-studio-2',
          payload: {
            projectIds: ['proj-antilla'],
          },
        });
        expect(patchRes.statusCode).toBe(200);
        expect(mocks.announcementUpdate).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              projectIds: ['proj-antilla'],
            }),
          }),
        );

        const clearRes = await app.inject({
          method: 'PATCH',
          url: '/api/announcements/ann-studio-2',
          payload: {
            projectIds: [],
          },
        });
        expect(clearRes.statusCode).toBe(200);
        expect(mocks.announcementUpdate).toHaveBeenLastCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              projectIds: Prisma.DbNull,
            }),
          }),
        );
      } finally {
        await app.close();
      }
    });
  });
});
