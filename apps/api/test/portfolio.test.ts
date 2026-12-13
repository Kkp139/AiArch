import Fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const portfolioProjects: any[] = [];
const portfolioItems: any[] = [];
const deletedStorageKeys: string[] = [];
let activeUser: { id: string; fullName: string; role: string } | null = null;

vi.mock('../src/lib/auth-guard', () => ({
  resolveUserFromRequest: vi.fn(async () => activeUser),
}));

vi.mock('../src/lib/audit.service', () => ({
  recordAuditLog: vi.fn(async () => undefined),
}));

vi.mock('../src/services/storage.service', () => ({
  storageService: {
    saveFile: vi.fn(async (key: string, buf: Buffer) => ({ key, sizeBytes: buf.length })),
    readFile: vi.fn(async () => Buffer.from('portfolio-sample-bytes')),
    deleteFile: vi.fn(async (key: string) => {
      deletedStorageKeys.push(key);
    }),
  },
}));

vi.mock('../src/lib/prisma', () => ({
  prisma: {
    portfolioProject: {
      findMany: vi.fn(async () =>
        portfolioProjects.map((p) => ({
          ...p,
          items: portfolioItems.filter((i) => i.portfolioProjectId === p.id).slice(0, 4),
          _count: { items: portfolioItems.filter((i) => i.portfolioProjectId === p.id).length },
        })),
      ),
      create: vi.fn(async ({ data }: any) => {
        const created = {
          id: `port-${portfolioProjects.length + 1}`,
          name: data.name,
          location: data.location,
          category: data.category,
          description: data.description,
          createdById: data.createdById,
          createdAt: new Date(),
          updatedAt: new Date(),
          createdBy: { id: data.createdById, fullName: activeUser?.fullName || 'Admin' },
          _count: { items: 0 },
        };
        portfolioProjects.unshift(created);
        return created;
      }),
      findUnique: vi.fn(async ({ where, include }: any) => {
        const proj = portfolioProjects.find((p) => p.id === where.id);
        if (!proj) return null;
        if (include?.items) {
          return {
            ...proj,
            items: portfolioItems.filter((i) => i.portfolioProjectId === proj.id),
          };
        }
        return proj;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const idx = portfolioProjects.findIndex((p) => p.id === where.id);
        if (idx === -1) return null;
        portfolioProjects[idx] = { ...portfolioProjects[idx], ...data, updatedAt: new Date() };
        return {
          ...portfolioProjects[idx],
          _count: { items: portfolioItems.filter((i) => i.portfolioProjectId === where.id).length },
        };
      }),
      delete: vi.fn(async ({ where }: any) => {
        const idx = portfolioProjects.findIndex((p) => p.id === where.id);
        if (idx !== -1) portfolioProjects.splice(idx, 1);
        for (let i = portfolioItems.length - 1; i >= 0; i--) {
          if (portfolioItems[i].portfolioProjectId === where.id) portfolioItems.splice(i, 1);
        }
      }),
    },
    portfolioItem: {
      create: vi.fn(async ({ data }: any) => {
        const item = {
          id: `item-${portfolioItems.length + 1}`,
          ...data,
          createdAt: new Date(),
          uploadedBy: { id: data.uploadedById, fullName: activeUser?.fullName || 'Admin' },
        };
        portfolioItems.unshift(item);
        return item;
      }),
      findUnique: vi.fn(async ({ where }: any) => portfolioItems.find((i) => i.id === where.id) || null),
      update: vi.fn(async ({ where, data }: any) => {
        const idx = portfolioItems.findIndex((i) => i.id === where.id);
        if (idx === -1) return null;
        portfolioItems[idx] = { ...portfolioItems[idx], ...data };
        return portfolioItems[idx];
      }),
      delete: vi.fn(async ({ where }: any) => {
        const idx = portfolioItems.findIndex((i) => i.id === where.id);
        if (idx !== -1) portfolioItems.splice(idx, 1);
      }),
    },
  },
}));

import { portfolioRoutes } from '../src/modules/portfolio/portfolio.controller';

describe('Portfolio Module API (Admin-Only Studio Showcase)', () => {
  beforeEach(() => {
    portfolioProjects.length = 0;
    portfolioItems.length = 0;
    deletedStorageKeys.length = 0;
    activeUser = { id: 'admin-1', fullName: 'Faraz Bhai', role: 'ADMIN' };
  });

  async function buildApp() {
    const app = Fastify();
    await app.register(portfolioRoutes);
    return app;
  }

  it('N-01..N-04: enforces 401 unauthenticated and 403 for STAFF, CLIENT_LEADER, CLIENT_VIEWER', async () => {
    const app = await buildApp();

    activeUser = null;
    const unauth = await app.inject({ method: 'GET', url: '/api/portfolio/projects' });
    expect(unauth.statusCode).toBe(401);

    for (const role of ['STAFF', 'CLIENT_LEADER', 'CLIENT_VIEWER']) {
      activeUser = { id: `u-${role}`, fullName: role, role };
      const listRes = await app.inject({ method: 'GET', url: '/api/portfolio/projects' });
      expect(listRes.statusCode).toBe(403);

      const createRes = await app.inject({
        method: 'POST',
        url: '/api/portfolio/projects',
        payload: { name: 'Ahmedabad Metro' },
      });
      expect(createRes.statusCode).toBe(403);
    }
  });

  it('P-02..P-05, P-13: creates, shares across Admins, edits, and cascade-deletes Portfolio projects', async () => {
    const app = await buildApp();

    // Admin 1 creates Ahmedabad Metro
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/portfolio/projects',
      payload: { name: 'Ahmedabad Metro', location: 'Ahmedabad', category: 'Infrastructure' },
    });
    expect(createRes.statusCode).toBe(201);
    const createdId = createRes.json().project.id;

    // Admin 2 sees & edits the shared studio portfolio project
    activeUser = { id: 'admin-2', fullName: 'Partner Admin', role: 'ADMIN' };
    const listRes = await app.inject({ method: 'GET', url: '/api/portfolio/projects' });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().projects).toHaveLength(1);
    expect(listRes.json().projects[0].name).toBe('Ahmedabad Metro');

    const editRes = await app.inject({
      method: 'PATCH',
      url: `/api/portfolio/projects/${createdId}`,
      payload: { name: 'Ahmedabad Metro Phase 2' },
    });
    expect(editRes.statusCode).toBe(200);
    expect(editRes.json().project.name).toBe('Ahmedabad Metro Phase 2');

    // Upload an item then delete the project -> verifies cascade cleanup
    const uploadRes = await app.inject({
      method: 'POST',
      url: `/api/portfolio/projects/${createdId}/upload-bytes`,
      payload: {
        fileName: 'hero-render.png',
        contentBase64: Buffer.from('png-bytes').toString('base64'),
      },
    });
    expect(uploadRes.statusCode).toBe(201);

    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/portfolio/projects/${createdId}`,
    });
    expect(delRes.statusCode).toBe(200);
    expect(deletedStorageKeys).toHaveLength(1);
    expect(portfolioProjects).toHaveLength(0);
    expect(portfolioItems).toHaveLength(0);
  });

  it('N-06..N-11, E-05: rejects empty project name, >50MB, 0-byte, unsupported ext, path-traversal rename, and missing IDs', async () => {
    const app = await buildApp();

    const emptyProj = await app.inject({
      method: 'POST',
      url: '/api/portfolio/projects',
      payload: { name: '   ' },
    });
    expect(emptyProj.statusCode).toBe(400);

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/portfolio/projects',
      payload: { name: 'Skyline Villa' },
    });
    const projId = createRes.json().project.id;

    // 0-byte upload rejected
    const zeroPresign = await app.inject({
      method: 'POST',
      url: `/api/portfolio/projects/${projId}/presigned-upload`,
      payload: { fileName: 'empty.jpg', fileSizeBytes: 0 },
    });
    expect(zeroPresign.statusCode).toBe(400);

    // Exact 50 MB boundary accepted; 50 MB + 1 byte rejected
    const exact50Mb = await app.inject({
      method: 'POST',
      url: `/api/portfolio/projects/${projId}/presigned-upload`,
      payload: { fileName: 'walkthrough.mp4', fileSizeBytes: 50 * 1024 * 1024 },
    });
    expect(exact50Mb.statusCode).toBe(200);

    const over50Mb = await app.inject({
      method: 'POST',
      url: `/api/portfolio/projects/${projId}/presigned-upload`,
      payload: { fileName: 'walkthrough.mp4', fileSizeBytes: 50 * 1024 * 1024 + 1 },
    });
    expect(over50Mb.statusCode).toBe(400);

    // Unsupported extension (.exe / .dwg) rejected
    const badExt = await app.inject({
      method: 'POST',
      url: `/api/portfolio/projects/${projId}/upload-bytes`,
      payload: { fileName: 'malware.exe', contentBase64: Buffer.from('abc').toString('base64') },
    });
    expect(badExt.statusCode).toBe(400);

    // >1 MB payload accepted (verifies 75 MB bodyLimit override vs Fastify's 1 MB default)
    const largeBuf = Buffer.alloc(1.5 * 1024 * 1024, 1);
    const largeUploadRes = await app.inject({
      method: 'POST',
      url: `/api/portfolio/projects/${projId}/upload-bytes`,
      payload: { fileName: 'large-render.png', contentBase64: largeBuf.toString('base64') },
    });
    expect(largeUploadRes.statusCode).toBe(201);

    // Valid PDF upload + Quick Rename (no reason required) + path traversal blocked + Quick Delete
    const pdfRes = await app.inject({
      method: 'POST',
      url: `/api/portfolio/projects/${projId}/upload-bytes`,
      payload: { fileName: 'brochure.pdf', contentBase64: Buffer.from('%PDF-1.4').toString('base64') },
    });
    expect(pdfRes.statusCode).toBe(201);
    const itemId = pdfRes.json().item.id;

    const badRename = await app.inject({
      method: 'PATCH',
      url: `/api/portfolio/items/${itemId}/rename`,
      payload: { fileName: '../evil.pdf' },
    });
    expect(badRename.statusCode).toBe(400);

    const goodRename = await app.inject({
      method: 'PATCH',
      url: `/api/portfolio/items/${itemId}/rename`,
      payload: { fileName: 'Final Brochure' },
    });
    expect(goodRename.statusCode).toBe(200);
    expect(goodRename.json().item.fileName).toBe('Final Brochure.pdf');

    const contentRes = await app.inject({
      method: 'GET',
      url: `/api/portfolio/items/${itemId}/content?download=1`,
    });
    expect(contentRes.statusCode).toBe(200);
    expect(contentRes.headers['content-disposition']).toContain('attachment');

    const delItemRes = await app.inject({ method: 'DELETE', url: `/api/portfolio/items/${itemId}` });
    expect(delItemRes.statusCode).toBe(200);

    const missingRes = await app.inject({ method: 'GET', url: '/api/portfolio/projects/non-existent-id' });
    expect(missingRes.statusCode).toBe(404);
  });
});
