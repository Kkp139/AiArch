import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../src/server';
import { prisma } from '../src/lib/prisma';
import { generateSessionToken } from '../src/lib/auth-guard';

describe('Holiday & Attendance Negative / Edge-Case Validations', () => {
  let adminToken = '';
  let staffToken = '';
  let adminId = '';
  let staffId = '';
  const createdHolidayIds: string[] = [];

  beforeAll(async () => {
    const admin = await prisma.user.findFirst({ where: { role: 'ADMIN', status: 'ACTIVE' } });
    if (!admin) throw new Error('Active ADMIN user required for holiday tests');
    adminId = admin.id;
    adminToken = generateSessionToken({ id: admin.id, role: 'ADMIN' });

    const existingStaff = await prisma.user.findFirst({ where: { role: 'STAFF', status: 'ACTIVE' } });
    if (existingStaff) {
      staffId = existingStaff.id;
      staffToken = generateSessionToken({ id: existingStaff.id, role: 'STAFF' });
    } else {
      const createdStaff = await prisma.user.create({
        data: {
          username: `test_holiday_staff_${Date.now()}`,
          fullName: 'Holiday Test Staff',
          passwordHash: 'hash',
          role: 'STAFF',
          status: 'ACTIVE',
        },
      });
      staffId = createdStaff.id;
      staffToken = generateSessionToken({ id: createdStaff.id, role: 'STAFF' });
    }
  });

  afterAll(async () => {
    if (createdHolidayIds.length > 0) {
      await prisma.holiday.deleteMany({ where: { id: { in: createdHolidayIds } } });
      await prisma.auditLog.deleteMany({ where: { entityId: { in: createdHolidayIds } } });
    }
    await prisma.notification.deleteMany({ where: { category: 'HOLIDAY' } });
    if (staffId) {
      const u = await prisma.user.findUnique({ where: { id: staffId } });
      if (u?.username.startsWith('test_holiday_staff_')) {
        await prisma.user.deleteMany({ where: { id: staffId } });
      }
    }
  });

  it('allows Admin to create a multi-day holiday and notifies active users', async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/attendance/holidays',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        title: 'Test Winter Break',
        startDate: '2027-12-18',
        endDate: '2027-12-25',
        reason: 'Annual winter break',
      },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.success).toBe(true);
    expect(body.holiday.id).toBeDefined();
    createdHolidayIds.push(body.holiday.id);

    const notifCount = await prisma.notification.count({
      where: { category: 'HOLIDAY', title: { contains: 'Test Winter Break' } },
    });
    expect(notifCount).toBeGreaterThanOrEqual(1);
    await app.close();
  });

  it('rejects subset, partial, and superset overlapping holidays with 409', async () => {
    const app = await buildApp();
    const overlappingRanges = [
      { title: 'Subset Overlap', startDate: '2027-12-21', endDate: '2027-12-23' },
      { title: 'Start Overlap', startDate: '2027-12-15', endDate: '2027-12-19' },
      { title: 'End Overlap', startDate: '2027-12-24', endDate: '2027-12-28' },
      { title: 'Superset Overlap', startDate: '2027-12-10', endDate: '2027-12-30' },
    ];

    for (const payload of overlappingRanges) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/attendance/holidays',
        headers: { authorization: `Bearer ${adminToken}` },
        payload,
      });
      expect(res.statusCode).toBe(409);
      expect(JSON.parse(res.body).error).toContain('overlap');
    }
    await app.close();
  });

  it('rejects past dates, reversed ranges, and invalid calendar dates with 400', async () => {
    const app = await buildApp();
    const badPayloads = [
      { title: 'Past Holiday', startDate: '2020-01-01', endDate: '2020-01-02' },
      { title: 'Reversed Range', startDate: '2027-11-10', endDate: '2027-11-08' },
      { title: 'Invalid Calendar Date', startDate: '2027-02-30', endDate: '2027-02-30' },
    ];

    for (const payload of badPayloads) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/attendance/holidays',
        headers: { authorization: `Bearer ${adminToken}` },
        payload,
      });
      expect(res.statusCode).toBe(400);
    }
    await app.close();
  });

  it('blocks non-Admin (STAFF) from creating or deleting holidays with 403', async () => {
    const app = await buildApp();
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/attendance/holidays',
      headers: { authorization: `Bearer ${staffToken}` },
      payload: { title: 'Staff Holiday', startDate: '2027-10-10', endDate: '2027-10-10' },
    });
    expect(createRes.statusCode).toBe(403);

    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/attendance/holidays/${createdHolidayIds[0]}`,
      headers: { authorization: `Bearer ${staffToken}` },
    });
    expect(delRes.statusCode).toBe(403);
    await app.close();
  });

  it('rejects future dates in Admin attendance overview with 400', async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: 'GET',
      url: '/api/attendance/admin/overview?date=2099-01-01',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toContain('Future dates');
    await app.close();
  });

  it('blocks meeting booking and leave submission on a holiday', async () => {
    const app = await buildApp();
    const meetingRes = await app.inject({
      method: 'POST',
      url: '/api/meetings/request',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        bookingDate: '2027-12-21',
        slot: '12:00–13:30',
        agenda: 'Should fail on holiday',
      },
    });
    expect(meetingRes.statusCode).toBe(400);
    expect(JSON.parse(meetingRes.body).error).toContain('Holiday');

    const leaveRes = await app.inject({
      method: 'POST',
      url: '/api/attendance/regularizations',
      headers: { authorization: `Bearer ${staffToken}` },
      payload: {
        requestType: 'LEAVE',
        targetDate: '2027-12-21',
        reason: 'Leave on holiday should fail',
      },
    });
    expect(leaveRes.statusCode).toBe(400);
    expect(JSON.parse(leaveRes.body).error).toContain('Holiday');
    await app.close();
  });

  it('allows Admin to delete a holiday', async () => {
    const app = await buildApp();
    const id = createdHolidayIds[0];
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/attendance/holidays/${id}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(delRes.statusCode).toBe(200);
    expect(JSON.parse(delRes.body).success).toBe(true);
    await app.close();
  });
});
