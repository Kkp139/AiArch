import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import path from 'path';
import { z } from 'zod';
import { UserRole } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { vaultService } from './vault.service';
import { isAllowedFileType, parseFileName } from './naming.service';
import { resolveUserFromRequest, userHasProjectAccess } from '../../lib/auth-guard';
import { recordAuditLog } from '../../lib/audit.service';
import { setFileStreamingHeaders } from '../../lib/file-headers';
import { storageService } from '../../services/storage.service';
import { isClientViewerLikeRole } from '../../lib/enums';

const SITE_PHOTOS_CATEGORY_CODE = '17_SITE_PHOTOS';
const SITE_PHOTOS_VIDEO_EXTS = new Set(['.mp4', '.mov', '.webm', '.mkv']);
const SITE_PHOTOS_ALLOWED_EXTS = new Set([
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
const SITE_PHOTOS_MAX_BYTES = 50 * 1024 * 1024; // 50 MB

function getMimeTypeForFile(filePathOrName: string): string {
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
    case '.dwg':
      return 'image/vnd.dwg';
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

function getDownloadAccess(
  role: string,
  projectAccess: 'VIEW_ONLY' | 'VIEW_AND_DOWNLOAD',
  permissions: Array<{ role: string; accessLevel: 'VIEW_ONLY' | 'VIEW_AND_DOWNLOAD' }>
) {
  if (role === 'ADMIN') return 'VIEW_AND_DOWNLOAD';
  if (isClientViewerLikeRole(role) || (role === 'CLIENT_LEADER' && projectAccess === 'VIEW_ONLY')) {
    return 'VIEW_ONLY';
  }
  return permissions.find((permission) => permission.role === role)?.accessLevel ?? 'VIEW_AND_DOWNLOAD';
}

export async function vaultRoutes(app: FastifyInstance) {
  // Get all documents for a project grouped by folder
  app.get('/api/vault/projects/:projectCode/documents', async (request: FastifyRequest<{ Params: { projectCode: string } }>, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required. Please sign in to view documents.' });
    }

    const { projectCode } = request.params;

    const project = await prisma.project.findFirst({
      where: {
        OR: [{ id: projectCode }, { projectCode }],
      },
      include: {
        folders: {
          include: {
            documents: {
              include: {
                uploader: {
                  select: { id: true, fullName: true, role: true },
                },
              },
              orderBy: { createdAt: 'desc' },
            },
            permissions: true,
          },
          orderBy: { displayOrder: 'asc' },
        },
      },
    });

    if (!project) {
      return reply.status(404).send({ error: 'Project not found' });
    }

    if (!userHasProjectAccess(user, project.id)) {
      return reply.status(403).send({ error: 'Access denied: You are not assigned to this project.' });
    }

    // Auto-provision Site Photos folder for existing projects when Admin opens them
    if (user.role === 'ADMIN' && !project.folders.some((f) => f.categoryCode === SITE_PHOTOS_CATEGORY_CODE)) {
      try {
        const createdSitePhotos = await prisma.projectFolder.create({
          data: {
            projectId: project.id,
            categoryCode: SITE_PHOTOS_CATEGORY_CODE,
            folderName: 'Site Photos',
            phaseGroup: 'SITE_PHOTOS',
            displayOrder: 17,
            isCounted: false,
            isCustom: false,
            isPhaseRoot: false,
          } as any,
        });
        project.folders.push({ ...createdSitePhotos, documents: [], permissions: [] } as any);
      } catch {
        // Ignore race condition
      }
    }

    const visibleFolders =
      user.role === 'ADMIN'
        ? project.folders
        : project.folders.filter((f) => f.categoryCode !== SITE_PHOTOS_CATEGORY_CODE);

    return {
      projectCode: project.projectCode,
      projectStatus: project.status,
      allowClientDownloads: project.allowClientDownloads,
      folders: visibleFolders.map((f) => {
        const effectiveAccess = getDownloadAccess(user.role, project.allowClientDownloads, f.permissions);

        return {
          id: f.id,
          categoryCode: f.categoryCode,
          folderName: f.folderName,
          phaseGroup: f.phaseGroup,
          displayOrder: f.displayOrder,
          isCounted: f.isCounted,
          isCustom: Boolean((f as any).isCustom),
          isPhaseRoot: Boolean((f as any).isPhaseRoot),
          accessLevel: effectiveAccess,
          fileCount: f.documents.length,
          documents: f.documents.map((d) => ({
            id: d.id,
            fileName: d.fileName,
            fileSizeBytes: Number(d.fileSizeBytes),
            mimeType: d.mimeType,
            isDwg: d.isDwg,
            isApprovedDrawing: d.isApprovedDrawing,
            previewKey: d.previewKey,
            createdAt: d.createdAt,
            uploader: d.uploader,
          })),
        };
      }),
    };
  });

  // Request Presigned Upload & Evaluate Naming Convention
  app.post('/api/vault/presigned-upload', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }

    if (isClientViewerLikeRole(user.role)) {
      return reply.status(403).send({ error: 'Forbidden: Client Viewers and Agencies cannot upload documents.' });
    }

    const schema = z.object({
      projectCode: z.string().min(1),
      filename: z.string().min(1),
      folderId: z.string().optional(),
      categoryCode: z.string().optional(),
      fileSizeBytes: z.number().optional().default(1024),
      createDocument: z.boolean().optional().default(true),
    });

    const body = schema.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'Valid projectCode and filename required' });
    }

    const { projectCode, filename, fileSizeBytes, folderId, categoryCode, createDocument } = body.data;
    const requestedFolderKey = (folderId || categoryCode || '').trim();
    const isSitePhotosTarget = requestedFolderKey === SITE_PHOTOS_CATEGORY_CODE;

    if (createDocument && user.role !== 'ADMIN') {
      return reply.status(403).send({
        error: 'Staff must submit drawings through Design Verification for Admin approval.',
      });
    }
    if (isSitePhotosTarget && user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Site Photos is restricted to Studio Admins.' });
    }

    if (fileSizeBytes <= 0) {
      return reply.status(400).send({ error: 'Empty (0 KB) files cannot be uploaded.' });
    }
    const studioSettings = await prisma.studioSetting.findUnique({
      where: { id: 'singleton' },
      select: { maxFileSizeMb: true, allowedExtensions: true },
    });
    const maxFileSizeMb = isSitePhotosTarget ? 50 : (studioSettings?.maxFileSizeMb ?? 50);
    if (fileSizeBytes > maxFileSizeMb * 1024 * 1024) {
      return reply.status(400).send({ error: `File size exceeds the maximum ${maxFileSizeMb} MB limit.` });
    }

    const extension = path.extname(filename).toLowerCase();
    if (isSitePhotosTarget) {
      if (!SITE_PHOTOS_ALLOWED_EXTS.has(extension)) {
        return reply.status(400).send({
          error: 'Unsupported file type for Site Photos. Allowed: PNG, JPG, JPEG, WEBP, PDF, MP4, MOV, WEBM, MKV.',
        });
      }
    } else {
      if (!isAllowedFileType(filename)) {
        return reply.status(400).send({
          error: `File type not allowed. Allowed types: .pdf, .dwg, .dxf, .dgn, .jpg, .jpeg, .png, .webp`,
        });
      }
      const configuredExtensions = studioSettings?.allowedExtensions.toLowerCase()
        .split(',')
        .map((value) => value.trim().replace(/^\.?/, '.'));
      if (configuredExtensions && !configuredExtensions.includes(extension)) {
        return reply.status(400).send({ error: `The studio has disabled uploads for ${extension} files.` });
      }
    }

    const project = await prisma.project.findFirst({
      where: {
        OR: [{ id: projectCode }, { projectCode }],
      },
      include: {
        folders: true,
      },
    });

    if (!project) {
      return reply.status(404).send({ error: `Project '${projectCode}' not found.` });
    }

    if (!userHasProjectAccess(user, project.id)) {
      return reply.status(403).send({ error: 'Access denied: You are not assigned to this project.' });
    }

    if (project.status !== 'ACTIVE' && user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Uploads are disabled on inactive projects.' });
    }

    let targetFolder = requestedFolderKey
      ? project.folders.find(
          (f) => f.id === requestedFolderKey || f.categoryCode === requestedFolderKey,
        )
      : undefined;

    if (targetFolder?.categoryCode === SITE_PHOTOS_CATEGORY_CODE && user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Site Photos is restricted to Studio Admins.' });
    }

    if (!targetFolder) {
      const parseResult = parseFileName(filename, project.projectCode);
      if (parseResult.matched) {
        targetFolder = project.folders.find((f) => f.categoryCode === parseResult.categoryCode);
      }
    }

    if (!targetFolder) {
      targetFolder = project.folders.find((f) => f.categoryCode === '16_OTHER') || project.folders[0];
    }

    if (!targetFolder) {
      return reply.status(400).send({
        error: `No target folder found in project ${project.projectCode}.`,
      });
    }

    const uploadResult = SITE_PHOTOS_VIDEO_EXTS.has(extension)
      ? await storageService.generatePresignedUploadUrl(project.projectCode, filename)
      : await vaultService.prepareUpload(project.projectCode, filename);
    const isDwg = filename.toLowerCase().endsWith('.dwg');
    const resolvedMimeType = getMimeTypeForFile(filename);

    if (!createDocument) {
      return {
        success: true,
        documentId: null,
        uploadUrl: uploadResult.uploadUrl,
        fileKey: uploadResult.fileKey,
        targetFolder: {
          id: targetFolder.id,
          categoryCode: targetFolder.categoryCode,
          folderName: targetFolder.folderName,
        },
      };
    }

    const document = await prisma.projectDocument.create({
      data: {
        projectId: project.id,
        folderId: targetFolder.id,
        fileName: filename,
        originalKey: uploadResult.fileKey,
        previewKey: isDwg ? `previews/${uploadResult.fileKey}.pdf` : null,
        fileSizeBytes: BigInt(fileSizeBytes),
        mimeType: resolvedMimeType,
        isDwg,
        uploadedBy: user.id,
      },
      include: {
        uploader: true,
      },
    });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'UPLOAD_DOCUMENT',
      entityType: 'PROJECT_DOCUMENT',
      entityId: document.id,
      newData: {
        projectCode: project.projectCode,
        folderCode: targetFolder.categoryCode,
        fileName: document.fileName,
      },
    });

    if (targetFolder.categoryCode !== SITE_PHOTOS_CATEGORY_CODE) {
      try {
        const recipients = await prisma.user.findMany({
          where: {
            status: 'ACTIVE',
            id: { not: user.id },
            OR: [
              { role: UserRole.ADMIN },
              {
                role: UserRole.STAFF,
                OR: [
                  { assignedProjects: { none: {} } },
                  { assignedProjects: { some: { projectId: project.id } } },
                ],
              },
              ...(project.status === 'ACTIVE'
                ? [
                    {
                      role: { in: [UserRole.CLIENT_LEADER, UserRole.CLIENT_VIEWER, UserRole.AGENCY] },
                      assignedProjects: { some: { projectId: project.id } },
                    },
                  ]
                : []),
            ],
          },
          select: { id: true },
        });
        if (recipients.length > 0) {
          await prisma.notification.createMany({
            data: recipients.map((r) => ({
              recipientId: r.id,
              projectId: project.id,
              category: 'PROJECT_UPDATE',
              title: `New Drawing Uploaded: ${document.fileName}`,
              message: `${user.fullName} uploaded ${document.fileName} to ${targetFolder.folderName} in ${project.name}.`,
              deepLink: `/projects/${project.projectCode}`,
            })),
          });
        }
      } catch (notifErr) {
        console.error('[Vault] Failed to notify on drawing upload:', notifErr);
      }
    }

    return {
      success: true,
      documentId: document.id,
      uploadUrl: uploadResult.uploadUrl,
      fileKey: uploadResult.fileKey,
      targetFolder: {
        id: targetFolder.id,
        categoryCode: targetFolder.categoryCode,
        folderName: targetFolder.folderName,
      },
    };
  });

  // Get File Download URL (Protected by project & per-folder download permissions)
  app.get('/api/vault/document/:id/download', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const document = await prisma.projectDocument.findUnique({
      where: { id: request.params.id },
      include: {
        project: true,
        folder: {
          include: { permissions: true },
        },
      },
    });

    if (!document) {
      return reply.status(404).send({ error: 'Document not found' });
    }

    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required to download documents.' });
    }

    if (!userHasProjectAccess(user, document.projectId)) {
      return reply.status(403).send({ error: 'Access denied: You are not assigned to this project.' });
    }
    if (document.folder.categoryCode === SITE_PHOTOS_CATEGORY_CODE && user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Site Photos is restricted to Studio Admins.' });
    }

    if (getDownloadAccess(user.role, document.project.allowClientDownloads, document.folder.permissions) === 'VIEW_ONLY') {
      return reply.status(403).send({
        error: 'Download permission denied: this folder is view-only for your account.',
      });
    }

    const downloadUrl = `/api/vault/document/${document.id}/content?download=1`;
    const previewUrl = `/api/vault/document/${document.id}/content`;

    return {
      documentId: document.id,
      fileName: document.fileName,
      downloadUrl,
      previewUrl,
    };
  });

  // Upload actual file bytes to local/staging storage
  app.post('/api/vault/upload-bytes', { bodyLimit: 75 * 1024 * 1024 }, async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (isClientViewerLikeRole(user.role)) {
      return reply.status(403).send({ error: 'Forbidden: Client Viewers and Agencies cannot upload documents.' });
    }

    const schema = z.object({
      fileKey: z.string().min(1),
      contentBase64: z.string().min(1),
      projectCode: z.string().min(1),
      documentId: z.string().optional().nullable(),
    });

    const body = schema.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'fileKey, projectCode, and contentBase64 are required.' });
    }

    const { fileKey, contentBase64, projectCode, documentId } = body.data;
    if (fileKey.includes('..') || fileKey.includes('\\')) {
      return reply.status(400).send({ error: 'Invalid fileKey: path traversal characters are not permitted.' });
    }
    const rawBase64 = contentBase64.includes(',') ? contentBase64.split(',').pop() || '' : contentBase64;
    const buffer = Buffer.from(rawBase64, 'base64');
    if (buffer.length <= 0) {
      return reply.status(400).send({ error: 'Empty (0 KB) files cannot be uploaded.' });
    }

    const studioSettings = await prisma.studioSetting.findUnique({
      where: { id: 'singleton' },
      select: { maxFileSizeMb: true, allowedExtensions: true },
    });
    const extension = path.extname(fileKey).toLowerCase();
    const isAdminVideo = user.role === 'ADMIN' && SITE_PHOTOS_VIDEO_EXTS.has(extension);
    const fileKeyParts = fileKey.replace(/^\/+/, '').split('/');
    const isSitePhotosTarget =
      fileKeyParts.includes(SITE_PHOTOS_CATEGORY_CODE) || fileKey.includes(`/${SITE_PHOTOS_CATEGORY_CODE}/`);
    const maxFileSizeMb = (isSitePhotosTarget || isAdminVideo) ? 50 : (studioSettings?.maxFileSizeMb ?? 50);
    if (buffer.length > maxFileSizeMb * 1024 * 1024) {
      return reply.status(400).send({ error: `File size exceeds the maximum ${maxFileSizeMb} MB limit.` });
    }

    const configuredExtensions = studioSettings?.allowedExtensions
      .toLowerCase()
      .split(',')
      .map((value) => value.trim().replace(/^\.?/, '.'));
    if (!extension || (!isAdminVideo && configuredExtensions && !configuredExtensions.includes(extension))) {
      return reply.status(400).send({ error: `The studio has disabled uploads for ${extension || 'unknown'} files.` });
    }

    const project = await prisma.project.findFirst({
      where: { OR: [{ id: projectCode }, { projectCode }] },
    });
    if (!project) {
      return reply.status(404).send({ error: `Project '${projectCode}' not found.` });
    }
    if (!userHasProjectAccess(user, project.id)) {
      return reply.status(403).send({ error: 'Access denied: You are not assigned to this project.' });
    }
    if (project.status !== 'ACTIVE' && user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Uploads are disabled on inactive projects.' });
    }
    if (!fileKey.startsWith(`projects/${project.projectCode}/`)) {
      return reply.status(400).send({ error: 'Invalid fileKey: must be scoped to the target project.' });
    }

    const saved = await storageService.saveFile(fileKey, buffer);

    if (documentId) {
      await prisma.projectDocument.updateMany({
        where: { id: documentId, projectId: project.id },
        data: { fileSizeBytes: BigInt(saved.sizeBytes) },
      });
    }

    return {
      success: true,
      fileKey,
      sizeBytes: saved.sizeBytes,
    };
  });

  // Stream actual document content for preview or permitted download
  app.get('/api/vault/document/:id/content', async (
    request: FastifyRequest<{ Params: { id: string }; Querystring: { download?: string; token?: string } }>,
    reply: FastifyReply
  ) => {
    if (!request.headers.authorization && request.query.token) {
      request.headers.authorization = `Bearer ${request.query.token}`;
    }
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }

    const document = await prisma.projectDocument.findUnique({
      where: { id: request.params.id },
      include: {
        project: true,
        folder: { include: { permissions: true } },
      },
    });
    if (!document) {
      return reply.status(404).send({ error: 'Document not found' });
    }
    if (!userHasProjectAccess(user, document.projectId)) {
      return reply.status(403).send({ error: 'Access denied: You are not assigned to this project.' });
    }
    if (document.folder.categoryCode === SITE_PHOTOS_CATEGORY_CODE && user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Site Photos is restricted to Studio Admins.' });
    }

    const isDownload = request.query.download === '1';
    if (isDownload && getDownloadAccess(user.role, document.project.allowClientDownloads, document.folder.permissions) === 'VIEW_ONLY') {
      return reply.status(403).send({ error: 'Download permission denied: this folder is view-only for your account.' });
    }

    const fileBuffer = await storageService.readFile(document.originalKey);
    if (!fileBuffer) {
      return reply.status(404).send({ error: 'Document file bytes not found in storage.' });
    }

    const mimeType = getMimeTypeForFile(document.fileName || document.originalKey);
    const disposition = isDownload ? 'attachment' : 'inline';
    setFileStreamingHeaders(reply, {
      mimeType,
      disposition,
      fileName: document.fileName,
    });
    return reply.send(fileBuffer);
  });

  // Stream stored file by key (used by Verification & Vault previews)
  app.get('/api/vault/file', async (
    request: FastifyRequest<{ Querystring: { key?: string; download?: string; token?: string } }>,
    reply: FastifyReply
  ) => {
    if (!request.headers.authorization && request.query.token) {
      request.headers.authorization = `Bearer ${request.query.token}`;
    }
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }

    const key = request.query.key?.trim();
    const isAllowedKeyPrefix = Boolean(key && (key.startsWith('projects/') || key.startsWith('previews/projects/')));
    if (!key || key.includes('..') || key.includes('\\') || !isAllowedKeyPrefix) {
      return reply.status(400).send({ error: 'Invalid or missing file key.' });
    }
    if (request.query.download === '1' && isClientViewerLikeRole(user.role)) {
      return reply.status(403).send({ error: 'Download permission denied for Client Viewer / Agency.' });
    }

    const keyParts = key.replace(/^\/+/, '').split('/');
    const keyProjectCode = key.startsWith('previews/projects/')
      ? (keyParts.length >= 3 ? keyParts[2] : '')
      : (keyParts.length >= 2 ? keyParts[1] : '');
    if (!keyProjectCode) {
      return reply.status(400).send({ error: 'Invalid project file key.' });
    }

    const proj = await prisma.project.findFirst({ where: { projectCode: keyProjectCode } });
    if (!proj || proj.projectCode !== keyProjectCode) {
      return reply.status(404).send({ error: 'Project not found for file key.' });
    }
    if (!userHasProjectAccess(user, proj.id)) {
      return reply.status(403).send({ error: 'Access denied to this project file.' });
    }
    if (
      user.role !== 'ADMIN' &&
      (keyParts.includes(SITE_PHOTOS_CATEGORY_CODE) || key.includes(`/${SITE_PHOTOS_CATEGORY_CODE}/`))
    ) {
      return reply.status(403).send({ error: 'Access denied: Site photos are restricted to Studio Admins.' });
    }

    const fileBuffer = await storageService.readFile(key);
    if (!fileBuffer) {
      return reply.status(404).send({ error: 'File not found in storage.' });
    }

    const fileName = path.basename(key);
    const mimeType = getMimeTypeForFile(fileName);
    const disposition = request.query.download === '1' ? 'attachment' : 'inline';
    setFileStreamingHeaders(reply, {
      mimeType,
      disposition,
      fileName,
    });
    return reply.send(fileBuffer);
  });

  // Rename Document (Admin & Staff on Active Projects only)
  app.patch('/api/vault/document/:id/rename', async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }

    if (user.role !== 'ADMIN' && user.role !== 'STAFF') {
      return reply.status(403).send({ error: 'Access denied: Only Admins and Staff can rename vault documents.' });
    }

    const schema = z.object({
      fileName: z.string().min(1, 'New file name is required').max(255),
      reason: z.string().trim().max(500).optional(),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid filename' });
    }

    const nextName = parsed.data.fileName.trim();
    const document = await prisma.projectDocument.findUnique({
      where: { id: request.params.id },
      include: { project: true, folder: true },
    });

    if (!document) {
      return reply.status(404).send({ error: 'Document not found.' });
    }

    if (!userHasProjectAccess(user, document.projectId)) {
      return reply.status(403).send({ error: 'Access denied: You are not assigned to this project.' });
    }
    const isSitePhotos = document.folder.categoryCode === SITE_PHOTOS_CATEGORY_CODE;
    if (isSitePhotos && user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Site Photos is restricted to Studio Admins.' });
    }
    if (!isSitePhotos && (!parsed.data.reason || parsed.data.reason.trim().length < 2)) {
      return reply.status(400).send({ error: 'Please provide a reason (at least 2 characters).' });
    }
    const nextExt = path.extname(nextName).toLowerCase();
    if (isSitePhotos ? !SITE_PHOTOS_ALLOWED_EXTS.has(nextExt) : !isAllowedFileType(nextName)) {
      return reply.status(400).send({
        error: isSitePhotos
          ? 'File type not allowed in Site Photos.'
          : 'File type not allowed. Allowed types: .pdf, .dwg, .dxf, .dgn, .jpg, .jpeg, .png, .webp',
      });
    }

    if (document.project.status !== 'ACTIVE') {
      return reply.status(403).send({ error: 'Document mutations are only allowed on active projects.' });
    }

    const updated = await prisma.projectDocument.update({
      where: { id: document.id },
      data: {
        fileName: nextName,
        isDwg: nextName.toLowerCase().endsWith('.dwg'),
      },
    });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'RENAME_DOCUMENT',
      entityType: 'PROJECT_DOCUMENT',
      entityId: updated.id,
      oldData: { fileName: document.fileName },
      newData: { fileName: updated.fileName, reason: parsed.data.reason },
    });

    return {
      success: true,
      document: {
        id: updated.id,
        fileName: updated.fileName,
        folderId: updated.folderId,
        isDwg: updated.isDwg,
      },
    };
  });

  // Delete Document (Admin & Staff on Active Projects only; Reason required)
  app.delete('/api/vault/document/:id', async (
    request: FastifyRequest<{ Params: { id: string }; Querystring: { reason?: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }

    if (user.role !== 'ADMIN' && user.role !== 'STAFF') {
      return reply.status(403).send({ error: 'Access denied: Only Admins and Staff can delete vault documents.' });
    }

    const rawReason =
      (request.body && typeof (request.body as any).reason === 'string'
        ? (request.body as any).reason
        : request.query?.reason) || '';
    const reason = String(rawReason).trim();

    const document = await prisma.projectDocument.findUnique({
      where: { id: request.params.id },
      include: { project: true, folder: true },
    });

    if (!document) {
      return reply.status(404).send({ error: 'Document not found.' });
    }

    if (!userHasProjectAccess(user, document.projectId)) {
      return reply.status(403).send({ error: 'Access denied: You are not assigned to this project.' });
    }
    const isSitePhotos = document.folder.categoryCode === SITE_PHOTOS_CATEGORY_CODE;
    if (isSitePhotos && user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Site Photos is restricted to Studio Admins.' });
    }
    if (!isSitePhotos && reason.length < 2) {
      return reply.status(400).send({ error: 'Please provide a reason (at least 2 characters) for deleting this file.' });
    }

    if (document.project.status !== 'ACTIVE') {
      return reply.status(403).send({ error: 'Document mutations are only allowed on active projects.' });
    }

    await prisma.projectDocument.delete({ where: { id: document.id } });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'DELETE_DOCUMENT',
      entityType: 'PROJECT_DOCUMENT',
      entityId: document.id,
      oldData: {
        projectId: document.projectId,
        folderId: document.folderId,
        fileName: document.fileName,
      },
      newData: { reason },
    });

    return {
      success: true,
      message: 'Document deleted successfully.',
    };
  });

  // Cut / Move Document to another folder within the same project (Reason required)
  app.post('/api/vault/document/:id/move', async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN' && user.role !== 'STAFF') {
      return reply.status(403).send({ error: 'Access denied: Only Admins and Staff can move vault documents.' });
    }

    const schema = z.object({
      targetFolderId: z.string().min(1, 'Target folder is required'),
      reason: z.string().trim().min(2, 'Please provide a reason (at least 2 characters).').max(500),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid move payload' });
    }

    const document = await prisma.projectDocument.findUnique({
      where: { id: request.params.id },
      include: { project: true, folder: true },
    });
    if (!document) {
      return reply.status(404).send({ error: 'Document not found.' });
    }
    if (!userHasProjectAccess(user, document.projectId)) {
      return reply.status(403).send({ error: 'Access denied: You are not assigned to this project.' });
    }
    if (document.folder.categoryCode === SITE_PHOTOS_CATEGORY_CODE && user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Site Photos is restricted to Studio Admins.' });
    }
    if (document.project.status !== 'ACTIVE' && user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Document mutations are only allowed on active projects.' });
    }

    const targetFolder = await prisma.projectFolder.findFirst({
      where: {
        projectId: document.projectId,
        OR: [{ id: parsed.data.targetFolderId }, { categoryCode: parsed.data.targetFolderId }],
      },
    });
    if (!targetFolder || (targetFolder as any).isPhaseRoot) {
      return reply.status(400).send({ error: 'Valid target sub-folder in the same project is required.' });
    }
    if (targetFolder.id === document.folderId) {
      return reply.status(400).send({ error: 'Document is already in the selected destination folder.' });
    }

    const updated = await prisma.projectDocument.update({
      where: { id: document.id },
      data: { folderId: targetFolder.id },
    });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'MOVE_DOCUMENT',
      entityType: 'PROJECT_DOCUMENT',
      entityId: updated.id,
      oldData: { folderId: document.folderId, folderName: document.folder.folderName },
      newData: { folderId: targetFolder.id, folderName: targetFolder.folderName, reason: parsed.data.reason },
    });

    return {
      success: true,
      document: {
        id: updated.id,
        fileName: updated.fileName,
        folderId: updated.folderId,
      },
    };
  });

  // Copy Document to another folder within the same project (Reason required)
  app.post('/api/vault/document/:id/copy', async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN' && user.role !== 'STAFF') {
      return reply.status(403).send({ error: 'Access denied: Only Admins and Staff can copy vault documents.' });
    }

    const schema = z.object({
      targetFolderId: z.string().min(1, 'Target folder is required'),
      reason: z.string().trim().min(2, 'Please provide a reason (at least 2 characters).').max(500),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid copy payload' });
    }

    const document = await prisma.projectDocument.findUnique({
      where: { id: request.params.id },
      include: { project: true, folder: true },
    });
    if (!document) {
      return reply.status(404).send({ error: 'Document not found.' });
    }
    if (!userHasProjectAccess(user, document.projectId)) {
      return reply.status(403).send({ error: 'Access denied: You are not assigned to this project.' });
    }
    if (document.folder.categoryCode === SITE_PHOTOS_CATEGORY_CODE && user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Site Photos is restricted to Studio Admins.' });
    }
    if (document.project.status !== 'ACTIVE' && user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Document mutations are only allowed on active projects.' });
    }

    const targetFolder = await prisma.projectFolder.findFirst({
      where: {
        projectId: document.projectId,
        OR: [{ id: parsed.data.targetFolderId }, { categoryCode: parsed.data.targetFolderId }],
      },
    });
    if (!targetFolder || (targetFolder as any).isPhaseRoot) {
      return reply.status(400).send({ error: 'Valid target sub-folder in the same project is required.' });
    }

    const copied = await prisma.projectDocument.create({
      data: {
        projectId: document.projectId,
        folderId: targetFolder.id,
        fileName: document.fileName,
        originalKey: document.originalKey,
        previewKey: document.previewKey,
        fileSizeBytes: document.fileSizeBytes,
        mimeType: document.mimeType,
        isDwg: document.isDwg,
        isApprovedDrawing: document.isApprovedDrawing,
        uploadedBy: user.id,
      },
    });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'COPY_DOCUMENT',
      entityType: 'PROJECT_DOCUMENT',
      entityId: copied.id,
      oldData: { sourceDocumentId: document.id, folderName: document.folder.folderName },
      newData: { folderId: targetFolder.id, folderName: targetFolder.folderName, reason: parsed.data.reason },
    });

    return {
      success: true,
      document: {
        id: copied.id,
        fileName: copied.fileName,
        folderId: copied.folderId,
      },
    };
  });

  // Create Custom Top-Level Phase or Sub-Folder (Admin Only, Per-Project)
  app.post('/api/vault/projects/:projectCode/folders', async (
    request: FastifyRequest<{ Params: { projectCode: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only Admins can create custom folders.' });
    }

    const schema = z.object({
      folderName: z.string().trim().min(2, 'Folder name must be at least 2 characters').max(80),
      phaseGroup: z.string().trim().min(2, 'Phase name is required').max(60),
      isPhaseRoot: z.boolean().optional().default(false),
      isCounted: z.boolean().optional().default(true),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid folder data' });
    }

    const project = await prisma.project.findFirst({
      where: { OR: [{ id: request.params.projectCode }, { projectCode: request.params.projectCode }] },
      include: { folders: true },
    });
    if (!project) {
      return reply.status(404).send({ error: 'Project not found.' });
    }

    const phaseKey = parsed.data.isPhaseRoot
      ? parsed.data.folderName.trim()
      : parsed.data.phaseGroup.trim();

    if (parsed.data.isPhaseRoot) {
      const duplicatePhase = project.folders.some(
        (f) => f.phaseGroup.trim().toLowerCase() === phaseKey.toLowerCase()
      );
      if (duplicatePhase) {
        return reply.status(409).send({ error: `A phase named "${phaseKey}" already exists in this project.` });
      }
    } else {
      const duplicateSub = project.folders.some(
        (f) =>
          !(f as any).isPhaseRoot &&
          f.phaseGroup.trim().toLowerCase() === phaseKey.toLowerCase() &&
          f.folderName.trim().toLowerCase() === parsed.data.folderName.trim().toLowerCase()
      );
      if (duplicateSub) {
        return reply.status(409).send({
          error: `Folder "${parsed.data.folderName}" already exists under ${phaseKey}.`,
        });
      }
    }

    const maxOrder = project.folders.reduce((max, f) => Math.max(max, f.displayOrder), 0);
    const slug = parsed.data.folderName.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24) || 'FOLDER';
    const categoryCode = `${parsed.data.isPhaseRoot ? 'PHASE' : 'CUSTOM'}_${slug}_${Date.now()}`;

    const created = await prisma.projectFolder.create({
      data: {
        projectId: project.id,
        categoryCode,
        folderName: parsed.data.folderName.trim(),
        phaseGroup: phaseKey,
        displayOrder: maxOrder + 1,
        isCounted: parsed.data.isPhaseRoot ? false : parsed.data.isCounted,
        isCustom: true,
        isPhaseRoot: parsed.data.isPhaseRoot,
      } as any,
    });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'CREATE_CUSTOM_FOLDER',
      entityType: 'PROJECT_FOLDER',
      entityId: created.id,
      newData: {
        projectCode: project.projectCode,
        folderName: created.folderName,
        phaseGroup: created.phaseGroup,
        isPhaseRoot: parsed.data.isPhaseRoot,
        isCounted: created.isCounted,
      },
    });

    return { success: true, folder: created };
  });

  // Rename / Update Custom Folder (Admin Only; Default studio folders are protected)
  app.patch('/api/vault/folders/:folderId', async (
    request: FastifyRequest<{ Params: { folderId: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only Admins can edit folders.' });
    }

    const existing = await prisma.projectFolder.findUnique({ where: { id: request.params.folderId } });
    if (!existing) {
      return reply.status(404).send({ error: 'Folder not found.' });
    }
    if (!(existing as any).isCustom) {
      return reply.status(403).send({ error: 'Default studio folders cannot be modified.' });
    }

    const schema = z.object({
      folderName: z.string().trim().min(2, 'Folder name must be at least 2 characters').max(80).optional(),
      isCounted: z.boolean().optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid folder payload' });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const nextName = parsed.data.folderName ?? existing.folderName;
      if ((existing as any).isPhaseRoot && parsed.data.folderName && parsed.data.folderName !== existing.phaseGroup) {
        await tx.projectFolder.updateMany({
          where: { projectId: existing.projectId, phaseGroup: existing.phaseGroup },
          data: { phaseGroup: nextName },
        });
      }
      return tx.projectFolder.update({
        where: { id: existing.id },
        data: {
          folderName: nextName,
          ...(parsed.data.isCounted !== undefined && !(existing as any).isPhaseRoot
            ? { isCounted: parsed.data.isCounted }
            : {}),
        },
      });
    });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'UPDATE_CUSTOM_FOLDER',
      entityType: 'PROJECT_FOLDER',
      entityId: updated.id,
      oldData: { folderName: existing.folderName, isCounted: existing.isCounted },
      newData: { folderName: updated.folderName, isCounted: updated.isCounted },
    });

    return { success: true, folder: updated };
  });

  // Delete Custom Folder or Custom Phase (Admin Only; Blocks Default Folders & Non-Empty Folders)
  app.delete('/api/vault/folders/:folderId', async (
    request: FastifyRequest<{ Params: { folderId: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only Admins can delete folders.' });
    }

    const existing = await prisma.projectFolder.findUnique({
      where: { id: request.params.folderId },
      include: { _count: { select: { documents: true } } },
    });
    if (!existing) {
      return reply.status(404).send({ error: 'Folder not found.' });
    }
    if (!(existing as any).isCustom) {
      return reply.status(403).send({ error: 'Default studio folders cannot be deleted.' });
    }

    if ((existing as any).isPhaseRoot) {
      const phaseFolders = await prisma.projectFolder.findMany({
        where: { projectId: existing.projectId, phaseGroup: existing.phaseGroup },
        include: { _count: { select: { documents: true } } },
      });
      const hasAnyFiles = phaseFolders.some((f) => f._count.documents > 0);
      if (hasAnyFiles) {
        return reply.status(409).send({
          error: 'Cannot delete this folder because files exist inside it or its sub-folders. Please move or remove all files first.',
        });
      }
      await prisma.projectFolder.deleteMany({
        where: { projectId: existing.projectId, phaseGroup: existing.phaseGroup },
      });
    } else {
      if (existing._count.documents > 0) {
        return reply.status(409).send({
          error: 'Cannot delete this folder because it contains files. Please move or remove all files first.',
        });
      }
      await prisma.projectFolder.delete({ where: { id: existing.id } });
    }

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'DELETE_CUSTOM_FOLDER',
      entityType: 'PROJECT_FOLDER',
      entityId: existing.id,
      oldData: { folderName: existing.folderName, phaseGroup: existing.phaseGroup },
    });

    return { success: true, message: 'Custom folder deleted successfully.' };
  });
}
