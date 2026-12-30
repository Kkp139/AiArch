import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import path from 'path';
import { z } from 'zod';
import { RegularizationType, ReviewStatus, UserRole } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { validateClockIn, validateClockOutWithWorkUpdatesGate } from './attendance.service';
import { resolveUserFromRequest, userHasProjectAccess } from '../../lib/auth-guard';
import { recordAuditLog } from '../../lib/audit.service';
import { notificationQueueService } from '../../lib/queue.service';
import { emitNotificationToUser } from '../../gateway/socket.gateway';
import { setFileStreamingHeaders } from '../../lib/file-headers';
import { storageService } from '../../services/storage.service';
import {
  isValidWorkUpdateFileKey,
  MAX_ATTACHMENT_SIZE_BYTES,
  MAX_WORK_UPDATE_ATTACHMENTS,
  resolveAllowedAttachmentMime,
  sanitizeWorkUpdateAttachments,
} from './work-updates.service';
import {
  getConfiguredWorkSlots,
  getSessionSlotBreakdown,
} from './work-slots.service';
import {
  findHolidayForDate,
  findOverlappingHoliday,
  formatHolidayRangeLabel,
  isValidCalendarYmd,
  toIstDateString,
  toIstDayBounds,
  toUtcDayBounds,
} from './holiday.service';

export const LEAVE_TYPES = ['CASUAL', 'SICK', 'PAID', 'UNPAID'] as const;
export type LeaveTypeCode = (typeof LEAVE_TYPES)[number];

function computeDurationDays(startYmd: string, endYmd?: string | null): number {
  const s = new Date(`${startYmd}T12:00:00Z`);
  const e = endYmd && /^\d{4}-\d{2}-\d{2}$/.test(endYmd) ? new Date(`${endYmd}T12:00:00Z`) : s;
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) return 1;
  return Math.round((e.getTime() - s.getTime()) / 86_400_000) + 1;
}

function buildApprovedLeaveRangeWhere(dayStart: Date, dayEnd: Date) {
  return {
    OR: [
      { endDate: null, targetDate: { gte: dayStart, lte: dayEnd } },
      { endDate: { not: null, gte: dayStart }, targetDate: { lte: dayEnd } },
    ],
  };
}

/** Haversine distance in meters between two WGS84 coordinates. */
function calculateDistanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function verifyStaffGeofence(userRole: string, lat: number, lng: number): Promise<{ allowed: boolean; error?: string }> {
  if (userRole !== 'STAFF') {
    return { allowed: true };
  }
  const setting = await prisma.studioSetting.findUnique({ where: { id: 'singleton' } });
  if (!setting || !setting.geofenceEnabled || setting.geofenceLat == null || setting.geofenceLng == null) {
    return { allowed: true };
  }
  const radius = setting.geofenceRadiusMeters || 100;
  const distance = Math.round(calculateDistanceMeters(lat, lng, setting.geofenceLat, setting.geofenceLng));
  if (distance > radius) {
    const label = setting.geofenceAddress ? ` (${setting.geofenceAddress})` : '';
    return {
      allowed: false,
      error: `Outside Studio Geofence${label}: You are ${distance}m away, but maximum allowed distance is ${radius}m.`,
    };
  }
  return { allowed: true };
}

async function applyApprovedRegularizationToAttendance(
  tx: any,
  params: {
    attendanceId: string | null;
    userId: string;
    targetDate?: Date;
    requestedClockIn: Date | null;
    requestedClockOut: Date | null;
  }
) {
  let targetAttendanceId = params.attendanceId;

  if (!targetAttendanceId && params.requestedClockOut) {
    const targetYmd = params.targetDate
      ? params.targetDate.toISOString().slice(0, 10)
      : toIstDateString(params.requestedClockOut);
    const { start, end } = toIstDayBounds(targetYmd);
    const openSession = await tx.attendance.findFirst({
      where: {
        userId: params.userId,
        clockOutAt: null,
        clockInAt: { gte: start, lte: end },
      },
      orderBy: { clockInAt: 'desc' },
      select: { id: true },
    });
    if (openSession) {
      targetAttendanceId = openSession.id;
    }
  }

  if (targetAttendanceId) {
    await tx.attendance.update({
      where: { id: targetAttendanceId },
      data: {
        isRegularized: true,
        ...(params.requestedClockIn ? { clockInAt: params.requestedClockIn } : {}),
        ...(params.requestedClockOut ? { clockOutAt: params.requestedClockOut } : {}),
      },
    });
  } else if (params.requestedClockIn) {
    await tx.attendance.create({
      data: {
        userId: params.userId,
        clockInAt: params.requestedClockIn,
        clockInLat: 23.0225,
        clockInLng: 72.5714,
        clockInAddress: 'Regularized by Admin',
        clockOutAt: params.requestedClockOut,
        clockOutLat: params.requestedClockOut ? 23.0225 : null,
        clockOutLng: params.requestedClockOut ? 72.5714 : null,
        clockOutAddress: params.requestedClockOut ? 'Regularized by Admin' : null,
        isRegularized: true,
      },
    });
  }
}

export async function attendanceRoutes(app: FastifyInstance) {
  // Get active session status and pending updates (Staff and Admin only)
  app.get('/api/attendance/status', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required. Please sign in to access attendance.' });
    }

    if (user.role !== 'STAFF' && user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Attendance tracking is restricted to Staff and Admin.' });
    }

    const holidayTodayRecord = await findHolidayForDate(new Date());
    const holidayToday = holidayTodayRecord
      ? {
          id: holidayTodayRecord.id,
          title: holidayTodayRecord.title,
          startDate: holidayTodayRecord.startDate.toISOString().slice(0, 10),
          endDate: holidayTodayRecord.endDate.toISOString().slice(0, 10),
          reason: holidayTodayRecord.reason,
        }
      : null;

    const targetStaffId = user.role === 'STAFF' ? user.id : (await prisma.user.findFirst({ where: { role: 'STAFF' } }))?.id;
    if (!targetStaffId) {
      return { isClockedIn: false, pendingUpdates: [], holidayToday, pendingPreviousSession: null };
    }

    // Find today's IST active attendance session (clockOutAt is null) and today's approved leave
    const todayIstYmd = toIstDateString(new Date());
    const { start: startOfToday, end: endOfToday } = toUtcDayBounds(todayIstYmd);
    const { start: startOfTodayIst, end: endOfTodayIst } = toIstDayBounds(todayIstYmd);

    const [activeSession, approvedLeaveToday, pendingPreviousSession] = await Promise.all([
      prisma.attendance.findFirst({
        where: {
          userId: targetStaffId,
          clockOutAt: null,
          clockInAt: { gte: startOfTodayIst, lte: endOfTodayIst },
        },
        include: {
          dailyUpdates: true,
        },
        orderBy: { clockInAt: 'desc' },
      }),
      prisma.attendanceRegularization.findFirst({
        where: {
          userId: targetStaffId,
          requestType: RegularizationType.LEAVE,
          status: ReviewStatus.APPROVED,
          ...buildApprovedLeaveRangeWhere(startOfToday, endOfToday),
        },
        select: {
          id: true,
          reason: true,
          targetDate: true,
          endDate: true,
          leaveType: true,
        },
      }),
      prisma.attendance.findFirst({
        where: {
          userId: targetStaffId,
          clockOutAt: null,
          clockInAt: { lt: startOfTodayIst },
        },
        orderBy: { clockInAt: 'desc' },
        select: { id: true, clockInAt: true },
      }),
    ]);

    const pendingPreviousSessionPayload = pendingPreviousSession
      ? {
          id: pendingPreviousSession.id,
          clockInAt: pendingPreviousSession.clockInAt,
          date: toIstDateString(pendingPreviousSession.clockInAt),
        }
      : null;

    const leavePayload = approvedLeaveToday
      ? (() => {
          const sYmd = approvedLeaveToday.targetDate.toISOString().split('T')[0];
          const eYmd = approvedLeaveToday.endDate
            ? approvedLeaveToday.endDate.toISOString().split('T')[0]
            : sYmd;
          return {
            id: approvedLeaveToday.id,
            reason: approvedLeaveToday.reason,
            leaveType: approvedLeaveToday.leaveType || 'CASUAL',
            targetDate: sYmd,
            endDate: eYmd,
            durationDays: computeDurationDays(sYmd, eYmd),
          };
        })()
      : null;

    const configuredSlots = await getConfiguredWorkSlots();

    if (!activeSession) {
      return {
        isClockedIn: false,
        activeSession: null,
        pendingUpdates: [],
        notApplicableSlots: [],
        scheduledSlots: configuredSlots,
        approvedLeaveToday: leavePayload,
        holidayToday,
        pendingPreviousSession: pendingPreviousSessionPayload,
      };
    }

    const submittedSlots = activeSession.dailyUpdates.map(u => u.scheduledSlot);
    const { pendingSlots, notApplicableSlots } = getSessionSlotBreakdown(configuredSlots, {
      clockInAt: activeSession.clockInAt,
      referenceTime: new Date(),
      submittedSlots,
      forClockOut: false,
    });

    return {
      isClockedIn: true,
      activeSession: {
        id: activeSession.id,
        clockInAt: activeSession.clockInAt,
        clockInAddress: activeSession.clockInAddress,
      },
      pendingUpdates: pendingSlots,
      notApplicableSlots,
      scheduledSlots: configuredSlots,
      approvedLeaveToday: leavePayload,
      holidayToday,
      pendingPreviousSession: pendingPreviousSessionPayload,
      submittedUpdates: activeSession.dailyUpdates.map(u => ({
        id: u.id,
        slot: u.scheduledSlot,
        workSummary: u.workSummary,
        submittedAt: u.submittedAt,
        attachments: sanitizeWorkUpdateAttachments((u as any).attachments),
        adminRating: u.adminRating ?? null,
        ratingNote: u.ratingNote ?? null,
        ratedAt: u.ratedAt ? u.ratedAt.toISOString() : null,
      })),
    };
  });

  // Staff Clock-In with mandatory GPS
  app.post('/api/attendance/clock-in', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'STAFF' && user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only staff can clock in.' });
    }

    const schema = z.object({
      lat: z.number(),
      lng: z.number(),
      address: z.string().optional().default('Ahmedabad Studio HQ'),
    });

    const body = schema.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'Valid GPS coordinates (lat, lng) are mandatory' });
    }

    const holidayToday = await findHolidayForDate(new Date());
    if (holidayToday) {
      return reply.status(403).send({
        error: `Studio is closed today for holiday (${holidayToday.title}). Clock-In is disabled on holidays.`,
      });
    }

    const staffId = user.id;

    const todayIstYmd = toIstDateString(new Date());
    const { start: startOfToday, end: endOfToday } = toUtcDayBounds(todayIstYmd);
    const { start: startOfTodayIst, end: endOfTodayIst } = toIstDayBounds(todayIstYmd);

    // 1. Block Clock-In if Staff has an APPROVED Leave covering today (including multi-day)
    const approvedLeaveToday = await prisma.attendanceRegularization.findFirst({
      where: {
        userId: staffId,
        requestType: RegularizationType.LEAVE,
        status: ReviewStatus.APPROVED,
        ...buildApprovedLeaveRangeWhere(startOfToday, endOfToday),
      },
    });
    if (approvedLeaveToday) {
      return reply.status(403).send({
        error: 'You are on approved leave today and cannot clock in. Please ask your Admin to cancel your leave first.',
      });
    }

    const geofenceCheck = await verifyStaffGeofence(user.role, body.data.lat, body.data.lng);
    if (!geofenceCheck.allowed) {
      return reply.status(403).send({ error: geofenceCheck.error });
    }

    // 2. Block Clock-In if a prior IST day has an unclosed session (missing Clock-Out)
    const pendingPreviousSession = await prisma.attendance.findFirst({
      where: {
        userId: staffId,
        clockOutAt: null,
        clockInAt: { lt: startOfTodayIst },
      },
      orderBy: { clockInAt: 'desc' },
      select: { id: true, clockInAt: true },
    });
    if (pendingPreviousSession) {
      return reply.status(403).send({
        error: `Clock-In blocked: Your previous session on ${toIstDateString(pendingPreviousSession.clockInAt)} is missing Clock-Out. Please submit a Regularization request or ask your Admin to Force Clock-Out.`,
        pendingPreviousSession: {
          id: pendingPreviousSession.id,
          clockInAt: pendingPreviousSession.clockInAt,
          date: toIstDateString(pendingPreviousSession.clockInAt),
        },
      });
    }

    // 3. Enforce only one Clock-In per IST day
    const existingSessionToday = await prisma.attendance.findFirst({
      where: {
        userId: staffId,
        clockInAt: { gte: startOfTodayIst, lte: endOfTodayIst },
      },
    });

    if (existingSessionToday) {
      if (!existingSessionToday.clockOutAt) {
        return reply.status(400).send({ error: 'You are already clocked in today. Please complete your active session.' });
      }
      return reply.status(400).send({
        error: 'You have already clocked in today. Only one clock-in/clock-out session is allowed per day.',
      });
    }

    const session = await prisma.attendance.create({
      data: {
        userId: staffId,
        clockInAt: new Date(),
        clockInLat: body.data.lat,
        clockInLng: body.data.lng,
        clockInAddress: body.data.address,
      },
    });

    return {
      success: true,
      attendanceId: session.id,
      clockInAt: session.clockInAt,
      lat: Number(session.clockInLat),
      lng: Number(session.clockInLng),
      address: session.clockInAddress,
      message: 'Clock-In recorded successfully with high-accuracy GPS verification.',
    };
  });

  // Submit Daily Work Update
  // Upload Daily Work Update Attachment (Staff/Admin: PDF, PNG, JPG, JPEG; max 10 MB; non-empty)
  app.post(
    '/api/attendance/daily-update/upload',
    { bodyLimit: 15 * 1024 * 1024 },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const user = await resolveUserFromRequest(request);
      if (!user) {
        return reply.status(401).send({ error: 'Authentication required.' });
      }
      if (user.role !== 'STAFF' && user.role !== 'ADMIN') {
        return reply.status(403).send({ error: 'Access denied: Only staff can upload daily update attachments.' });
      }

      const uploadSchema = z.object({
        filename: z.string().min(1, 'Filename is required').max(255),
        mimeType: z.string().optional(),
        contentBase64: z.string().min(1, 'File content is required'),
      });

      const parsed = uploadSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid upload payload.' });
      }

      const { filename, mimeType, contentBase64 } = parsed.data;
      const resolvedMime = resolveAllowedAttachmentMime(filename, mimeType);
      if (!resolvedMime) {
        return reply.status(400).send({
          error: 'Unsupported file type. Only PDF, PNG, JPG, and JPEG files are allowed.',
        });
      }

      const rawBase64 = contentBase64.includes(',') ? contentBase64.split(',').pop() || '' : contentBase64;
      const buffer = Buffer.from(rawBase64, 'base64');
      if (buffer.length <= 0) {
        return reply.status(400).send({ error: 'Empty (0 KB) files cannot be uploaded.' });
      }
      if (buffer.length > MAX_ATTACHMENT_SIZE_BYTES) {
        return reply.status(400).send({ error: 'File size exceeds the maximum 10 MB limit.' });
      }

      const safeBaseName = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '_');
      const fileKey = `daily-updates/${user.id}/${Date.now()}_${safeBaseName}`;
      const saved = await storageService.saveFile(fileKey, buffer);

      return {
        success: true,
        attachment: {
          key: fileKey,
          name: path.basename(filename),
          mimeType: resolvedMime,
          sizeBytes: saved.sizeBytes,
        },
      };
    },
  );

  // Stream / Download Daily Work Update Attachment (Admin or owning Staff only)
  app.get(
    '/api/attendance/daily-update/file',
    async (
      request: FastifyRequest<{ Querystring: { key?: string; download?: string; token?: string } }>,
      reply: FastifyReply,
    ) => {
      if (!request.headers.authorization && request.query.token) {
        request.headers.authorization = `Bearer ${request.query.token}`;
      }
      const user = await resolveUserFromRequest(request);
      if (!user) {
        return reply.status(401).send({ error: 'Authentication required.' });
      }

      const key = request.query.key?.trim();
      if (!key || !isValidWorkUpdateFileKey(key)) {
        return reply.status(400).send({ error: 'Invalid or missing attachment key.' });
      }

      const isOwner = key.startsWith(`daily-updates/${user.id}/`);
      if (user.role !== 'ADMIN' && !isOwner) {
        return reply.status(403).send({ error: 'Access denied: You cannot access this attachment.' });
      }

      const fileBuffer = await storageService.readFile(key);
      if (!fileBuffer) {
        return reply.status(404).send({ error: 'Attachment file not found in storage.' });
      }

      const fileName = path.basename(key).replace(/^\d{10,}_/, '');
      const mimeType = resolveAllowedAttachmentMime(key) || 'application/octet-stream';
      const disposition = request.query.download === '1' ? 'attachment' : 'inline';
      setFileStreamingHeaders(reply, {
        mimeType,
        disposition,
        fileName,
      });
      return reply.send(fileBuffer);
    },
  );

  app.post('/api/attendance/daily-update', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'STAFF' && user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only staff can submit daily updates.' });
    }

    const attachmentItemSchema = z.object({
      key: z.string().refine((k) => isValidWorkUpdateFileKey(k), {
        message: 'Invalid attachment key. Please upload PDF, PNG, JPG, or JPEG files.',
      }),
      name: z.string().min(1, 'Attachment filename is required').max(255),
      mimeType: z.string().min(1),
      sizeBytes: z.number().int().positive('Empty (0 KB) attachments are not permitted').max(
        MAX_ATTACHMENT_SIZE_BYTES,
        'Attachment exceeds the 10 MB size limit',
      ),
    });

    const schema = z.object({
      attendanceId: z.string().optional(),
      projectCode: z.string().optional().default('AF-VILLA'),
      workSummary: z.string().trim().min(1, 'Work summary is required'),
      scheduledSlot: z.string().trim().min(1, 'Scheduled slot is required'),
      attachments: z
        .array(attachmentItemSchema)
        .min(1, 'Please upload at least 1 photo or PDF attachment.')
        .max(MAX_WORK_UPDATE_ATTACHMENTS, `You can attach at most ${MAX_WORK_UPDATE_ATTACHMENTS} files.`),
    });

    const body = schema.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({ error: body.error.errors[0]?.message || 'Invalid update parameters' });
    }

    if (user.role === 'STAFF') {
      const foreignAttachment = body.data.attachments.find((att) => !att.key.startsWith(`daily-updates/${user.id}/`));
      if (foreignAttachment) {
        return reply.status(403).send({ error: 'Access denied: Invalid attachment ownership.' });
      }
    }

    const configuredSlots = await getConfiguredWorkSlots();
    const matchedSlot = configuredSlots.find(
      (s) => s.label.trim().toLowerCase() === body.data.scheduledSlot.trim().toLowerCase()
    );
    if (!matchedSlot) {
      return reply.status(400).send({
        error: `Invalid scheduled slot "${body.data.scheduledSlot}". Valid slots: ${configuredSlots.map((s) => s.label).join(', ')}`,
      });
    }

    // Find today's IST active attendance session (same-day 24h rule)
    const todayIstYmd = toIstDateString(new Date());
    const { start: startOfTodayIst, end: endOfTodayIst } = toIstDayBounds(todayIstYmd);

    let attendance = null;
    if (body.data.attendanceId) {
      attendance = await prisma.attendance.findUnique({ where: { id: body.data.attendanceId } });
    } else {
      attendance = await prisma.attendance.findFirst({
        where: {
          userId: user.id,
          clockOutAt: null,
          clockInAt: { gte: startOfTodayIst, lte: endOfTodayIst },
        },
        orderBy: { clockInAt: 'desc' },
      });
    }

    if (!attendance) {
      return reply.status(400).send({ error: 'No active attendance session found for today. Please Clock-In first.' });
    }
    if (user.role !== 'ADMIN' && attendance.userId !== user.id) {
      return reply.status(403).send({ error: 'Access denied: You can only submit updates for your own attendance session.' });
    }
    if (attendance.clockOutAt) {
      return reply.status(400).send({ error: 'This attendance session is already clocked out.' });
    }
    if (toIstDateString(attendance.clockInAt) !== todayIstYmd) {
      return reply.status(400).send({
        error: 'Cannot submit work updates for a previous day session. Please submit a Regularization request.',
      });
    }

    const existingSlotUpdate = await prisma.dailyWorkUpdate.findFirst({
      where: {
        attendanceId: attendance.id,
        scheduledSlot: matchedSlot.label,
      },
      select: { id: true },
    });
    if (existingSlotUpdate) {
      return reply.status(409).send({
        error: `Work update for "${matchedSlot.label}" has already been submitted for this session.`,
      });
    }

    const project = await prisma.project.findFirst({
      where: {
        OR: [{ projectCode: body.data.projectCode }, { id: body.data.projectCode }],
      },
    });

    if (!project) {
      return reply.status(404).send({ error: 'Project not found.' });
    }
    if (user.role === 'STAFF' && (project.status !== 'ACTIVE' || !userHasProjectAccess(user, project.id))) {
      return reply.status(403).send({ error: 'Access denied: Project is inactive or not assigned to you.' });
    }

    const sanitizedAttachments = sanitizeWorkUpdateAttachments(body.data.attachments);
    const update = await prisma.dailyWorkUpdate.create({
      data: {
        userId: user.id,
        projectId: project.id,
        attendanceId: attendance.id,
        workSummary: body.data.workSummary,
        scheduledSlot: matchedSlot.label,
        attachments: sanitizedAttachments as any,
      },
    });

    // Notify all active Admins immediately when a Staff member submits a daily work update
    if (user.role === 'STAFF') {
      const admins = await prisma.user.findMany({
        where: { role: 'ADMIN', status: 'ACTIVE' },
        select: { id: true },
      });
      const staffName = user.fullName || user.username || 'Staff Member';
      const title = `Work Update Submitted (${matchedSlot.label})`;
      const message = `${staffName} submitted ${matchedSlot.label} update for ${project.projectCode}: ${body.data.workSummary.slice(0, 120)}`;
      for (const admin of admins) {
        const notif = await prisma.notification.create({
          data: {
            recipientId: admin.id,
            projectId: project.id,
            category: 'DAILY_UPDATE',
            title,
            message,
            deepLink: '/attendance',
          },
        });
        emitNotificationToUser(admin.id, notif);
        await notificationQueueService.enqueuePushNotification({
          recipientId: admin.id,
          title,
          rawBody: message,
          projectCode: project.projectCode,
          inAppNotificationId: notif.id,
        });
      }
    }

    return {
      success: true,
      updateId: update.id,
      scheduledSlot: update.scheduledSlot,
      workSummary: update.workSummary,
      attachments: sanitizedAttachments,
      submittedAt: update.submittedAt,
    };
  });

  // Admin: Optional 1-5 Star Rating & Note on Staff Daily Work Update (notifies Staff)
  app.patch('/api/attendance/daily-update/:id/rating', async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only Admin can rate daily work updates.' });
    }

    const bodySchema = z.object({
      rating: z.number().int().min(1).max(5).nullable(),
      ratingNote: z.string().trim().max(500).nullable().optional(),
    });
    const parsed = bodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid rating payload.', details: parsed.error.issues });
    }

    const existing = await prisma.dailyWorkUpdate.findUnique({
      where: { id: request.params.id },
      include: {
        project: { select: { projectCode: true, name: true } },
        user: { select: { id: true, fullName: true } },
      },
    });
    if (!existing) {
      return reply.status(404).send({ error: 'Daily work update not found.' });
    }

    const nextRating = parsed.data.rating;
    const nextNote =
      nextRating === null
        ? null
        : parsed.data.ratingNote !== undefined
          ? parsed.data.ratingNote || null
          : existing.ratingNote;

    const updated = await prisma.dailyWorkUpdate.update({
      where: { id: existing.id },
      data: {
        adminRating: nextRating,
        ratingNote: nextNote,
        ratedAt: nextRating === null ? null : new Date(),
        ratedById: nextRating === null ? null : user.id,
      },
    });

    if (nextRating !== null) {
      const projLabel = existing.project?.projectCode ? ` (${existing.project.projectCode})` : '';
      const notePart = nextNote ? ` — "${nextNote}"` : '';
      const title = `Work Update Rated ${nextRating}/5 ★`;
      const message = `${user.fullName || 'Admin'} rated your ${existing.scheduledSlot}${projLabel} update ${nextRating}/5 stars${notePart}`;
      const notif = await prisma.notification.create({
        data: {
          recipientId: existing.userId,
          projectId: existing.projectId,
          category: 'DAILY_UPDATE_RATED',
          title,
          message,
          deepLink: '/updates',
        },
      });
      emitNotificationToUser(existing.userId, notif);
      try {
        await notificationQueueService.enqueuePushNotification({
          recipientId: existing.userId,
          title,
          rawBody: message,
          projectCode: existing.project?.projectCode || 'STUDIO',
          inAppNotificationId: notif.id,
        });
      } catch (pushErr) {
        console.error('[Updates] Failed to enqueue rating push notification:', pushErr);
      }
    }

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: nextRating === null ? 'DAILY_UPDATE_RATING_CLEARED' : 'DAILY_UPDATE_RATED',
      entityType: 'DAILY_WORK_UPDATE',
      entityId: existing.id,
      newData: {
        staffName: existing.user?.fullName || existing.userId,
        slot: existing.scheduledSlot,
        adminRating: nextRating,
        ratingNote: nextNote,
      },
    });

    return {
      success: true,
      update: {
        id: updated.id,
        adminRating: updated.adminRating ?? null,
        ratingNote: updated.ratingNote ?? null,
        ratedAt: updated.ratedAt ? updated.ratedAt.toISOString() : null,
      },
    };
  });

  // Staff Clock-Out with Work Updates Hard Gate
  app.post('/api/attendance/clock-out', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'STAFF' && user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only staff can clock out.' });
    }

    const schema = z.object({
      lat: z.number(),
      lng: z.number(),
      address: z.string().optional().default('Ahmedabad Studio HQ'),
      attendanceId: z.string().optional(),
    });

    const body = schema.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'Valid GPS coordinates (lat, lng) are mandatory' });
    }

    const holidayToday = await findHolidayForDate(new Date());
    if (holidayToday) {
      return reply.status(403).send({
        error: `Studio is closed today for holiday (${holidayToday.title}). Clock-Out is disabled on holidays.`,
      });
    }

    const { start: startOfToday, end: endOfToday } = toUtcDayBounds(toIstDateString(new Date()));

    const approvedLeaveToday = await prisma.attendanceRegularization.findFirst({
      where: {
        userId: user.id,
        requestType: RegularizationType.LEAVE,
        status: ReviewStatus.APPROVED,
        ...buildApprovedLeaveRangeWhere(startOfToday, endOfToday),
      },
    });
    if (approvedLeaveToday) {
      return reply.status(403).send({
        error: 'You are on approved leave today and cannot clock out. Please ask your Admin to cancel your leave first.',
      });
    }

    const geofenceCheck = await verifyStaffGeofence(user.role, body.data.lat, body.data.lng);
    if (!geofenceCheck.allowed) {
      return reply.status(403).send({ error: geofenceCheck.error });
    }

    // Find today's IST active session (same-day 24h rule)
    const todayIstYmd = toIstDateString(new Date());
    const { start: startOfTodayIst, end: endOfTodayIst } = toIstDayBounds(todayIstYmd);

    let attendance = null;
    if (body.data.attendanceId) {
      attendance = await prisma.attendance.findUnique({
        where: { id: body.data.attendanceId },
        include: { dailyUpdates: true },
      });
    } else {
      attendance = await prisma.attendance.findFirst({
        where: {
          userId: user.id,
          clockOutAt: null,
          clockInAt: { gte: startOfTodayIst, lte: endOfTodayIst },
        },
        include: { dailyUpdates: true },
        orderBy: { clockInAt: 'desc' },
      });
    }

    if (!attendance) {
      return reply.status(400).send({ error: 'No active Clock-In session found for today to clock out from.' });
    }
    if (user.role !== 'ADMIN' && attendance.userId !== user.id) {
      return reply.status(403).send({ error: 'Access denied: You can only clock out your own attendance session.' });
    }
    if (toIstDateString(attendance.clockInAt) !== todayIstYmd) {
      return reply.status(400).send({
        error: 'Cannot clock out a previous day session. Please submit a Regularization request.',
      });
    }
    if (attendance.clockOutAt) {
      return reply.status(400).send({ error: 'This session is already clocked out.' });
    }

    // MANDATORY HARD GATE CHECK:
    // Every applicable StudioSetting slot between Clock-In and Clock-Out must be submitted!
    const configuredSlots = await getConfiguredWorkSlots();
    const submittedSlots = attendance.dailyUpdates.map(u => u.scheduledSlot);
    const { pendingSlots: requiredPendingSlots } = getSessionSlotBreakdown(configuredSlots, {
      clockInAt: attendance.clockInAt,
      referenceTime: new Date(),
      submittedSlots,
      forClockOut: true,
    });
    const requiredSet = new Set(requiredPendingSlots);
    const scheduledSlots = configuredSlots
      .map((s) => s.label)
      .filter((label) => requiredSet.has(label) || submittedSlots.includes(label));

    const gate = validateClockOutWithWorkUpdatesGate({
      scheduledSlots,
      submittedSlots,
      lat: body.data.lat,
      lng: body.data.lng,
    });

    if (!gate.allowed) {
      return reply.status(gate.statusCode || 422).send({
        error: gate.error,
        pendingSlots: gate.pendingSlots,
      });
    }

    // All gates pass: Record Clock-Out
    const completedSession = await prisma.attendance.update({
      where: { id: attendance.id },
      data: {
        clockOutAt: new Date(),
        clockOutLat: body.data.lat,
        clockOutLng: body.data.lng,
        clockOutAddress: body.data.address,
      },
    });

    return {
      success: true,
      clockOutAt: completedSession.clockOutAt,
      message: 'Clock-Out completed successfully. All scheduled work updates verified.',
    };
  });

  // Admin Force Clock-Out (allows Admin to close an active staff session, e.g. half-day / late clock-in)
  app.post('/api/attendance/admin/clock-out/:attendanceId', async (
    request: FastifyRequest<{ Params: { attendanceId: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only Admin can force clock-out staff.' });
    }

    const bodySchema = z.object({
      note: z.string().trim().max(300).optional(),
    });
    const parsed = bodySchema.safeParse(request.body || {});
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid admin clock-out payload.' });
    }

    const session = await prisma.attendance.findUnique({
      where: { id: request.params.attendanceId },
      include: { user: { select: { id: true, fullName: true } } },
    });
    if (!session) {
      return reply.status(404).send({ error: 'Attendance session not found.' });
    }
    if (session.clockOutAt) {
      return reply.status(409).send({ error: 'This attendance session is already clocked out.' });
    }
    if (toIstDateString(session.clockInAt) !== toIstDateString(new Date())) {
      return reply.status(400).send({
        error: 'Past-day missing clock-outs must be closed via Regularization so the exact clock-out time is recorded.',
      });
    }

    const completed = await prisma.attendance.update({
      where: { id: session.id },
      data: {
        clockOutAt: new Date(),
        clockOutAddress: parsed.data.note
          ? `Admin Clock-Out (${parsed.data.note})`
          : `Admin Clock-Out by ${user.fullName || 'Admin'}`,
      },
    });

    const notif = await prisma.notification.create({
      data: {
        recipientId: session.userId,
        category: 'ATTENDANCE',
        title: 'Clocked Out by Admin',
        message: `${user.fullName || 'Admin'} closed your active attendance session${parsed.data.note ? `: ${parsed.data.note}` : '.'}`,
        deepLink: '/attendance',
      },
    });
    emitNotificationToUser(session.userId, notif);

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'ADMIN_FORCE_CLOCK_OUT',
      entityType: 'ATTENDANCE',
      entityId: session.id,
      newData: { staffId: session.userId, staffName: session.user?.fullName, note: parsed.data.note || null },
    });

    return {
      success: true,
      clockOutAt: completed.clockOutAt,
      message: `Clocked out ${session.user?.fullName || 'staff'} successfully.`,
    };
  });

  // Admin Overview of all staff attendance sessions and work logs
  app.get('/api/attendance/admin/overview', async (
    request: FastifyRequest<{ Querystring: { date?: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Restricted to Admin.' });
    }

    const todayYmd = toIstDateString(new Date());
    const requestedDate = (request.query?.date || '').trim();
    const targetYmd = /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) ? requestedDate : todayYmd;

    if (targetYmd > todayYmd) {
      return reply.status(400).send({ error: 'Future dates cannot be selected for attendance.' });
    }

    const configuredSlots = await getConfiguredWorkSlots();

    const sessions = await prisma.attendance.findMany({
      where: {
        user: {
          role: 'STAFF',
        },
      },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            username: true,
            role: true,
            mobile: true,
          },
        },
        dailyUpdates: {
          include: {
            project: {
              select: {
                id: true,
                projectCode: true,
                name: true,
              },
            },
          },
          orderBy: { submittedAt: 'asc' },
        },
      },
      orderBy: { clockInAt: 'desc' },
      take: 1000,
    });

    const records = sessions.map(session => {
      const submittedSlots = session.dailyUpdates.map(u => u.scheduledSlot);
      const { pendingSlots, notApplicableSlots } = getSessionSlotBreakdown(configuredSlots, {
        clockInAt: session.clockInAt,
        referenceTime: session.clockOutAt || new Date(),
        submittedSlots,
        forClockOut: Boolean(session.clockOutAt),
      });
      const pendingUpdates = session.clockOutAt ? [] : pendingSlots;

      return {
        id: session.id,
        userId: session.userId,
        staffName: session.user?.fullName || 'Staff Member',
        username: session.user?.username || 'staff',
        mobile: session.user?.mobile || '',
        role: session.user?.role || 'STAFF',
        clockInAt: session.clockInAt,
        clockInAddress: session.clockInAddress || 'Ahmedabad Studio HQ',
        clockOutAt: session.clockOutAt,
        clockOutMissing: !session.clockOutAt && toIstDateString(session.clockInAt) < todayYmd,
        clockOutAddress: session.clockOutAddress,
        isRegularized: session.isRegularized,
        pendingUpdates,
        notApplicableSlots,
        dailyUpdates: session.dailyUpdates.map(u => ({
          id: u.id,
          slot: u.scheduledSlot,
          workSummary: u.workSummary,
          submittedAt: u.submittedAt,
          projectCode: u.project?.projectCode || 'AF-VILLA',
          attachments: sanitizeWorkUpdateAttachments((u as any).attachments),
          adminRating: u.adminRating ?? null,
          ratingNote: u.ratingNote ?? null,
          ratedAt: u.ratedAt ? u.ratedAt.toISOString() : null,
        })),
      };
    });

    // Build target date's staffRoster for all active STAFF users
    const { start: startOfTarget, end: endOfTarget } = toUtcDayBounds(targetYmd);
    const { start: startOfTargetIst, end: endOfTargetIst } = toIstDayBounds(targetYmd);

    const [activeStaff, targetSessions, targetLeaves, targetHoliday] = await Promise.all([
      prisma.user.findMany({
        where: {
          role: 'STAFF',
          status: 'ACTIVE',
          createdAt: { lte: endOfTargetIst },
        },
        select: { id: true, fullName: true, username: true, mobile: true, createdAt: true },
        orderBy: { fullName: 'asc' },
      }),
      prisma.attendance.findMany({
        where: {
          clockInAt: { gte: startOfTargetIst, lte: endOfTargetIst },
        },
        include: { dailyUpdates: true },
        orderBy: { clockInAt: 'desc' },
      }),
      prisma.attendanceRegularization.findMany({
        where: {
          requestType: RegularizationType.LEAVE,
          status: ReviewStatus.APPROVED,
          ...buildApprovedLeaveRangeWhere(startOfTarget, endOfTarget),
        },
        select: { userId: true },
      }),
      findHolidayForDate(targetYmd),
    ]);

    const leaveUserIds = new Set(targetLeaves.map((l) => l.userId));
    const staffRoster = activeStaff.map((staff) => {
      const targetSession = targetSessions.find((s) => s.userId === staff.id);
      let todayStatus: 'CLOCKED_IN' | 'CLOCKED_OUT' | 'ON_LEAVE' | 'ABSENT' = 'ABSENT';
      let pendingUpdatesCount = 0;

      if (targetSession) {
        if (!targetSession.clockOutAt) {
          todayStatus = 'CLOCKED_IN';
          const submitted = targetSession.dailyUpdates.map((u) => u.scheduledSlot);
          pendingUpdatesCount = getSessionSlotBreakdown(configuredSlots, {
            clockInAt: targetSession.clockInAt,
            referenceTime: new Date(),
            submittedSlots: submitted,
            forClockOut: false,
          }).pendingSlots.length;
        } else {
          todayStatus = 'CLOCKED_OUT';
        }
      } else if (leaveUserIds.has(staff.id)) {
        todayStatus = 'ON_LEAVE';
      }

      return {
        id: staff.id,
        fullName: staff.fullName,
        username: staff.username,
        mobile: staff.mobile,
        todayStatus,
        activeSessionId: targetSession?.id || null,
        clockInAt: targetSession?.clockInAt || null,
        clockOutAt: targetSession?.clockOutAt || null,
        clockInAddress: targetSession?.clockInAddress || null,
        pendingUpdatesCount,
        accountCreatedAt: staff.createdAt.toISOString(),
      };
    });

    return {
      records,
      staffRoster,
      selectedDate: targetYmd,
      selectedDateHoliday: targetHoliday
        ? {
            id: targetHoliday.id,
            title: targetHoliday.title,
            startDate: targetHoliday.startDate.toISOString().slice(0, 10),
            endDate: targetHoliday.endDate.toISOString().slice(0, 10),
            reason: targetHoliday.reason,
          }
        : null,
      totalCount: records.length,
      activeCount: records.filter(r => !r.clockOutAt).length,
    };
  });

  // List Studio Holidays (All authenticated users)
  app.get('/api/attendance/holidays', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }

    const holidays = await prisma.holiday.findMany({
      include: {
        createdBy: { select: { fullName: true } },
      },
      orderBy: { startDate: 'asc' },
    });

    return holidays.map((h) => ({
      id: h.id,
      title: h.title,
      startDate: h.startDate.toISOString().slice(0, 10),
      endDate: h.endDate.toISOString().slice(0, 10),
      reason: h.reason,
      createdByName: h.createdBy?.fullName || 'Admin',
      createdAt: h.createdAt,
    }));
  });

  // Create Studio Holiday (Admin only; notifies all active users & warns on existing meetings)
  app.post('/api/attendance/holidays', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only Admin can create holidays.' });
    }

    const schema = z.object({
      title: z.string().trim().min(2, 'Holiday title is required').max(120),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Start date must be YYYY-MM-DD'),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'End date must be YYYY-MM-DD').optional(),
      reason: z.string().trim().max(300).optional(),
    });

    const body = schema.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({ error: body.error.errors[0]?.message || 'Invalid holiday payload.' });
    }

    const startYmd = body.data.startDate;
    const endYmd = body.data.endDate || startYmd;
    if (!isValidCalendarYmd(startYmd) || !isValidCalendarYmd(endYmd)) {
      return reply.status(400).send({ error: 'Invalid calendar date provided.' });
    }
    const todayYmd = toIstDateString(new Date());
    if (startYmd < todayYmd) {
      return reply.status(400).send({ error: 'Cannot create a holiday for a past date.' });
    }
    if (endYmd < startYmd) {
      return reply.status(400).send({ error: 'End date cannot be earlier than start date.' });
    }

    const overlapping = await findOverlappingHoliday(startYmd, endYmd);
    if (overlapping) {
      const existingRange = formatHolidayRangeLabel(overlapping.startDate, overlapping.endDate);
      return reply.status(409).send({
        error: `Holiday dates overlap with existing holiday "${overlapping.title}" (${existingRange}). Please choose non-overlapping dates or remove the existing holiday first.`,
      });
    }

    const { start } = toUtcDayBounds(startYmd);
    const { end } = toUtcDayBounds(endYmd);

    const existingMeetingsCount = await prisma.meeting.count({
      where: {
        bookingDate: { gte: start, lte: end },
        status: { in: ['REQUESTED', 'CONFIRMED', 'RESCHEDULE_PENDING'] },
      },
    });

    const holiday = await prisma.holiday.create({
      data: {
        title: body.data.title,
        startDate: start,
        endDate: end,
        reason: body.data.reason || null,
        createdById: user.id,
      },
    });

    const activeUsers = await prisma.user.findMany({
      where: { status: 'ACTIVE' },
      select: { id: true },
    });

    const dateLabel = formatHolidayRangeLabel(start, end);
    if (activeUsers.length > 0) {
      await prisma.notification.createMany({
        data: activeUsers.map((u) => ({
          recipientId: u.id,
          category: 'HOLIDAY',
          title: `Studio Holiday: ${holiday.title}`,
          message: `Studio will be closed on ${dateLabel}${holiday.reason ? ` (${holiday.reason})` : ''}. Clock-in/out and meetings are disabled.`,
          deepLink: '/attendance',
        })),
      });
    }

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'HOLIDAY_CREATED',
      entityType: 'HOLIDAY',
      entityId: holiday.id,
      newData: { title: holiday.title, startDate: startYmd, endDate: endYmd, existingMeetingsCount },
    });

    return {
      success: true,
      holiday: {
        id: holiday.id,
        title: holiday.title,
        startDate: startYmd,
        endDate: endYmd,
        reason: holiday.reason,
        createdAt: holiday.createdAt,
      },
      existingMeetingsCount,
      warning:
        existingMeetingsCount > 0
          ? `Note: ${existingMeetingsCount} existing meeting(s) fall within this holiday range. New bookings are blocked.`
          : null,
    };
  });

  // Delete Studio Holiday (Admin only)
  app.delete('/api/attendance/holidays/:id', async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only Admin can delete holidays.' });
    }

    const existing = await prisma.holiday.findUnique({ where: { id: request.params.id } });
    if (!existing) {
      return reply.status(404).send({ error: 'Holiday not found.' });
    }

    await prisma.holiday.delete({ where: { id: existing.id } });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'HOLIDAY_DELETED',
      entityType: 'HOLIDAY',
      entityId: existing.id,
      oldData: {
        title: existing.title,
        startDate: existing.startDate.toISOString().slice(0, 10),
        endDate: existing.endDate.toISOString().slice(0, 10),
      },
    });

    return { success: true };
  });

  // Self Attendance History for Staff (and Admin) clamped to account creation date
  app.get('/api/attendance/my-history', async (
    request: FastifyRequest<{ Querystring: { from?: string; to?: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'STAFF' && user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Attendance history is restricted to Staff and Admin.' });
    }

    const userRecord = await prisma.user.findUnique({
      where: { id: user.id },
      select: { id: true, fullName: true, username: true, createdAt: true },
    });
    if (!userRecord) {
      return reply.status(404).send({ error: 'User account not found.' });
    }

    const accountCreatedYmd = toIstDateString(userRecord.createdAt);
    const todayIstYmd = toIstDateString(new Date());
    const accountStart = toIstDayBounds(accountCreatedYmd).start;
    const endOfToday = toIstDayBounds(todayIstYmd).end;

    const parseDateParam = (val: string | undefined, endOfDay: boolean): Date | null => {
      if (!val || !/^\d{4}-\d{2}-\d{2}$/.test(val.trim())) return null;
      const bounds = toIstDayBounds(val.trim());
      return endOfDay ? bounds.end : bounds.start;
    };

    const defaultFromDate = new Date(Date.now() - 89 * 86400000);
    const defaultFrom = toIstDayBounds(toIstDateString(defaultFromDate)).start;

    const parsedFrom = parseDateParam(request.query?.from, false) || defaultFrom;
    const parsedTo = parseDateParam(request.query?.to, true) || endOfToday;

    const effectiveFrom = parsedFrom < accountStart ? accountStart : parsedFrom;
    const effectiveTo = parsedTo > endOfToday ? endOfToday : parsedTo;

    if (effectiveTo < accountStart || effectiveFrom > effectiveTo) {
      return {
        staff: {
          userId: userRecord.id,
          fullName: userRecord.fullName,
          username: userRecord.username,
          accountCreatedAt: userRecord.createdAt.toISOString(),
        },
        sessions: [],
        regularizations: [],
      };
    }

    const [sessions, approvedLeaves] = await Promise.all([
      prisma.attendance.findMany({
        where: {
          userId: user.id,
          clockInAt: { gte: effectiveFrom, lte: effectiveTo },
        },
        include: {
          dailyUpdates: {
            include: {
              project: {
                select: { id: true, projectCode: true, name: true },
              },
            },
            orderBy: { submittedAt: 'asc' },
          },
        },
        orderBy: { clockInAt: 'desc' },
      }),
      prisma.attendanceRegularization.findMany({
        where: {
          userId: user.id,
          requestType: RegularizationType.LEAVE,
          status: ReviewStatus.APPROVED,
          ...buildApprovedLeaveRangeWhere(effectiveFrom, effectiveTo),
        },
        select: {
          id: true,
          userId: true,
          requestType: true,
          leaveType: true,
          status: true,
          targetDate: true,
          endDate: true,
          reason: true,
        },
        orderBy: { targetDate: 'desc' },
      }),
    ]);

    return {
      staff: {
        userId: userRecord.id,
        fullName: userRecord.fullName,
        username: userRecord.username,
        accountCreatedAt: userRecord.createdAt.toISOString(),
      },
      sessions: sessions.map((session) => ({
        id: session.id,
        userId: session.userId,
        staffName: userRecord.fullName,
        username: userRecord.username,
        clockInAt: session.clockInAt.toISOString(),
        clockOutAt: session.clockOutAt ? session.clockOutAt.toISOString() : null,
        clockInAddress: session.clockInAddress || 'Ahmedabad Studio HQ',
        isRegularized: session.isRegularized,
        dailyUpdates: session.dailyUpdates.map((u) => ({
          id: u.id,
          slot: u.scheduledSlot,
          workSummary: u.workSummary,
          projectCode: u.project?.projectCode || 'AF-VILLA',
          attachments: sanitizeWorkUpdateAttachments((u as any).attachments),
          adminRating: u.adminRating ?? null,
          ratingNote: u.ratingNote ?? null,
          ratedAt: u.ratedAt ? u.ratedAt.toISOString() : null,
        })),
      })),
      regularizations: approvedLeaves.map((l) => {
        const sYmd = l.targetDate.toISOString().split('T')[0];
        const eYmd = l.endDate ? l.endDate.toISOString().split('T')[0] : sYmd;
        return {
          id: l.id,
          userId: l.userId,
          staffName: userRecord.fullName,
          requestType: l.requestType,
          leaveType: l.leaveType || 'CASUAL',
          status: l.status,
          targetDate: l.targetDate.toISOString(),
          endDate: eYmd,
          durationDays: computeDurationDays(sYmd, eYmd),
          reason: l.reason,
        };
      }),
    };
  });

  // List Attendance Regularization & Leave Requests (Admin sees all; Staff sees own; Clients 403)
  app.get('/api/attendance/regularizations', async (
    request: FastifyRequest<{ Querystring: { status?: string; staffId?: string; from?: string; to?: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== UserRole.ADMIN && user.role !== UserRole.STAFF) {
      return reply.status(403).send({ error: 'Access denied: Client accounts cannot access attendance regularizations.' });
    }

    const where: any = {};
    if (user.role === UserRole.STAFF) {
      where.userId = user.id;
    } else if (request.query.staffId && request.query.staffId.trim()) {
      where.userId = request.query.staffId.trim();
    }
    if (request.query.status && ['PENDING', 'APPROVED', 'REJECTED'].includes(request.query.status.toUpperCase())) {
      where.status = request.query.status.toUpperCase() as ReviewStatus;
    }
    const fromYmd = (request.query.from || '').trim();
    const toYmd = (request.query.to || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(fromYmd) || /^\d{4}-\d{2}-\d{2}$/.test(toYmd)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(fromYmd) && /^\d{4}-\d{2}-\d{2}$/.test(toYmd) && fromYmd > toYmd) {
        return reply.status(400).send({ error: 'From date cannot be after To date.' });
      }
      where.targetDate = {
        ...(/^\d{4}-\d{2}-\d{2}$/.test(fromYmd) ? { gte: toUtcDayBounds(fromYmd).start } : {}),
        ...(/^\d{4}-\d{2}-\d{2}$/.test(toYmd) ? { lte: toUtcDayBounds(toYmd).end } : {}),
      };
    }

    const items = await prisma.attendanceRegularization.findMany({
      where,
      include: {
        user: { select: { id: true, fullName: true, username: true, role: true } },
        reviewedBy: { select: { id: true, fullName: true } },
        attendance: { select: { id: true, clockInAt: true, clockOutAt: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    return {
      regularizations: items.map((item) => {
        const sYmd = item.targetDate.toISOString().split('T')[0];
        const eYmd = item.endDate ? item.endDate.toISOString().split('T')[0] : sYmd;
        return {
          id: item.id,
          userId: item.userId,
          staffName: item.user.fullName,
          username: item.user.username,
          attendanceId: item.attendanceId,
          requestType: item.requestType,
          leaveType: item.requestType === RegularizationType.LEAVE ? (item.leaveType || 'CASUAL') : null,
          targetDate: sYmd,
          endDate: item.requestType === RegularizationType.LEAVE ? eYmd : null,
          durationDays: item.requestType === RegularizationType.LEAVE ? computeDurationDays(sYmd, eYmd) : 1,
          requestedClockIn: item.requestedClockIn ? item.requestedClockIn.toISOString() : null,
          requestedClockOut: item.requestedClockOut ? item.requestedClockOut.toISOString() : null,
          reason: item.reason,
          status: item.status,
          reviewedById: item.reviewedById,
          reviewedByName: item.reviewedBy?.fullName || null,
          reviewNote: item.reviewNote,
          reviewedAt: item.reviewedAt ? item.reviewedAt.toISOString() : null,
          createdAt: item.createdAt.toISOString(),
        };
      }),
    };
  });

  // Submit Regularization or Leave Request (Staff or Admin; Clients 403)
  app.post('/api/attendance/regularizations', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== UserRole.ADMIN && user.role !== UserRole.STAFF) {
      return reply.status(403).send({ error: 'Access denied: Only Staff and Admins can submit attendance regularizations.' });
    }

    const schema = z.object({
      requestType: z.enum(['REGULARIZATION', 'LEAVE']).optional().default('REGULARIZATION'),
      leaveType: z.enum(['CASUAL', 'SICK', 'PAID', 'UNPAID']).optional(),
      targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Target date must be in YYYY-MM-DD format'),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'End date must be in YYYY-MM-DD format').optional().nullable(),
      requestedClockIn: z.string().optional().nullable(),
      requestedClockOut: z.string().optional().nullable(),
      attendanceId: z.string().optional().nullable(),
      staffUserId: z.string().optional().nullable(),
      reason: z.string().min(3, 'Reason must be at least 3 characters'),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid regularization request' });
    }

    const isAdminActor = user.role === UserRole.ADMIN;
    let targetSubjectId = user.id;
    if (isAdminActor) {
      const requestedStaffId = parsed.data.staffUserId?.trim();
      if (!requestedStaffId) {
        return reply.status(400).send({ error: 'Please select a Staff member.' });
      }
      const staffMember = await prisma.user.findFirst({
        where: { id: requestedStaffId, role: UserRole.STAFF, status: 'ACTIVE' },
        select: { id: true },
      });
      if (!staffMember) {
        return reply.status(404).send({ error: 'Selected Staff member was not found or is inactive.' });
      }
      targetSubjectId = staffMember.id;
    }

    const clockInDate = parsed.data.requestedClockIn ? new Date(parsed.data.requestedClockIn) : null;
    const clockOutDate = parsed.data.requestedClockOut ? new Date(parsed.data.requestedClockOut) : null;
    if (clockInDate && Number.isNaN(clockInDate.getTime())) {
      return reply.status(400).send({ error: 'Invalid requestedClockIn timestamp' });
    }
    if (clockOutDate && Number.isNaN(clockOutDate.getTime())) {
      return reply.status(400).send({ error: 'Invalid requestedClockOut timestamp' });
    }

    if (!isValidCalendarYmd(parsed.data.targetDate)) {
      return reply.status(400).send({ error: 'Invalid targetDate calendar value.' });
    }
    const targetDateObj = new Date(parsed.data.targetDate);
    if (Number.isNaN(targetDateObj.getTime())) {
      return reply.status(400).send({ error: 'Invalid targetDate' });
    }

    const dayStart = new Date(targetDateObj);
    dayStart.setUTCHours(0, 0, 0, 0);
    const dayEnd = new Date(targetDateObj);
    dayEnd.setUTCHours(23, 59, 59, 999);

    const isLeave = parsed.data.requestType === 'LEAVE';
    const effectiveLeaveType: LeaveTypeCode | null = isLeave ? (parsed.data.leaveType || 'CASUAL') : null;
    const endDateYmd = isLeave ? (parsed.data.endDate?.trim() || parsed.data.targetDate) : parsed.data.targetDate;
    if (isLeave && !isValidCalendarYmd(endDateYmd)) {
      return reply.status(400).send({ error: 'Invalid endDate calendar value.' });
    }
    if (isLeave && endDateYmd < parsed.data.targetDate) {
      return reply.status(400).send({ error: 'Leave End Date cannot be earlier than Start Date.' });
    }
    const endDateObj = new Date(endDateYmd);
    const rangeEnd = new Date(endDateObj);
    rangeEnd.setUTCHours(23, 59, 59, 999);
    const durationDays = isLeave ? computeDurationDays(parsed.data.targetDate, endDateYmd) : 1;
    if (isLeave && durationDays > 90) {
      return reply.status(400).send({ error: 'Leave duration cannot exceed 90 consecutive days.' });
    }

    if (isLeave) {
      const { start: startOfToday } = toUtcDayBounds(toIstDateString(new Date()));
      if (dayStart < startOfToday) {
        return reply.status(400).send({
          error: 'Leave requests cannot be submitted for past dates. Please use Regularization for past dates.',
        });
      }

      const holidayInRange = await findOverlappingHoliday(parsed.data.targetDate, endDateYmd);
      if (holidayInRange) {
        return reply.status(400).send({
          error: `Cannot submit leave overlapping Studio Holiday (${holidayInRange.title}: ${formatHolidayRangeLabel(holidayInRange.startDate, holidayInRange.endDate)}).`,
        });
      }

      const duplicateLeave = await prisma.attendanceRegularization.findFirst({
        where: {
          userId: targetSubjectId,
          requestType: RegularizationType.LEAVE,
          status: { in: [ReviewStatus.PENDING, ReviewStatus.APPROVED] },
          ...buildApprovedLeaveRangeWhere(dayStart, rangeEnd),
        },
      });
      if (duplicateLeave) {
        return reply.status(400).send({
          error: isAdminActor
            ? 'This Staff member already has a pending or approved leave overlapping these dates.'
            : 'You already have a pending or approved leave request overlapping these dates.',
        });
      }

      const rangeStartIst = toIstDayBounds(parsed.data.targetDate).start;
      const rangeEndIst = toIstDayBounds(endDateYmd).end;
      const clockedInOnRange = await prisma.attendance.findFirst({
        where: {
          userId: targetSubjectId,
          clockInAt: { gte: rangeStartIst, lte: rangeEndIst },
        },
      });
      if (clockedInOnRange) {
        return reply.status(400).send({
          error: isAdminActor
            ? 'This Staff member has already clocked in during the selected leave date range.'
            : 'You have already clocked in during the selected leave date range and cannot apply for leave.',
        });
      }
    }

    const created = await prisma.$transaction(async (tx) => {
      const reg = await tx.attendanceRegularization.create({
        data: {
          userId: targetSubjectId,
          attendanceId: parsed.data.attendanceId || null,
          requestType: parsed.data.requestType as RegularizationType,
          leaveType: effectiveLeaveType,
          targetDate: targetDateObj,
          endDate: isLeave ? endDateObj : null,
          requestedClockIn: clockInDate,
          requestedClockOut: clockOutDate,
          reason: parsed.data.reason.trim(),
          status: isAdminActor ? ReviewStatus.APPROVED : ReviewStatus.PENDING,
          reviewedById: isAdminActor ? user.id : null,
          reviewedAt: isAdminActor ? new Date() : null,
          reviewNote: isAdminActor ? 'Assigned directly by Admin' : null,
        },
        include: {
          user: { select: { id: true, fullName: true, username: true } },
        },
      });

      if (isAdminActor && reg.requestType === RegularizationType.REGULARIZATION) {
        await applyApprovedRegularizationToAttendance(tx, {
          attendanceId: reg.attendanceId,
          userId: reg.userId,
          targetDate: reg.targetDate,
          requestedClockIn: reg.requestedClockIn,
          requestedClockOut: reg.requestedClockOut,
        });
      }

      return reg;
    });

    const dateLabel =
      isLeave && endDateYmd > parsed.data.targetDate
        ? `${parsed.data.targetDate} to ${endDateYmd} (${durationDays} days)`
        : parsed.data.targetDate;

    try {
      if (isAdminActor) {
        await prisma.notification.create({
          data: {
            recipientId: targetSubjectId,
            category: 'ATTENDANCE',
            title: `${created.requestType === 'LEAVE' ? 'Leave Assigned by Admin' : 'Attendance Regularized by Admin'}`,
            message: `${user.fullName} added ${created.requestType.toLowerCase()} for ${dateLabel}: ${created.reason}`,
            deepLink: '/attendance',
          },
        });
      } else {
        const admins = await prisma.user.findMany({
          where: { role: UserRole.ADMIN, status: 'ACTIVE' },
          select: { id: true },
        });
        const adminTargets = admins.filter((a) => a.id !== user.id);
        if (adminTargets.length > 0) {
          await prisma.notification.createMany({
            data: adminTargets.map((a) => ({
              recipientId: a.id,
              category: 'ATTENDANCE',
              title: `${created.requestType === 'LEAVE' ? 'Leave Request' : 'Attendance Regularization'}: ${user.fullName}`,
              message: `${user.fullName} requested ${created.requestType.toLowerCase()} for ${dateLabel}: ${created.reason}`,
              deepLink: '/attendance',
            })),
          });
        }
      }
    } catch (err) {
      console.error('[Attendance] Failed to notify on regularization/leave:', err);
    }

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: isAdminActor
        ? (created.requestType === 'LEAVE' ? 'ADMIN_ASSIGN_LEAVE' : 'ADMIN_ASSIGN_REGULARIZATION')
        : 'SUBMIT_REGULARIZATION',
      entityType: 'ATTENDANCE_REGULARIZATION',
      entityId: created.id,
      newData: {
        staffUserId: targetSubjectId,
        staffName: created.user.fullName,
        requestType: created.requestType,
        targetDate: parsed.data.targetDate,
        status: created.status,
        reason: created.reason,
      },
    });

    return {
      success: true,
      regularization: {
        id: created.id,
        userId: created.userId,
        staffName: created.user.fullName,
        requestType: created.requestType,
        leaveType: created.requestType === RegularizationType.LEAVE ? (created.leaveType || 'CASUAL') : null,
        targetDate: created.targetDate.toISOString().split('T')[0],
        endDate: created.requestType === RegularizationType.LEAVE ? endDateYmd : null,
        durationDays,
        requestedClockIn: created.requestedClockIn ? created.requestedClockIn.toISOString() : null,
        requestedClockOut: created.requestedClockOut ? created.requestedClockOut.toISOString() : null,
        reason: created.reason,
        status: created.status,
        createdAt: created.createdAt.toISOString(),
      },
    };
  });

  // Review Regularization or Leave Request (Admin Only)
  app.post('/api/attendance/regularizations/:id/review', async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== UserRole.ADMIN) {
      return reply.status(403).send({ error: 'Access denied: Only Admins can review attendance regularizations.' });
    }

    const schema = z.object({
      decision: z.enum(['APPROVED', 'REJECTED']),
      reviewNote: z.string().optional(),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Decision must be APPROVED or REJECTED.' });
    }

    const existing = await prisma.attendanceRegularization.findUnique({
      where: { id: request.params.id },
      include: { user: { select: { id: true, fullName: true } } },
    });

    if (!existing) {
      return reply.status(404).send({ error: 'Regularization request not found.' });
    }
    if (existing.status !== ReviewStatus.PENDING) {
      return reply.status(409).send({ error: `This request has already been ${existing.status.toLowerCase()}.` });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const reviewed = await tx.attendanceRegularization.update({
        where: { id: existing.id },
        data: {
          status: parsed.data.decision as ReviewStatus,
          reviewedById: user.id,
          reviewNote: parsed.data.reviewNote?.trim() || null,
          reviewedAt: new Date(),
        },
      });

      if (parsed.data.decision === 'APPROVED' && existing.requestType === RegularizationType.REGULARIZATION) {
        await applyApprovedRegularizationToAttendance(tx, {
          attendanceId: existing.attendanceId,
          userId: existing.userId,
          targetDate: existing.targetDate,
          requestedClockIn: existing.requestedClockIn,
          requestedClockOut: existing.requestedClockOut,
        });
      }

      return reviewed;
    });

    try {
      await prisma.notification.create({
        data: {
          recipientId: existing.userId,
          category: 'ATTENDANCE',
          title: `${existing.requestType === 'LEAVE' ? 'Leave' : 'Regularization'} ${parsed.data.decision}`,
          message: `Your ${existing.requestType.toLowerCase()} request for ${existing.targetDate.toISOString().split('T')[0]} was ${parsed.data.decision.toLowerCase()} by ${user.fullName}.${parsed.data.reviewNote ? ` Note: ${parsed.data.reviewNote}` : ''}`,
          deepLink: '/attendance',
        },
      });
    } catch (err) {
      console.error('[Attendance] Failed to notify staff on regularization review:', err);
    }

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'REVIEW_REGULARIZATION',
      entityType: 'ATTENDANCE_REGULARIZATION',
      entityId: updated.id,
      oldData: { status: existing.status },
      newData: { status: updated.status, reviewNote: updated.reviewNote },
    });

    return {
      success: true,
      regularization: {
        id: updated.id,
        status: updated.status,
        reviewNote: updated.reviewNote,
        reviewedAt: updated.reviewedAt ? updated.reviewedAt.toISOString() : null,
      },
    };
  });

  // Cancel Leave or Regularization (Staff: own PENDING only; Admin: PENDING or APPROVED)
  app.post('/api/attendance/regularizations/:id/cancel', async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== UserRole.ADMIN && user.role !== UserRole.STAFF) {
      return reply.status(403).send({ error: 'Access denied.' });
    }

    const existing = await prisma.attendanceRegularization.findUnique({
      where: { id: request.params.id },
      include: { user: { select: { id: true, fullName: true } } },
    });
    if (!existing) {
      return reply.status(404).send({ error: 'Request not found.' });
    }

    if (user.role === UserRole.STAFF) {
      if (existing.userId !== user.id) {
        return reply.status(403).send({ error: 'You can only cancel your own leave or regularization requests.' });
      }
      if (existing.status !== ReviewStatus.PENDING) {
        return reply.status(403).send({
          error: existing.status === ReviewStatus.APPROVED
            ? 'Approved leave can only be cancelled by an Admin. Please ask your Admin to cancel it.'
            : 'Only pending requests can be cancelled.',
        });
      }
    } else if (existing.status === ReviewStatus.REJECTED) {
      return reply.status(400).send({ error: 'This request is already rejected/cancelled.' });
    }

    const updated = await prisma.attendanceRegularization.update({
      where: { id: existing.id },
      data: {
        status: ReviewStatus.REJECTED,
        reviewedById: user.id,
        reviewNote: user.role === UserRole.ADMIN ? 'Cancelled by Admin' : 'Cancelled by Staff',
        reviewedAt: new Date(),
      },
    });

    if (user.role === UserRole.ADMIN && existing.userId !== user.id) {
      try {
        await prisma.notification.create({
          data: {
            recipientId: existing.userId,
            category: 'ATTENDANCE',
            title: `${existing.requestType === 'LEAVE' ? 'Leave' : 'Regularization'} Cancelled`,
            message: `Your ${existing.requestType.toLowerCase()} for ${existing.targetDate.toISOString().split('T')[0]} was cancelled by ${user.fullName}. You may now clock in if needed.`,
            deepLink: '/attendance',
          },
        });
      } catch (err) {
        console.error('[Attendance] Failed to notify staff on cancellation:', err);
      }
    }

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'CANCEL_REGULARIZATION',
      entityType: 'ATTENDANCE_REGULARIZATION',
      entityId: updated.id,
      oldData: { status: existing.status },
      newData: { status: updated.status, reviewNote: updated.reviewNote },
    });

    return {
      success: true,
      id: updated.id,
      status: updated.status,
      reviewNote: updated.reviewNote,
    };
  });

  // Staff requests Admin to cancel an APPROVED leave (e.g. arrived at office and needs to clock in)
  app.post('/api/attendance/regularizations/:id/request-cancel', async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== UserRole.STAFF && user.role !== UserRole.ADMIN) {
      return reply.status(403).send({ error: 'Access denied.' });
    }

    const existing = await prisma.attendanceRegularization.findUnique({
      where: { id: request.params.id },
    });
    if (!existing) {
      return reply.status(404).send({ error: 'Leave request not found.' });
    }
    if (existing.userId !== user.id) {
      return reply.status(403).send({ error: 'You can only request cancellation for your own leave.' });
    }
    if (existing.requestType !== RegularizationType.LEAVE) {
      return reply.status(400).send({ error: 'Cancellation requests apply to leave entries only.' });
    }
    if (existing.status !== ReviewStatus.APPROVED) {
      return reply.status(400).send({ error: 'Only approved leave requests require Admin cancellation.' });
    }

    const dateStr = existing.targetDate.toISOString().split('T')[0];

    try {
      const activeAdmins = await prisma.user.findMany({
        where: { role: UserRole.ADMIN, status: 'ACTIVE' },
        select: { id: true },
      });

      if (activeAdmins.length > 0) {
        await prisma.notification.createMany({
          data: activeAdmins.map((admin) => ({
            recipientId: admin.id,
            category: 'ATTENDANCE',
            title: `Leave Cancellation Request: ${user.fullName}`,
            message: `${user.fullName} has arrived and requested to cancel their approved leave for ${dateStr} to clock in.`,
            deepLink: '/attendance',
          })),
        });
      }
    } catch (err) {
      console.error('[Attendance] Failed to notify admins on leave cancel request:', err);
    }

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'REQUEST_CANCEL_LEAVE',
      entityType: 'ATTENDANCE_REGULARIZATION',
      entityId: existing.id,
      newData: { targetDate: dateStr },
    });

    return {
      success: true,
      id: existing.id,
      message: 'Leave cancellation request sent to Admin.',
    };
  });
}
