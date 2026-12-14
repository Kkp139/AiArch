import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { UserRole } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { resolveUserFromRequest } from '../../lib/auth-guard';
import { recordAuditLog } from '../../lib/audit.service';
import { setFileStreamingHeaders } from '../../lib/file-headers';
import { storageService } from '../../services/storage.service';
import { BackupConflictError, runDatabaseBackup } from './backup.service';

async function requireAdmin(request: FastifyRequest, reply: FastifyReply) {
  const user = await resolveUserFromRequest(request);
  if (!user) {
    reply.status(401).send({ error: 'Authentication required.' });
    return null;
  }
  if (user.role !== UserRole.ADMIN) {
    reply.status(403).send({ error: 'Access denied: Only Administrators can manage database backups.' });
    return null;
  }
  return user;
}

export async function backupRoutes(app: FastifyInstance) {
  // List database backups (Admin-only)
  app.get('/api/backups', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await requireAdmin(request, reply);
    if (!user) return;

    const backups = await prisma.databaseBackup.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    return {
      backups: backups.map((b) => ({
        ...b,
        createdAt: b.createdAt.toISOString(),
        completedAt: b.completedAt ? b.completedAt.toISOString() : null,
      })),
    };
  });

  // Trigger a manual database backup (Admin-only)
  app.post('/api/backups/trigger', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await requireAdmin(request, reply);
    if (!user) return;

    try {
      const backup = await runDatabaseBackup({
        triggerType: 'MANUAL',
        triggeredById: user.id,
      });

      await recordAuditLog({
        actorId: user.id,
        actorName: user.fullName,
        actorRole: user.role,
        action: 'TRIGGER_DATABASE_BACKUP',
        entityType: 'DATABASE_BACKUP',
        entityId: backup.id,
        newData: {
          fileName: backup.fileName,
          fileSizeBytes: backup.fileSizeBytes,
          triggerType: backup.triggerType,
          status: backup.status,
        },
      });

      return {
        success: true,
        backup: {
          ...backup,
          createdAt: backup.createdAt.toISOString(),
          completedAt: backup.completedAt ? backup.completedAt.toISOString() : null,
        },
      };
    } catch (err: any) {
      if (err instanceof BackupConflictError) {
        return reply.status(409).send({ error: err.message });
      }
      return reply.status(500).send({ error: err?.message || 'Database backup failed.' });
    }
  });

  // Download a completed database backup archive (Admin-only)
  app.get(
    '/api/backups/:id/download',
    async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
      const user = await requireAdmin(request, reply);
      if (!user) return;

      const backup = await prisma.databaseBackup.findUnique({
        where: { id: request.params.id },
      });
      if (!backup || backup.status !== 'COMPLETED') {
        return reply.status(404).send({ error: 'Completed backup not found.' });
      }

      const fileBuffer = await storageService.readFile(backup.fileKey);
      if (!fileBuffer) {
        return reply.status(404).send({ error: 'Backup file not found in storage.' });
      }

      setFileStreamingHeaders(reply, {
        mimeType: 'application/gzip',
        disposition: 'attachment',
        fileName: backup.fileName,
      });
      return reply.send(fileBuffer);
    },
  );

  // Delete a database backup (Admin-only, audited)
  app.delete(
    '/api/backups/:id',
    async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
      const user = await requireAdmin(request, reply);
      if (!user) return;

      const backup = await prisma.databaseBackup.findUnique({
        where: { id: request.params.id },
      });
      if (!backup) {
        return reply.status(404).send({ error: 'Backup record not found.' });
      }

      await storageService.deleteFile(backup.fileKey);
      await prisma.databaseBackup.delete({ where: { id: backup.id } });

      await recordAuditLog({
        actorId: user.id,
        actorName: user.fullName,
        actorRole: user.role,
        action: 'DELETE_DATABASE_BACKUP',
        entityType: 'DATABASE_BACKUP',
        entityId: backup.id,
        oldData: {
          fileName: backup.fileName,
          fileKey: backup.fileKey,
          fileSizeBytes: backup.fileSizeBytes,
          triggerType: backup.triggerType,
          status: backup.status,
        },
      });

      return { success: true };
    },
  );
}
