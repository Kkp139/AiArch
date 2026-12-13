import path from 'path';
import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { resolveUserFromRequest } from '../../lib/auth-guard';
import { storageService } from '../../services/storage.service';
import { recordAuditLog } from '../../lib/audit.service';

const PORTFOLIO_MAX_BYTES = 50 * 1024 * 1024; // 50 MB
const PORTFOLIO_ALLOWED_EXTS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.pdf',
  '.mp4',
  '.mov',
  '.webm',
  '.mkv',
]);

function getMimeTypeForPortfolioFile(filePathOrName: string): string {
  const ext = path.extname(filePathOrName).toLowerCase();
  switch (ext) {
    case '.pdf':
      return 'application/pdf';
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.webp':
      return 'image/webp';
    case '.mp4':
      return 'video/mp4';
    case '.mov':
      return 'video/quicktime';
    case '.webm':
      return 'video/webm';
    case '.mkv':
      return 'video/x-matroska';
    default:
      return 'application/octet-stream';
  }
}

function sanitizePortfolioFilename(rawName: string): string {
  return path.basename(rawName.trim()).replace(/[^\w.\-()\s&]/g, '_');
}

export async function portfolioRoutes(app: FastifyInstance) {
  const requireAdmin = async (request: any, reply: any) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      reply.status(401).send({ error: 'Unauthorized' });
      return null;
    }
    if (user.role !== 'ADMIN') {
      reply.status(403).send({ error: 'Access denied: Portfolio is restricted to Studio Admins.' });
      return null;
    }
    return user;
  };

  // List all standalone Portfolio projects (Studio-wide, Admin-only)
  app.get('/api/portfolio/projects', async (request, reply) => {
    const user = await requireAdmin(request, reply);
    if (!user) return;

    const projects = await prisma.portfolioProject.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        createdBy: { select: { id: true, fullName: true } },
        items: {
          orderBy: { createdAt: 'desc' },
          take: 4,
          select: { id: true, fileName: true, mimeType: true, fileSizeBytes: true, createdAt: true },
        },
        _count: { select: { items: true } },
      },
    });

    return { projects };
  });

  // Create a new standalone Portfolio project (Admin-only)
  app.post('/api/portfolio/projects', async (request, reply) => {
    const user = await requireAdmin(request, reply);
    if (!user) return;

    const schema = z.object({
      name: z.string().trim().min(1, 'Project name is required.').max(120, 'Project name is too long.'),
      location: z.string().trim().max(120).optional().nullable(),
      category: z.string().trim().max(80).optional().nullable(),
      description: z.string().trim().max(500).optional().nullable(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid portfolio project input.' });
    }

    const created = await prisma.portfolioProject.create({
      data: {
        name: parsed.data.name,
        location: parsed.data.location || null,
        category: parsed.data.category || null,
        description: parsed.data.description || null,
        createdById: user.id,
      },
      include: {
        createdBy: { select: { id: true, fullName: true } },
        _count: { select: { items: true } },
      },
    });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'PORTFOLIO_PROJECT_CREATED',
      entityType: 'PortfolioProject',
      entityId: created.id,
      newData: { name: created.name },
    });

    return reply.status(201).send({ project: created });
  });

  // Get single Portfolio project with all media items (Admin-only)
  app.get('/api/portfolio/projects/:id', async (request, reply) => {
    const user = await requireAdmin(request, reply);
    if (!user) return;

    const { id } = request.params as { id: string };
    const project = await prisma.portfolioProject.findUnique({
      where: { id },
      include: {
        createdBy: { select: { id: true, fullName: true } },
        items: {
          orderBy: { createdAt: 'desc' },
          include: {
            uploadedBy: { select: { id: true, fullName: true } },
          },
        },
      },
    });
    if (!project) {
      return reply.status(404).send({ error: 'Portfolio project not found.' });
    }

    return { project };
  });

  // Update Portfolio project details (Admin-only, shared across all Admins)
  app.patch('/api/portfolio/projects/:id', async (request, reply) => {
    const user = await requireAdmin(request, reply);
    if (!user) return;

    const { id } = request.params as { id: string };
    const schema = z.object({
      name: z.string().trim().min(1, 'Project name is required.').max(120, 'Project name is too long.'),
      location: z.string().trim().max(120).optional().nullable(),
      category: z.string().trim().max(80).optional().nullable(),
      description: z.string().trim().max(500).optional().nullable(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid portfolio project input.' });
    }

    const existing = await prisma.portfolioProject.findUnique({ where: { id } });
    if (!existing) {
      return reply.status(404).send({ error: 'Portfolio project not found.' });
    }

    const updated = await prisma.portfolioProject.update({
      where: { id },
      data: {
        name: parsed.data.name,
        location: parsed.data.location !== undefined ? parsed.data.location || null : existing.location,
        category: parsed.data.category !== undefined ? parsed.data.category || null : existing.category,
        description: parsed.data.description !== undefined ? parsed.data.description || null : existing.description,
      },
      include: {
        createdBy: { select: { id: true, fullName: true } },
        _count: { select: { items: true } },
      },
    });

    return { project: updated };
  });

  // Delete Portfolio project and cascade-clean stored media files (Admin-only)
  app.delete('/api/portfolio/projects/:id', async (request, reply) => {
    const user = await requireAdmin(request, reply);
    if (!user) return;

    const { id } = request.params as { id: string };
    const existing = await prisma.portfolioProject.findUnique({
      where: { id },
      include: { items: { select: { id: true, fileKey: true } } },
    });
    if (!existing) {
      return reply.status(404).send({ error: 'Portfolio project not found.' });
    }

    for (const item of existing.items) {
      await storageService.deleteFile(item.fileKey).catch(() => {});
    }

    await prisma.portfolioProject.delete({ where: { id } });
    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'PORTFOLIO_PROJECT_DELETED',
      entityType: 'PortfolioProject',
      entityId: id,
      oldData: { name: existing.name, deletedItems: existing.items.length },
    });

    return { message: 'Portfolio project deleted.' };
  });

  // Prepare upload (validates extension & 50 MB limit, returns unique storage key)
  app.post('/api/portfolio/projects/:id/presigned-upload', async (request, reply) => {
    const user = await requireAdmin(request, reply);
    if (!user) return;

    const { id } = request.params as { id: string };
    const schema = z.object({
      fileName: z.string().trim().min(1, 'File name is required.'),
      fileSizeBytes: z.number().int().positive('File cannot be empty (0 bytes).').max(PORTFOLIO_MAX_BYTES, 'File exceeds 50 MB limit.'),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid upload request.' });
    }

    const project = await prisma.portfolioProject.findUnique({ where: { id } });
    if (!project) {
      return reply.status(404).send({ error: 'Portfolio project not found.' });
    }

    const safeName = sanitizePortfolioFilename(parsed.data.fileName);
    const ext = path.extname(safeName).toLowerCase();
    if (!PORTFOLIO_ALLOWED_EXTS.has(ext)) {
      return reply.status(400).send({
        error: 'Unsupported file type for Portfolio. Allowed: PNG, JPG, JPEG, WEBP, PDF, MP4, MOV, WEBM, MKV.',
      });
    }

    const fileKey = `portfolio/${project.id}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${safeName}`;
    return { uploadUrl: null, fileKey, fileName: safeName };
  });

  // Persist uploaded media bytes and create PortfolioItem (Admin-only, 75 MB body limit for 50 MB base64)
  app.post(
    '/api/portfolio/projects/:id/upload-bytes',
    { bodyLimit: 75 * 1024 * 1024 },
    async (request, reply) => {
    const user = await requireAdmin(request, reply);
    if (!user) return;

    const { id } = request.params as { id: string };
    const schema = z.object({
      fileKey: z.string().trim().min(1).optional(),
      fileName: z.string().trim().min(1, 'File name is required.'),
      contentBase64: z.string().min(1, 'File content is required.'),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid upload payload.' });
    }

    const project = await prisma.portfolioProject.findUnique({ where: { id } });
    if (!project) {
      return reply.status(404).send({ error: 'Portfolio project not found.' });
    }

    const safeName = sanitizePortfolioFilename(parsed.data.fileName);
    const ext = path.extname(safeName).toLowerCase();
    if (!PORTFOLIO_ALLOWED_EXTS.has(ext)) {
      return reply.status(400).send({
        error: 'Unsupported file type for Portfolio. Allowed: PNG, JPG, JPEG, WEBP, PDF, MP4, MOV, WEBM, MKV.',
      });
    }

    const buffer = Buffer.from(parsed.data.contentBase64, 'base64');
    if (buffer.length === 0) {
      return reply.status(400).send({ error: 'Uploaded file is empty (0 bytes).' });
    }
    if (buffer.length > PORTFOLIO_MAX_BYTES) {
      return reply.status(400).send({ error: 'File size exceeds the 50 MB limit.' });
    }

    const expectedPrefix = `portfolio/${project.id}/`;
    const fileKey =
      parsed.data.fileKey && parsed.data.fileKey.startsWith(expectedPrefix) && !parsed.data.fileKey.includes('..')
        ? parsed.data.fileKey
        : `${expectedPrefix}${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${safeName}`;

    await storageService.saveFile(fileKey, buffer);

    const item = await prisma.portfolioItem.create({
      data: {
        portfolioProjectId: project.id,
        fileName: safeName,
        fileKey,
        fileSizeBytes: buffer.length,
        mimeType: getMimeTypeForPortfolioFile(safeName),
        uploadedById: user.id,
      },
      include: {
        uploadedBy: { select: { id: true, fullName: true } },
      },
    });

    return reply.status(201).send({ item });
  });

  // Stream / download Portfolio media content (Admin-only)
  app.get('/api/portfolio/items/:itemId/content', async (request, reply) => {
    const user = await requireAdmin(request, reply);
    if (!user) return;

    const { itemId } = request.params as { itemId: string };
    const { download } = request.query as { download?: string };
    const item = await prisma.portfolioItem.findUnique({ where: { id: itemId } });
    if (!item) {
      return reply.status(404).send({ error: 'Portfolio media item not found.' });
    }

    const fileBuffer = await storageService.readFile(item.fileKey);
    if (!fileBuffer) {
      return reply.status(404).send({ error: 'Media file not found in storage.' });
    }

    const disposition = download === '1' ? 'attachment' : 'inline';
    const encodedName = encodeURIComponent(item.fileName);
    return reply
      .header('Content-Type', item.mimeType || getMimeTypeForPortfolioFile(item.fileName))
      .header('Content-Disposition', `${disposition}; filename*=UTF-8''${encodedName}`)
      .send(fileBuffer);
  });

  // Quick Rename Portfolio media item (no reason required, Admin-only)
  app.patch('/api/portfolio/items/:itemId/rename', async (request, reply) => {
    const user = await requireAdmin(request, reply);
    if (!user) return;

    const { itemId } = request.params as { itemId: string };
    const schema = z.object({
      fileName: z.string().trim().min(1, 'File name is required.').max(180, 'File name is too long.'),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid file name.' });
    }

    if (parsed.data.fileName.includes('..') || parsed.data.fileName.includes('/') || parsed.data.fileName.includes('\\')) {
      return reply.status(400).send({ error: 'Invalid characters in file name.' });
    }

    const existing = await prisma.portfolioItem.findUnique({ where: { id: itemId } });
    if (!existing) {
      return reply.status(404).send({ error: 'Portfolio media item not found.' });
    }

    const origExt = path.extname(existing.fileName).toLowerCase();
    let nextName = sanitizePortfolioFilename(parsed.data.fileName);
    if (!nextName) {
      return reply.status(400).send({ error: 'File name cannot be empty.' });
    }
    if (!path.extname(nextName) && origExt) {
      nextName = `${nextName}${origExt}`;
    }
    const nextExt = path.extname(nextName).toLowerCase();
    if (!PORTFOLIO_ALLOWED_EXTS.has(nextExt)) {
      return reply.status(400).send({ error: 'File extension not allowed in Portfolio.' });
    }

    const updated = await prisma.portfolioItem.update({
      where: { id: itemId },
      data: {
        fileName: nextName,
        mimeType: getMimeTypeForPortfolioFile(nextName),
      },
      include: {
        uploadedBy: { select: { id: true, fullName: true } },
      },
    });

    return { item: updated };
  });

  // Quick Delete Portfolio media item (no reason required, Admin-only)
  app.delete('/api/portfolio/items/:itemId', async (request, reply) => {
    const user = await requireAdmin(request, reply);
    if (!user) return;

    const { itemId } = request.params as { itemId: string };
    const existing = await prisma.portfolioItem.findUnique({ where: { id: itemId } });
    if (!existing) {
      return reply.status(404).send({ error: 'Portfolio media item not found.' });
    }

    await storageService.deleteFile(existing.fileKey).catch(() => {});
    await prisma.portfolioItem.delete({ where: { id: itemId } });

    return { message: 'Portfolio media item deleted.' };
  });
}
