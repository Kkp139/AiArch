import path from 'path';
import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { UserRole } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { resolveUserFromRequest, userHasProjectAccess } from '../../lib/auth-guard';
import { recordAuditLog } from '../../lib/audit.service';
import { storageService } from '../../services/storage.service';
import { parseFileName } from '../vault/naming.service';

export async function verificationRoutes(app: FastifyInstance) {
  // Get All Submissions (Admin and Staff can access; Revision Counter is visible to both!)
  // Client Leader and Client Viewer are strictly forbidden (403)!
  app.get('/api/verification/list', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required. Please sign in to access Design Verification.' });
    }

    if (user.role !== 'ADMIN' && user.role !== 'STAFF') {
      return reply.status(403).send({ error: 'Access denied: Design Verification is restricted to Admin and Staff.' });
    }

    const items = await prisma.designVerification.findMany({
      where:
        user.role === 'STAFF' && user.assignedProjects.length > 0
          ? { projectId: { in: user.assignedProjects.map((assignment) => assignment.projectId) } }
          : undefined,
      include: {
        project: {
          select: { id: true, projectCode: true, name: true },
        },
        folder: {
          select: { id: true, categoryCode: true, folderName: true, phaseGroup: true },
        },
        submitter: {
          select: { id: true, fullName: true, role: true },
        },
        reviewer: {
          select: { id: true, fullName: true, role: true },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    return items.map((item) => {
      let attachments: string[] = [item.fileKey];
      if (item.previewKey && item.previewKey.startsWith('[')) {
        try {
          const parsed = JSON.parse(item.previewKey);
          if (Array.isArray(parsed) && parsed.length > 0) {
            attachments = parsed;
          }
        } catch {
          // ignore malformed json
        }
      }
      return {
        id: item.id,
        projectId: item.projectId,
        projectCode: item.project.projectCode,
        projectName: item.project.name,
        folderId: item.folderId,
        categoryCode: item.folder.categoryCode,
        phaseGroup: item.folder.phaseGroup,
        category: item.folder.folderName,
        drawingTitle: item.drawingTitle,
        fileKey: item.fileKey,
        previewKey: item.previewKey,
        attachments,
        revisionNumber: item.revisionNumber,
        revisionLabel: `Rev ${item.revisionNumber}`, // Both Admin and Staff see revision counter
        status: item.status,
        feedbackNote: item.feedbackNote,
        starRating: item.starRating ?? null,
        submittedBy: item.submitter.fullName,
        reviewedBy: item.reviewer?.fullName,
        submittedAt: item.createdAt,
        reviewedAt: item.reviewedAt,
      };
    });
  });

  // Submit Drawing for Review (Staff & Admin)
  app.post('/api/verification/submit', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }

    if (user.role !== 'ADMIN' && user.role !== 'STAFF') {
      return reply.status(403).send({ error: 'Access denied: Only Admin and Staff can submit drawings for verification.' });
    }

    const schema = z.object({
      projectId: z.string().min(1),
      folderId: z.string().optional(),
      drawingTitle: z.string().min(1),
      fileKey: z.string().min(1),
      fileKeys: z.array(z.string().min(1)).optional(),
      previewKey: z.string().optional(),
      submittedBy: z.string().optional(),
      notes: z.string().optional(),
      feedbackNote: z.string().optional(),
    });

    const body = schema.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({ error: body.error.errors[0]?.message || 'Invalid submission data' });
    }

    const { projectId, drawingTitle, fileKey, fileKeys, previewKey } = body.data;
    const project = await prisma.project.findFirst({
      where: { OR: [{ id: projectId }, { projectCode: projectId }] },
      include: { folders: true },
    });
    if (!project) return reply.status(404).send({ error: 'Project not found.' });
    if (!userHasProjectAccess(user, project.id) || (user.role === 'STAFF' && project.status !== 'ACTIVE')) {
      return reply.status(403).send({ error: 'You cannot submit drawings for this project.' });
    }

    const allKeys = fileKeys && fileKeys.length > 0 ? fileKeys : [fileKey];
    const allowedExts = ['.pdf', '.dwg', '.png', '.jpg', '.jpeg'];
    for (const k of allKeys) {
      const ext = path.extname(k).toLowerCase();
      if (!allowedExts.includes(ext)) {
        return reply.status(400).send({
          error: 'Invalid attachment format. Only PDF, DWG, PNG, and JPG files are allowed.',
        });
      }
    }

    // Resolve target folder from caller-supplied folderId/categoryCode (or fallback to 16_OTHER)
    const requestedFolder = (body.data.folderId || '').trim();
    let resolvedFolder = requestedFolder
      ? project.folders.find((f) => f.id === requestedFolder || f.categoryCode === requestedFolder)
      : undefined;

    if (requestedFolder && !resolvedFolder) {
      return reply.status(400).send({
        error: `Selected folder "${requestedFolder}" does not exist in project ${project.projectCode}.`,
      });
    }

    if (!resolvedFolder) {
      const primaryFileName = path.basename(allKeys[0]).replace(/^\d{10,}[_-]/, '');
      const parseResult = parseFileName(primaryFileName, project.projectCode);
      if (parseResult.matched) {
        resolvedFolder = project.folders.find((f) => f.categoryCode === parseResult.categoryCode);
      }
    }

    if (!resolvedFolder) {
      resolvedFolder = project.folders.find((f) => f.categoryCode === '16_OTHER') || project.folders[0];
    }

    if (!resolvedFolder) {
      return reply.status(400).send({
        error: `No target folder exists in project ${project.projectCode}.`,
      });
    }
    const folderId = resolvedFolder.id;

    const storedPreviewKey = allKeys.length > 1 ? JSON.stringify(allKeys) : previewKey;
    const note = body.data.notes || body.data.feedbackNote || null;

    const existing = await prisma.designVerification.findFirst({
      where: {
        projectId: project.id,
        folderId,
        drawingTitle,
      },
    });

    let item;
    if (existing) {
      if (existing.status === 'APPROVED') return reply.status(409).send({ error: 'Approved drawings are locked.' });
      const changed = await prisma.designVerification.updateMany({
        where: { id: existing.id, status: existing.status, revisionNumber: existing.revisionNumber },
        data: {
          fileKey: allKeys[0],
          previewKey: storedPreviewKey,
          submittedBy: user.id,
          revisionNumber: { increment: 1 },
          status: 'PENDING_REVIEW',
          feedbackNote: note,
          reviewedBy: null,
          reviewedAt: null,
        },
      });
      if (!changed.count) return reply.status(409).send({ error: 'This submission changed. Refresh and try again.' });
      item = await prisma.designVerification.findUniqueOrThrow({ where: { id: existing.id } });
    } else {
      item = await prisma.designVerification.create({
        data: {
          projectId: project.id,
          folderId,
          drawingTitle,
          fileKey: allKeys[0],
          previewKey: storedPreviewKey,
          submittedBy: user.id,
          revisionNumber: 1,
          status: 'PENDING_REVIEW',
          feedbackNote: note,
        },
      });
    }

    try {
      const admins = await prisma.user.findMany({
        where: { role: UserRole.ADMIN, status: 'ACTIVE' },
        select: { id: true },
      });
      const adminTargets = admins.filter((a) => a.id !== user.id);
      if (adminTargets.length > 0) {
        await prisma.notification.createMany({
          data: adminTargets.map((a) => ({
            recipientId: a.id,
            projectId,
            category: 'VERIFICATION',
            title: `Drawing Submitted for Review: ${drawingTitle}`,
            message: `${user.fullName} submitted ${drawingTitle} (Rev ${item.revisionNumber}) for verification.`,
            deepLink: '/verification',
          })),
        });
      }
    } catch (err) {
      console.error('[Verification] Failed to notify admins:', err);
    }

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: existing ? 'RESUBMIT_VERIFICATION' : 'SUBMIT_VERIFICATION',
      entityType: 'DESIGN_VERIFICATION',
      entityId: item.id,
      oldData: existing ? { revisionNumber: existing.revisionNumber, status: existing.status } : undefined,
      newData: { revisionNumber: item.revisionNumber, drawingTitle: item.drawingTitle, status: item.status },
    });

    return {
      success: true,
      item: {
        ...item,
        revisionLabel: `Rev ${item.revisionNumber}`,
      },
    };
  });

  // Approve Drawing (Admin only - syncs approved ProjectDocument in Vault & Progress Report)
  app.post('/api/verification/:id/approve', async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only studio Admins can approve drawings.' });
    }

    const current = await prisma.designVerification.findUnique({ where: { id: request.params.id } });
    if (!current) {
      return reply.status(404).send({ error: 'Verification submission not found.' });
    }

    if (current.status !== 'PENDING_REVIEW') {
      return reply.status(409).send({ error: 'Only drawings pending review can be approved.' });
    }

    const approveSchema = z
      .object({
        notes: z.string().optional(),
        starRating: z.number().int().min(1).max(5).nullable().optional(),
      })
      .optional();

    const parsedBody = approveSchema.safeParse(request.body ?? {});
    if (!parsedBody.success) {
      return reply.status(400).send({
        error: parsedBody.error.errors[0]?.message || 'Star rating must be an integer between 1 and 5.',
      });
    }
    const starRating = parsedBody.data?.starRating ?? null;

    const updated = await prisma.$transaction(async (tx) => {
      const changed = await tx.designVerification.updateMany({
        where: { id: current.id, status: 'PENDING_REVIEW', revisionNumber: current.revisionNumber },
        data: { status: 'APPROVED', starRating, reviewedBy: user.id, reviewedAt: new Date() },
      });
      if (!changed.count) return null;
      const updated = await tx.designVerification.findUniqueOrThrow({ where: { id: current.id } });

      const ext = path.extname(updated.fileKey).toLowerCase() || '.dwg';
      const isDwg = ext === '.dwg';
      const mimeType = isDwg
        ? 'image/vnd.dwg'
        : ext === '.pdf'
        ? 'application/pdf'
        : ext === '.png'
        ? 'image/png'
        : ext === '.jpg' || ext === '.jpeg'
        ? 'image/jpeg'
        : 'application/octet-stream';

      // Place or replace current approved drawing in ProjectFolder so Vault & Progress Report stay synced
      const targetFileName = updated.drawingTitle.toLowerCase().endsWith(ext)
        ? updated.drawingTitle
        : `${updated.drawingTitle}${ext}`;
      const existingDoc = await tx.projectDocument.findFirst({
        where: {
          projectId: updated.projectId,
          folderId: updated.folderId,
          fileName: targetFileName,
          isApprovedDrawing: true,
        },
      });

      const storedSize = await storageService.getFileSize(updated.fileKey);
      if (existingDoc) {
        await tx.projectDocument.update({
          where: { id: existingDoc.id },
          data: {
            originalKey: updated.fileKey,
            previewKey: updated.previewKey,
            ...(storedSize ? { fileSizeBytes: BigInt(storedSize) } : {}),
            isDwg,
            mimeType,
            isApprovedDrawing: true,
          },
        });
      } else {
        await tx.projectDocument.create({
          data: {
            projectId: updated.projectId,
            folderId: updated.folderId,
            fileName: targetFileName,
            originalKey: updated.fileKey,
            previewKey: updated.previewKey,
            fileSizeBytes: BigInt(storedSize ?? 5000000),
            mimeType,
            isDwg,
            isApprovedDrawing: true,
            uploadedBy: updated.submittedBy || user.id,
          },
        });
      }
      return updated;
    });
    if (!updated) return reply.status(409).send({ error: 'This submission changed. Refresh and try again.' });

    try {
      const notifTargets = new Map<string, { title: string; message: string; deepLink: string }>();
      if (updated.submittedBy && updated.submittedBy !== user.id) {
        const ratingNote = updated.starRating ? ` (Rated ${updated.starRating}/5 stars)` : '';
        notifTargets.set(updated.submittedBy, {
          title: `Drawing Approved: ${updated.drawingTitle}`,
          message: `${user.fullName} approved ${updated.drawingTitle} (Rev ${updated.revisionNumber})${ratingNote} and published it to the Project Vault.`,
          deepLink: '/verification',
        });
      }

      const projectRecord = await prisma.project.findUnique({
        where: { id: updated.projectId },
        select: { status: true, name: true },
      });

      const [activeAdmins, assignedClients, eligibleStaff] = await Promise.all([
        prisma.user.findMany({
          where: { role: UserRole.ADMIN, status: 'ACTIVE' },
          select: { id: true },
        }),
        projectRecord?.status === 'ACTIVE'
          ? prisma.projectAssignment.findMany({
              where: {
                projectId: updated.projectId,
                user: {
                  role: { in: [UserRole.CLIENT_LEADER, UserRole.CLIENT_VIEWER, UserRole.AGENCY] },
                  status: 'ACTIVE',
                },
              },
              select: { userId: true },
            })
          : Promise.resolve([]),
        prisma.user.findMany({
          where: {
            role: UserRole.STAFF,
            status: 'ACTIVE',
            OR: [
              { assignedProjects: { none: {} } },
              { assignedProjects: { some: { projectId: updated.projectId } } },
            ],
          },
          select: { id: true },
        }),
      ]);

      for (const recipientId of [
        ...activeAdmins.map((a) => a.id),
        ...assignedClients.map((c) => c.userId),
        ...eligibleStaff.map((s) => s.id),
      ]) {
        if (recipientId !== user.id && !notifTargets.has(recipientId)) {
          notifTargets.set(recipientId, {
            title: `Approved Drawing Published: ${updated.drawingTitle}`,
            message: `${updated.drawingTitle} is now available in ${projectRecord?.name || 'Project'} Vault.`,
            deepLink: '/projects',
          });
        }
      }

      if (notifTargets.size > 0) {
        await prisma.notification.createMany({
          data: Array.from(notifTargets.entries()).map(([recipientId, n]) => ({
            recipientId,
            projectId: updated.projectId,
            category: 'VERIFICATION',
            title: n.title,
            message: n.message,
            deepLink: n.deepLink,
          })),
        });
      }
    } catch (err) {
      console.error('[Verification] Failed to notify submitter on approval:', err);
    }

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'APPROVE_DRAWING',
      entityType: 'DESIGN_VERIFICATION',
      entityId: updated.id,
      oldData: { status: current.status },
      newData: { status: 'APPROVED', drawingTitle: updated.drawingTitle, revisionNumber: updated.revisionNumber, starRating: updated.starRating },
    });

    return {
      success: true,
      status: 'APPROVED',
      isLocked: true,
      starRating: updated.starRating ?? null,
      item: {
        ...updated,
        starRating: updated.starRating ?? null,
        revisionLabel: `Rev ${updated.revisionNumber}`,
      },
      message: 'Drawing approved and placed in project category as current approved drawing.',
    };
  });

  // Request Revision with Feedback Note (Admin only)
  app.post('/api/verification/:id/revision', async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only studio Admins can request revisions.' });
    }

    const schema = z.object({
      feedbackNote: z.string().optional(),
      notes: z.string().optional(),
    });

    const body = schema.safeParse(request.body);
    const feedbackNote = (body.success && (body.data.notes || body.data.feedbackNote)) || '';
    if (!feedbackNote || feedbackNote.trim().length === 0) {
      return reply.status(400).send({ error: 'Feedback note is required' });
    }

    const current = await prisma.designVerification.findUnique({ where: { id: request.params.id } });
    if (!current) {
      return reply.status(404).send({ error: 'Verification submission not found.' });
    }

    if (current.status === 'APPROVED') return reply.status(409).send({ error: 'Approved drawings are locked.' });
    const changed = await prisma.designVerification.updateMany({
      where: { id: current.id, status: current.status, revisionNumber: current.revisionNumber },
      data: {
        status: 'REVISION_REQUIRED',
        feedbackNote: feedbackNote.trim(),
        reviewedBy: user.id,
        reviewedAt: new Date(),
      },
    });
    if (!changed.count) return reply.status(409).send({ error: 'This submission changed. Refresh and try again.' });
    const updated = await prisma.designVerification.findUniqueOrThrow({ where: { id: current.id } });

    try {
      const revisionTargets = new Map<string, { title: string; message: string }>();
      if (updated.submittedBy && updated.submittedBy !== user.id) {
        revisionTargets.set(updated.submittedBy, {
          title: `Revision Requested: ${updated.drawingTitle}`,
          message: `${user.fullName} requested changes on ${updated.drawingTitle}: ${updated.feedbackNote}`,
        });
      }

      const eligibleStaff = await prisma.user.findMany({
        where: {
          role: UserRole.STAFF,
          status: 'ACTIVE',
          id: { not: user.id },
          OR: [
            { assignedProjects: { none: {} } },
            { assignedProjects: { some: { projectId: updated.projectId } } },
          ],
        },
        select: { id: true },
      });

      for (const staff of eligibleStaff) {
        if (!revisionTargets.has(staff.id)) {
          revisionTargets.set(staff.id, {
            title: `Revision Requested: ${updated.drawingTitle}`,
            message: `${user.fullName} requested changes on ${updated.drawingTitle}: ${updated.feedbackNote}`,
          });
        }
      }

      if (revisionTargets.size > 0) {
        await prisma.notification.createMany({
          data: Array.from(revisionTargets.entries()).map(([recipientId, n]) => ({
            recipientId,
            projectId: updated.projectId,
            category: 'VERIFICATION',
            title: n.title,
            message: n.message,
            deepLink: '/verification',
          })),
        });
      }
    } catch (err) {
      console.error('[Verification] Failed to notify submitter on revision request:', err);
    }

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'REQUEST_DRAWING_REVISION',
      entityType: 'DESIGN_VERIFICATION',
      entityId: updated.id,
      oldData: { status: current.status },
      newData: { status: 'REVISION_REQUIRED', feedbackNote: updated.feedbackNote },
    });

    return {
      success: true,
      status: 'REVISION_REQUIRED',
      item: {
        ...updated,
        revisionLabel: `Rev ${updated.revisionNumber}`,
      },
    };
  });
}
