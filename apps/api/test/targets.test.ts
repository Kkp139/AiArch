import Fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  computeEffectiveTargetStatus,
  isValidTargetFileKey,
  MAX_TARGET_ATTACHMENTS,
  MAX_TARGET_ATTACHMENT_SIZE_BYTES,
  sanitizeTargetAttachments,
  validateTargetStatusTransition,
} from '../src/modules/targets/targets.service';
import { TargetStatus, UserRole } from '../src/lib/enums';

const savedFiles = new Map<string, Buffer>();
const targetsStore = new Map<string, any>();

const MOCK_USERS: Record<string, { id: string; fullName: string; role: string; status: string }> = {
  'mock-admin-token': { id: 'admin-1', fullName: 'Admin User', role: 'ADMIN', status: 'ACTIVE' },
  'mock-staff-token': { id: 'staff-1', fullName: 'Staff One', role: 'STAFF', status: 'ACTIVE' },
  'mock-staff-2-token': { id: 'staff-2', fullName: 'Staff Two', role: 'STAFF', status: 'ACTIVE' },
  'mock-viewer-token': { id: 'viewer-1', fullName: 'Client Viewer', role: 'CLIENT_VIEWER', status: 'ACTIVE' },
  'mock-leader-token': { id: 'leader-1', fullName: 'Client Leader', role: 'CLIENT_LEADER', status: 'ACTIVE' },
};

vi.mock('../src/lib/auth-guard', () => ({
  resolveUserFromRequest: vi.fn(async (request: any) => {
    const authHeader = request.headers?.authorization;
    if (!authHeader || typeof authHeader !== 'string') return null;
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    return MOCK_USERS[token] || null;
  }),
}));

vi.mock('../src/lib/audit.service', () => ({
  recordAuditLog: vi.fn(async () => undefined),
}));

vi.mock('../src/services/storage.service', () => ({
  storageService: {
    saveFile: vi.fn(async (key: string, buf: Buffer) => {
      savedFiles.set(key, buf);
      return { key, sizeBytes: buf.length };
    }),
    readFile: vi.fn(async (key: string) => savedFiles.get(key) || null),
  },
}));

vi.mock('../src/lib/prisma', () => ({
  prisma: {
    staffTarget: {
      findMany: vi.fn(async ({ where }: any = {}) => {
        const all = Array.from(targetsStore.values());
        const staffIdFilter = where?.assignedStaff?.some?.staffId;
        if (!staffIdFilter) return all;
        return all.filter((t) =>
          (t.assignedStaff || []).some((as: any) => as.staffId === staffIdFilter),
        );
      }),
      findUnique: vi.fn(async ({ where }: any) => targetsStore.get(where?.id) || null),
      update: vi.fn(async ({ where, data }: any) => {
        const existing = targetsStore.get(where.id);
        if (!existing) throw new Error('Not found');
        const updated = { ...existing, ...data };
        targetsStore.set(where.id, updated);
        return updated;
      }),
    },
    user: {
      findMany: vi.fn(async () => [{ id: 'admin-1' }]),
    },
    notification: {
      createMany: vi.fn(async () => ({ count: 1 })),
    },
  },
}));

import { targetRoutes } from '../src/modules/targets/targets.controller';

async function buildTargetsApp() {
  const app = Fastify();
  await app.register(targetRoutes);
  return app;
}

describe('Staff Targets & Productivity Management (Master Spec Section 10.2)', () => {
  beforeEach(() => {
    savedFiles.clear();
    targetsStore.clear();
    targetsStore.set('target-1', {
      id: 'target-1',
      title: 'Site Elevation Drawings',
      description: 'Complete CAD elevations',
      dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      status: TargetStatus.IN_PROGRESS,
      submissionNotes: null,
      attachments: null,
      submittedAt: null,
      completedAt: null,
      approvedById: null,
      creator: { id: 'admin-1', fullName: 'Admin User' },
      approver: null,
      assignedStaff: [
        { staffId: 'staff-1', staff: { id: 'staff-1', fullName: 'Staff One', username: 'staff1' } },
      ],
      assignedProjects: [],
      createdAt: new Date(),
    });
  });

  describe('Status Computation & Overdue Enforcement', () => {
    it('accurately computes target as OVERDUE if due date is in the past and status is not COMPLETED', () => {
      const pastDate = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
      expect(computeEffectiveTargetStatus(TargetStatus.PENDING, pastDate)).toBe(TargetStatus.OVERDUE);
      expect(computeEffectiveTargetStatus(TargetStatus.IN_PROGRESS, pastDate)).toBe(TargetStatus.OVERDUE);
      expect(computeEffectiveTargetStatus(TargetStatus.SUBMITTED, pastDate)).toBe(TargetStatus.OVERDUE);
    });

    it('preserves COMPLETED status even if due date is in the past', () => {
      const pastDate = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
      expect(computeEffectiveTargetStatus(TargetStatus.COMPLETED, pastDate)).toBe(TargetStatus.COMPLETED);
    });

    it('preserves active statuses when due date is in the future', () => {
      const futureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      expect(computeEffectiveTargetStatus(TargetStatus.PENDING, futureDate)).toBe(TargetStatus.PENDING);
      expect(computeEffectiveTargetStatus(TargetStatus.IN_PROGRESS, futureDate)).toBe(TargetStatus.IN_PROGRESS);
      expect(computeEffectiveTargetStatus(TargetStatus.SUBMITTED, futureDate)).toBe(TargetStatus.SUBMITTED);
    });
  });

  describe('RBAC & State Machine Transitions', () => {
    it('strictly forbids Client Leader and Client Viewer from modifying targets', () => {
      const clientLeaderRes = validateTargetStatusTransition(
        UserRole.CLIENT_LEADER,
        TargetStatus.PENDING,
        TargetStatus.IN_PROGRESS,
      );
      expect(clientLeaderRes.allowed).toBe(false);
      expect(clientLeaderRes.error).toContain('Clients cannot access');

      const clientViewerRes = validateTargetStatusTransition(
        UserRole.CLIENT_VIEWER,
        TargetStatus.IN_PROGRESS,
        TargetStatus.SUBMITTED,
      );
      expect(clientViewerRes.allowed).toBe(false);
      expect(clientViewerRes.error).toContain('Clients cannot access');
    });

    it('allows Staff to start target (PENDING -> IN_PROGRESS)', () => {
      const res = validateTargetStatusTransition(
        UserRole.STAFF,
        TargetStatus.PENDING,
        TargetStatus.IN_PROGRESS,
      );
      expect(res.allowed).toBe(true);
    });

    it('allows Staff to submit target for review (PENDING or IN_PROGRESS -> SUBMITTED)', () => {
      const fromPending = validateTargetStatusTransition(
        UserRole.STAFF,
        TargetStatus.PENDING,
        TargetStatus.SUBMITTED,
      );
      expect(fromPending.allowed).toBe(true);

      const res = validateTargetStatusTransition(
        UserRole.STAFF,
        TargetStatus.IN_PROGRESS,
        TargetStatus.SUBMITTED,
      );
      expect(res.allowed).toBe(true);
    });

    it('allows Staff to submit overdue target for review (OVERDUE -> SUBMITTED)', () => {
      const res = validateTargetStatusTransition(
        UserRole.STAFF,
        TargetStatus.OVERDUE,
        TargetStatus.SUBMITTED,
      );
      expect(res.allowed).toBe(true);
    });

    it('CRITICAL RBAC RULE: Staff cannot approve their own completed targets (cannot transition to COMPLETED)', () => {
      const res = validateTargetStatusTransition(
        UserRole.STAFF,
        TargetStatus.IN_PROGRESS,
        TargetStatus.COMPLETED,
      );
      expect(res.allowed).toBe(false);
      expect(res.error).toContain('Staff members cannot approve their own completed targets');

      const resFromSubmitted = validateTargetStatusTransition(
        UserRole.STAFF,
        TargetStatus.SUBMITTED,
        TargetStatus.COMPLETED,
      );
      expect(resFromSubmitted.allowed).toBe(false);
      expect(resFromSubmitted.error).toContain('Staff members cannot approve their own completed targets');
    });

    it('allows Admin to approve submission and mark as COMPLETED', () => {
      const res = validateTargetStatusTransition(
        UserRole.ADMIN,
        TargetStatus.SUBMITTED,
        TargetStatus.COMPLETED,
      );
      expect(res.allowed).toBe(true);
    });
  });

  describe('Target Attachment Key & Sanitization Helpers', () => {
    it('validates target storage keys and blocks traversal, wrong namespace, and external URLs', () => {
      expect(isValidTargetFileKey('targets/staff-1/1700000000_plan.pdf')).toBe(true);
      expect(isValidTargetFileKey('targets/staff-1/1700000000_render.PNG')).toBe(true);
      expect(isValidTargetFileKey('targets/staff-1/1700000000_site.jpg')).toBe(true);
      expect(isValidTargetFileKey('targets/staff-1/1700000000_photo.jpeg')).toBe(true);

      expect(isValidTargetFileKey('daily-updates/staff-1/1700000000_plan.pdf')).toBe(false);
      expect(isValidTargetFileKey('targets/../secret.pdf')).toBe(false);
      expect(isValidTargetFileKey('targets\\staff-1\\plan.pdf')).toBe(false);
      expect(isValidTargetFileKey('https://evil.com/plan.pdf')).toBe(false);
      expect(isValidTargetFileKey('data:application/pdf;base64,AAA')).toBe(false);
      expect(isValidTargetFileKey('targets/staff-1/.pdf')).toBe(false);
      expect(isValidTargetFileKey('targets/staff-1/notes.txt')).toBe(false);
    });

    it('sanitizes attachments, enforces size bounds, ownerUserId, and max 5 limit', () => {
      const raw = [
        { key: 'targets/staff-1/1_a.pdf', name: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 1024 },
        { key: 'targets/staff-2/2_other.png', name: 'other.png', mimeType: 'image/png', sizeBytes: 512 },
        { key: 'targets/staff-1/3_zero.jpg', name: 'zero.jpg', mimeType: 'image/jpeg', sizeBytes: 0 },
        { key: 'targets/staff-1/4_huge.png', name: 'huge.png', mimeType: 'image/png', sizeBytes: MAX_TARGET_ATTACHMENT_SIZE_BYTES + 1 },
        { key: 'targets/staff-1/5_b.png', name: 'b.png', mimeType: 'image/png', sizeBytes: 2048 },
        { key: 'targets/staff-1/6_c.jpg', name: 'c.jpg', mimeType: 'image/jpeg', sizeBytes: 300 },
        { key: 'targets/staff-1/7_d.jpeg', name: 'd.jpeg', mimeType: 'image/jpeg', sizeBytes: 400 },
        { key: 'targets/staff-1/8_e.pdf', name: 'e.pdf', mimeType: 'application/pdf', sizeBytes: 500 },
        { key: 'targets/staff-1/9_f.png', name: 'f.png', mimeType: 'image/png', sizeBytes: 600 },
      ];

      const owned = sanitizeTargetAttachments(raw, 'staff-1');
      expect(owned).toHaveLength(MAX_TARGET_ATTACHMENTS);
      expect(owned.map((a) => a.name)).toEqual(['a.pdf', 'b.png', 'c.jpg', 'd.jpeg', 'e.pdf']);
    });
  });

  describe('HTTP Fastify Route Security & RBAC', () => {
    it('HTTP 401: rejects unauthenticated requests to targets', async () => {
      const app = await buildTargetsApp();

      const res = await app.inject({ method: 'GET', url: '/api/targets' });
      expect(res.statusCode).toBe(401);

      await app.close();
    });

    it('HTTP 403 FORBIDDEN: strictly blocks Client Viewer and Client Leader from targets', async () => {
      const app = await buildTargetsApp();

      const resViewer = await app.inject({
        method: 'GET',
        url: '/api/targets',
        headers: { authorization: 'Bearer mock-viewer-token' },
      });
      expect(resViewer.statusCode).toBe(403);
      expect(JSON.parse(resViewer.body).error).toContain('Client accounts cannot access staff targets');

      const resLeader = await app.inject({
        method: 'GET',
        url: '/api/targets',
        headers: { authorization: 'Bearer mock-leader-token' },
      });
      expect(resLeader.statusCode).toBe(403);
      expect(JSON.parse(resLeader.body).error).toContain('Client accounts cannot access staff targets');

      await app.close();
    });

    it('HTTP 403 FORBIDDEN: strictly blocks Staff from creating targets', async () => {
      const app = await buildTargetsApp();

      const res = await app.inject({
        method: 'POST',
        url: '/api/targets',
        headers: { authorization: 'Bearer mock-staff-token' },
        payload: {
          title: 'Unauthorized Target',
          dueDate: '2026-11-30',
          staffIds: ['staff-1'],
        },
      });
      expect(res.statusCode).toBe(403);
      expect(JSON.parse(res.body).error).toContain('Only studio Admins can create targets');

      await app.close();
    });
  });

  describe('Target Attachment Upload, File Access & Submission Rules', () => {
    it('allows Staff and Admin to upload valid PDF/image attachments and blocks Clients/unauthenticated', async () => {
      const app = await buildTargetsApp();
      const sampleB64 = Buffer.from('%PDF-1.4 sample').toString('base64');

      const unauthRes = await app.inject({
        method: 'POST',
        url: '/api/targets/upload',
        payload: { filename: 'plan.pdf', contentBase64: sampleB64 },
      });
      expect(unauthRes.statusCode).toBe(401);

      const clientRes = await app.inject({
        method: 'POST',
        url: '/api/targets/upload',
        headers: { authorization: 'Bearer mock-viewer-token' },
        payload: { filename: 'plan.pdf', contentBase64: sampleB64 },
      });
      expect(clientRes.statusCode).toBe(403);

      const staffRes = await app.inject({
        method: 'POST',
        url: '/api/targets/upload',
        headers: { authorization: 'Bearer mock-staff-token' },
        payload: { filename: 'floor plan.pdf', mimeType: 'application/pdf', contentBase64: sampleB64 },
      });
      expect(staffRes.statusCode).toBe(200);
      const staffBody = JSON.parse(staffRes.body);
      expect(staffBody.success).toBe(true);
      expect(staffBody.attachment.key).toMatch(/^targets\/staff-1\/\d+_floor_plan\.pdf$/);
      expect(staffBody.attachment.mimeType).toBe('application/pdf');
      expect(staffBody.attachment.sizeBytes).toBeGreaterThan(0);

      const adminRes = await app.inject({
        method: 'POST',
        url: '/api/targets/upload',
        headers: { authorization: 'Bearer mock-admin-token' },
        payload: { filename: 'render.png', mimeType: 'image/png', contentBase64: Buffer.from('pngbytes').toString('base64') },
      });
      expect(adminRes.statusCode).toBe(200);
      expect(JSON.parse(adminRes.body).attachment.key).toMatch(/^targets\/admin-1\/\d+_render\.png$/);

      await app.close();
    });

    it('rejects unsupported file types, empty files, and >10MB uploads with HTTP 400', async () => {
      const app = await buildTargetsApp();

      const badExt = await app.inject({
        method: 'POST',
        url: '/api/targets/upload',
        headers: { authorization: 'Bearer mock-staff-token' },
        payload: { filename: 'script.exe', contentBase64: Buffer.from('abc').toString('base64') },
      });
      expect(badExt.statusCode).toBe(400);

      const emptyFile = await app.inject({
        method: 'POST',
        url: '/api/targets/upload',
        headers: { authorization: 'Bearer mock-staff-token' },
        payload: { filename: 'empty.pdf', contentBase64: 'data:application/pdf;base64,' },
      });
      expect(emptyFile.statusCode).toBe(400);

      const oversized = await app.inject({
        method: 'POST',
        url: '/api/targets/upload',
        headers: { authorization: 'Bearer mock-staff-token' },
        payload: {
          filename: 'huge.pdf',
          contentBase64: Buffer.alloc(MAX_TARGET_ATTACHMENT_SIZE_BYTES + 1, 65).toString('base64'),
        },
      });
      expect(oversized.statusCode).toBe(400);

      await app.close();
    });

    it('enforces RBAC & IDOR on GET /api/targets/file (uploader, assigned staff, admin, ?token=)', async () => {
      const app = await buildTargetsApp();
      const key = 'targets/staff-1/1700000000_elevation.pdf';
      savedFiles.set(key, Buffer.from('%PDF-1.4 elevation'));

      // Unauthenticated
      const unauth = await app.inject({ method: 'GET', url: `/api/targets/file?key=${encodeURIComponent(key)}` });
      expect(unauth.statusCode).toBe(401);

      // Client blocked
      const client = await app.inject({
        method: 'GET',
        url: `/api/targets/file?key=${encodeURIComponent(key)}`,
        headers: { authorization: 'Bearer mock-leader-token' },
      });
      expect(client.statusCode).toBe(403);

      // Invalid key blocked
      const badKey = await app.inject({
        method: 'GET',
        url: '/api/targets/file?key=targets/../secret.pdf',
        headers: { authorization: 'Bearer mock-admin-token' },
      });
      expect(badKey.statusCode).toBe(400);

      // Uploader allowed with ?token= query auth & download=1
      const uploaderRes = await app.inject({
        method: 'GET',
        url: `/api/targets/file?key=${encodeURIComponent(key)}&download=1&token=mock-staff-token`,
      });
      expect(uploaderRes.statusCode).toBe(200);
      expect(uploaderRes.headers['content-type']).toBe('application/pdf');
      expect(uploaderRes.headers['content-disposition']).toContain('attachment; filename="elevation.pdf"');

      // Unassigned staff-2 blocked (IDOR)
      const unassignedRes = await app.inject({
        method: 'GET',
        url: `/api/targets/file?key=${encodeURIComponent(key)}`,
        headers: { authorization: 'Bearer mock-staff-2-token' },
      });
      expect(unassignedRes.statusCode).toBe(403);

      // Co-assigned staff-2 allowed once target includes them and the attachment key
      const t1 = targetsStore.get('target-1');
      t1.assignedStaff.push({
        staffId: 'staff-2',
        staff: { id: 'staff-2', fullName: 'Staff Two', username: 'staff2' },
      });
      t1.attachments = [{ key, name: 'elevation.pdf', mimeType: 'application/pdf', sizeBytes: 18 }];
      const coAssignedRes = await app.inject({
        method: 'GET',
        url: `/api/targets/file?key=${encodeURIComponent(key)}`,
        headers: { authorization: 'Bearer mock-staff-2-token' },
      });
      expect(coAssignedRes.statusCode).toBe(200);

      // Admin allowed
      const adminRes = await app.inject({
        method: 'GET',
        url: `/api/targets/file?key=${encodeURIComponent(key)}`,
        headers: { authorization: 'Bearer mock-admin-token' },
      });
      expect(adminRes.statusCode).toBe(200);

      // Missing in storage -> 404
      const missingRes = await app.inject({
        method: 'GET',
        url: '/api/targets/file?key=targets/staff-1/1700000001_missing.pdf',
        headers: { authorization: 'Bearer mock-admin-token' },
      });
      expect(missingRes.statusCode).toBe(404);

      await app.close();
    });

    it('requires submissionNotes and 1..5 valid owned attachments for SUBMITTED, and preserves them on Admin COMPLETED', async () => {
      const app = await buildTargetsApp();
      const validAttachment = {
        key: 'targets/staff-1/1700000000_drawing.pdf',
        name: 'drawing.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 2048,
      };

      // Missing submissionNotes -> 400
      const noNotes = await app.inject({
        method: 'PATCH',
        url: '/api/targets/target-1/status',
        headers: { authorization: 'Bearer mock-staff-token' },
        payload: { status: 'SUBMITTED', submissionNotes: '   ', attachments: [validAttachment] },
      });
      expect(noNotes.statusCode).toBe(400);

      // Missing / empty attachments -> 400
      const noFiles = await app.inject({
        method: 'PATCH',
        url: '/api/targets/target-1/status',
        headers: { authorization: 'Bearer mock-staff-token' },
        payload: { status: 'SUBMITTED', submissionNotes: 'Completed all drawings', attachments: [] },
      });
      expect(noFiles.statusCode).toBe(400);

      // >5 attachments -> 400
      const tooMany = await app.inject({
        method: 'PATCH',
        url: '/api/targets/target-1/status',
        headers: { authorization: 'Bearer mock-staff-token' },
        payload: {
          status: 'SUBMITTED',
          submissionNotes: 'Completed all drawings',
          attachments: Array.from({ length: 6 }, (_, i) => ({
            ...validAttachment,
            key: `targets/staff-1/170000000${i}_drawing.pdf`,
          })),
        },
      });
      expect(tooMany.statusCode).toBe(400);

      // Another staff's attachment key (IDOR) -> 400
      const foreignFile = await app.inject({
        method: 'PATCH',
        url: '/api/targets/target-1/status',
        headers: { authorization: 'Bearer mock-staff-token' },
        payload: {
          status: 'SUBMITTED',
          submissionNotes: 'Completed all drawings',
          attachments: [{ ...validAttachment, key: 'targets/staff-2/1700000000_other.pdf' }],
        },
      });
      expect(foreignFile.statusCode).toBe(400);

      // Valid submission -> 200
      const submitOk = await app.inject({
        method: 'PATCH',
        url: '/api/targets/target-1/status',
        headers: { authorization: 'Bearer mock-staff-token' },
        payload: {
          status: 'SUBMITTED',
          submissionNotes: 'Uploaded final CAD PDF',
          attachments: [validAttachment],
        },
      });
      expect(submitOk.statusCode).toBe(200);
      expect(JSON.parse(submitOk.body).target.attachments).toEqual([validAttachment]);

      // Admin approves to COMPLETED without attachments -> 200 and preserves existing attachments
      const approveOk = await app.inject({
        method: 'PATCH',
        url: '/api/targets/target-1/status',
        headers: { authorization: 'Bearer mock-admin-token' },
        payload: { status: 'COMPLETED' },
      });
      expect(approveOk.statusCode).toBe(200);

      // GET /api/targets returns normalized attachments
      const listRes = await app.inject({
        method: 'GET',
        url: '/api/targets',
        headers: { authorization: 'Bearer mock-staff-token' },
      });
      expect(listRes.statusCode).toBe(200);
      const listBody = JSON.parse(listRes.body);
      expect(listBody[0].attachments).toEqual([validAttachment]);
      expect(listBody[0].status).toBe('COMPLETED');

      // Admin direct approve without attachments on a fresh target -> 200
      targetsStore.set('target-2', {
        ...targetsStore.get('target-1'),
        id: 'target-2',
        status: TargetStatus.IN_PROGRESS,
        attachments: null,
        submissionNotes: null,
      });
      const directApprove = await app.inject({
        method: 'PATCH',
        url: '/api/targets/target-2/status',
        headers: { authorization: 'Bearer mock-admin-token' },
        payload: { status: 'COMPLETED' },
      });
      expect(directApprove.statusCode).toBe(200);

      await app.close();
    });
  });
});
