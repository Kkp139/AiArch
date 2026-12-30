import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import path from 'path';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { Prisma, TargetStatus, UserRole } from '@prisma/client';
import { resolveUserFromRequest } from '../../lib/auth-guard';
import { recordAuditLog } from '../../lib/audit.service';
import { setFileStreamingHeaders } from '../../lib/file-headers';
import { storageService } from '../../services/storage.service';
import { resolveAllowedAttachmentMime } from '../announcements/announcements.service';
import {
  computeEffectiveTargetStatus,
  isValidTargetFileKey,
  MAX_TARGET_ATTACHMENTS,
  MAX_TARGET_ATTACHMENT_SIZE_BYTES,
  sanitizeTargetAttachments,
  validateTargetStatusTransition,
} from './targets.service';

const START_DATE_TAG_REGEX = /\[\[START_DATE:(\d{4}-\d{2}-\d{2})\]\]\n?/;

function isValidCalendarYmd(ymd: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

function getTodayIstYmd(): string {
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().split('T')[0];
}

function parseTargetDescription(raw: string | null): { startDate: string | null; description: string | null } {
  if (!raw) return { startDate: null, description: null };
  const match = START_DATE_TAG_REGEX.exec(raw);
  if (!match) return { startDate: null, description: raw };
  const cleaned = raw.replace(START_DATE_TAG_REGEX, '').trim();
  return {
    startDate: match[1],
    description: cleaned || null,
  };
}

export async function targetRoutes(app: FastifyInstance) {
  // 1. List Targets (Admin sees all; Staff sees assigned only; Clients strictly 403 forbidden)
  app.get('/api/targets', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }

    // Master Spec Section 10.2: Assigned Staff can see their target; clients cannot access targets.
    if (user.role === UserRole.CLIENT_LEADER || user.role === UserRole.CLIENT_VIEWER || user.role === UserRole.AGENCY) {
      return reply.status(403).send({ error: 'Access denied: Client accounts cannot access staff targets.' });
    }

    const where: any = {};
    if (user.role === UserRole.STAFF) {
      where.assignedStaff = {
        some: { staffId: user.id },
      };
    }

    const targets = await prisma.staffTarget.findMany({
      where,
      include: {
        creator: { select: { id: true, fullName: true } },
        approver: { select: { id: true, fullName: true } },
        assignedStaff: {
          include: { staff: { select: { id: true, fullName: true, username: true, role: true } } },
        },
        assignedProjects: {
          include: { project: { select: { id: true, projectCode: true, name: true } } },
        },
        notes: {
          include: { author: { select: { id: true, fullName: true, role: true } } },
          orderBy: { createdAt: 'desc' },
        },
      },
      orderBy: { dueDate: 'asc' },
    });

    return targets.map(t => {
      const effectiveStatus = computeEffectiveTargetStatus(t.status, t.dueDate);
      const parsedDesc = parseTargetDescription(t.description);
      const columnStartDate = t.startDate instanceof Date ? t.startDate.toISOString().split('T')[0] : null;
      const targetNotes = Array.isArray((t as any).notes)
        ? (t as any).notes.map((n: any) => ({
            id: n.id,
            note: n.note,
            authorId: n.authorId,
            authorName: n.author?.fullName || 'Studio Member',
            authorRole: n.author?.role || 'STAFF',
            createdAt: n.createdAt instanceof Date ? n.createdAt.toISOString() : n.createdAt,
          }))
        : [];
      return {
        id: t.id,
        title: t.title,
        description: parsedDesc.description,
        category: t.category || null,
        priority: t.priority || 'MEDIUM',
        startDate: columnStartDate || parsedDesc.startDate,
        dueDate: t.dueDate.toISOString().split('T')[0],
        status: effectiveStatus,
        rawStatus: t.status,
        submissionNotes: t.submissionNotes,
        attachments: sanitizeTargetAttachments(t.attachments),
        notes: targetNotes,
        submittedAt: t.submittedAt,
        completedAt: t.completedAt,
        createdBy: t.creator.fullName,
        approvedBy: t.approver?.fullName || null,
        assignedStaff: t.assignedStaff.map(as => ({
          id: as.staff.id,
          fullName: as.staff.fullName,
          username: as.staff.username,
          role: as.staff.role,
        })),
        assignedProjects: t.assignedProjects.map(ap => ({
          id: ap.project.id,
          projectCode: ap.project.projectCode,
          name: ap.project.name,
        })),
        createdAt: t.createdAt,
      };
    });
  });

  // 1b. Upload Target Attachment (Admin or Staff: PDF, PNG, JPG, JPEG; max 10 MB; non-empty)
  app.post(
    '/api/targets/upload',
    { bodyLimit: 15 * 1024 * 1024 },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const user = await resolveUserFromRequest(request);
      if (!user) {
        return reply.status(401).send({ error: 'Authentication required.' });
      }
      if (user.role !== UserRole.STAFF && user.role !== UserRole.ADMIN) {
        return reply.status(403).send({ error: 'Access denied: Only staff and admins can upload target attachments.' });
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
      if (buffer.length > MAX_TARGET_ATTACHMENT_SIZE_BYTES) {
        return reply.status(400).send({ error: 'File size exceeds the maximum 10 MB limit.' });
      }

      const safeBaseName = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '_');
      const fileKey = `targets/${user.id}/${Date.now()}_${safeBaseName}`;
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

  // 1c. Stream / Download Target Attachment (Admin, Uploader, or Assigned Staff only)
  app.get(
    '/api/targets/file',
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
      if (user.role !== UserRole.STAFF && user.role !== UserRole.ADMIN) {
        return reply.status(403).send({ error: 'Access denied: Client accounts cannot access target attachments.' });
      }

      const key = request.query.key?.trim();
      if (!key || !isValidTargetFileKey(key)) {
        return reply.status(400).send({ error: 'Invalid or missing attachment key.' });
      }

      if (user.role !== UserRole.ADMIN) {
        const isUploader = key.startsWith(`targets/${user.id}/`);
        let isAssignedToTargetWithKey = false;
        if (!isUploader) {
          const assignedTargets = await prisma.staffTarget.findMany({
            where: {
              assignedStaff: { some: { staffId: user.id } },
            },
            select: { attachments: true },
          });
          isAssignedToTargetWithKey = assignedTargets.some((t) =>
            sanitizeTargetAttachments(t.attachments).some((att) => att.key === key)
          );
        }
        if (!isUploader && !isAssignedToTargetWithKey) {
          return reply.status(403).send({ error: 'Access denied: You cannot access this attachment.' });
        }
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

  // 2. Create Target (Admin Only)
  app.post('/api/targets', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== UserRole.ADMIN) {
      return reply.status(403).send({ error: 'Access denied: Only studio Admins can create targets.' });
    }

    const schema = z.object({
      title: z.string().min(2, 'Title is required'),
      description: z.string().optional().nullable(),
      category: z.string().max(80).optional().nullable(),
      priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional().default('MEDIUM'),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Start date must be in YYYY-MM-DD format').optional().or(z.literal('')).nullable(),
      dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Due date must be in YYYY-MM-DD format'),
      staffIds: z.array(z.string()).min(1, 'At least one team member must be assigned'),
      projectIds: z.array(z.string()).optional().default([]),
      attachments: z.array(z.any()).optional().default([]),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid target parameters' });
    }

    const { title, description, category, priority, startDate, dueDate, staffIds, projectIds, attachments } = parsed.data;
    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 2) {
      return reply.status(400).send({ error: 'Target title cannot be empty or whitespace only.' });
    }

    if (!isValidCalendarYmd(dueDate)) {
      return reply.status(400).send({ error: 'Due date is not a valid calendar date.' });
    }
    const cleanStartDate = startDate?.trim() || null;
    if (cleanStartDate) {
      if (!isValidCalendarYmd(cleanStartDate)) {
        return reply.status(400).send({ error: 'Start date is not a valid calendar date.' });
      }
      if (cleanStartDate > dueDate) {
        return reply.status(400).send({ error: 'Start date cannot be after due date.' });
      }
    }

    const todayStr = getTodayIstYmd();
    if (dueDate < todayStr) {
      return reply.status(400).send({ error: 'Target deadline cannot be in the past.' });
    }

    const uniqueStaffIds = Array.from(new Set(staffIds.map((id) => id.trim()).filter(Boolean)));
    if (uniqueStaffIds.length === 0) {
      return reply.status(400).send({ error: 'At least one team member must be assigned.' });
    }

    // Validate assigned users exist, are active, and are internal studio roles (STAFF or ADMIN)
    if (typeof prisma.user?.findMany === 'function') {
      const validUsers = await prisma.user.findMany({
        where: {
          id: { in: uniqueStaffIds },
          status: 'ACTIVE',
          role: { in: [UserRole.STAFF, UserRole.ADMIN] },
        },
        select: { id: true },
      });
      if (validUsers.length !== uniqueStaffIds.length) {
        return reply.status(400).send({ error: 'One or more assigned team members are invalid or inactive.' });
      }
    }

    const sanitizedAttachments =
      attachments && attachments.length > 0 ? sanitizeTargetAttachments(attachments) : [];
    if (attachments && attachments.length > 0 && sanitizedAttachments.length !== attachments.length) {
      return reply.status(400).send({ error: 'One or more attachments are invalid or exceed 10 MB.' });
    }

    const duplicateTarget = await prisma.staffTarget.findFirst({
      where: {
        title: { equals: trimmedTitle, mode: 'insensitive' },
        status: { not: TargetStatus.COMPLETED },
      },
    });
    if (duplicateTarget) {
      return reply.status(409).send({ error: `An active target named "${trimmedTitle}" already exists.` });
    }

    const target = await prisma.staffTarget.create({
      data: {
        title: trimmedTitle,
        description: description?.trim() || null,
        category: category?.trim() || null,
        priority: priority || 'MEDIUM',
        startDate: cleanStartDate ? new Date(cleanStartDate) : null,
        dueDate: new Date(dueDate),
        status: TargetStatus.PENDING,
        attachments: sanitizedAttachments.length > 0 ? (sanitizedAttachments as unknown as Prisma.InputJsonValue) : undefined,
        createdById: user.id,
        assignedStaff: {
          create: uniqueStaffIds.map(staffId => ({ staffId })),
        },
        assignedProjects: {
          create: Array.from(new Set(projectIds)).map(projectId => ({ projectId })),
        },
      },
      include: {
        assignedStaff: { include: { staff: true } },
        assignedProjects: { include: { project: true } },
      },
    });

    // Notify assigned team members
    try {
      await prisma.notification.createMany({
        data: uniqueStaffIds.map(staffId => ({
          recipientId: staffId,
          category: 'TARGET',
          title: `New Target Assigned: ${target.title}`,
          message: `Due date: ${dueDate}. Please review and begin work.`,
          deepLink: '/targets',
        })),
      });
    } catch (notifErr) {
      console.error('[Targets] Failed to notify assigned staff:', notifErr);
    }

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'CREATE_TARGET',
      entityType: 'STAFF_TARGET',
      entityId: target.id,
      newData: {
        title: target.title,
        category: target.category,
        priority: target.priority,
        startDate: cleanStartDate,
        dueDate,
        assignedStaffCount: uniqueStaffIds.length,
      },
    });

    return {
      success: true,
      target,
    };
  });

  // 2b. Edit / Reschedule Target (Admin Only)
  app.patch('/api/targets/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== UserRole.ADMIN) {
      return reply.status(403).send({ error: 'Access denied: Only studio Admins can edit or reschedule targets.' });
    }

    const existing = await prisma.staffTarget.findUnique({
      where: { id: request.params.id },
      include: { assignedStaff: true, assignedProjects: true },
    });
    if (!existing) {
      return reply.status(404).send({ error: 'Target not found.' });
    }

    const schema = z.object({
      title: z.string().min(2).optional(),
      description: z.string().nullable().optional(),
      category: z.string().max(80).nullable().optional(),
      priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().or(z.literal('')).optional(),
      dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      staffIds: z.array(z.string()).min(1).optional(),
      projectIds: z.array(z.string()).optional(),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid target update payload.' });
    }

    const existingDueStr = existing.dueDate.toISOString().split('T')[0];
    const existingStartStr = existing.startDate instanceof Date ? existing.startDate.toISOString().split('T')[0] : null;
    const nextDueStr = parsed.data.dueDate ?? existingDueStr;
    if (parsed.data.title !== undefined && parsed.data.title.trim().length < 2) {
      return reply.status(400).send({ error: 'Target title cannot be empty or whitespace only.' });
    }
    if (!isValidCalendarYmd(nextDueStr)) {
      return reply.status(400).send({ error: 'Due date is not a valid calendar date.' });
    }
    if (parsed.data.dueDate !== undefined && nextDueStr < getTodayIstYmd()) {
      return reply.status(400).send({ error: 'Rescheduled due date cannot be in the past.' });
    }

    let nextStartDate: Date | null | undefined = undefined;
    if (parsed.data.startDate !== undefined) {
      const cleanStart = parsed.data.startDate?.trim() || null;
      if (cleanStart) {
        if (!isValidCalendarYmd(cleanStart)) {
          return reply.status(400).send({ error: 'Start date is not a valid calendar date.' });
        }
        if (cleanStart > nextDueStr) {
          return reply.status(400).send({ error: 'Start date cannot be after due date.' });
        }
        nextStartDate = new Date(cleanStart);
      } else {
        nextStartDate = null;
      }
    } else if (existingStartStr && existingStartStr > nextDueStr) {
      return reply.status(400).send({ error: 'Due date cannot be earlier than the existing start date.' });
    }

    if (parsed.data.staffIds !== undefined) {
      const uniqueIds = Array.from(new Set(parsed.data.staffIds.map((id) => id.trim()).filter(Boolean)));
      if (uniqueIds.length === 0) {
        return reply.status(400).send({ error: 'At least one team member must be assigned.' });
      }
      if (typeof prisma.user?.findMany === 'function') {
        const validUsers = await prisma.user.findMany({
          where: {
            id: { in: uniqueIds },
            status: 'ACTIVE',
            role: { in: [UserRole.STAFF, UserRole.ADMIN] },
          },
          select: { id: true },
        });
        if (validUsers.length !== uniqueIds.length) {
          return reply.status(400).send({ error: 'One or more assigned team members are invalid or inactive.' });
        }
      }
    }

    const updateData: any = {};
    if (parsed.data.title !== undefined) updateData.title = parsed.data.title.trim();
    if (parsed.data.description !== undefined) updateData.description = parsed.data.description?.trim() || null;
    if (parsed.data.category !== undefined) updateData.category = parsed.data.category?.trim() || null;
    if (parsed.data.priority !== undefined) updateData.priority = parsed.data.priority;
    if (nextStartDate !== undefined) updateData.startDate = nextStartDate;
    if (parsed.data.dueDate !== undefined) updateData.dueDate = new Date(parsed.data.dueDate);

    if (parsed.data.staffIds !== undefined) {
      const uniqueIds = Array.from(new Set(parsed.data.staffIds.map((id) => id.trim()).filter(Boolean)));
      updateData.assignedStaff = {
        deleteMany: {},
        create: uniqueIds.map((staffId) => ({ staffId })),
      };
    }

    if (parsed.data.projectIds !== undefined) {
      const uniqueProjectIds = Array.from(new Set(parsed.data.projectIds.filter(Boolean)));
      updateData.assignedProjects = {
        deleteMany: {},
        create: uniqueProjectIds.map((projectId) => ({ projectId })),
      };
    }

    const updated = await prisma.staffTarget.update({
      where: { id: existing.id },
      data: updateData,
      include: {
        assignedStaff: { include: { staff: { select: { id: true, fullName: true, username: true, role: true } } } },
        assignedProjects: { include: { project: { select: { id: true, projectCode: true, name: true } } } },
      },
    });

    const isReschedule = parsed.data.dueDate !== undefined && parsed.data.dueDate !== existingDueStr;
    if (isReschedule) {
      try {
        const recipients = updated.assignedStaff.map((as) => as.staffId);
        if (recipients.length > 0) {
          await prisma.notification.createMany({
            data: recipients.map((rid) => ({
              recipientId: rid,
              category: 'TARGET',
              title: `Target Rescheduled: ${updated.title}`,
              message: `New due date: ${nextDueStr}. Updated by ${user.fullName}.`,
              deepLink: '/targets',
            })),
          });
        }
      } catch (notifErr) {
        console.error('[Targets] Failed to notify reschedule:', notifErr);
      }
    }

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: isReschedule ? 'RESCHEDULE_TARGET' : 'UPDATE_TARGET',
      entityType: 'STAFF_TARGET',
      entityId: updated.id,
      oldData: { title: existing.title, dueDate: existingDueStr },
      newData: { title: updated.title, dueDate: nextDueStr },
    });

    return {
      success: true,
      target: updated,
    };
  });

  // 2c. Add Note to Target (Admin or assigned Staff)
  app.post('/api/targets/:id/notes', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== UserRole.ADMIN && user.role !== UserRole.STAFF) {
      return reply.status(403).send({ error: 'Access denied: Client accounts cannot add target notes.' });
    }

    const target = await prisma.staffTarget.findUnique({
      where: { id: request.params.id },
      include: { assignedStaff: true },
    });
    if (!target) {
      return reply.status(404).send({ error: 'Target not found.' });
    }
    if (user.role === UserRole.STAFF && !target.assignedStaff.some((as) => as.staffId === user.id)) {
      return reply.status(403).send({ error: 'Access denied: You are not assigned to this target.' });
    }

    const schema = z.object({
      note: z.string().trim().min(1, 'Note cannot be empty').max(2000),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid note.' });
    }

    const createdNote = await prisma.targetNote.create({
      data: {
        targetId: target.id,
        authorId: user.id,
        note: parsed.data.note,
      },
      include: {
        author: { select: { id: true, fullName: true, role: true } },
      },
    });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'ADD_TARGET_NOTE',
      entityType: 'STAFF_TARGET',
      entityId: target.id,
      newData: { noteId: createdNote.id },
    });

    return {
      success: true,
      note: {
        id: createdNote.id,
        note: createdNote.note,
        authorId: createdNote.authorId,
        authorName: createdNote.author?.fullName || user.fullName,
        authorRole: createdNote.author?.role || user.role,
        createdAt: createdNote.createdAt.toISOString(),
      },
    };
  });

  // 3. Update Target Status (Staff or Admin with state machine validation)
  app.patch('/api/targets/:id/status', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }

    const schema = z.object({
      status: z.enum(['PENDING', 'IN_PROGRESS', 'SUBMITTED', 'COMPLETED']),
      submissionNotes: z.string().optional(),
      attachments: z.array(z.any()).optional(),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid status transition' });
    }

    const target = await prisma.staffTarget.findUnique({
      where: { id: request.params.id },
      include: { assignedStaff: true },
    });

    if (!target) {
      return reply.status(404).send({ error: 'Target not found.' });
    }

    // Verify staff is assigned if actor is Staff
    if (user.role === UserRole.STAFF) {
      const isAssigned = target.assignedStaff.some(as => as.staffId === user.id);
      if (!isAssigned) {
        return reply.status(403).send({ error: 'Access denied: You are not assigned to this target.' });
      }
    }

    const currentEffective = computeEffectiveTargetStatus(target.status, target.dueDate);
    const transitionCheck = validateTargetStatusTransition(
      user.role,
      currentEffective,
      parsed.data.status as TargetStatus
    );

    if (!transitionCheck.allowed) {
      return reply.status(403).send({ error: transitionCheck.error });
    }

    const updateData: any = {
      status: parsed.data.status as TargetStatus,
    };

    if (parsed.data.status === TargetStatus.SUBMITTED) {
      const trimmedNotes = parsed.data.submissionNotes?.trim() || '';
      if (!trimmedNotes) {
        return reply.status(400).send({ error: 'Submission notes are required when submitting a target for review.' });
      }

      const rawAttachments = parsed.data.attachments;
      if (!Array.isArray(rawAttachments) || rawAttachments.length === 0) {
        return reply.status(400).send({ error: 'At least 1 attachment (PDF, PNG, JPG, or JPEG) is required when submitting a target.' });
      }
      if (rawAttachments.length > MAX_TARGET_ATTACHMENTS) {
        return reply.status(400).send({ error: `Maximum ${MAX_TARGET_ATTACHMENTS} attachments allowed per target submission.` });
      }

      const sanitizedAttachments = sanitizeTargetAttachments(rawAttachments, user.id);
      if (sanitizedAttachments.length !== rawAttachments.length) {
        return reply.status(400).send({
          error: 'One or more attachments are invalid, exceed 10 MB, or do not belong to you.',
        });
      }

      updateData.submissionNotes = trimmedNotes;
      updateData.attachments = sanitizedAttachments;
      updateData.submittedAt = new Date();
    } else {
      if (parsed.data.submissionNotes?.trim()) {
        updateData.submissionNotes = parsed.data.submissionNotes.trim();
      }
      if (parsed.data.status === TargetStatus.COMPLETED) {
        updateData.completedAt = new Date();
        updateData.approvedById = user.id;
      }
    }

    const updated = await prisma.staffTarget.update({
      where: { id: target.id },
      data: updateData,
    });

    // Notify appropriate stakeholders
    try {
      if (parsed.data.status === TargetStatus.SUBMITTED) {
        // Notify all studio Admins that target is ready for review
        const admins = await prisma.user.findMany({ where: { role: UserRole.ADMIN, status: 'ACTIVE' }, select: { id: true } });
        if (admins.length > 0) {
          await prisma.notification.createMany({
            data: admins.map(a => ({
              recipientId: a.id,
              category: 'TARGET',
              title: `Target Submitted for Review: ${target.title}`,
              message: `Submitted by ${user.fullName}. Requires Admin completion approval.`,
              deepLink: '/targets',
            })),
          });
        }
      } else if (parsed.data.status === TargetStatus.COMPLETED) {
        // Notify assigned staff that target has been approved
        await prisma.notification.createMany({
          data: target.assignedStaff.map(as => ({
            recipientId: as.staffId,
            category: 'TARGET',
            title: `Target Approved & Completed: ${target.title}`,
            message: `Approved by ${user.fullName}. Great job!`,
            deepLink: '/targets',
          })),
        });
      }
    } catch (notifErr) {
      console.error('[Targets] Failed to send status notification:', notifErr);
    }

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'UPDATE_TARGET_STATUS',
      entityType: 'STAFF_TARGET',
      entityId: updated.id,
      oldData: { status: target.status },
      newData: { status: updated.status, approvedById: updated.approvedById },
    });

    return {
      success: true,
      target: updated,
    };
  });

  // 4. Delete Target (Admin Only)
  app.delete('/api/targets/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== UserRole.ADMIN) {
      return reply.status(403).send({ error: 'Access denied: Only studio Admins can delete targets.' });
    }

    const target = await prisma.staffTarget.findUnique({ where: { id: request.params.id } });
    if (!target) {
      return reply.status(404).send({ error: 'Target not found.' });
    }

    await prisma.staffTarget.delete({ where: { id: target.id } });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'DELETE_TARGET',
      entityType: 'STAFF_TARGET',
      entityId: target.id,
      oldData: { title: target.title },
    });

    return {
      success: true,
      message: 'Target deleted successfully.',
    };
  });
}
