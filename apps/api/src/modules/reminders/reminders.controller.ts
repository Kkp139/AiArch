import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { ReminderPriority, UserRole } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { resolveUserFromRequest } from '../../lib/auth-guard';
import { recordAuditLog } from '../../lib/audit.service';

function formatReminder(r: any) {
  return {
    id: r.id,
    title: r.title,
    notes: r.notes,
    projectId: r.projectId,
    projectCode: r.project?.projectCode || null,
    projectName: r.project?.name || null,
    dueAt: r.dueAt.toISOString(),
    priority: r.priority,
    isCompleted: Boolean(r.isCompleted),
    completedAt: r.completedAt ? r.completedAt.toISOString() : null,
    isTrashed: Boolean(r.isTrashed),
    trashedAt: r.trashedAt ? r.trashedAt.toISOString() : null,
    createdById: r.createdById,
    createdByName: r.createdBy?.fullName || '',
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

export async function reminderRoutes(app: FastifyInstance) {
  // List Admin Reminders (Strictly Admin-only, isolated per Admin)
  app.get('/api/reminders', async (
    request: FastifyRequest<{ Querystring: { completed?: string; trashed?: string; priority?: string; tab?: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== UserRole.ADMIN) {
      return reply.status(403).send({ error: 'Access denied: Studio reminders are strictly restricted to Administrators.' });
    }

    const where: any = { createdById: user.id };
    if (request.query.priority && ['HIGH', 'MEDIUM', 'NORMAL'].includes(request.query.priority.toUpperCase())) {
      where.priority = request.query.priority.toUpperCase() as ReminderPriority;
    }

    const reminders = await prisma.adminReminder.findMany({
      where,
      include: {
        project: { select: { id: true, projectCode: true, name: true } },
        createdBy: { select: { id: true, fullName: true } },
      },
      orderBy: [{ isCompleted: 'asc' }, { dueAt: 'asc' }],
    });

    const allFormatted = reminders.map(formatReminder);
    const activeItems = allFormatted.filter((r) => !r.isTrashed);
    const trashedItems = allFormatted.filter((r) => r.isTrashed);

    let filtered = allFormatted;
    const tabParam = request.query.tab?.toLowerCase();
    if (tabParam === 'upcoming') {
      filtered = allFormatted.filter((r) => !r.isTrashed && !r.isCompleted);
    } else if (tabParam === 'completed') {
      filtered = allFormatted.filter((r) => !r.isTrashed && r.isCompleted);
    } else if (tabParam === 'trash') {
      filtered = trashedItems;
    } else {
      if (request.query.trashed === 'true') {
        filtered = filtered.filter((r) => r.isTrashed);
      } else if (request.query.trashed === 'false') {
        filtered = filtered.filter((r) => !r.isTrashed);
      }
      if (request.query.completed === 'true') {
        filtered = filtered.filter((r) => r.isCompleted);
      } else if (request.query.completed === 'false') {
        filtered = filtered.filter((r) => !r.isCompleted);
      }
    }

    return {
      reminders: filtered,
      summary: {
        total: activeItems.length,
        pending: activeItems.filter((r) => !r.isCompleted).length,
        upcoming: activeItems.filter((r) => !r.isCompleted).length,
        completed: activeItems.filter((r) => r.isCompleted).length,
        trashed: trashedItems.length,
        highPriority: activeItems.filter((r) => !r.isCompleted && r.priority === 'HIGH').length,
      },
    };
  });

  // Create Reminder (Strictly Admin-only)
  app.post('/api/reminders', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== UserRole.ADMIN) {
      return reply.status(403).send({ error: 'Access denied: Only Administrators can create reminders.' });
    }

    const schema = z.object({
      title: z.string().min(1, 'Reminder title is required').max(250),
      notes: z.string().optional().nullable(),
      projectId: z.string().optional().nullable(),
      projectCode: z.string().optional().nullable(),
      dueAt: z.string().min(1, 'Due date/time is required'),
      priority: z.enum(['HIGH', 'MEDIUM', 'NORMAL']).optional().default('NORMAL'),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid reminder data' });
    }

    const dueAtDate = new Date(parsed.data.dueAt);
    if (Number.isNaN(dueAtDate.getTime())) {
      return reply.status(400).send({ error: 'Invalid dueAt date/time format' });
    }
    if (dueAtDate.getTime() < Date.now()) {
      return reply.status(400).send({ error: 'Reminder due date and time cannot be in the past.' });
    }

    let resolvedProjectId: string | null = null;
    const projectIdentifier = parsed.data.projectId || parsed.data.projectCode;
    if (projectIdentifier) {
      const project = await prisma.project.findFirst({
        where: { OR: [{ id: projectIdentifier }, { projectCode: projectIdentifier }] },
        select: { id: true },
      });
      if (!project) {
        return reply.status(404).send({ error: 'Referenced project not found.' });
      }
      resolvedProjectId = project.id;
    }

    const reminder = await prisma.adminReminder.create({
      data: {
        title: parsed.data.title.trim(),
        notes: parsed.data.notes?.trim() || null,
        projectId: resolvedProjectId,
        dueAt: dueAtDate,
        priority: parsed.data.priority as ReminderPriority,
        createdById: user.id,
      },
      include: {
        project: { select: { id: true, projectCode: true, name: true } },
        createdBy: { select: { id: true, fullName: true } },
      },
    });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'CREATE_REMINDER',
      entityType: 'ADMIN_REMINDER',
      entityId: reminder.id,
      newData: {
        title: reminder.title,
        priority: reminder.priority,
        dueAt: reminder.dueAt.toISOString(),
        projectId: reminder.projectId,
      },
    });

    return {
      success: true,
      reminder: formatReminder(reminder),
    };
  });

  // Update / Complete / Trash / Restore Reminder (Strictly Admin-only)
  app.patch('/api/reminders/:id', async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== UserRole.ADMIN) {
      return reply.status(403).send({ error: 'Access denied: Only Administrators can update reminders.' });
    }

    const existing = await prisma.adminReminder.findUnique({ where: { id: request.params.id } });
    if (!existing) {
      return reply.status(404).send({ error: 'Reminder not found.' });
    }
    if (existing.createdById !== user.id) {
      return reply.status(403).send({ error: 'Access denied: You can only update your own reminders.' });
    }

    const schema = z.object({
      title: z.string().min(1).max(250).optional(),
      notes: z.string().nullable().optional(),
      projectId: z.string().nullable().optional(),
      projectCode: z.string().nullable().optional(),
      dueAt: z.string().optional(),
      priority: z.enum(['HIGH', 'MEDIUM', 'NORMAL']).optional(),
      isCompleted: z.boolean().optional(),
      isTrashed: z.boolean().optional(),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid reminder update payload' });
    }

    const updateData: any = {};
    if (parsed.data.title !== undefined) updateData.title = parsed.data.title.trim();
    if (parsed.data.notes !== undefined) updateData.notes = parsed.data.notes ? parsed.data.notes.trim() : null;
    if (parsed.data.priority !== undefined) updateData.priority = parsed.data.priority as ReminderPriority;

    if (parsed.data.dueAt !== undefined) {
      const dueAtDate = new Date(parsed.data.dueAt);
      if (Number.isNaN(dueAtDate.getTime())) {
        return reply.status(400).send({ error: 'Invalid dueAt date/time format' });
      }
      if (
        dueAtDate.getTime() < Date.now() - 60_000 &&
        !existing.isCompleted &&
        parsed.data.isCompleted !== true &&
        parsed.data.isTrashed !== true
      ) {
        return reply.status(400).send({ error: 'Reminder due date/time cannot be in the past.' });
      }
      updateData.dueAt = dueAtDate;
    }

    if (parsed.data.projectId !== undefined || parsed.data.projectCode !== undefined) {
      const identifier = parsed.data.projectId ?? parsed.data.projectCode;
      if (!identifier) {
        updateData.projectId = null;
      } else {
        const project = await prisma.project.findFirst({
          where: { OR: [{ id: identifier }, { projectCode: identifier }] },
          select: { id: true },
        });
        if (!project) {
          return reply.status(404).send({ error: 'Referenced project not found.' });
        }
        updateData.projectId = project.id;
      }
    }

    if (parsed.data.isCompleted !== undefined) {
      updateData.isCompleted = parsed.data.isCompleted;
      updateData.completedAt = parsed.data.isCompleted ? new Date() : null;
    }

    if (parsed.data.isTrashed !== undefined) {
      updateData.isTrashed = parsed.data.isTrashed;
      updateData.trashedAt = parsed.data.isTrashed ? new Date() : null;
    }

    const updated = await prisma.adminReminder.update({
      where: { id: existing.id },
      data: updateData,
      include: {
        project: { select: { id: true, projectCode: true, name: true } },
        createdBy: { select: { id: true, fullName: true } },
      },
    });

    const auditAction =
      parsed.data.isTrashed === true && !existing.isTrashed
        ? 'TRASH_REMINDER'
        : parsed.data.isTrashed === false && existing.isTrashed
          ? 'RESTORE_REMINDER'
          : 'UPDATE_REMINDER';

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: auditAction,
      entityType: 'ADMIN_REMINDER',
      entityId: updated.id,
      oldData: {
        title: existing.title,
        priority: existing.priority,
        isCompleted: existing.isCompleted,
        isTrashed: Boolean((existing as any).isTrashed),
      },
      newData: {
        title: updated.title,
        priority: updated.priority,
        isCompleted: updated.isCompleted,
        isTrashed: Boolean((updated as any).isTrashed),
      },
    });

    return {
      success: true,
      reminder: formatReminder(updated),
    };
  });

  // Delete Reminder (Strictly Admin-only)
  app.delete('/api/reminders/:id', async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== UserRole.ADMIN) {
      return reply.status(403).send({ error: 'Access denied: Only Administrators can delete reminders.' });
    }

    const existing = await prisma.adminReminder.findUnique({ where: { id: request.params.id } });
    if (!existing) {
      return reply.status(404).send({ error: 'Reminder not found.' });
    }
    if (existing.createdById !== user.id) {
      return reply.status(403).send({ error: 'Access denied: You can only delete your own reminders.' });
    }

    await prisma.adminReminder.delete({ where: { id: existing.id } });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'DELETE_REMINDER',
      entityType: 'ADMIN_REMINDER',
      entityId: existing.id,
      oldData: { title: existing.title, priority: existing.priority },
    });

    return {
      success: true,
      message: 'Reminder deleted successfully.',
    };
  });
}
