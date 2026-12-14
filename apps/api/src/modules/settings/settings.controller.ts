import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { UserRole } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { resolveUserFromRequest } from '../../lib/auth-guard';
import { recordAuditLog } from '../../lib/audit.service';
import {
  DEFAULT_WORK_UPDATE_SLOTS,
  normalizeWorkUpdateSlots,
  validateWorkUpdateSlotsInput,
} from '../attendance/work-slots.service';

const DEFAULT_SLOTS = DEFAULT_WORK_UPDATE_SLOTS;

async function getOrCreateStudioSetting() {
  const existing = await prisma.studioSetting.findUnique({ where: { id: 'singleton' } });
  if (existing) return existing;
  return prisma.studioSetting.create({
    data: {
      id: 'singleton',
      firmName: 'A&F Design',
      clientLeaderApprovalRequired: true,
      clientViewerApprovalRequired: false,
      maxFileSizeMb: 50,
      allowedExtensions: '.pdf,.dwg,.dxf,.dgn,.jpg,.jpeg,.png,.webp',
      updateTriggerMode: 'FIXED_SLOTS',
      updateIntervalHours: 4,
      fixedUpdateSlots: DEFAULT_SLOTS as any,
      primaryColor: '#BF935A',
      accentColor: '#352618',
      geofenceEnabled: false,
      geofenceRadiusMeters: 100,
      autoBackupEnabled: true,
      backupIntervalDays: 7,
      backupRetentionCount: 10,
    },
  });
}

export async function settingsRoutes(app: FastifyInstance) {
  // Get Studio Settings (Authenticated)
  app.get('/api/settings', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }

    const settings = await getOrCreateStudioSetting();
    return {
      settings: {
        ...settings,
        fixedUpdateSlots: normalizeWorkUpdateSlots(settings.fixedUpdateSlots),
        lastAutoBackupAt: settings.lastAutoBackupAt ? settings.lastAutoBackupAt.toISOString() : null,
        updatedAt: settings.updatedAt.toISOString(),
      },
    };
  });

  // Update Studio Settings (Strictly Admin-only)
  app.patch('/api/settings', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== UserRole.ADMIN) {
      return reply.status(403).send({ error: 'Access denied: Only Administrators can modify studio settings.' });
    }

    const schema = z.object({
      firmName: z.string().min(1).max(120).optional(),
      clientLeaderApprovalRequired: z.boolean().optional(),
      clientViewerApprovalRequired: z.boolean().optional(),
      maxFileSizeMb: z.number().int().min(1).max(500).optional(),
      allowedExtensions: z.string().min(2).optional(),
      updateTriggerMode: z.enum(['FIXED_SLOTS', 'INTERVAL']).optional(),
      updateIntervalHours: z.number().int().min(1).max(24).optional(),
      fixedUpdateSlots: z.array(z.any()).optional(),
      primaryColor: z.string().min(4).max(32).optional(),
      accentColor: z.string().min(4).max(32).optional(),
      geofenceEnabled: z.boolean().optional(),
      geofenceAddress: z.string().max(300).nullable().optional(),
      geofenceLat: z.number().min(-90).max(90).nullable().optional(),
      geofenceLng: z.number().min(-180).max(180).nullable().optional(),
      geofenceRadiusMeters: z.number().int().min(10).max(10000).optional(),
      autoBackupEnabled: z.boolean().optional(),
      backupIntervalDays: z.number().int().min(1).max(365).optional(),
      backupRetentionCount: z.number().int().min(1).max(100).optional(),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid studio settings payload' });
    }

    let validatedSlots: ReturnType<typeof normalizeWorkUpdateSlots> | undefined;
    if (parsed.data.fixedUpdateSlots !== undefined) {
      const slotCheck = validateWorkUpdateSlotsInput(parsed.data.fixedUpdateSlots);
      if (!slotCheck.valid) {
        return reply.status(400).send({ error: slotCheck.error });
      }
      validatedSlots = slotCheck.slots;
    }

    const previous = await getOrCreateStudioSetting();

    const updated = await prisma.studioSetting.upsert({
      where: { id: 'singleton' },
      create: {
        id: 'singleton',
        firmName: parsed.data.firmName ?? previous.firmName,
        clientLeaderApprovalRequired: parsed.data.clientLeaderApprovalRequired ?? previous.clientLeaderApprovalRequired,
        clientViewerApprovalRequired: parsed.data.clientViewerApprovalRequired ?? previous.clientViewerApprovalRequired,
        maxFileSizeMb: parsed.data.maxFileSizeMb ?? previous.maxFileSizeMb,
        allowedExtensions: parsed.data.allowedExtensions ?? previous.allowedExtensions,
        updateTriggerMode: parsed.data.updateTriggerMode ?? previous.updateTriggerMode,
        updateIntervalHours: parsed.data.updateIntervalHours ?? previous.updateIntervalHours,
        fixedUpdateSlots: (validatedSlots ?? normalizeWorkUpdateSlots(previous.fixedUpdateSlots)) as any,
        primaryColor: parsed.data.primaryColor ?? previous.primaryColor,
        accentColor: parsed.data.accentColor ?? previous.accentColor,
        geofenceEnabled: parsed.data.geofenceEnabled ?? previous.geofenceEnabled,
        geofenceAddress: parsed.data.geofenceAddress ?? previous.geofenceAddress,
        geofenceLat: parsed.data.geofenceLat ?? previous.geofenceLat,
        geofenceLng: parsed.data.geofenceLng ?? previous.geofenceLng,
        geofenceRadiusMeters: parsed.data.geofenceRadiusMeters ?? previous.geofenceRadiusMeters,
        autoBackupEnabled: parsed.data.autoBackupEnabled ?? previous.autoBackupEnabled,
        backupIntervalDays: parsed.data.backupIntervalDays ?? previous.backupIntervalDays,
        backupRetentionCount: parsed.data.backupRetentionCount ?? previous.backupRetentionCount,
      },
      update: {
        ...(parsed.data.firmName !== undefined ? { firmName: parsed.data.firmName.trim() } : {}),
        ...(parsed.data.clientLeaderApprovalRequired !== undefined
          ? { clientLeaderApprovalRequired: parsed.data.clientLeaderApprovalRequired }
          : {}),
        ...(parsed.data.clientViewerApprovalRequired !== undefined
          ? { clientViewerApprovalRequired: parsed.data.clientViewerApprovalRequired }
          : {}),
        ...(parsed.data.maxFileSizeMb !== undefined ? { maxFileSizeMb: parsed.data.maxFileSizeMb } : {}),
        ...(parsed.data.allowedExtensions !== undefined ? { allowedExtensions: parsed.data.allowedExtensions.trim() } : {}),
        ...(parsed.data.updateTriggerMode !== undefined ? { updateTriggerMode: parsed.data.updateTriggerMode } : {}),
        ...(parsed.data.updateIntervalHours !== undefined ? { updateIntervalHours: parsed.data.updateIntervalHours } : {}),
        ...(validatedSlots !== undefined ? { fixedUpdateSlots: validatedSlots as any } : {}),
        ...(parsed.data.primaryColor !== undefined ? { primaryColor: parsed.data.primaryColor.trim() } : {}),
        ...(parsed.data.accentColor !== undefined ? { accentColor: parsed.data.accentColor.trim() } : {}),
        ...(parsed.data.geofenceEnabled !== undefined ? { geofenceEnabled: parsed.data.geofenceEnabled } : {}),
        ...(parsed.data.geofenceAddress !== undefined
          ? { geofenceAddress: parsed.data.geofenceAddress ? parsed.data.geofenceAddress.trim() : null }
          : {}),
        ...(parsed.data.geofenceLat !== undefined ? { geofenceLat: parsed.data.geofenceLat } : {}),
        ...(parsed.data.geofenceLng !== undefined ? { geofenceLng: parsed.data.geofenceLng } : {}),
        ...(parsed.data.geofenceRadiusMeters !== undefined ? { geofenceRadiusMeters: parsed.data.geofenceRadiusMeters } : {}),
        ...(parsed.data.autoBackupEnabled !== undefined ? { autoBackupEnabled: parsed.data.autoBackupEnabled } : {}),
        ...(parsed.data.backupIntervalDays !== undefined ? { backupIntervalDays: parsed.data.backupIntervalDays } : {}),
        ...(parsed.data.backupRetentionCount !== undefined ? { backupRetentionCount: parsed.data.backupRetentionCount } : {}),
      },
    });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'UPDATE_STUDIO_SETTINGS',
      entityType: 'STUDIO_SETTING',
      entityId: updated.id,
      oldData: {
        firmName: previous.firmName,
        maxFileSizeMb: previous.maxFileSizeMb,
        updateTriggerMode: previous.updateTriggerMode,
        clientLeaderApprovalRequired: previous.clientLeaderApprovalRequired,
        clientViewerApprovalRequired: previous.clientViewerApprovalRequired,
        autoBackupEnabled: previous.autoBackupEnabled,
        backupIntervalDays: previous.backupIntervalDays,
        backupRetentionCount: previous.backupRetentionCount,
      },
      newData: {
        firmName: updated.firmName,
        maxFileSizeMb: updated.maxFileSizeMb,
        updateTriggerMode: updated.updateTriggerMode,
        clientLeaderApprovalRequired: updated.clientLeaderApprovalRequired,
        clientViewerApprovalRequired: updated.clientViewerApprovalRequired,
        autoBackupEnabled: updated.autoBackupEnabled,
        backupIntervalDays: updated.backupIntervalDays,
        backupRetentionCount: updated.backupRetentionCount,
      },
    });

    return {
      success: true,
      settings: {
        ...updated,
        fixedUpdateSlots: normalizeWorkUpdateSlots(updated.fixedUpdateSlots),
        lastAutoBackupAt: updated.lastAutoBackupAt ? updated.lastAutoBackupAt.toISOString() : null,
        updatedAt: updated.updatedAt.toISOString(),
      },
    };
  });
}
