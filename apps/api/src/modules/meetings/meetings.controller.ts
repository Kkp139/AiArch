import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { TimeSlot, MeetingType, MeetingStatus, UserRole } from '@prisma/client';
import { sendMeetingConfirmationEmail } from '../../lib/email.service';
import { resolveUserFromRequest, userHasProjectAccess } from '../../lib/auth-guard';
import { recordAuditLog } from '../../lib/audit.service';
import { notificationQueueService } from '../../lib/queue.service';
import { emitNotificationToUser, emitRealtimeUpdate } from '../../gateway/socket.gateway';
import { isFutureDate, isRoleAllowedToRequestMeeting } from './meetings.service';
import { findHolidayForDate, isValidCalendarYmd } from '../attendance/holiday.service';

export const VALID_SLOT_STRINGS = ['12:00–12:30', '16:00–16:30', '18:00–18:30'] as const;

export const SLOT_MAP: Record<string, TimeSlot> = {
  '12:00–12:30': TimeSlot.SLOT_12_00_13_30,
  '12:00-12:30': TimeSlot.SLOT_12_00_13_30,
  '16:00–16:30': TimeSlot.SLOT_16_00_17_30,
  '16:00-16:30': TimeSlot.SLOT_16_00_17_30,
  '18:00–18:30': TimeSlot.SLOT_18_00_19_30,
  '18:00-18:30': TimeSlot.SLOT_18_00_19_30,
  '12:00–13:30': TimeSlot.SLOT_12_00_13_30,
  '12:00-13:30': TimeSlot.SLOT_12_00_13_30,
  '16:00–17:30': TimeSlot.SLOT_16_00_17_30,
  '16:00-17:30': TimeSlot.SLOT_16_00_17_30,
  '18:00–19:30': TimeSlot.SLOT_18_00_19_30,
  '18:00-19:30': TimeSlot.SLOT_18_00_19_30,
  'SLOT_12_00_13_30': TimeSlot.SLOT_12_00_13_30,
  'SLOT_16_00_17_30': TimeSlot.SLOT_16_00_17_30,
  'SLOT_18_00_19_30': TimeSlot.SLOT_18_00_19_30,
};

export const REVERSE_SLOT_MAP: Record<TimeSlot, string> = {
  [TimeSlot.SLOT_12_00_13_30]: '12:00–12:30',
  [TimeSlot.SLOT_16_00_17_30]: '16:00–16:30',
  [TimeSlot.SLOT_18_00_19_30]: '18:00–18:30',
};

function isWeekendIsoDate(dateStr: string): boolean {
  const day = new Date(`${dateStr}T12:00:00Z`).getUTCDay();
  return day === 0 || day === 6;
}

function parseMeetingNotes(raw: string | null | undefined) {
  if (!raw) return null;
  if (!raw.trim().startsWith('{')) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function extractMeetingHostIds(m: { hostAdminId?: string | null; notes?: string | null }): string[] {
  const parsed = parseMeetingNotes(m.notes);
  if (Array.isArray(parsed?.hostAdminIds) && parsed.hostAdminIds.length > 0) {
    return Array.from(new Set(parsed.hostAdminIds.filter((id: unknown): id is string => typeof id === 'string' && id.trim().length > 0)));
  }
  return m.hostAdminId ? [m.hostAdminId] : [];
}

function buildAdminApprovalsMap(
  hostIds: string[],
  status: string,
  parsedNotes: any,
): Record<string, 'PENDING' | 'APPROVED'> {
  const rawApprovals =
    parsedNotes?.adminApprovals && typeof parsedNotes.adminApprovals === 'object'
      ? (parsedNotes.adminApprovals as Record<string, unknown>)
      : {};
  const isCompletedOrConfirmed = status === 'CONFIRMED' || status === 'COMPLETED';
  const result: Record<string, 'PENDING' | 'APPROVED'> = {};

  for (const hid of hostIds) {
    if (isCompletedOrConfirmed) {
      result[hid] = 'APPROVED';
    } else {
      result[hid] = rawApprovals[hid] === 'APPROVED' ? 'APPROVED' : 'PENDING';
    }
  }
  return result;
}

function buildApprovalProgress(
  hostIds: string[],
  adminApprovals: Record<string, 'PENDING' | 'APPROVED'>,
) {
  const approvedAdminIds = hostIds.filter((hid) => adminApprovals[hid] === 'APPROVED');
  const pendingAdminIds = hostIds.filter((hid) => adminApprovals[hid] !== 'APPROVED');
  return {
    approvedCount: approvedAdminIds.length,
    totalCount: hostIds.length,
    pendingAdminIds,
    approvedAdminIds,
  };
}

function enrichMeetingResponse(
  m: any,
  user: { id: string; role: string },
  adminNameById: Map<string, string>,
) {
  const parsedNotes = parseMeetingNotes(m.notes);
  const hostIds = extractMeetingHostIds(m);

  const hostAdminNames: Record<string, string> = {};
  const fallbackNames: string[] = Array.isArray(parsedNotes?.hostAdminNames)
    ? parsedNotes.hostAdminNames
    : [];

  hostIds.forEach((hid, idx) => {
    const resolved =
      adminNameById.get(hid) ||
      (m.hostAdmin?.id === hid ? m.hostAdmin.fullName : undefined) ||
      (m.approver?.id === hid ? m.approver.fullName : undefined) ||
      fallbackNames[idx];
    if (resolved) {
      hostAdminNames[hid] = resolved;
    }
  });

  const adminApprovals = buildAdminApprovalsMap(hostIds, m.status, parsedNotes);
  const approvalProgress = buildApprovalProgress(hostIds, adminApprovals);
  const canCurrentAdminApprove =
    user.role === 'ADMIN' &&
    (m.status === 'REQUESTED' || m.status === 'RESCHEDULE_PENDING') &&
    (hostIds.length === 0 || hostIds.includes(user.id)) &&
    adminApprovals[user.id] !== 'APPROVED';

  const resolvedNameList = hostIds.map((hid) => hostAdminNames[hid]).filter(Boolean);

  return {
    id: m.id,
    projectId: m.projectId,
    projectCode: m.project?.projectCode || 'GENERAL',
    projectName: m.project?.name || 'Studio General',
    projectCodes: parsedNotes?.projectCodes || (m.project?.projectCode ? [m.project.projectCode] : []),
    bookingDate: m.bookingDate.toISOString().split('T')[0],
    slot: m.slot,
    slotTime: REVERSE_SLOT_MAP[m.slot as TimeSlot] || m.slot,
    type: m.type,
    status: m.status,
    notes: m.notes,
    agenda: parsedNotes?.agenda || (m.notes && !m.notes.startsWith('{') ? m.notes : 'Architectural Design Review'),
    attendees: parsedNotes?.attendees || [m.requester?.fullName || 'Client'],
    location: parsedNotes?.location || 'Studio HQ',
    taskDetails: parsedNotes?.taskDetails || '',
    replacesMeetingId: m.replacesMeetingId,
    requestedBy: m.requester?.fullName || 'Unknown',
    requestedById: m.requestedBy,
    approvedBy: m.approver?.fullName || null,
    hostAdminId: hostIds[0] || m.hostAdminId || m.approvedBy || null,
    hostAdminIds: hostIds,
    hostAdminNames,
    hostAdminName:
      resolvedNameList.length > 0
        ? resolvedNameList.join(', ')
        : m.hostAdmin?.fullName || m.approver?.fullName || null,
    adminApprovals,
    approvalProgress,
    canCurrentAdminApprove,
    rsvp: parsedNotes?.rsvp || {},
    createdAt: m.createdAt,
  };
}

async function notifyAndPushUser(params: {
  recipientId: string;
  projectId?: string | null;
  projectCode?: string | null;
  title: string;
  message: string;
}) {
  const notif = await prisma.notification.create({
    data: {
      recipientId: params.recipientId,
      projectId: params.projectId ?? null,
      category: 'MEETING',
      title: params.title,
      message: params.message,
      deepLink: '/meetings',
    },
  });
  emitNotificationToUser(params.recipientId, notif);
  await notificationQueueService.enqueuePushNotification({
    recipientId: params.recipientId,
    title: params.title,
    rawBody: params.message,
    projectCode: params.projectCode || 'GENERAL',
    inAppNotificationId: notif.id,
  });
}

export async function meetingRoutes(app: FastifyInstance) {
  // List active Admins (for Admin-wise meeting slot selection — returns real full names)
  app.get('/api/meetings/admins', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (!isRoleAllowedToRequestMeeting(user.role)) {
      return reply.status(403).send({ error: 'Access denied.' });
    }
    const admins = await prisma.user.findMany({
      where: {
        role: UserRole.ADMIN,
        status: 'ACTIVE',
        OR: [{ setupToken: null }, { NOT: { setupToken: { startsWith: 'SOFT_DELETED' } } }],
      },
      select: { id: true, fullName: true, username: true },
      orderBy: { fullName: 'asc' },
    });
    return { admins };
  });

  // Get meetings for Admin and Client Leader accounts
  app.get('/api/meetings', async (
    request: FastifyRequest<{ Querystring: { projectCode?: string; date?: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required. Please sign in to access consultations.' });
    }

    if (!isRoleAllowedToRequestMeeting(user.role)) {
      return reply.status(403).send({ error: 'Access denied: Only Studio Admins and Client Leaders can access consultation meetings.' });
    }

    const { projectCode, date } = request.query;

    const where: any = {};
    if (projectCode) {
      const proj = await prisma.project.findFirst({
        where: { OR: [{ id: projectCode }, { projectCode }] },
      });
      if (proj) {
        if (!userHasProjectAccess(user, proj.id)) {
          return reply.status(403).send({ error: 'Access denied: You are not assigned to this project.' });
        }
        if (user.role !== 'ADMIN' && proj.status === 'INACTIVE') {
          return reply.status(403).send({ error: 'Access denied: Inactive projects are not accessible to client accounts.' });
        }
        where.projectId = proj.id;
      }
    } else if (user.role !== 'ADMIN') {
      const assignedIds = (user.assignedProjects || []).map((ap) => ap.projectId);
      where.OR = [
        { requestedBy: user.id },
        { projectId: { in: assignedIds } },
      ];
    }

    if (date) {
      where.bookingDate = new Date(date);
    }

    const meetings = await prisma.meeting.findMany({
      where,
      include: {
        project: {
          select: { id: true, projectCode: true, name: true, status: true, allowClientMeetings: true },
        },
        requester: {
          select: { id: true, fullName: true, role: true },
        },
        approver: {
          select: { id: true, fullName: true, role: true },
        },
        hostAdmin: {
          select: { id: true, fullName: true, role: true },
        },
      },
      orderBy: { bookingDate: 'asc' },
    });

    const visibleMeetings = user.role === 'ADMIN'
      ? meetings.filter((m) => {
          const hostIds = extractMeetingHostIds(m);
          return (
            hostIds.includes(user.id) ||
            m.requestedBy === user.id ||
            (!m.hostAdminId && hostIds.length === 0)
          );
        })
      : meetings.filter((m) => !m.project || m.project.status === 'ACTIVE');

    const allAdmins = visibleMeetings.length > 0
      ? await prisma.user.findMany({
          where: { role: UserRole.ADMIN },
          select: { id: true, fullName: true },
        })
      : [];
    const adminNameById = new Map<string, string>(allAdmins.map((a) => [a.id, a.fullName]));

    return visibleMeetings.map((m) => enrichMeetingResponse(m, user, adminNameById));
  });

  // Get anonymized busy slots for Admin and Client Leader (no client/project/agenda leakage)
  app.get('/api/meetings/busy-slots', async (
    request: FastifyRequest<{ Querystring: { date?: string; hostAdminIds?: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }

    if (!isRoleAllowedToRequestMeeting(user.role)) {
      return reply.status(403).send({ error: 'Access denied.' });
    }

    const { date, hostAdminIds } = request.query;
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return reply.status(400).send({ error: 'Date format must be YYYY-MM-DD' });
    }

    const filterHostIds = hostAdminIds
      ? hostAdminIds.split(',').map((id) => id.trim()).filter(Boolean)
      : [];

    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const maxD = new Date(now);
    maxD.setDate(maxD.getDate() + 6);
    const maxIso = `${maxD.getFullYear()}-${String(maxD.getMonth() + 1).padStart(2, '0')}-${String(maxD.getDate()).padStart(2, '0')}`;

    const [activeMeetings, unavailabilityBlocks] = await Promise.all([
      prisma.meeting.findMany({
        where: {
          status: { in: ['REQUESTED', 'CONFIRMED', 'RESCHEDULE_PENDING'] },
          bookingDate: date ? new Date(date) : { gte: new Date(todayIso), lte: new Date(maxIso) },
        },
        select: {
          bookingDate: true,
          slot: true,
          hostAdminId: true,
          notes: true,
        },
        orderBy: { bookingDate: 'asc' },
      }),
      prisma.adminUnavailability.findMany({
        where: {
          date: date ? new Date(date) : { gte: new Date(todayIso), lte: new Date(maxIso) },
          ...(filterHostIds.length > 0 ? { adminId: { in: filterHostIds } } : {}),
        },
        select: { adminId: true, date: true, slot: true },
      }),
    ]);

    const seen = new Set<string>();
    const busySlots: Array<{ date: string; slot: string; hostAdminId: string; unavailable?: boolean }> = [];

    for (const m of activeMeetings) {
      const dateStr = m.bookingDate.toISOString().split('T')[0];
      const slotStr = REVERSE_SLOT_MAP[m.slot] || m.slot;
      const mHosts = extractMeetingHostIds(m);

      for (const hid of mHosts) {
        if (filterHostIds.length > 0 && !filterHostIds.includes(hid)) {
          continue;
        }
        const key = `${dateStr}#${slotStr}#${hid}`;
        if (!seen.has(key)) {
          seen.add(key);
          busySlots.push({ date: dateStr, slot: slotStr, hostAdminId: hid });
        }
      }
    }

    for (const blk of unavailabilityBlocks) {
      const dateStr = blk.date.toISOString().split('T')[0];
      const blockedSlots = blk.slot ? [REVERSE_SLOT_MAP[blk.slot] || blk.slot] : [...VALID_SLOT_STRINGS];
      for (const slotStr of blockedSlots) {
        const key = `${dateStr}#${slotStr}#${blk.adminId}`;
        if (!seen.has(key)) {
          seen.add(key);
          busySlots.push({ date: dateStr, slot: slotStr, hostAdminId: blk.adminId, unavailable: true });
        }
      }
    }

    if (user.role !== 'ADMIN') {
      const queriedDates: string[] = [];
      if (date) {
        queriedDates.push(date);
      } else {
        for (let i = 0; i < 7; i++) {
          const d = new Date(now);
          d.setDate(d.getDate() + i);
          queriedDates.push(
            `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
          );
        }
      }

      const weekendDates = queriedDates.filter((d) => isWeekendIsoDate(d));
      if (weekendDates.length > 0) {
        let targetHostIds = filterHostIds;
        if (targetHostIds.length === 0) {
          const activeAdmins = await prisma.user.findMany({
            where: {
              role: UserRole.ADMIN,
              status: 'ACTIVE',
              OR: [{ setupToken: null }, { NOT: { setupToken: { startsWith: 'SOFT_DELETED' } } }],
            },
            select: { id: true },
          });
          targetHostIds = activeAdmins.map((a) => a.id);
        }

        for (const wDate of weekendDates) {
          for (const hid of targetHostIds) {
            for (const slotStr of VALID_SLOT_STRINGS) {
              const key = `${wDate}#${slotStr}#${hid}`;
              if (!seen.has(key)) {
                seen.add(key);
                busySlots.push({ date: wDate, slot: slotStr, hostAdminId: hid });
              }
            }
          }
        }
      }
    }

    return { busySlots };
  });

  // Admin: List Unavailability Blocks
  app.get('/api/meetings/unavailability', async (
    request: FastifyRequest<{ Querystring: { date?: string; adminId?: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) return reply.status(401).send({ error: 'Authentication required.' });
    if (user.role !== 'ADMIN') return reply.status(403).send({ error: 'Access denied: Only Admins can manage unavailability.' });

    const { date, adminId } = request.query;
    const where: any = {};
    if (date) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !isValidCalendarYmd(date)) {
        return reply.status(400).send({ error: 'Invalid date calendar value.' });
      }
      where.date = new Date(date);
    }
    if (adminId && adminId.trim()) where.adminId = adminId.trim();

    const blocks = await prisma.adminUnavailability.findMany({
      where,
      include: { admin: { select: { id: true, fullName: true } } },
      orderBy: [{ date: 'asc' }, { createdAt: 'desc' }],
    });

    return {
      unavailability: blocks.map((b) => ({
        id: b.id,
        adminId: b.adminId,
        adminName: b.admin?.fullName || 'Admin',
        date: b.date.toISOString().split('T')[0],
        slot: b.slot,
        slotTime: b.slot ? REVERSE_SLOT_MAP[b.slot] || b.slot : 'FULL_DAY',
        reason: b.reason,
        createdAt: b.createdAt.toISOString(),
      })),
    };
  });

  // Admin: Mark a Date or Specific Slot as Unavailable
  app.post('/api/meetings/unavailability', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) return reply.status(401).send({ error: 'Authentication required.' });
    if (user.role !== 'ADMIN') return reply.status(403).send({ error: 'Access denied: Only Admins can mark unavailability.' });

    const schema = z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format'),
      slot: z.string().optional().nullable(),
      reason: z.string().max(240).optional().nullable(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid unavailability payload' });
    }

    const { date, slot, reason } = parsed.data;
    if (!isValidCalendarYmd(date)) {
      return reply.status(400).send({ error: 'Invalid date calendar value.' });
    }
    if (!isFutureDate(date)) {
      return reply.status(400).send({ error: 'Cannot mark past dates as unavailable.' });
    }

    let enumSlot: TimeSlot | null = null;
    if (slot && slot !== 'FULL_DAY' && slot !== 'ALL') {
      enumSlot = SLOT_MAP[slot] || null;
      if (!enumSlot) {
        return reply.status(400).send({ error: 'Invalid slot. Must be FULL_DAY, 12:00–12:30, 16:00–16:30, or 18:00–18:30.' });
      }
    }

    const parsedDate = new Date(date);
    const duplicate = await prisma.adminUnavailability.findFirst({
      where: {
        adminId: user.id,
        date: parsedDate,
        ...(enumSlot ? { OR: [{ slot: null }, { slot: enumSlot }] } : { slot: null }),
      },
    });
    if (duplicate) {
      return reply.status(409).send({
        error: duplicate.slot === null
          ? `You are already marked unavailable for the full day on ${date}.`
          : `You are already marked unavailable for ${REVERSE_SLOT_MAP[duplicate.slot]} on ${date}.`,
      });
    }

    // Soft warning if confirmed meetings already exist for this admin on that date/slot
    const existingMeetings = await prisma.meeting.findMany({
      where: {
        bookingDate: parsedDate,
        ...(enumSlot ? { slot: enumSlot } : {}),
        status: { in: ['CONFIRMED', 'REQUESTED', 'RESCHEDULE_PENDING'] },
      },
      select: { id: true, hostAdminId: true, notes: true },
    });
    const affectedCount = existingMeetings.filter((m) => extractMeetingHostIds(m).includes(user.id)).length;

    const created = await prisma.adminUnavailability.create({
      data: {
        adminId: user.id,
        date: parsedDate,
        slot: enumSlot,
        reason: reason?.trim() || null,
      },
      include: { admin: { select: { id: true, fullName: true } } },
    });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'MARK_MEETING_UNAVAILABLE',
      entityType: 'ADMIN_UNAVAILABILITY',
      entityId: created.id,
      newData: { date, slot: enumSlot || 'FULL_DAY', reason: created.reason },
    });

    emitRealtimeUpdate('meetings', { action: 'UNAVAILABILITY_ADDED' });

    return reply.status(201).send({
      success: true,
      warning: affectedCount > 0
        ? `Note: You have ${affectedCount} existing meeting${affectedCount > 1 ? 's' : ''} on ${date}. Please reschedule or cancel them separately if needed.`
        : undefined,
      unavailability: {
        id: created.id,
        adminId: created.adminId,
        adminName: created.admin?.fullName || user.fullName,
        date,
        slot: created.slot,
        slotTime: created.slot ? REVERSE_SLOT_MAP[created.slot] : 'FULL_DAY',
        reason: created.reason,
        createdAt: created.createdAt.toISOString(),
      },
    });
  });

  // Admin: Remove an Unavailability Block
  app.delete('/api/meetings/unavailability/:id', async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) return reply.status(401).send({ error: 'Authentication required.' });
    if (user.role !== 'ADMIN') return reply.status(403).send({ error: 'Access denied.' });

    const existing = await prisma.adminUnavailability.findUnique({ where: { id: request.params.id } });
    if (!existing) return reply.status(404).send({ error: 'Unavailability block not found.' });
    if (existing.adminId !== user.id) {
      return reply.status(403).send({ error: 'You can only remove your own unavailability blocks.' });
    }

    await prisma.adminUnavailability.delete({ where: { id: existing.id } });
    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'REMOVE_MEETING_UNAVAILABLE',
      entityType: 'ADMIN_UNAVAILABILITY',
      entityId: existing.id,
      oldData: {
        date: existing.date.toISOString().split('T')[0],
        slot: existing.slot || 'FULL_DAY',
        reason: existing.reason,
      },
    });
    emitRealtimeUpdate('meetings', { action: 'UNAVAILABILITY_REMOVED' });
    return { success: true, id: existing.id };
  });

  // Request or Schedule a Meeting Slot (Admin -> CONFIRMED; Client Leader -> REQUESTED; Staff & Client Viewer -> 403)
  app.post('/api/meetings/request', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required. Please sign in to request a consultation.' });
    }

    if (!isRoleAllowedToRequestMeeting(user.role)) {
      return reply.status(403).send({
        error: 'Access denied: Client Viewer and Staff accounts are not authorized to request consultation slots.',
      });
    }

    const schema = z.object({
      projectCode: z.string().optional(),
      projectCodes: z.array(z.string()).optional(),
      bookingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date format must be YYYY-MM-DD'),
      slot: z.string(),
      type: z.enum(['OFFICE_MEETING']).optional().default('OFFICE_MEETING'),
      agenda: z.string().optional(),
      attendees: z.array(z.string()).optional(),
      location: z.string().optional(),
      notes: z.string().optional(),
      hostAdminId: z.string().optional(),
      hostAdminIds: z.array(z.string()).optional(),
    });

    const body = schema.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({ error: body.error.errors[0]?.message || 'Invalid meeting parameters' });
    }

    const { projectCode, projectCodes = [], bookingDate, slot, type, agenda, attendees = [], location, notes, hostAdminId, hostAdminIds = [] } = body.data;
    const enumSlot = SLOT_MAP[slot];
    if (!enumSlot) {
      return reply.status(400).send({ error: 'Invalid slot. Must be 12:00–12:30, 16:00–16:30, or 18:00–18:30' });
    }

    if (user.role !== 'ADMIN' && isWeekendIsoDate(bookingDate)) {
      return reply.status(400).send({
        error: 'This slot is unavailable on Saturday and Sunday. Please select a weekday.',
      });
    }

    if (!isFutureDate(bookingDate)) {
      return reply.status(400).send({ error: 'Cannot book meetings on a past calendar date.' });
    }

    const holidayOnDate = await findHolidayForDate(bookingDate);
    if (holidayOnDate) {
      return reply.status(400).send({
        error: `Meetings cannot be booked on ${bookingDate} — Studio Holiday (${holidayOnDate.title}).`,
      });
    }

    // Enforce 7-day rolling booking window for all non-Admin roles
    if (user.role !== 'ADMIN') {
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);
      const maxDate = new Date(todayStart);
      maxDate.setDate(maxDate.getDate() + 6);
      const targetD = new Date(`${bookingDate}T00:00:00`);
      if (targetD.getTime() > maxDate.getTime()) {
        return reply.status(400).send({
          error: 'Meetings can only be scheduled within the next 7 days. Only Admin can book beyond 7 days.',
        });
      }
    }

    // Past-slot check for today
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    if (bookingDate === todayIso) {
      const slotEndMinutes: Record<TimeSlot, number> = {
        [TimeSlot.SLOT_12_00_13_30]: 12 * 60 + 30,
        [TimeSlot.SLOT_16_00_17_30]: 16 * 60 + 30,
        [TimeSlot.SLOT_18_00_19_30]: 18 * 60 + 30,
      };
      const nowMinutes = now.getHours() * 60 + now.getMinutes();
      if (nowMinutes >= slotEndMinutes[enumSlot]) {
        return reply.status(400).send({
          error: 'This time slot has already passed for today. Please choose an upcoming slot.',
        });
      }
    }

    // Resolve hostAdminIds (mandatory for Client Leader; defaults to self for Admin)
    const rawHostIds = hostAdminIds.length > 0
      ? hostAdminIds.map((id) => id.trim()).filter(Boolean)
      : hostAdminId?.trim()
        ? [hostAdminId.trim()]
        : user.role === 'ADMIN'
          ? [user.id]
          : [];
    const requestedHostIds = Array.from(new Set(rawHostIds));
    if (requestedHostIds.length === 0) {
      return reply.status(400).send({
        error: 'Please select at least one person you would like to meet with.',
      });
    }
    const hostAdminUsers = await prisma.user.findMany({
      where: { id: { in: requestedHostIds }, role: UserRole.ADMIN, status: 'ACTIVE' },
      select: { id: true, fullName: true },
      orderBy: { fullName: 'asc' },
    });
    if (hostAdminUsers.length !== requestedHostIds.length) {
      return reply.status(404).send({ error: 'One or more selected hosts were not found or are inactive.' });
    }
    const resolvedHostAdminId = hostAdminUsers[0].id;
    const hostNamesLabel = hostAdminUsers.map((a) => a.fullName).join(', ');

    const effectiveCodes = projectCodes.length > 0 ? projectCodes : projectCode ? [projectCode] : [];
    const resolvedProjects = [];
    for (const code of effectiveCodes) {
      const proj = await prisma.project.findFirst({
        where: { OR: [{ id: code }, { projectCode: code }] },
      });
      if (!proj) {
        return reply.status(404).send({ error: `Project '${code}' not found.` });
      }
      if (!userHasProjectAccess(user, proj.id)) {
        return reply.status(403).send({ error: 'Access denied: You are not assigned to this project.' });
      }
      if (user.role !== 'ADMIN') {
        if (proj.status === 'INACTIVE') {
          return reply.status(403).send({ error: 'Access denied: Inactive projects are not accessible to client accounts.' });
        }
        if (!proj.allowClientMeetings) {
          return reply.status(403).send({ error: 'Consultation bookings are disabled for this project by the studio administrator.' });
        }
      }
      resolvedProjects.push(proj);
    }

    const primaryProject = resolvedProjects[0] || null;
    const parsedDate = new Date(bookingDate);

    // Admin-wise atomic slot check for active reservations across all selected hosts
    const activeSlotMeetings = await prisma.meeting.findMany({
      where: {
        bookingDate: parsedDate,
        slot: enumSlot,
        status: { in: ['REQUESTED', 'CONFIRMED', 'RESCHEDULE_PENDING'] },
      },
      select: { id: true, hostAdminId: true, notes: true },
    });

    const conflictingHostIds = new Set<string>();
    for (const m of activeSlotMeetings) {
      for (const hid of extractMeetingHostIds(m)) {
        if (requestedHostIds.includes(hid)) {
          conflictingHostIds.add(hid);
        }
      }
    }

    if (conflictingHostIds.size > 0) {
      const busyNames = hostAdminUsers
        .filter((a) => conflictingHostIds.has(a.id))
        .map((a) => a.fullName);
      return reply.status(409).send({
        error: `Slot ${REVERSE_SLOT_MAP[enumSlot]} on ${bookingDate} with ${busyNames.join(', ')} is already reserved.`,
      });
    }

    const unavailableBlocks = await prisma.adminUnavailability.findMany({
      where: {
        adminId: { in: requestedHostIds },
        date: parsedDate,
        OR: [{ slot: null }, { slot: enumSlot }],
      },
      include: { admin: { select: { fullName: true } } },
    });
    if (unavailableBlocks.length > 0) {
      const unavailNames = Array.from(new Set(unavailableBlocks.map((b) => b.admin?.fullName || 'Admin')));
      return reply.status(409).send({
        error: `${unavailNames.join(', ')} marked unavailable on ${bookingDate}${unavailableBlocks.some((b) => b.slot !== null) ? ` (${REVERSE_SLOT_MAP[enumSlot]})` : ''}. Please pick another slot or date.`,
      });
    }

    const isAdmin = user.role === 'ADMIN';
    const finalAttendees = attendees.length > 0 ? attendees : [user.fullName];
    const meetingAgenda = agenda || notes || 'Architectural Review';
    const initialAdminApprovals: Record<string, 'PENDING' | 'APPROVED'> = {};
    for (const hid of hostAdminUsers.map((a) => a.id)) {
      initialAdminApprovals[hid] = isAdmin ? 'APPROVED' : 'PENDING';
    }

    const structuredNotes = JSON.stringify({
      agenda: meetingAgenda,
      attendees: finalAttendees,
      location: location || 'Studio HQ Boardroom',
      taskDetails: notes || '',
      projectCodes: resolvedProjects.map((p) => p.projectCode),
      hostAdminIds: hostAdminUsers.map((a) => a.id),
      hostAdminNames: hostAdminUsers.map((a) => a.fullName),
      adminApprovals: initialAdminApprovals,
    });

    let meeting;
    try {
      meeting = await prisma.meeting.create({
        data: {
          projectId: primaryProject?.id,
          bookingDate: parsedDate,
          slot: enumSlot,
          type: type as MeetingType,
          status: isAdmin ? MeetingStatus.CONFIRMED : MeetingStatus.REQUESTED,
          approvedBy: isAdmin ? user.id : null,
          hostAdminId: resolvedHostAdminId,
          notes: structuredNotes,
          requestedBy: user.id,
        },
        include: {
          project: true,
          requester: true,
          hostAdmin: { select: { id: true, fullName: true } },
        },
      });
    } catch (err: any) {
      if (err?.code === 'P2002') {
        return reply.status(409).send({
          error: `Slot ${REVERSE_SLOT_MAP[enumSlot]} on ${bookingDate} is already reserved by another consultation booking.`,
        });
      }
      throw err;
    }

    // Notifications
    try {
      const notifiedIds = new Set<string>([user.id]);
      if (isAdmin) {
        // Notify explicitly listed attendees
        for (const attendeeName of finalAttendees) {
          const attendeeUser = await prisma.user.findFirst({
            where: {
              OR: [
                { fullName: { contains: attendeeName, mode: 'insensitive' } },
                { username: { equals: attendeeName.toLowerCase() } },
                { id: attendeeName },
              ],
            },
          });
          if (attendeeUser && attendeeUser.role !== 'STAFF' && !notifiedIds.has(attendeeUser.id)) {
            notifiedIds.add(attendeeUser.id);
            await notifyAndPushUser({
              recipientId: attendeeUser.id,
              projectId: primaryProject?.id,
              projectCode: primaryProject?.projectCode,
              title: `Meeting Scheduled: ${meetingAgenda}`,
              message: `${user.fullName} scheduled a Meeting on ${bookingDate} (${REVERSE_SLOT_MAP[enumSlot]}).`,
            });
          }
        }

        // Notify assigned Client Leaders of involved projects
        if (resolvedProjects.length > 0) {
          const leaderAssignments = await prisma.projectAssignment.findMany({
            where: {
              projectId: { in: resolvedProjects.map((p) => p.id) },
              user: { role: 'CLIENT_LEADER', status: 'ACTIVE' },
            },
            select: { userId: true },
          });
          for (const la of leaderAssignments) {
            if (!notifiedIds.has(la.userId)) {
              notifiedIds.add(la.userId);
              await notifyAndPushUser({
                recipientId: la.userId,
                projectId: primaryProject?.id,
                projectCode: primaryProject?.projectCode,
                title: `Meeting Confirmed: ${meetingAgenda}`,
                message: `Studio scheduled a Meeting on ${bookingDate} (${REVERSE_SLOT_MAP[enumSlot]}).`,
              });
            }
          }
        }

        // Notify co-host Admins (hid !== user.id)
        for (const host of hostAdminUsers) {
          if (!notifiedIds.has(host.id)) {
            notifiedIds.add(host.id);
            await notifyAndPushUser({
              recipientId: host.id,
              projectId: primaryProject?.id,
              projectCode: primaryProject?.projectCode,
              title: `Meeting Confirmed: ${meetingAgenda}`,
              message: `${user.fullName} scheduled a Meeting with you on ${bookingDate} (${REVERSE_SLOT_MAP[enumSlot]}).`,
            });
          }
        }
      } else {
        // CLIENT_LEADER requested -> notify/push ONLY the selected requestedHostIds
        for (const host of hostAdminUsers) {
          if (!notifiedIds.has(host.id)) {
            notifiedIds.add(host.id);
            await notifyAndPushUser({
              recipientId: host.id,
              projectId: primaryProject?.id,
              projectCode: primaryProject?.projectCode,
              title: `New Meeting Request for ${hostNamesLabel}: ${meetingAgenda}`,
              message: `${user.fullName} requested a Meeting with ${hostNamesLabel} on ${bookingDate} (${REVERSE_SLOT_MAP[enumSlot]}).`,
            });
          }
        }
      }
      emitRealtimeUpdate('meetings', {
        projectId: primaryProject?.id,
        projectCode: primaryProject?.projectCode,
        userIds: Array.from(notifiedIds),
        action: isAdmin ? 'CONFIRMED' : 'REQUESTED',
      });
    } catch (e) {
      console.error('[Meetings] Notification dispatch failed:', e);
    }

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: isAdmin ? 'SCHEDULE_MEETING' : 'REQUEST_MEETING',
      entityType: 'MEETING',
      entityId: meeting.id,
      newData: {
        bookingDate,
        slot: enumSlot,
        type: meeting.type,
        status: meeting.status,
        projectCode: meeting.project?.projectCode || 'GENERAL',
      },
    });

    return {
      success: true,
      meeting: {
        id: meeting.id,
        bookingDate,
        slotTime: REVERSE_SLOT_MAP[meeting.slot],
        status: meeting.status,
        type: meeting.type,
        agenda: meetingAgenda,
        attendees: finalAttendees,
        location: location || 'Studio HQ Boardroom',
        notes: meeting.notes,
        projectCode: meeting.project?.projectCode || 'GENERAL',
        projectCodes: resolvedProjects.map((p) => p.projectCode),
        requestedBy: meeting.requester.fullName,
        hostAdminId: meeting.hostAdminId,
        hostAdminIds: hostAdminUsers.map((a) => a.id),
        hostAdminNames: hostAdminUsers.map((a) => a.fullName),
        hostAdminName: hostNamesLabel,
      },
    };
  });

  // Approve Meeting Slot (Admin only - rechecks slot availability and cancels replacesMeetingId atomically)
  app.post('/api/meetings/:id/approve', async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only studio Admins can confirm consultations.' });
    }

    const existing = await prisma.meeting.findUnique({
      where: { id: request.params.id },
      include: { project: true, requester: true },
    });

    if (!existing) {
      return reply.status(404).send({ error: 'Meeting not found.' });
    }

    if (existing.status === 'CANCELLED' || existing.status === 'REJECTED') {
      return reply.status(400).send({ error: `Cannot approve a meeting that is ${existing.status.toLowerCase()}.` });
    }
    if (existing.status === 'CONFIRMED') {
      return reply.status(409).send({ error: 'Meeting is already confirmed.' });
    }

    // Per-host Admin authorization check
    const targetHostIds = extractMeetingHostIds(existing);
    if (targetHostIds.length > 0 && !targetHostIds.includes(user.id)) {
      return reply.status(403).send({
        error: 'Access denied: Only the selected host Admin(s) can approve this meeting.',
      });
    }

    const parsedNotes = parseMeetingNotes(existing.notes) || {};
    const adminApprovals = buildAdminApprovalsMap(targetHostIds, existing.status, parsedNotes);
    if (adminApprovals[user.id] === 'APPROVED') {
      const progress = buildApprovalProgress(targetHostIds, adminApprovals);
      return {
        success: true,
        alreadyApproved: true,
        allApproved: false,
        adminApprovals,
        approvalProgress: progress,
        meeting: {
          id: existing.id,
          bookingDate: existing.bookingDate.toISOString().split('T')[0],
          slotTime: REVERSE_SLOT_MAP[existing.slot],
          status: existing.status,
          replacesMeetingId: existing.replacesMeetingId,
          adminApprovals,
          approvalProgress: progress,
        },
      };
    }
    adminApprovals[user.id] = 'APPROVED';
    const allApproved =
      targetHostIds.length === 0 || targetHostIds.every((hid) => adminApprovals[hid] === 'APPROVED');

    const updatedNotesStr = JSON.stringify({
      ...parsedNotes,
      ...(targetHostIds.length > 0 ? { hostAdminIds: targetHostIds } : {}),
      adminApprovals,
    });

    if (!allApproved) {
      const updatedPartial = await prisma.meeting.update({
        where: { id: existing.id },
        data: {
          notes: updatedNotesStr,
        },
        include: {
          project: true,
          requester: true,
        },
      });

      const progress = buildApprovalProgress(targetHostIds, adminApprovals);
      const partialMessage = `${progress.approvedCount}/${progress.totalCount} Admin approvals received — awaiting co-host approval.`;
      const dateStr = updatedPartial.bookingDate.toISOString().split('T')[0];
      const slotStr = REVERSE_SLOT_MAP[updatedPartial.slot];

      try {
        const notifiedIds = new Set<string>([user.id]);
        for (const pendingHid of progress.pendingAdminIds) {
          if (!notifiedIds.has(pendingHid)) {
            notifiedIds.add(pendingHid);
            await notifyAndPushUser({
              recipientId: pendingHid,
              projectId: updatedPartial.projectId,
              projectCode: updatedPartial.project?.projectCode,
              title: `Co-Host Approval Needed (${progress.approvedCount}/${progress.totalCount})`,
              message: `${user.fullName} approved the consultation on ${dateStr} (${slotStr}). ${partialMessage}`,
            });
          }
        }
        if (!notifiedIds.has(updatedPartial.requestedBy)) {
          notifiedIds.add(updatedPartial.requestedBy);
          await notifyAndPushUser({
            recipientId: updatedPartial.requestedBy,
            projectId: updatedPartial.projectId,
            projectCode: updatedPartial.project?.projectCode,
            title: `Meeting Approval Progress (${progress.approvedCount}/${progress.totalCount})`,
            message: `${user.fullName} approved your consultation on ${dateStr} (${slotStr}). ${partialMessage}`,
          });
        }
        emitRealtimeUpdate('meetings', {
          projectId: updatedPartial.projectId ?? undefined,
          projectCode: updatedPartial.project?.projectCode,
          userIds: Array.from(notifiedIds),
          action: 'PARTIAL_APPROVED',
        });
      } catch (err) {
        console.error('[Meetings] Partial approval notification failed:', err);
      }

      await recordAuditLog({
        actorId: user.id,
        actorName: user.fullName,
        actorRole: user.role,
        action: 'APPROVE_MEETING_PARTIAL',
        entityType: 'MEETING',
        entityId: updatedPartial.id,
        oldData: { status: existing.status },
        newData: {
          status: updatedPartial.status,
          adminApprovals,
          approvedCount: progress.approvedCount,
          totalCount: progress.totalCount,
        },
      });

      return {
        success: true,
        allApproved: false,
        adminApprovals,
        approvalProgress: progress,
        meeting: {
          id: updatedPartial.id,
          bookingDate: dateStr,
          slotTime: slotStr,
          status: updatedPartial.status,
          replacesMeetingId: updatedPartial.replacesMeetingId,
          adminApprovals,
          approvalProgress: progress,
        },
      };
    }

    // Recheck admin-wise slot availability before full confirmation across all selected hosts
    const effectiveHostIds = targetHostIds.length > 0 ? targetHostIds : [user.id];
    const confirmedInSlot = await prisma.meeting.findMany({
      where: {
        id: { not: existing.id },
        bookingDate: existing.bookingDate,
        slot: existing.slot,
        status: 'CONFIRMED',
      },
      select: { id: true, hostAdminId: true, notes: true },
    });
    const conflictingConfirmed = confirmedInSlot.some((m) =>
      extractMeetingHostIds(m).some((hid) => effectiveHostIds.includes(hid))
    );

    if (conflictingConfirmed) {
      return reply.status(409).send({
        error: `Slot ${REVERSE_SLOT_MAP[existing.slot]} on ${existing.bookingDate.toISOString().split('T')[0]} is already confirmed for another meeting.`,
      });
    }

    const unavailOnApprove = await prisma.adminUnavailability.findFirst({
      where: {
        adminId: { in: effectiveHostIds },
        date: existing.bookingDate,
        OR: [{ slot: null }, { slot: existing.slot }],
      },
      include: { admin: { select: { fullName: true } } },
    });
    if (unavailOnApprove) {
      return reply.status(409).send({
        error: `${unavailOnApprove.admin?.fullName || 'Admin'} is marked unavailable for this slot.`,
      });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const confirmed = await tx.meeting.update({
        where: { id: existing.id },
        data: {
          status: MeetingStatus.CONFIRMED,
          approvedBy: user.id,
          notes: updatedNotesStr,
        },
        include: {
          project: true,
          requester: true,
        },
      });

      if (confirmed.replacesMeetingId) {
        await tx.meeting.update({
          where: { id: confirmed.replacesMeetingId },
          data: { status: MeetingStatus.CANCELLED },
        });
      }

      return confirmed;
    });

    const dateStr = updated.bookingDate.toISOString().split('T')[0];
    const slotStr = REVERSE_SLOT_MAP[updated.slot];

    try {
      const notifiedIds = new Set<string>([user.id]);
      if (!notifiedIds.has(updated.requestedBy)) {
        notifiedIds.add(updated.requestedBy);
        await notifyAndPushUser({
          recipientId: updated.requestedBy,
          projectId: updated.projectId,
          projectCode: updated.project?.projectCode,
          title: 'Meeting Confirmed',
          message: `Your consultation on ${dateStr} (${slotStr}) has been confirmed by ${user.fullName}.`,
        });
      }
      for (const hid of targetHostIds) {
        if (!notifiedIds.has(hid)) {
          notifiedIds.add(hid);
          await notifyAndPushUser({
            recipientId: hid,
            projectId: updated.projectId,
            projectCode: updated.project?.projectCode,
            title: 'Meeting Confirmed',
            message: `Consultation on ${dateStr} (${slotStr}) is now confirmed.`,
          });
        }
      }
      emitRealtimeUpdate('meetings', {
        projectId: updated.projectId ?? undefined,
        projectCode: updated.project?.projectCode,
        userIds: Array.from(notifiedIds),
        action: 'CONFIRMED',
      });
    } catch (err) {
      console.error('[Meetings] Notification failed:', err);
    }

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'APPROVE_MEETING',
      entityType: 'MEETING',
      entityId: updated.id,
      oldData: { status: existing.status },
      newData: { status: updated.status, approvedBy: user.id, replacesMeetingId: updated.replacesMeetingId, adminApprovals },
    });

    if (updated.requester?.email) {
      sendMeetingConfirmationEmail(updated.requester.email, {
        fullName: updated.requester.fullName,
        projectCode: updated.project?.projectCode || 'A&F Design',
        date: dateStr,
        slot: slotStr,
        agenda: updated.notes || 'Architectural Review',
      }).catch((err) => console.error('Failed to send meeting confirmation email:', err));
    }

    const progress = buildApprovalProgress(targetHostIds, adminApprovals);

    return {
      success: true,
      allApproved: true,
      adminApprovals,
      approvalProgress: progress,
      meeting: {
        id: updated.id,
        bookingDate: dateStr,
        slotTime: slotStr,
        status: updated.status,
        replacesMeetingId: updated.replacesMeetingId,
        approvedBy: user.fullName,
        adminApprovals,
        approvalProgress: progress,
      },
    };
  });

  // Reject Meeting or Reschedule Request (Admin only)
  app.post('/api/meetings/:id/reject', async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only studio Admins can reject consultations.' });
    }

    const schema = z.object({
      reason: z.string().optional(),
      note: z.string().optional(),
    });
    const parsed = schema.safeParse(request.body || {});
    const reason = parsed.success ? (parsed.data.reason || parsed.data.note || '') : '';

    const existing = await prisma.meeting.findUnique({ where: { id: request.params.id } });
    if (!existing) {
      return reply.status(404).send({ error: 'Meeting not found.' });
    }

    if (
      existing.status === 'CANCELLED' ||
      existing.status === 'REJECTED' ||
      existing.status === 'CONFIRMED'
    ) {
      return reply.status(400).send({
        error: `Cannot decline a meeting that is ${existing.status.toLowerCase()}.`,
      });
    }

    const rejectHostIds = extractMeetingHostIds(existing);
    if (rejectHostIds.length > 0 && !rejectHostIds.includes(user.id)) {
      return reply.status(403).send({
        error: 'Access denied: Only the selected host Admin(s) can reject this meeting.',
      });
    }

    const updated = await prisma.meeting.update({
      where: { id: existing.id },
      data: {
        status: MeetingStatus.REJECTED,
        approvedBy: user.id,
      },
    });

    const dateStr = updated.bookingDate.toISOString().split('T')[0];
    const slotStr = REVERSE_SLOT_MAP[updated.slot];

    try {
      const notifiedIds = new Set<string>([user.id]);
      if (!notifiedIds.has(updated.requestedBy)) {
        notifiedIds.add(updated.requestedBy);
        await notifyAndPushUser({
          recipientId: updated.requestedBy,
          projectId: updated.projectId,
          title: 'Meeting Request Declined',
          message: `Your consultation request for ${dateStr} (${slotStr}) was declined.${reason ? ` Reason: ${reason}` : ''}`,
        });
      }
      for (const coHostId of rejectHostIds) {
        if (!notifiedIds.has(coHostId)) {
          notifiedIds.add(coHostId);
          await notifyAndPushUser({
            recipientId: coHostId,
            projectId: updated.projectId,
            title: 'Co-Host Meeting Request Declined',
            message: `${user.fullName} declined the consultation request for ${dateStr} (${slotStr}).${reason ? ` Reason: ${reason}` : ''}`,
          });
        }
      }
      emitRealtimeUpdate('meetings', {
        projectId: updated.projectId ?? undefined,
        userIds: Array.from(notifiedIds),
        action: 'REJECTED',
      });
    } catch (err) {
      console.error('[Meetings] Reject notification failed:', err);
    }

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'REJECT_MEETING',
      entityType: 'MEETING',
      entityId: updated.id,
      oldData: { status: existing.status },
      newData: { status: updated.status, reason: reason || null },
    });

    return {
      success: true,
      status: updated.status,
      meetingId: updated.id,
    };
  });

  // Request Meeting Reschedule (Admin or Client Leader only; keeps original CONFIRMED until replacement approved)
  app.post('/api/meetings/:id/reschedule', async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }

    if (!isRoleAllowedToRequestMeeting(user.role)) {
      return reply.status(403).send({
        error: 'Access denied: Client Viewer and Staff accounts are not authorized to reschedule consultations.',
      });
    }

    const original = await prisma.meeting.findUnique({
      where: { id: request.params.id },
      include: { project: true, requester: true },
    });

    if (!original) {
      return reply.status(404).send({ error: 'Original meeting not found' });
    }

    if (user.role === 'ADMIN') {
      const rescheduleHostIds = extractMeetingHostIds(original);
      if (
        rescheduleHostIds.length > 0 &&
        !rescheduleHostIds.includes(user.id) &&
        original.requestedBy !== user.id
      ) {
        return reply.status(403).send({
          error: 'Access denied: Only the selected host Admin(s) or requester can reschedule this meeting.',
        });
      }
    } else if (user.role === 'CLIENT_LEADER' && original.requestedBy !== user.id) {
      if (!original.projectId || !userHasProjectAccess(user, original.projectId)) {
        return reply.status(403).send({ error: 'Access denied: You can only reschedule meetings for your assigned projects.' });
      }
    }

    if (user.role === 'CLIENT_LEADER' && original.status === 'CONFIRMED') {
      return reply.status(403).send({
        error: 'Confirmed meetings cannot be rescheduled or cancelled by Client Leader. Please contact Studio Admin.',
      });
    }

    if (original.status === 'CANCELLED' || original.status === 'REJECTED') {
      return reply.status(400).send({ error: `Cannot reschedule a meeting that is already ${original.status.toLowerCase()}.` });
    }

    const schema = z.object({
      bookingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date format must be YYYY-MM-DD'),
      slot: z.string(),
      notes: z.string().optional(),
    });

    const body = schema.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({ error: body.error.errors[0]?.message || 'Invalid parameters' });
    }

    const { bookingDate, slot, notes } = body.data;
    const enumSlot = SLOT_MAP[slot];
    if (!enumSlot) {
      return reply.status(400).send({ error: 'Invalid slot. Must be 12:00–12:30, 16:00–16:30, or 18:00–18:30' });
    }

    if (user.role !== 'ADMIN' && isWeekendIsoDate(bookingDate)) {
      return reply.status(400).send({
        error: 'This slot is unavailable on Saturday and Sunday. Please select a weekday.',
      });
    }

    if (!isFutureDate(bookingDate)) {
      return reply.status(400).send({ error: 'Cannot reschedule meetings to a past calendar date.' });
    }

    const holidayOnDate = await findHolidayForDate(bookingDate);
    if (holidayOnDate) {
      return reply.status(400).send({
        error: `Meetings cannot be rescheduled to ${bookingDate} — Studio Holiday (${holidayOnDate.title}).`,
      });
    }

    if (user.role !== 'ADMIN') {
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);
      const maxDate = new Date(todayStart);
      maxDate.setDate(maxDate.getDate() + 6);
      const targetD = new Date(`${bookingDate}T00:00:00`);
      if (targetD.getTime() > maxDate.getTime()) {
        return reply.status(400).send({
          error: 'Meetings can only be rescheduled within the next 7 days. Only Admin can book beyond 7 days.',
        });
      }
    }

    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    if (bookingDate === todayIso) {
      const slotEndMinutes: Record<TimeSlot, number> = {
        [TimeSlot.SLOT_12_00_13_30]: 12 * 60 + 30,
        [TimeSlot.SLOT_16_00_17_30]: 16 * 60 + 30,
        [TimeSlot.SLOT_18_00_19_30]: 18 * 60 + 30,
      };
      const nowMinutes = now.getHours() * 60 + now.getMinutes();
      if (nowMinutes >= slotEndMinutes[enumSlot]) {
        return reply.status(400).send({
          error: 'This time slot has already passed for today. Please choose an upcoming slot.',
        });
      }
    }

    const parsedDate = new Date(bookingDate);
    const originalHostIds = extractMeetingHostIds(original);
    const originalNotes = parseMeetingNotes(original.notes);

    const activeSlotMeetings = await prisma.meeting.findMany({
      where: {
        bookingDate: parsedDate,
        slot: enumSlot,
        status: { in: ['REQUESTED', 'CONFIRMED', 'RESCHEDULE_PENDING'] },
      },
      select: { id: true, hostAdminId: true, notes: true },
    });

    const hasConflict = activeSlotMeetings.some((m) => {
      if (originalHostIds.length === 0) return true;
      const mHosts = extractMeetingHostIds(m);
      return mHosts.length === 0 || mHosts.some((hid) => originalHostIds.includes(hid));
    });

    if (hasConflict) {
      return reply.status(409).send({
        error: `Slot ${REVERSE_SLOT_MAP[enumSlot]} on ${bookingDate} is already reserved by another consultation booking.`,
      });
    }

    if (originalHostIds.length > 0) {
      const unavailOnReschedule = await prisma.adminUnavailability.findFirst({
        where: {
          adminId: { in: originalHostIds },
          date: parsedDate,
          OR: [{ slot: null }, { slot: enumSlot }],
        },
        include: { admin: { select: { fullName: true } } },
      });
      if (unavailOnReschedule) {
        return reply.status(409).send({
          error: `${unavailOnReschedule.admin?.fullName || 'Admin'} is marked unavailable on ${bookingDate}. Please choose another slot.`,
        });
      }
    }

    const rescheduleApprovals: Record<string, 'PENDING' | 'APPROVED'> = {};
    for (const hid of originalHostIds) {
      rescheduleApprovals[hid] = 'PENDING';
    }

    const structuredRescheduleNotes = JSON.stringify({
      ...(originalNotes || {}),
      taskDetails: notes || originalNotes?.taskDetails || `Reschedule of meeting ${original.id}`,
      ...(originalHostIds.length > 0 ? { hostAdminIds: originalHostIds, adminApprovals: rescheduleApprovals } : {}),
    });

    let replacement;
    try {
      replacement = await prisma.meeting.create({
        data: {
          projectId: original.projectId,
          bookingDate: parsedDate,
          slot: enumSlot,
          type: original.type,
          status: MeetingStatus.RESCHEDULE_PENDING,
          hostAdminId: original.hostAdminId,
          notes: structuredRescheduleNotes,
          requestedBy: user.id,
          replacesMeetingId: original.id,
        },
        include: {
          project: true,
          requester: true,
        },
      });
    } catch (err: any) {
      if (err?.code === 'P2002') {
        return reply.status(409).send({
          error: `Slot ${REVERSE_SLOT_MAP[enumSlot]} on ${bookingDate} is already reserved by another consultation booking.`,
        });
      }
      throw err;
    }

    try {
      const targetAdminIds = originalHostIds.length > 0
        ? originalHostIds.filter((hid) => hid !== user.id)
        : (
            await prisma.user.findMany({
              where: { role: UserRole.ADMIN, status: 'ACTIVE' },
              select: { id: true },
            })
          )
            .map((a) => a.id)
            .filter((id) => id !== user.id);

      const notifiedIds = new Set<string>([user.id]);
      for (const adminId of targetAdminIds) {
        if (!notifiedIds.has(adminId)) {
          notifiedIds.add(adminId);
          await notifyAndPushUser({
            recipientId: adminId,
            projectId: original.projectId,
            projectCode: original.project?.projectCode,
            title: 'Meeting Reschedule Requested',
            message: `${user.fullName} requested to reschedule to ${bookingDate} (${REVERSE_SLOT_MAP[enumSlot]}).`,
          });
        }
      }
      if (user.role === 'ADMIN' && !notifiedIds.has(original.requestedBy)) {
        notifiedIds.add(original.requestedBy);
        await notifyAndPushUser({
          recipientId: original.requestedBy,
          projectId: original.projectId,
          projectCode: original.project?.projectCode,
          title: 'Meeting Reschedule Requested',
          message: `${user.fullName} requested to reschedule to ${bookingDate} (${REVERSE_SLOT_MAP[enumSlot]}).`,
        });
      }
      emitRealtimeUpdate('meetings', {
        projectId: original.projectId ?? undefined,
        projectCode: original.project?.projectCode,
        userIds: Array.from(notifiedIds),
        action: 'RESCHEDULE_PENDING',
      });
    } catch (err) {
      console.error('[Meetings] Reschedule notification failed:', err);
    }

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'REQUEST_MEETING_RESCHEDULE',
      entityType: 'MEETING',
      entityId: replacement.id,
      oldData: {
        originalMeetingId: original.id,
        originalDate: original.bookingDate.toISOString().split('T')[0],
        originalSlot: original.slot,
      },
      newData: {
        replacementMeetingId: replacement.id,
        newBookingDate: bookingDate,
        newSlot: enumSlot,
      },
    });

    return {
      success: true,
      meeting: {
        id: replacement.id,
        bookingDate,
        slotTime: REVERSE_SLOT_MAP[replacement.slot],
        status: replacement.status,
        type: replacement.type,
        replacesMeetingId: original.id,
      },
      message: 'Reschedule request submitted. Original booking remains active until studio confirmation.',
    };
  });

  // Cancel Meeting (Admin or requesting Client Leader; Staff & Client Viewer -> 403)
  app.post('/api/meetings/:id/cancel', async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }

    if (!isRoleAllowedToRequestMeeting(user.role)) {
      return reply.status(403).send({
        error: 'Access denied: Client Viewer and Staff accounts are not authorized to cancel consultations.',
      });
    }

    const meeting = await prisma.meeting.findUnique({ where: { id: request.params.id } });
    if (!meeting) {
      return reply.status(404).send({ error: 'Meeting not found' });
    }
    const cancelHostIds = extractMeetingHostIds(meeting);
    if (user.role === 'ADMIN') {
      if (
        cancelHostIds.length > 0 &&
        !cancelHostIds.includes(user.id) &&
        meeting.requestedBy !== user.id
      ) {
        return reply.status(403).send({
          error: 'Access denied: Only the selected host Admin(s) or requester can cancel this meeting.',
        });
      }
    } else {
      if (meeting.projectId) {
        if (!userHasProjectAccess(user, meeting.projectId)) {
          return reply.status(403).send({ error: 'Access denied: You are not assigned to this project.' });
        }
      } else if (meeting.requestedBy !== user.id) {
        return reply.status(403).send({ error: 'Access denied: You are not authorized to cancel this Studio General consultation.' });
      }
      if (meeting.requestedBy !== user.id) {
        return reply.status(403).send({ error: 'Access denied: You can only cancel meetings booked by your account.' });
      }
    }

    if (user.role === 'CLIENT_LEADER' && meeting.status === 'CONFIRMED') {
      return reply.status(403).send({
        error: 'Confirmed meetings cannot be rescheduled or cancelled by Client Leader. Please contact Studio Admin.',
      });
    }

    const updated = await prisma.meeting.update({
      where: { id: meeting.id },
      data: { status: MeetingStatus.CANCELLED },
    });

    try {
      const notifiedIds = new Set<string>([user.id]);
      if (!notifiedIds.has(meeting.requestedBy)) {
        notifiedIds.add(meeting.requestedBy);
        await notifyAndPushUser({
          recipientId: meeting.requestedBy,
          projectId: meeting.projectId,
          title: 'Meeting Cancelled',
          message: `Your consultation on ${meeting.bookingDate.toISOString().split('T')[0]} (${REVERSE_SLOT_MAP[meeting.slot]}) was cancelled by ${user.fullName}.`,
        });
      }
      for (const hid of cancelHostIds) {
        if (!notifiedIds.has(hid)) {
          notifiedIds.add(hid);
          await notifyAndPushUser({
            recipientId: hid,
            projectId: meeting.projectId,
            title: 'Meeting Cancelled',
            message: `Consultation on ${meeting.bookingDate.toISOString().split('T')[0]} (${REVERSE_SLOT_MAP[meeting.slot]}) was cancelled by ${user.fullName}.`,
          });
        }
      }
      emitRealtimeUpdate('meetings', {
        projectId: meeting.projectId ?? undefined,
        userIds: Array.from(notifiedIds),
        action: 'CANCELLED',
      });
    } catch (err) {
      console.error('[Meetings] Cancel notification failed:', err);
    }

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'CANCEL_MEETING',
      entityType: 'MEETING',
      entityId: updated.id,
      oldData: { status: meeting.status },
      newData: { status: updated.status },
    });

    return {
      success: true,
      message: 'Meeting has been successfully cancelled.',
      meetingId: updated.id,
      status: updated.status,
    };
  });

  // Invitee RSVP: Confirm / IN vs Decline / OUT (Admin and Client Leader only)
  app.post('/api/meetings/:id/rsvp', async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }

    if (!isRoleAllowedToRequestMeeting(user.role)) {
      return reply.status(403).send({
        error: 'Access denied: Client Viewer and Staff accounts are not authorized to RSVP for consultation meetings.',
      });
    }

    const schema = z.object({
      rsvp: z.enum(['IN', 'OUT']),
    });

    const body = schema.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'Invalid RSVP value. Must be IN or OUT.' });
    }

    const { rsvp } = body.data;
    const meeting = await prisma.meeting.findUnique({ where: { id: request.params.id } });
    if (!meeting) {
      return reply.status(404).send({ error: 'Meeting not found' });
    }
    let parsedNotes: any = {};
    if (meeting.notes && typeof meeting.notes === 'string') {
      try {
        parsedNotes = JSON.parse(meeting.notes);
      } catch {
        parsedNotes = { notes: meeting.notes };
      }
    }

    if (user.role !== 'ADMIN') {
      if (meeting.projectId) {
        if (!userHasProjectAccess(user, meeting.projectId)) {
          return reply.status(403).send({ error: 'Access denied: You are not assigned to this project.' });
        }
      } else {
        const attendeesList: string[] = Array.isArray(parsedNotes?.attendees)
          ? parsedNotes.attendees.map((a: unknown) => String(a).trim().toLowerCase()).filter(Boolean)
          : [];
        const userIdentifiers = [user.id, user.fullName, user.email]
          .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
          .map((v) => v.trim().toLowerCase());
        const isListedAttendee = user.role === 'CLIENT_LEADER' && userIdentifiers.some((id) => attendeesList.includes(id));
        if (meeting.requestedBy !== user.id && !isListedAttendee) {
          return reply.status(403).send({ error: 'Access denied: You are not invited to this Studio General consultation.' });
        }
      }
    }

    const currentRsvp = parsedNotes.rsvp || {};
    currentRsvp[user.fullName] = rsvp;
    currentRsvp[user.id] = rsvp;
    parsedNotes.rsvp = currentRsvp;

    const updated = await prisma.meeting.update({
      where: { id: request.params.id },
      data: {
        notes: JSON.stringify(parsedNotes),
      },
    });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'MEETING_RSVP',
      entityType: 'MEETING',
      entityId: updated.id,
      newData: { rsvp, attendee: user.fullName },
    });

    return {
      success: true,
      rsvp,
      meetingId: updated.id,
      attendee: user.fullName,
      allRsvp: currentRsvp,
    };
  });
}
