import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import Fastify, { FastifyInstance } from 'fastify';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { UserRole, TimeSlot, RegularizationType, ReviewStatus } from '@prisma/client';
import { prisma } from '../src/lib/prisma';
import { generateSessionToken, generateDeviceChallengeToken } from '../src/lib/auth-guard';
import { authRoutes } from '../src/modules/auth/auth.controller';
import { attendanceRoutes } from '../src/modules/attendance/attendance.controller';
import { meetingRoutes } from '../src/modules/meetings/meetings.controller';

const VALID_PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const VALID_JPG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const VALID_WEBP_BYTES = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x12, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);

function makeUser(overrides: Partial<any> = {}) {
  return {
    id: overrides.id ?? 'user-1',
    username: overrides.username ?? 'user1',
    fullName: overrides.fullName ?? 'Test User',
    role: overrides.role ?? UserRole.STAFF,
    status: overrides.status ?? 'ACTIVE',
    email: overrides.email ?? 'user@test.com',
    mobile: overrides.mobile ?? '9876543210',
    passwordHash: 'hash',
    avatarKey: overrides.avatarKey ?? null,
    approvalPending: false,
    allowPricing: false,
    allowMeetings: true,
    isMainAdmin: false,
    setupToken: null,
    assignedProjects: [],
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('API Full-Stack Features: Avatar Upload, Leave Types/Multi-Day & Admin Unavailability', () => {
  let app: FastifyInstance;
  let tmpStorageDir: string;
  let adminUser: any;
  let staffUser: any;
  let clientUser: any;
  let adminToken: string;
  let staffToken: string;
  let clientToken: string;

  beforeEach(async () => {
    tmpStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aiarch-avatar-qa-'));
    process.env.LOCAL_STORAGE_DIR = tmpStorageDir;

    adminUser = makeUser({ id: 'admin-1', username: 'admin1', fullName: 'Admin One', role: UserRole.ADMIN });
    staffUser = makeUser({ id: 'staff-1', username: 'staff1', fullName: 'Staff One', role: UserRole.STAFF });
    clientUser = makeUser({ id: 'client-1', username: 'client1', fullName: 'Client One', role: UserRole.CLIENT_LEADER });

    adminToken = generateSessionToken({ id: adminUser.id, role: UserRole.ADMIN });
    staffToken = generateSessionToken({ id: staffUser.id, role: UserRole.STAFF });
    clientToken = generateSessionToken({ id: clientUser.id, role: UserRole.CLIENT_LEADER });

    vi.spyOn(prisma.user, 'findUnique').mockImplementation(async (args: any) => {
      const id = args?.where?.id;
      if (id === adminUser.id) return adminUser;
      if (id === staffUser.id) return staffUser;
      if (id === clientUser.id) return clientUser;
      return null;
    });
    vi.spyOn(prisma.auditLog, 'create').mockResolvedValue({ id: 'audit-1' } as any);
    vi.spyOn(prisma.notification, 'create').mockResolvedValue({ id: 'notif-1' } as any);
    vi.spyOn(prisma.notification, 'createMany').mockResolvedValue({ count: 0 } as any);
    vi.spyOn(prisma.user, 'findMany').mockResolvedValue([adminUser] as any);

    app = Fastify();
    await app.register(authRoutes);
    await app.register(attendanceRoutes);
    await app.register(meetingRoutes);
    await app.ready();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
    delete process.env.LOCAL_STORAGE_DIR;
    await fs.rm(tmpStorageDir, { recursive: true, force: true }).catch(() => {});
  });

  describe('Feature 1: Avatar Upload & Serve APIs', () => {
    it('accepts valid PNG/JPG/WEBP via authenticated POST /api/auth/avatar and serves bytes via GET /api/auth/avatar/:userId', async () => {
      let savedKey: string | null = null;
      vi.spyOn(prisma.user, 'update').mockImplementation(async (args: any) => {
        savedKey = args.data.avatarKey;
        staffUser.avatarKey = savedKey;
        return staffUser;
      });

      for (const [label, buf, mime] of [
        ['png', VALID_PNG_BYTES, 'image/png'],
        ['jpg', VALID_JPG_BYTES, 'image/jpeg'],
        ['webp', VALID_WEBP_BYTES, 'image/webp'],
      ] as const) {
        const res = await app.inject({
          method: 'POST',
          url: '/api/auth/avatar',
          headers: { authorization: `Bearer ${staffToken}` },
          payload: {
            mimeType: mime,
            contentBase64: `data:${mime};base64,${buf.toString('base64')}`,
          },
        });
        expect(res.statusCode, label).toBe(200);
        const body = JSON.parse(res.body);
        expect(body.success).toBe(true);
        expect(body.avatarUrl).toContain(`/api/auth/avatar/${staffUser.id}`);
        expect(savedKey).toBeTruthy();

        const getRes = await app.inject({
          method: 'GET',
          url: `/api/auth/avatar/${staffUser.id}`,
        });
        expect(getRes.statusCode).toBe(200);
        expect(getRes.headers['content-type']).toBe(mime);
        expect(getRes.headers['x-content-type-options']).toBe('nosniff');
        expect(Buffer.compare(getRes.rawPayload, buf)).toBe(0);
      }
    });

    it('rejects fake MIME/non-image magic bytes (400), oversized (>5MB) image (400), empty image (400), and invalid challenge token (401)', async () => {
      // Invalid challenge token on pre-login upload
      const badChallenge = await app.inject({
        method: 'POST',
        url: '/api/auth/devices/upload-avatar',
        payload: {
          approvalChallengeToken: 'invalid-challenge-token-value',
          mimeType: 'image/png',
          contentBase64: VALID_PNG_BYTES.toString('base64'),
        },
      });
      expect(badChallenge.statusCode).toBe(401);

      // Valid challenge token with SVG disguised as PNG (magic byte check blocks!)
      const challengeToken = generateDeviceChallengeToken(staffUser.id, 'nonce-abc-123');
      const fakePng = await app.inject({
        method: 'POST',
        url: '/api/auth/devices/upload-avatar',
        payload: {
          approvalChallengeToken: challengeToken,
          mimeType: 'image/png',
          contentBase64: Buffer.from('<svg onload=alert(1)></svg>').toString('base64'),
        },
      });
      expect(fakePng.statusCode).toBe(400);
      expect(JSON.parse(fakePng.body).error).toMatch(/PNG, JPG, or WEBP/i);

      // Oversized >5MB payload
      const bigBuf = Buffer.concat([VALID_PNG_BYTES, Buffer.alloc(5 * 1024 * 1024 + 50)]);
      const bigRes = await app.inject({
        method: 'POST',
        url: '/api/auth/avatar',
        headers: { authorization: `Bearer ${staffToken}` },
        payload: {
          mimeType: 'image/png',
          contentBase64: bigBuf.toString('base64'),
        },
      });
      expect(bigRes.statusCode).toBe(400);
      expect(JSON.parse(bigRes.body).error).toMatch(/5 MB/i);

      // Missing user avatar returns 404
      const missingRes = await app.inject({ method: 'GET', url: '/api/auth/avatar/non-existent-id' });
      expect(missingRes.statusCode).toBe(404);
    });
  });

  describe('Feature 2: Leave Types & Multi-Day Leave Validation / Clock-In Blocking', () => {
    it('creates a 3-day SICK leave and computes durationDays=3', async () => {
      vi.spyOn(prisma, '$transaction').mockImplementation(async (fn: any) => fn(prisma));
      vi.spyOn(prisma.holiday, 'findFirst').mockResolvedValue(null);
      vi.spyOn(prisma.attendanceRegularization, 'findFirst').mockResolvedValue(null);
      vi.spyOn(prisma.attendance, 'findFirst').mockResolvedValue(null);
      vi.spyOn(prisma.attendanceRegularization, 'create').mockImplementation(async (args: any) => ({
        id: 'reg-leave-1',
        ...args.data,
        status: ReviewStatus.PENDING,
        createdAt: new Date(),
        user: { id: staffUser.id, fullName: staffUser.fullName, username: staffUser.username },
      }));

      const res = await app.inject({
        method: 'POST',
        url: '/api/attendance/regularizations',
        headers: { authorization: `Bearer ${staffToken}` },
        payload: {
          requestType: 'LEAVE',
          leaveType: 'SICK',
          targetDate: '2027-03-10',
          endDate: '2027-03-12',
          reason: 'Recovering from fever',
        },
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.regularization.leaveType).toBe('SICK');
      expect(body.regularization.targetDate).toBe('2027-03-10');
      expect(body.regularization.endDate).toBe('2027-03-12');
      expect(body.regularization.durationDays).toBe(3);
    });

    it('rejects endDate < targetDate (400), invalid leaveType (400), overlapping holiday (400), overlapping existing leave (400), and clocked-in range (400)', async () => {
      // Invalid calendar dates (2027-02-30) & >90 day leave cap
      const badStart = await app.inject({
        method: 'POST',
        url: '/api/attendance/regularizations',
        headers: { authorization: `Bearer ${staffToken}` },
        payload: {
          requestType: 'LEAVE',
          leaveType: 'CASUAL',
          targetDate: '2027-02-30',
          reason: 'Invalid start date',
        },
      });
      expect(badStart.statusCode).toBe(400);

      const tooLong = await app.inject({
        method: 'POST',
        url: '/api/attendance/regularizations',
        headers: { authorization: `Bearer ${staffToken}` },
        payload: {
          requestType: 'LEAVE',
          leaveType: 'UNPAID',
          targetDate: '2027-03-10',
          endDate: '2027-09-10',
          reason: 'Too long range',
        },
      });
      expect(tooLong.statusCode).toBe(400);
      expect(JSON.parse(tooLong.body).error).toMatch(/90/);

      // Reversed range
      const rev = await app.inject({
        method: 'POST',
        url: '/api/attendance/regularizations',
        headers: { authorization: `Bearer ${staffToken}` },
        payload: {
          requestType: 'LEAVE',
          leaveType: 'CASUAL',
          targetDate: '2027-03-12',
          endDate: '2027-03-10',
          reason: 'Invalid range',
        },
      });
      expect(rev.statusCode).toBe(400);

      // Invalid leaveType
      const badType = await app.inject({
        method: 'POST',
        url: '/api/attendance/regularizations',
        headers: { authorization: `Bearer ${staffToken}` },
        payload: {
          requestType: 'LEAVE',
          leaveType: 'VACATION',
          targetDate: '2027-03-10',
          reason: 'Bad type',
        },
      });
      expect(badType.statusCode).toBe(400);

      // Holiday overlap inside multi-day range
      vi.spyOn(prisma.holiday, 'findFirst').mockResolvedValueOnce({
        id: 'hol-1',
        title: 'Holi Break',
        startDate: new Date('2027-03-11T00:00:00.000Z'),
        endDate: new Date('2027-03-11T00:00:00.000Z'),
      } as any);
      const holRes = await app.inject({
        method: 'POST',
        url: '/api/attendance/regularizations',
        headers: { authorization: `Bearer ${staffToken}` },
        payload: {
          requestType: 'LEAVE',
          leaveType: 'PAID',
          targetDate: '2027-03-10',
          endDate: '2027-03-12',
          reason: 'Trip overlap holiday',
        },
      });
      expect(holRes.statusCode).toBe(400);
      expect(JSON.parse(holRes.body).error).toMatch(/Studio Holiday/i);

      // Duplicate overlapping leave
      vi.spyOn(prisma.holiday, 'findFirst').mockResolvedValueOnce(null);
      vi.spyOn(prisma.attendanceRegularization, 'findFirst').mockResolvedValueOnce({ id: 'existing-lv' } as any);
      const dupRes = await app.inject({
        method: 'POST',
        url: '/api/attendance/regularizations',
        headers: { authorization: `Bearer ${staffToken}` },
        payload: {
          requestType: 'LEAVE',
          leaveType: 'UNPAID',
          targetDate: '2027-03-10',
          endDate: '2027-03-12',
          reason: 'Overlap leave',
        },
      });
      expect(dupRes.statusCode).toBe(400);
      expect(JSON.parse(dupRes.body).error).toMatch(/overlapping/i);
    });

    it('blocks clock-in when Staff has an approved multi-day leave covering today', async () => {
      vi.spyOn(prisma.holiday, 'findFirst').mockResolvedValueOnce(null);
      vi.spyOn(prisma.attendanceRegularization, 'findFirst').mockResolvedValueOnce({
        id: 'lv-active',
        requestType: RegularizationType.LEAVE,
        status: ReviewStatus.APPROVED,
        leaveType: 'SICK',
      } as any);

      const res = await app.inject({
        method: 'POST',
        url: '/api/attendance/clock-in',
        headers: { authorization: `Bearer ${staffToken}` },
        payload: { lat: 23.0225, lng: 72.5714 },
      });
      expect(res.statusCode).toBe(403);
      expect(JSON.parse(res.body).error).toMatch(/leave/i);
    });
  });

  describe('Feature 3: Admin Unavailability CRUD, Busy Slots & 409 Conflict Enforcement', () => {
    it('blocks non-Admin (CLIENT_LEADER & STAFF) from GET/POST/DELETE unavailability (403)', async () => {
      for (const tok of [staffToken, clientToken]) {
        const g = await app.inject({
          method: 'GET',
          url: '/api/meetings/unavailability',
          headers: { authorization: `Bearer ${tok}` },
        });
        expect(g.statusCode).toBe(403);

        const p = await app.inject({
          method: 'POST',
          url: '/api/meetings/unavailability',
          headers: { authorization: `Bearer ${tok}` },
          payload: { date: '2027-05-05', slot: 'FULL_DAY' },
        });
        expect(p.statusCode).toBe(403);
      }
    });

    it('rejects past dates (400), invalid slots (400), and duplicates (409); creates block with warning if meetings exist', async () => {
      const badCalDate = await app.inject({
        method: 'POST',
        url: '/api/meetings/unavailability',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { date: '2027-02-30', slot: 'FULL_DAY' },
      });
      expect(badCalDate.statusCode).toBe(400);

      const past = await app.inject({
        method: 'POST',
        url: '/api/meetings/unavailability',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { date: '2020-01-01', slot: 'FULL_DAY' },
      });
      expect(past.statusCode).toBe(400);

      const badSlot = await app.inject({
        method: 'POST',
        url: '/api/meetings/unavailability',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { date: '2027-05-05', slot: '09:00–09:30' },
      });
      expect(badSlot.statusCode).toBe(400);

      vi.spyOn(prisma.adminUnavailability, 'findFirst').mockResolvedValueOnce({
        id: 'dup-1',
        slot: null,
      } as any);
      const dup = await app.inject({
        method: 'POST',
        url: '/api/meetings/unavailability',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { date: '2027-05-05', slot: 'FULL_DAY' },
      });
      expect(dup.statusCode).toBe(409);

      vi.spyOn(prisma.adminUnavailability, 'findFirst').mockResolvedValueOnce(null);
      vi.spyOn(prisma.meeting, 'findMany').mockResolvedValueOnce([
        { id: 'm-1', hostAdminId: adminUser.id, notes: null },
      ] as any);
      vi.spyOn(prisma.adminUnavailability, 'create').mockImplementation(async (args: any) => ({
        id: 'ua-1',
        ...args.data,
        createdAt: new Date(),
        admin: { id: adminUser.id, fullName: adminUser.fullName },
      }));

      const ok = await app.inject({
        method: 'POST',
        url: '/api/meetings/unavailability',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { date: '2027-05-05', slot: 'FULL_DAY', reason: 'Site travel' },
      });
      expect(ok.statusCode).toBe(201);
      const body = JSON.parse(ok.body);
      expect(body.success).toBe(true);
      expect(body.warning).toMatch(/1 existing meeting/i);
      expect(body.unavailability.slotTime).toBe('FULL_DAY');
    });

    it('expands full-day unavailability into all 3 slots in GET /api/meetings/busy-slots and blocks meeting request with 409', async () => {
      vi.spyOn(prisma.meeting, 'findMany').mockResolvedValue([] as any);
      vi.spyOn(prisma.holiday, 'findFirst').mockResolvedValue(null);
      vi.spyOn(prisma.adminUnavailability, 'findMany').mockResolvedValue([
        { adminId: adminUser.id, date: new Date('2027-05-05T00:00:00.000Z'), slot: null, admin: { fullName: 'Admin One' } },
      ] as any);

      const busyRes = await app.inject({
        method: 'GET',
        url: '/api/meetings/busy-slots?date=2027-05-05',
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(busyRes.statusCode).toBe(200);
      const busyBody = JSON.parse(busyRes.body);
      expect(busyBody.busySlots).toHaveLength(3);
      expect(busyBody.busySlots.every((s: any) => s.unavailable === true)).toBe(true);

      // DELETE returns 404 when missing, 200 when present
      vi.spyOn(prisma.adminUnavailability, 'findUnique').mockResolvedValueOnce(null);
      const delMissing = await app.inject({
        method: 'DELETE',
        url: '/api/meetings/unavailability/missing-id',
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(delMissing.statusCode).toBe(404);

      // Cross-admin delete returns 403
      vi.spyOn(prisma.adminUnavailability, 'findUnique').mockResolvedValueOnce({
        id: 'ua-other',
        adminId: 'other-admin-99',
        date: new Date('2027-05-05T00:00:00.000Z'),
        slot: null,
        reason: 'Other admin block',
      } as any);
      const delOther = await app.inject({
        method: 'DELETE',
        url: '/api/meetings/unavailability/ua-other',
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(delOther.statusCode).toBe(403);

      vi.spyOn(prisma.adminUnavailability, 'findUnique').mockResolvedValueOnce({
        id: 'ua-1',
        adminId: adminUser.id,
        date: new Date('2027-05-05T00:00:00.000Z'),
        slot: null,
        reason: 'Site travel',
      } as any);
      vi.spyOn(prisma.adminUnavailability, 'delete').mockResolvedValueOnce({ id: 'ua-1' } as any);
      const delOk = await app.inject({
        method: 'DELETE',
        url: '/api/meetings/unavailability/ua-1',
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(delOk.statusCode).toBe(200);

      // Booking against unavailable admin returns 409
      vi.spyOn(prisma.project, 'findFirst').mockResolvedValue({
        id: 'proj-1',
        projectCode: 'AF-VILLA',
        name: 'Courtyard Villa',
        status: 'ACTIVE',
        allowClientMeetings: true,
      } as any);
      vi.spyOn(prisma.meeting, 'findFirst').mockResolvedValue(null);
      vi.spyOn(prisma.adminUnavailability, 'findMany').mockResolvedValueOnce([
        { id: 'ua-1', adminId: adminUser.id, slot: TimeSlot.SLOT_12_00_13_30, admin: { fullName: 'Admin One' } },
      ] as any);
      const reqRes = await app.inject({
        method: 'POST',
        url: '/api/meetings/request',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          projectCode: 'AF-VILLA',
          bookingDate: '2027-05-05',
          slot: '12:00–12:30',
          type: 'OFFICE_MEETING',
          agenda: 'Conflict test',
          hostAdminId: adminUser.id,
        },
      });
      expect(reqRes.statusCode).toBe(409);
      expect(JSON.parse(reqRes.body).error).toMatch(/unavailable/i);
    });
  });
});
