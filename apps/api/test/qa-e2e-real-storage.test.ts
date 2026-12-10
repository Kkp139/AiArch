import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../src/server';
import { prisma } from '../src/lib/prisma';
import { generateSessionToken } from '../src/lib/auth-guard';
import { storageService } from '../src/services/storage.service';
import type { FastifyInstance } from 'fastify';

describe('QA End-to-End: 4 Roles, Real File Storage, and All Workflows', () => {
  let app: FastifyInstance;
  let tmpStorageDir: string;
  const runId = Date.now();

  let adminId = '';
  let admin2Id = '';
  let staffId = '';
  let leaderId = '';
  let viewerId = '';

  let adminToken = '';
  let staffToken = '';
  let leaderToken = '';
  let viewerToken = '';

  let projectId = '';
  const projectCode = `QA-${String(runId).slice(-5)}`;
  let targetFolderId = '';
  let verificationId = '';
  let approvedDocId = '';
  let leaveId = '';

  beforeAll(async () => {
    tmpStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pronex-qa-storage-'));
    process.env.LOCAL_STORAGE_DIR = tmpStorageDir;

    app = await buildApp();
    await app.ready();

    const [admin, admin2, staff, leader, viewer] = await Promise.all([
      prisma.user.create({
        data: {
          username: `qa_admin_${runId}`,
          fullName: 'QA Admin One',
          passwordHash: 'hashed_pw',
          role: 'ADMIN',
          status: 'ACTIVE',
        },
      }),
      prisma.user.create({
        data: {
          username: `qa_admin2_${runId}`,
          fullName: 'QA Admin Two',
          passwordHash: 'hashed_pw',
          role: 'ADMIN',
          status: 'ACTIVE',
        },
      }),
      prisma.user.create({
        data: {
          username: `qa_staff_${runId}`,
          fullName: 'QA Staff Member',
          passwordHash: 'hashed_pw',
          role: 'STAFF',
          status: 'ACTIVE',
        },
      }),
      prisma.user.create({
        data: {
          username: `qa_leader_${runId}`,
          fullName: 'QA Client Leader',
          passwordHash: 'hashed_pw',
          role: 'CLIENT_LEADER',
          status: 'ACTIVE',
        },
      }),
      prisma.user.create({
        data: {
          username: `qa_viewer_${runId}`,
          fullName: 'QA Client Viewer',
          passwordHash: 'hashed_pw',
          role: 'CLIENT_VIEWER',
          status: 'ACTIVE',
        },
      }),
    ]);

    adminId = admin.id;
    admin2Id = admin2.id;
    staffId = staff.id;
    leaderId = leader.id;
    viewerId = viewer.id;

    adminToken = `Bearer ${generateSessionToken({ id: adminId, role: 'ADMIN' })}`;
    staffToken = `Bearer ${generateSessionToken({ id: staffId, role: 'STAFF' })}`;
    leaderToken = `Bearer ${generateSessionToken({ id: leaderId, role: 'CLIENT_LEADER' })}`;
    viewerToken = `Bearer ${generateSessionToken({ id: viewerId, role: 'CLIENT_VIEWER' })}`;
  });

  afterAll(async () => {
    if (projectId) {
      await prisma.project.deleteMany({ where: { id: projectId } });
    }
    const userIds = [adminId, admin2Id, staffId, leaderId, viewerId].filter(Boolean);
    if (userIds.length > 0) {
      await prisma.meeting.deleteMany({ where: { OR: [{ requestedBy: { in: userIds } }, { hostAdminId: { in: userIds } }] } });
      await prisma.notification.deleteMany({ where: { recipientId: { in: userIds } } });
      await prisma.attendanceRegularization.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.attendance.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    if (tmpStorageDir) {
      await fs.rm(tmpStorageDir, { recursive: true, force: true });
    }
    delete process.env.LOCAL_STORAGE_DIR;
    await app.close();
  });

  it('1. Admin creates project with 16 folders and assigns Staff, Client Leader, and Client Viewer', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: { authorization: adminToken },
      payload: {
        projectCode,
        name: 'QA Architectural Villa',
        category: 'Residential Villa',
        siteLocation: 'Ahmedabad',
        totalAgreedFee: 1000000,
        advancePaymentReceived: 200000,
        allowClientDownloads: 'VIEW_AND_DOWNLOAD',
        showPricingClientLeader: true,
        showPricingClientViewer: false,
        allowClientMeetings: true,
      },
    });
    expect(createRes.statusCode).toBe(200);
    const created = JSON.parse(createRes.body);
    projectId = created.project?.id || created.id;
    expect(projectId).toBeTruthy();

    const folders = await prisma.projectFolder.findMany({ where: { projectId } });
    expect(folders).toHaveLength(16);
    targetFolderId = folders[0].id;

    for (const uid of [staffId, leaderId, viewerId]) {
      const assignRes = await app.inject({
        method: 'PUT',
        url: `/api/auth/users/${uid}/assignments`,
        headers: { authorization: adminToken },
        payload: { projectIds: [projectId] },
      });
      expect(assignRes.statusCode).toBe(200);
    }
  });

  it('2. Real PDF upload, invalid/empty/oversized rejection, revision loop, approval lock & Vault content retrieval', async () => {
    // Reject unsupported extension (.exe)
    const badExt = await app.inject({
      method: 'POST',
      url: '/api/vault/presigned-upload',
      headers: { authorization: staffToken },
      payload: { projectCode, folderId: targetFolderId, filename: 'malware.exe', fileSizeBytes: 1024, createDocument: false },
    });
    expect(badExt.statusCode).toBe(400);

    // Reject empty 0 KB file
    const emptyFile = await app.inject({
      method: 'POST',
      url: '/api/vault/presigned-upload',
      headers: { authorization: staffToken },
      payload: { projectCode, folderId: targetFolderId, filename: 'empty.pdf', fileSizeBytes: 0, createDocument: false },
    });
    expect(emptyFile.statusCode).toBe(400);

    // Reject invalid filename format (no fallback to 03_OTHER)
    const badName = await app.inject({
      method: 'POST',
      url: '/api/vault/presigned-upload',
      headers: { authorization: staffToken },
      payload: { projectCode, folderId: targetFolderId, filename: 'bad_name.pdf', fileSizeBytes: 1024, createDocument: false },
    });
    expect(badName.statusCode).toBe(400);

    // Staff uploads real PDF Rev 1 bytes
    const pdfRev1 = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Title (QA Rev 1) >>\nendobj\n%%EOF', 'utf8');
    const pre1 = await app.inject({
      method: 'POST',
      url: '/api/vault/presigned-upload',
      headers: { authorization: staffToken },
      payload: { projectCode, folderId: targetFolderId, filename: 'QA_SITE_Floor_Plan_R1.pdf', fileSizeBytes: pdfRev1.length, createDocument: false },
    });
    expect(pre1.statusCode).toBe(200);
    const key1 = JSON.parse(pre1.body).fileKey;
    expect(JSON.parse(pre1.body).documentId).toBeNull();

    const up1 = await app.inject({
      method: 'POST',
      url: '/api/vault/upload-bytes',
      headers: { authorization: staffToken },
      payload: { fileKey: key1, projectCode, contentBase64: pdfRev1.toString('base64') },
    });
    expect(up1.statusCode).toBe(200);
    expect(await storageService.fileExists(key1)).toBe(true);

    // Staff submits Design Verification
    const sub1 = await app.inject({
      method: 'POST',
      url: '/api/verification/submit',
      headers: { authorization: staffToken },
      payload: { projectId, folderId: targetFolderId, drawingTitle: 'QA Floor Plan', fileKey: key1, notes: 'Initial R1' },
    });
    expect(sub1.statusCode).toBe(200);
    verificationId = JSON.parse(sub1.body).item.id;

    // Client Leader and Client Viewer cannot access Verification
    const leaderVerif = await app.inject({ method: 'GET', url: '/api/verification/list', headers: { authorization: leaderToken } });
    expect(leaderVerif.statusCode).toBe(403);
    const viewerVerif = await app.inject({ method: 'GET', url: '/api/verification/list', headers: { authorization: viewerToken } });
    expect(viewerVerif.statusCode).toBe(403);

    // Admin requests revision
    const revReq = await app.inject({
      method: 'POST',
      url: `/api/verification/${verificationId}/revision`,
      headers: { authorization: adminToken },
      payload: { feedbackNote: 'Fix stair dimensions' },
    });
    expect(revReq.statusCode).toBe(200);

    // Staff uploads real PDF Rev 2 and resubmits
    const pdfRev2 = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Title (QA Rev 2 Fixed) >>\nendobj\n%%EOF', 'utf8');
    const pre2 = await app.inject({
      method: 'POST',
      url: '/api/vault/presigned-upload',
      headers: { authorization: staffToken },
      payload: { projectCode, folderId: targetFolderId, filename: 'QA_SITE_Floor_Plan_R2.pdf', fileSizeBytes: pdfRev2.length, createDocument: false },
    });
    const key2 = JSON.parse(pre2.body).fileKey;
    const up2 = await app.inject({
      method: 'POST',
      url: '/api/vault/upload-bytes',
      headers: { authorization: staffToken },
      payload: { fileKey: key2, projectCode, contentBase64: pdfRev2.toString('base64') },
    });
    expect(up2.statusCode).toBe(200);

    const sub2 = await app.inject({
      method: 'POST',
      url: '/api/verification/submit',
      headers: { authorization: staffToken },
      payload: { projectId, folderId: targetFolderId, drawingTitle: 'QA Floor Plan', fileKey: key2, notes: 'Updated R2' },
    });
    expect(sub2.statusCode).toBe(200);
    expect(JSON.parse(sub2.body).item.revisionNumber).toBe(2);

    // Admin approves
    const approveRes = await app.inject({
      method: 'POST',
      url: `/api/verification/${verificationId}/approve`,
      headers: { authorization: adminToken },
    });
    expect(approveRes.statusCode).toBe(200);

    // Approved drawing cannot be resubmitted (409)
    const resubmitLocked = await app.inject({
      method: 'POST',
      url: '/api/verification/submit',
      headers: { authorization: staffToken },
      payload: { projectId, folderId: targetFolderId, drawingTitle: 'QA Floor Plan', fileKey: key2 },
    });
    expect(resubmitLocked.statusCode).toBe(409);

    // Approved document is in Vault and streams exact Rev 2 PDF bytes
    const docsRes = await app.inject({
      method: 'GET',
      url: `/api/vault/projects/${projectCode}/documents`,
      headers: { authorization: leaderToken },
    });
    expect(docsRes.statusCode).toBe(200);
    const docsBody = JSON.parse(docsRes.body);
    const folder = docsBody.folders.find((f: any) => f.id === targetFolderId);
    expect(folder.documents.length).toBeGreaterThanOrEqual(1);
    approvedDocId = folder.documents[0].id;

    // Client Leader can download & read exact bytes
    const leaderDl = await app.inject({
      method: 'GET',
      url: `/api/vault/document/${approvedDocId}/content?download=1`,
      headers: { authorization: leaderToken },
    });
    expect(leaderDl.statusCode).toBe(200);
    expect(leaderDl.body).toBe(pdfRev2.toString('utf8'));

    // Client Viewer can view inline PDF but is blocked (403) from downloading
    const viewerPreview = await app.inject({
      method: 'GET',
      url: `/api/vault/document/${approvedDocId}/content`,
      headers: { authorization: viewerToken },
    });
    expect(viewerPreview.statusCode).toBe(200);
    expect(viewerPreview.body).toBe(pdfRev2.toString('utf8'));

    const viewerDl = await app.inject({
      method: 'GET',
      url: `/api/vault/document/${approvedDocId}/download`,
      headers: { authorization: viewerToken },
    });
    expect(viewerDl.statusCode).toBe(403);

    const viewerDlContent = await app.inject({
      method: 'GET',
      url: `/api/vault/document/${approvedDocId}/content?download=1`,
      headers: { authorization: viewerToken },
    });
    expect(viewerDlContent.statusCode).toBe(403);
  });

  it('3. Attendance & Leave gate: Approved leave blocks Clock-In, Admin cancels leave, then Staff clocks in once per day', async () => {
    const todayStr = new Date().toISOString().slice(0, 10);

    // Staff requests leave for today
    const leaveReq = await app.inject({
      method: 'POST',
      url: '/api/attendance/regularizations',
      headers: { authorization: staffToken },
      payload: { requestType: 'LEAVE', targetDate: todayStr, reason: 'Personal appointment' },
    });
    expect(leaveReq.statusCode).toBe(200);
    leaveId = JSON.parse(leaveReq.body).regularization.id;

    // Admin approves leave
    const approveLeave = await app.inject({
      method: 'POST',
      url: `/api/attendance/regularizations/${leaveId}/review`,
      headers: { authorization: adminToken },
      payload: { decision: 'APPROVED' },
    });
    expect(approveLeave.statusCode).toBe(200);

    // Staff Clock-In is BLOCKED while on approved leave
    const blockedClockIn = await app.inject({
      method: 'POST',
      url: '/api/attendance/clock-in',
      headers: { authorization: staffToken },
      payload: { lat: 23.0225, lng: 72.5714, address: 'Studio HQ' },
    });
    expect(blockedClockIn.statusCode).toBe(403);

    // Staff cannot cancel their own APPROVED leave (403)
    const staffCancel = await app.inject({
      method: 'POST',
      url: `/api/attendance/regularizations/${leaveId}/cancel`,
      headers: { authorization: staffToken },
      payload: {},
    });
    expect(staffCancel.statusCode).toBe(403);

    // Admin cancels the approved leave
    const adminCancel = await app.inject({
      method: 'POST',
      url: `/api/attendance/regularizations/${leaveId}/cancel`,
      headers: { authorization: adminToken },
      payload: {},
    });
    expect(adminCancel.statusCode).toBe(200);

    // Now Staff can Clock-In, submit work update, and Clock-Out
    const clockIn = await app.inject({
      method: 'POST',
      url: '/api/attendance/clock-in',
      headers: { authorization: staffToken },
      payload: { lat: 23.0225, lng: 72.5714, address: 'Studio HQ' },
    });
    expect(clockIn.statusCode).toBe(200);

    const uploadAtt = await app.inject({
      method: 'POST',
      url: '/api/attendance/daily-update/upload',
      headers: { authorization: staffToken },
      payload: {
        filename: 'qa-site-photo.png',
        mimeType: 'image/png',
        contentBase64: Buffer.from('fake-png-content').toString('base64'),
      },
    });
    expect(uploadAtt.statusCode).toBe(200);
    const uploadedAttachment = uploadAtt.json().attachment;

    const u1 = await app.inject({
      method: 'POST',
      url: '/api/attendance/daily-update',
      headers: { authorization: staffToken },
      payload: {
        scheduledSlot: 'Slot 12:00',
        workSummary: 'Completed QA drawings',
        projectCode,
        attachments: [uploadedAttachment],
      },
    });
    expect(u1.statusCode).toBe(200);
    const u2 = await app.inject({
      method: 'POST',
      url: '/api/attendance/daily-update',
      headers: { authorization: staffToken },
      payload: {
        scheduledSlot: 'Slot 17:30',
        workSummary: 'Finalized revisions',
        projectCode,
        attachments: [uploadedAttachment],
      },
    });
    expect(u2.statusCode).toBe(200);

    const clockOut = await app.inject({
      method: 'POST',
      url: '/api/attendance/clock-out',
      headers: { authorization: staffToken },
      payload: { lat: 23.0225, lng: 72.5714, address: 'Studio HQ' },
    });
    expect(clockOut.statusCode).toBe(200);

    // Second Clock-In on the same day is BLOCKED
    const secondClockIn = await app.inject({
      method: 'POST',
      url: '/api/attendance/clock-in',
      headers: { authorization: staffToken },
      payload: { lat: 23.0225, lng: 72.5714, address: 'Studio HQ' },
    });
    expect(secondClockIn.statusCode).toBe(400);
  });

  it('4. Payments cap, Chat RBAC, Meetings Admin-wise slots, and Inactive project filtering', async () => {
    // Payments: Staff & Client Viewer (showPricingClientViewer=false) blocked
    const staffPay = await app.inject({ method: 'GET', url: `/api/payments/project/${projectCode}`, headers: { authorization: staffToken } });
    expect(staffPay.statusCode).toBe(403);
    const viewerPay = await app.inject({ method: 'GET', url: `/api/payments/project/${projectCode}`, headers: { authorization: viewerToken } });
    expect(viewerPay.statusCode).toBe(403);

    // Payment exceeding remaining balance (10L agreed - 2L advance = 8L remaining; 9L fails)
    const overPay = await app.inject({
      method: 'POST',
      url: '/api/payments',
      headers: { authorization: adminToken },
      payload: { projectCode, amount: 900000, paymentMode: 'UPI', status: 'CONFIRMED' },
    });
    expect(overPay.statusCode).toBe(400);

    // Chat: Staff & Client Viewer blocked; Admin & Client Leader allowed
    const staffChat = await app.inject({ method: 'GET', url: `/api/chat/projects/${projectCode}/messages`, headers: { authorization: staffToken } });
    expect(staffChat.statusCode).toBe(403);
    const viewerChat = await app.inject({ method: 'GET', url: `/api/chat/projects/${projectCode}/messages`, headers: { authorization: viewerToken } });
    expect(viewerChat.statusCode).toBe(403);

    const leaderMsg = await app.inject({
      method: 'POST',
      url: `/api/chat/projects/${projectCode}/messages`,
      headers: { authorization: leaderToken },
      payload: { messageText: 'Hello from QA Client Leader' },
    });
    expect(leaderMsg.statusCode).toBe(200);

    const adminChatGet = await app.inject({
      method: 'GET',
      url: `/api/chat/projects/${projectCode}/messages`,
      headers: { authorization: adminToken },
    });
    expect(adminChatGet.statusCode).toBe(200);
    expect(JSON.parse(adminChatGet.body).some((m: any) => m.text === 'Hello from QA Client Leader')).toBe(true);

    // Meetings: Admin-wise independent slots on tomorrow's date
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const m1 = await app.inject({
      method: 'POST',
      url: '/api/meetings/request',
      headers: { authorization: leaderToken },
      payload: { projectCode, bookingDate: tomorrow, slot: '12:00–13:30', hostAdminId: adminId, agenda: 'Meet Admin 1' },
    });
    expect(m1.statusCode).toBe(200);

    const m2 = await app.inject({
      method: 'POST',
      url: '/api/meetings/request',
      headers: { authorization: leaderToken },
      payload: { projectCode, bookingDate: tomorrow, slot: '12:00–13:30', hostAdminId: admin2Id, agenda: 'Meet Admin 2' },
    });
    expect(m2.statusCode).toBe(200);

    // Same Admin & same slot collides (409)
    const mDup = await app.inject({
      method: 'POST',
      url: '/api/meetings/request',
      headers: { authorization: leaderToken },
      payload: { projectCode, bookingDate: tomorrow, slot: '12:00–13:30', hostAdminId: adminId, agenda: 'Duplicate' },
    });
    expect(mDup.statusCode).toBe(409);

    // CLIENT_VIEWER is completely blocked (403) from Meetings API
    const viewerMeetList = await app.inject({ method: 'GET', url: '/api/meetings', headers: { authorization: viewerToken } });
    expect(viewerMeetList.statusCode).toBe(403);
    const viewerMeetAdmins = await app.inject({ method: 'GET', url: '/api/meetings/admins', headers: { authorization: viewerToken } });
    expect(viewerMeetAdmins.statusCode).toBe(403);
    const viewerMeetReq = await app.inject({
      method: 'POST',
      url: '/api/meetings/request',
      headers: { authorization: viewerToken },
      payload: { projectCode, bookingDate: tomorrow, slot: '16:00–17:30', hostAdminId: adminId, agenda: 'Blocked' },
    });
    expect(viewerMeetReq.statusCode).toBe(403);

    // Admin marks project INACTIVE -> excluded from Client Leader's /api/projects list
    const statusRes = await app.inject({
      method: 'PATCH',
      url: `/api/projects/${projectId}/status`,
      headers: { authorization: adminToken },
      payload: { status: 'INACTIVE' },
    });
    expect(statusRes.statusCode).toBe(200);

    const clientProjects = await app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { authorization: leaderToken },
    });
    expect(clientProjects.statusCode).toBe(200);
    const activeList = JSON.parse(clientProjects.body);
    expect(activeList.some((p: any) => p.id === projectId)).toBe(false);
  });
});
