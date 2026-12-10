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

vi.mock('../src/modules/vault/vault.service', () => ({
  vaultService: { prepareUpload: vi.fn(async () => ({ uploadUrl: '/u', fileKey: 'k' })) },
  isAllowedFileType: vi.fn(() => true),
  getDownloadAccess: vi.fn(() => 'VIEW_AND_DOWNLOAD'),
}));

vi.mock('../src/lib/prisma', () => ({
  prisma: {
    $transaction: vi.fn(async (fn: any) => fn({
      projectFolder: {
        updateMany: vi.fn(async () => ({ count: 1 })),
        update: vi.fn(async ({ where, data }: any) => {
          const idx = foldersStore.findIndex((f) => f.id === where.id);
          foldersStore[idx] = { ...foldersStore[idx], ...data };
          return foldersStore[idx];
        }),
      },
    })),
    project: {
      findFirst: vi.fn(async () => ({
        id: 'proj-1',
        projectCode: 'AF-VILLA',
        status: 'ACTIVE',
        folders: foldersStore,
      })),
    },
    projectFolder: {
      create: vi.fn(async ({ data }: any) => {
        const f = { id: `fld-${foldersStore.length + 1}`, ...data };
        foldersStore.push(f);
        return f;
      }),
      findUnique: vi.fn(async ({ where }: any) => {
        const f = foldersStore.find((x) => x.id === where.id);
        if (!f) return null;
        return {
          ...f,
          _count: { documents: docsStore.filter((d) => d.folderId === f.id).length },
        };
      }),
      findFirst: vi.fn(async ({ where }: any) => {
        return (
          foldersStore.find(
            (f) =>
              f.projectId === where.projectId &&
              where.OR?.some((c: any) => c.id === f.id || c.categoryCode === f.categoryCode),
          ) || null
        );
      }),
      findMany: vi.fn(async ({ where }: any) => {
        return foldersStore
          .filter((f) => f.projectId === where.projectId && f.phaseGroup === where.phaseGroup)
          .map((f) => ({
            ...f,
            _count: { documents: docsStore.filter((d) => d.folderId === f.id).length },
          }));
      }),
      delete: vi.fn(async ({ where }: any) => {
        const idx = foldersStore.findIndex((f) => f.id === where.id);
        return foldersStore.splice(idx, 1)[0];
      }),
      deleteMany: vi.fn(async ({ where }: any) => {
        for (let i = foldersStore.length - 1; i >= 0; i--) {
          if (foldersStore[i].projectId === where.projectId && foldersStore[i].phaseGroup === where.phaseGroup) {
            foldersStore.splice(i, 1);
          }
        }
        return { count: 1 };
      }),
    },
    projectDocument: {
      findUnique: vi.fn(async ({ where }: any) => {
        const d = docsStore.find((x) => x.id === where.id);
        if (!d) return null;
        return {
          ...d,
          project: { id: 'proj-1', status: 'ACTIVE' },
          folder: foldersStore.find((f) => f.id === d.folderId),
        };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const idx = docsStore.findIndex((d) => d.id === where.id);
        docsStore[idx] = { ...docsStore[idx], ...data };
        return docsStore[idx];
      }),
      create: vi.fn(async ({ data }: any) => {
        const d = { id: `doc-${docsStore.length + 1}`, ...data };
        docsStore.push(d);
        return d;
      }),
      delete: vi.fn(async ({ where }: any) => {
        const idx = docsStore.findIndex((d) => d.id === where.id);
        return docsStore.splice(idx, 1)[0];
      }),
    },
  },
}));

import { vaultRoutes } from '../src/modules/vault/vault.controller';

describe('Custom Folder Hierarchy & Google Drive File Actions (Move/Copy/Reason)', () => {
  beforeEach(() => {
    foldersStore.length = 0;
    docsStore.length = 0;
    foldersStore.push(
      {
        id: 'fld-default-1',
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
        id: 'fld-default-7',
        projectId: 'proj-1',
        categoryCode: '07_CIVIL',
        folderName: '07 Civil Footing',
        phaseGroup: 'CONSTRUCTION',
        displayOrder: 7,
        isCounted: true,
        isCustom: false,
        isPhaseRoot: false,
      },
    );
    docsStore.push({
      id: 'doc-1',
      projectId: 'proj-1',
      folderId: 'fld-default-7',
      fileName: 'kamal.pdf',
      originalKey: 'projects/AF-VILLA/kamal.pdf',
      previewKey: null,
      fileSizeBytes: BigInt(1024),
      mimeType: 'application/pdf',
      isDwg: false,
      isApprovedDrawing: true,
    });
    activeUser = { id: 'admin-1', fullName: 'Admin', role: 'ADMIN' };
  });

  it('protects default folders from deletion, blocks deleting non-empty custom folders, and allows empty custom folder deletion', async () => {
    const app = Fastify();
    await vaultRoutes(app);

    // Default folder cannot be deleted (403)
    const delDefault = await app.inject({ method: 'DELETE', url: '/api/vault/folders/fld-default-1' });
    expect(delDefault.statusCode).toBe(403);

    // Staff cannot create custom folder (403)
    activeUser = { id: 'staff-1', fullName: 'Staff', role: 'STAFF' };
    const staffCreate = await app.inject({
      method: 'POST',
      url: '/api/vault/projects/AF-VILLA/folders',
      payload: { folderName: 'Lighting Layout', phaseGroup: 'CONSTRUCTION', isPhaseRoot: false },
    });
    expect(staffCreate.statusCode).toBe(403);

    // Admin creates custom phase & custom subfolder
    activeUser = { id: 'admin-1', fullName: 'Admin', role: 'ADMIN' };
    const createPhase = await app.inject({
      method: 'POST',
      url: '/api/vault/projects/AF-VILLA/folders',
      payload: { folderName: 'New Design', phaseGroup: 'New Design', isPhaseRoot: true },
    });
    expect(createPhase.statusCode).toBe(200);
    const phaseId = createPhase.json().folder.id;

    const createSub = await app.inject({
      method: 'POST',
      url: '/api/vault/projects/AF-VILLA/folders',
      payload: { folderName: '17 Lighting', phaseGroup: 'New Design', isPhaseRoot: false, isCounted: true },
    });
    expect(createSub.statusCode).toBe(200);
    const subId = createSub.json().folder.id;

    // Copy doc-1 into custom sub-folder (requires reason!)
    const copyNoReason = await app.inject({
      method: 'POST',
      url: '/api/vault/document/doc-1/copy',
      payload: { targetFolderId: subId, reason: '' },
    });
    expect(copyNoReason.statusCode).toBe(400);

    const copyOk = await app.inject({
      method: 'POST',
      url: '/api/vault/document/doc-1/copy',
      payload: { targetFolderId: subId, reason: 'Needed for New Design phase' },
    });
    expect(copyOk.statusCode).toBe(200);
    const copiedDocId = copyOk.json().document.id;

    // Non-empty custom folder AND its parent custom phase CANNOT be deleted (409)
    const delSubBlocked = await app.inject({ method: 'DELETE', url: `/api/vault/folders/${subId}` });
    expect(delSubBlocked.statusCode).toBe(409);

    const delPhaseBlocked = await app.inject({ method: 'DELETE', url: `/api/vault/folders/${phaseId}` });
    expect(delPhaseBlocked.statusCode).toBe(409);

    // Move copiedDocId to fld-default-1 (requires reason)
    const moveOk = await app.inject({
      method: 'POST',
      url: `/api/vault/document/${copiedDocId}/move`,
      payload: { targetFolderId: 'fld-default-1', reason: 'Reorganizing to Concept' },
    });
    expect(moveOk.statusCode).toBe(200);
    expect(docsStore.find((d) => d.id === copiedDocId)?.folderId).toBe('fld-default-1');

    // Now custom sub-folder is empty and CAN be deleted (200)
    const delSubOk = await app.inject({ method: 'DELETE', url: `/api/vault/folders/${subId}` });
    expect(delSubOk.statusCode).toBe(200);

    await app.close();
  });
});
