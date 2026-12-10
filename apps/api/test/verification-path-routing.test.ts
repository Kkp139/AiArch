import Fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const verificationStore: any[] = [];
let activeUser: any = null;

const mockFolders = [
  { id: 'f-1', categoryCode: '01_SITE_DRGS', folderName: '01 Site Drawings & Topographic Layout', phaseGroup: 'CONCEPT' },
  { id: 'f-16', categoryCode: '16_OTHER', folderName: '16 Other Reference & Handover', phaseGroup: 'OTHER' },
];

vi.mock('../src/lib/auth-guard', () => ({
  resolveUserFromRequest: vi.fn(async () => activeUser),
  userHasProjectAccess: vi.fn(() => true),
}));

vi.mock('../src/lib/audit.service', () => ({
  recordAuditLog: vi.fn(async () => undefined),
}));

vi.mock('../src/services/storage.service', () => ({
  storageService: {
    getFileSize: vi.fn(async () => 1024),
  },
}));

vi.mock('../src/lib/prisma', () => ({
  prisma: {
    project: {
      findFirst: vi.fn(async () => ({
        id: 'proj-1',
        projectCode: 'AF-VILLA',
        name: 'Antilla Villa',
        status: 'ACTIVE',
        folders: mockFolders,
      })),
    },
    designVerification: {
      findFirst: vi.fn(async () => null),
      findMany: vi.fn(async () => verificationStore),
      create: vi.fn(async ({ data }: any) => {
        const folder = mockFolders.find((f) => f.id === data.folderId)!;
        const item = {
          id: `ver-${verificationStore.length + 1}`,
          ...data,
          revisionNumber: 1,
          status: 'PENDING_REVIEW',
          createdAt: new Date(),
          updatedAt: new Date(),
          project: { id: 'proj-1', projectCode: 'AF-VILLA', name: 'Antilla Villa' },
          folder,
          submitter: { id: activeUser.id, fullName: activeUser.fullName, role: activeUser.role },
          reviewer: null,
        };
        verificationStore.push(item);
        return item;
      }),
    },
    user: {
      findMany: vi.fn(async () => []),
    },
  },
}));

import { verificationRoutes } from '../src/modules/verification/verification.controller';

describe('Design Verification Folder Path Routing (No Strict Filename Lock)', () => {
  beforeEach(() => {
    verificationStore.length = 0;
    activeUser = {
      id: 'staff-1',
      fullName: 'Staff A',
      role: 'STAFF',
      assignedProjects: [{ projectId: 'proj-1' }],
    };
  });

  it('accepts normal filenames like kamal.pdf and routes strictly to caller-selected folderId (including 16_OTHER)', async () => {
    const app = Fastify();
    await verificationRoutes(app);

    const res1 = await app.inject({
      method: 'POST',
      url: '/api/verification/submit',
      payload: {
        projectId: 'AF-VILLA',
        folderId: '01_SITE_DRGS',
        drawingTitle: 'Kamal Site Plan',
        fileKey: 'projects/AF-VILLA/1700000000_kamal.pdf',
      },
    });
    expect(res1.statusCode).toBe(200);
    expect(res1.json().item.folderId).toBe('f-1');

    // Other fallback folder
    const resOther = await app.inject({
      method: 'POST',
      url: '/api/verification/submit',
      payload: {
        projectId: 'AF-VILLA',
        folderId: '16_OTHER',
        drawingTitle: 'Misc Reference',
        fileKey: 'projects/AF-VILLA/1700000001_notes.pdf',
      },
    });
    expect(resOther.statusCode).toBe(200);
    expect(resOther.json().item.folderId).toBe('f-16');

    // Invalid folderId rejected with 400
    const resInvalid = await app.inject({
      method: 'POST',
      url: '/api/verification/submit',
      payload: {
        projectId: 'AF-VILLA',
        folderId: '99_NON_EXISTENT',
        drawingTitle: 'Bad Path',
        fileKey: 'projects/AF-VILLA/1700000002_bad.pdf',
      },
    });
    expect(resInvalid.statusCode).toBe(400);

    // List includes phaseGroup and categoryCode for Destination Save Path display
    const listRes = await app.inject({ method: 'GET', url: '/api/verification/list' });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json()[0]).toMatchObject({
      categoryCode: '01_SITE_DRGS',
      phaseGroup: 'CONCEPT',
    });

    await app.close();
  });
});
