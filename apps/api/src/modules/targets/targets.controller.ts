import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import path from 'path';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { TargetStatus, UserRole } from '@prisma/client';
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

function formatTargetDescription(description?: string, startDate?: string | null): string | null {
  const cleanDesc = description?.trim() || '';
  const cleanStart = startDate?.trim() || '';
  if (!cleanStart) return cleanDesc || null;
  return cleanDesc ? `[[START_DATE:${cleanStart}]]\n${cleanDesc}` : `[[START_DATE:${cleanStart}]]`;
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
          include: { staff: { select: { id: true, fullName: true, username: true } } },
        },
        assignedProjects: {
          include: { project: { select: { id: true, projectCode: true, name: true } } },
        },
      },
      orderBy: { dueDate: 'asc' },
    });

    return targets.map(t => {
      const effectiveStatus = computeEffectiveTargetStatus(t.status, t.dueDate);
      const parsedDesc = parseTargetDescription(t.description);
      return {
        id: t.id,
        title: t.title,
        description: parsedDesc.description,
        startDate: parsedDesc.startDate,
        dueDate: t.dueDate.toISOString().split('T')[0],
        status: effectiveStatus,
        rawStatus: t.status,
        submissionNotes: t.submissionNotes,
        attachments: sanitizeTargetAttachments(t.attachments),
        submittedAt: t.submittedAt,
        completedAt: t.completedAt,
        createdBy: t.creator.fullName,
        approvedBy: t.approver?.fullName || null,
        assignedStaff: t.assignedStaff.map(as => ({
          id: as.staff.id,
          fullName: as.staff.fullName,
          username: as.staff.username,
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
      description: z.string().optional(),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Start date must be in YYYY-MM-DD format').optional().or(z.literal('')).nullable(),
      dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Due date must be in YYYY-MM-DD format'),
      staffIds: z.array(z.string()).min(1, 'At least one staff member must be assigned'),
      projectIds: z.array(z.string()).optional().default([]),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid target parameters' });
    }

    const { title, description, startDate, dueDate, staffIds, projectIds } = parsed.data;
    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 2) {
      return reply.status(400).send({ error: 'Target title cannot be empty or whitespace only.' });
    }

    const cleanStartDate = startDate?.trim() || null;
    if (cleanStartDate && cleanStartDate > dueDate) {
      return reply.status(400).send({ error: 'Start date cannot be after due date.' });
    }

    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    if (dueDate < todayStr) {
      return reply.status(400).send({ error: 'Target deadline cannot be in the past.' });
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
        description: formatTargetDescription(description, cleanStartDate),
        dueDate: new Date(dueDate),
        status: TargetStatus.PENDING,
        createdById: user.id,
        assignedStaff: {
          create: staffIds.map(staffId => ({ staffId })),
        },
        assignedProjects: {
          create: projectIds.map(projectId => ({ projectId })),
        },
      },
      include: {
        assignedStaff: { include: { staff: true } },
        assignedProjects: { include: { project: true } },
      },
    });

    // Notify assigned staff
    try {
      await prisma.notification.createMany({
        data: staffIds.map(staffId => ({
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
      newData: { title: target.title, startDate: cleanStartDate, dueDate, assignedStaffCount: staffIds.length },
    });

    return {
      success: true,
      target,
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
