import Fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const foldersStore: any[] = [];
const docsStore: any[] = [];
let activeUser: any = null;

vi.mock('../src/lib/auth-guard', () => ({
  resolveUserFromRequest: vi.fn(async () => activeUser),
  userHasProjectAccess: vi.fn(() => true),
}));

vi.mock('../src/lib/audit.service', () => ({
  recordAuditLog: vi.fn(async () => undefined),
}));

vi.mock('../src/services/storage.service', () => ({
  storageService: {
    generatePresignedUploadUrl: vi.fn(async (code: string, name: string) => ({
      uploadUrl: '/api/vault/upload-bytes',
      fileKey: `projects/${code}/${Date.now()}_${name}`,
    })),
    readFile: vi.fn(async () => Buffer.from('fake-media-bytes')),
    saveFile: vi.fn(async (_k: string, buf: Buffer) => ({ sizeBytes: buf.length })),
  },
}));

vi.mock('../src/modules/vault/vault.service', () => ({
  vaultService: {
    prepareUpload: vi.fn(async (code: string, name: string) => ({
      uploadUrl: '/api/vault/upload-bytes',
      fileKey: `projects/${code}/${Date.now()}_${name}`,
    })),
  },
  isAllowedFileType: vi.fn((n: string) => /\.(pdf|dwg|png|jpg|jpeg|webp)$/i.test(n)),
  getDownloadAccess: vi.fn(() => 'VIEW_AND_DOWNLOAD'),
}));

vi.mock('../src/lib/prisma', () => ({
  prisma: {
    studioSetting: {
      findUnique: vi.fn(async () => ({ maxFileSizeMb: 50, allowedExtensions: 'pdf,dwg,png,jpg,jpeg,webp' })),
    },
    project: {
      findFirst: vi.fn(async () => ({
        id: 'proj-1',
        projectCode: 'AF-VILLA',
        status: 'ACTIVE',
        allowClientDownloads: 'VIEW_AND_DOWNLOAD',
        folders: foldersStore.map((f) => ({
          ...f,
          documents: docsStore.filter((d) => d.folderId === f.id),
          permissions: [],
        })),
      })),
    },
    projectFolder: {
      create: vi.fn(async ({ data }: any) => {
        const f = { id: `fld-${foldersStore.length + 1}`, ...data };
        foldersStore.push(f);
        return f;
      }),
    },
    projectDocument: {
      create: vi.fn(async ({ data }: any) => {
        const d = { id: `doc-${docsStore.length + 1}`, ...data, createdAt: new Date(), uploader: { id: 'admin-1', fullName: 'Admin', role: 'ADMIN' } };
        docsStore.push(d);
        return d;
      }),
      findUnique: vi.fn(async ({ where }: any) => {
        const d = docsStore.find((x) => x.id === where.id);
        if (!d) return null;
        return {
          ...d,
          project: { id: 'proj-1', status: 'ACTIVE', allowClientDownloads: 'VIEW_AND_DOWNLOAD' },
          folder: { ...foldersStore.find((f) => f.id === d.folderId), permissions: [] },
        };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const idx = docsStore.findIndex((d) => d.id === where.id);
        docsStore[idx] = { ...docsStore[idx], ...data };
        return docsStore[idx];
      }),
      delete: vi.fn(async ({ where }: any) => {
        const idx = docsStore.findIndex((d) => d.id === where.id);
        return docsStore.splice(idx, 1)[0];
      }),
    },
  },
}));

import { vaultRoutes } from '../src/modules/vault/vault.controller';

describe('Admin-Only Site Photos Folder RBAC, Video Support & Quick Rename/Delete', () => {
  beforeEach(() => {
    foldersStore.length = 0;
    docsStore.length = 0;
    foldersStore.push(
      {
        id: 'fld-1',
        projectId: 'proj-1',
        categoryCode: '01_SITE_DRGS',
        folderName: '01 Site Drawings',
        phaseGroup: 'CONCEPT',
        displayOrder: 1,
        isCounted: true,
        isCustom: false,
        isPhaseRoot: false,
      },
      {
        id: 'fld-site-photos',
        projectId: 'proj-1',
        categoryCode: '17_SITE_PHOTOS',
        folderName: 'Site Photos',
        phaseGroup: 'SITE_PHOTOS',
        displayOrder: 17,
        isCounted: false,
        isCustom: false,
        isPhaseRoot: false,
      },
    );
    activeUser = { id: 'admin-1', fullName: 'Admin', role: 'ADMIN' };
  });

  it('shows Site Photos ONLY to ADMIN and completely hides it from STAFF and CLIENTS', async () => {
    const app = Fastify();
    await vaultRoutes(app);

    // Admin sees 17_SITE_PHOTOS
    const adminRes = await app.inject({ method: 'GET', url: '/api/vault/projects/AF-VILLA/documents' });
    expect(adminRes.statusCode).toBe(200);
    expect(adminRes.json().folders.some((f: any) => f.categoryCode === '17_SITE_PHOTOS')).toBe(true);

    // Staff, Client Leader, Client Viewer NEVER see 17_SITE_PHOTOS
    for (const role of ['STAFF', 'CLIENT_LEADER', 'CLIENT_VIEWER']) {
      activeUser = { id: `u-${role}`, fullName: role, role };
      const res = await app.inject({ method: 'GET', url: '/api/vault/projects/AF-VILLA/documents' });
      expect(res.statusCode).toBe(200);
      expect(res.json().folders.some((f: any) => f.categoryCode === '17_SITE_PHOTOS')).toBe(false);
    }

    await app.close();
  });

  it('allows Admin to upload 50 MB video, blocks >50 MB & non-Admins, and supports quick rename/delete without reason', async () => {
    const app = Fastify();
    await vaultRoutes(app);

    // Non-admin upload blocked (403)
    activeUser = { id: 'staff-1', fullName: 'Staff', role: 'STAFF' };
    const staffUpload = await app.inject({
      method: 'POST',
      url: '/api/vault/presigned-upload',
      payload: {
        projectCode: 'AF-VILLA',
        filename: 'site_walkthrough.mp4',
        categoryCode: '17_SITE_PHOTOS',
        fileSizeBytes: 1024 * 1024,
        createDocument: true,
      },
    });
    expect(staffUpload.statusCode).toBe(403);

    // Admin > 50 MB blocked (400)
    activeUser = { id: 'admin-1', fullName: 'Admin', role: 'ADMIN' };
    const tooBig = await app.inject({
      method: 'POST',
      url: '/api/vault/presigned-upload',
      payload: {
        projectCode: 'AF-VILLA',
        filename: 'huge.mp4',
        categoryCode: '17_SITE_PHOTOS',
        fileSizeBytes: 51 * 1024 * 1024,
        createDocument: true,
      },
    });
    expect(tooBig.statusCode).toBe(400);

    // Admin uploads <= 50 MB video (200)
    const okVideo = await app.inject({
      method: 'POST',
      url: '/api/vault/presigned-upload',
      payload: {
        projectCode: 'AF-VILLA',
        filename: 'site_walkthrough.mp4',
        categoryCode: '17_SITE_PHOTOS',
        fileSizeBytes: 10 * 1024 * 1024,
        createDocument: true,
      },
    });
    expect(okVideo.statusCode).toBe(200);
    const docId = okVideo.json().documentId;

    // Staff blocked from streaming/downloading Site Photos file (403)
    activeUser = { id: 'staff-1', fullName: 'Staff', role: 'STAFF' };
    const staffStream = await app.inject({ method: 'GET', url: `/api/vault/document/${docId}/content` });
    expect(staffStream.statusCode).toBe(403);

    // Admin can stream/download (200)
    activeUser = { id: 'admin-1', fullName: 'Admin', role: 'ADMIN' };
    const adminStream = await app.inject({ method: 'GET', url: `/api/vault/document/${docId}/content?download=1` });
    expect(adminStream.statusCode).toBe(200);

    // Admin Quick Rename WITHOUT reason (200)
    const quickRename = await app.inject({
      method: 'PATCH',
      url: `/api/vault/document/${docId}/rename`,
      payload: { fileName: 'walkthrough_day2.mp4' },
    });
    expect(quickRename.statusCode).toBe(200);
    expect(quickRename.json().document.fileName).toBe('walkthrough_day2.mp4');

    // Admin Quick Delete WITHOUT reason (200)
    const quickDelete = await app.inject({
      method: 'DELETE',
      url: `/api/vault/document/${docId}`,
    });
    expect(quickDelete.statusCode).toBe(200);

    await app.close();
  });
});
