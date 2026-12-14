import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { DownloadPermission, UserRole } from '@prisma/client';
import { isClientViewerLikeRole } from '../../lib/enums';
import { prisma } from '../../lib/prisma';
import { calculateProgress } from './progress.service';
import { validateProjectStatusTransition } from './projects.service';
import { recordAuditLog } from '../../lib/audit.service';

const STANDARD_FOLDERS = [
  // Phase 1: Concept Design (6)
  { categoryCode: '01_SITE_DRGS', folderName: '01 Site Drawings & Topographic Layout', phaseGroup: 'CONCEPT', displayOrder: 1 },
  { categoryCode: '02_ZONING_PLANNING', folderName: '02 Zoning & Space Planning', phaseGroup: 'CONCEPT', displayOrder: 2 },
  { categoryCode: '03_SPACE_OBJECT_DESIGN', folderName: '03 Space & Object Studies', phaseGroup: 'CONCEPT', displayOrder: 3 },
  { categoryCode: '04_COMPLETE_SET_DRGS', folderName: '04 Complete Architectural Schematic Package', phaseGroup: 'CONCEPT', displayOrder: 4 },
  { categoryCode: '05_MATERIAL_SELECTION', folderName: '05 Material Selection & Moodboards', phaseGroup: 'CONCEPT', displayOrder: 5 },
  { categoryCode: '06_3D_IMAGES', folderName: '06 3D Photorealistic CGI Renders', phaseGroup: 'CONCEPT', displayOrder: 6 },

  // Phase 2: Construction Design (9)
  { categoryCode: '07_CIVIL_DRGS', folderName: '07 Civil Footing & Column Layouts', phaseGroup: 'CONSTRUCTION', displayOrder: 7 },
  { categoryCode: '08_PLUMBING_DRGS', folderName: '08 Plumbing & Drainage Schematics', phaseGroup: 'CONSTRUCTION', displayOrder: 8 },
  { categoryCode: '09_FIRE_DRGS', folderName: '09 Fire Hydrant & Life Safety Plans', phaseGroup: 'CONSTRUCTION', displayOrder: 9 },
  { categoryCode: '10_HVAC_DRGS', folderName: '10 HVAC Chilled Water & Ducting', phaseGroup: 'CONSTRUCTION', displayOrder: 10 },
  { categoryCode: '11_FLOORING_DRGS', folderName: '11 Marble & Tile Flooring Layouts', phaseGroup: 'CONSTRUCTION', displayOrder: 11 },
  { categoryCode: '12_CEILING_DRGS', folderName: '12 Reflected Ceiling & Lighting Drops', phaseGroup: 'CONSTRUCTION', displayOrder: 12 },
  { categoryCode: '13_ELECTRICAL_DRGS', folderName: '13 Electrical SLD & Power Conduit Routes', phaseGroup: 'CONSTRUCTION', displayOrder: 13 },
  { categoryCode: '14_WALL_ELEVATION', folderName: '14 Internal & External Wall Elevations', phaseGroup: 'CONSTRUCTION', displayOrder: 14 },
  { categoryCode: '15_ELEMENT_DRGS', folderName: '15 Architectural Joinery & Element Details', phaseGroup: 'CONSTRUCTION', displayOrder: 15 },

  // Catch-all (1)
  { categoryCode: '16_OTHER', folderName: '03 Other / Miscellaneous Reference', phaseGroup: 'OTHER', displayOrder: 16, isCounted: true },

  // Admin-Only Private Site Photos Folder (not counted in 16-folder progress)
  { categoryCode: '17_SITE_PHOTOS', folderName: 'Site Photos', phaseGroup: 'SITE_PHOTOS', displayOrder: 17, isCounted: false },
];

export const SITE_PHOTOS_CATEGORY_CODE = '17_SITE_PHOTOS';

import { resolveUserFromRequest, userHasProjectAccess } from '../../lib/auth-guard';

export async function projectRoutes(app: FastifyInstance) {
  // Get All Projects (with strict authentication and role-based access filtering)
  app.get('/api/projects', async (
    request: FastifyRequest<{ Querystring: { status?: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required. Please sign in to view projects.' });
    }

    const requestedStatus = request.query?.status?.toUpperCase();

    const where: any = {};
    if (user.role !== 'ADMIN') {
      const isUnassignedStaff = user.role === 'STAFF' && user.assignedProjects.length === 0;
      if (!isUnassignedStaff) {
        const assignedIds = user.assignedProjects.map(ap => ap.projectId);
        where.id = { in: assignedIds };
      }
    }

    if (requestedStatus === 'ACTIVE' || requestedStatus === 'INACTIVE') {
      where.status = requestedStatus;
    }

    const projects = await prisma.project.findMany({
      where,
      include: {
        folders: {
          include: {
            _count: {
              select: { documents: true },
            },
          },
        },
        assignments: {
          select: { userId: true },
        },
        _count: {
          select: { documents: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const enriched = projects.map((p) => {
      // Calculate progress: count of folders that have at least 1 document / 16
      const populatedCount = p.folders.filter((f) => f._count.documents > 0).length;
      const progress = calculateProgress(populatedCount, 16);

      // Financial visibility permission:
      // ADMIN: always visible
      // STAFF: NEVER visible (Strict Staff Isolation)
      // CLIENT_LEADER: only if p.showPricingClientLeader === true
      // CLIENT_VIEWER / AGENCY: only if p.showPricingClientViewer === true
      const canSeePricing = user.role === 'ADMIN'
        ? true
        : user.role === 'STAFF'
        ? false
        : user.role === 'CLIENT_LEADER'
        ? p.showPricingClientLeader
        : p.showPricingClientViewer;

      return {
        id: p.id,
        projectCode: p.projectCode,
        name: p.name,
        category: p.category,
        siteLocation: p.siteLocation,
        status: p.status,
        totalAgreedFee: canSeePricing ? Number(p.totalAgreedFee) : 0,
        advancePaymentReceived: canSeePricing ? Number(p.advancePaymentReceived) : 0,
        allowClientDownloads: p.allowClientDownloads,
        showPricingClientLeader: p.showPricingClientLeader,
        showPricingClientViewer: p.showPricingClientViewer,
        allowClientMeetings: p.allowClientMeetings,
        documentCount: p._count.documents,
        folderCount: p.folders.length,
        completionPercentage: progress.percentage,
        populatedFolders: populatedCount,
        assignedUserIds: user.role === 'ADMIN' ? p.assignments.map((a) => a.userId) : undefined,
      };
    });

    return enriched;
  });

  // Get Single Project by ID or Code (with all 16 folders & documents)
  app.get('/api/projects/:idOrCode', async (request: FastifyRequest<{ Params: { idOrCode: string } }>, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required. Please sign in to view this project.' });
    }

    const { idOrCode } = request.params;
    if (!userHasProjectAccess(user, idOrCode)) {
      return reply.status(403).send({ error: 'Access denied: You are not assigned to this project.' });
    }

    const project = await prisma.project.findFirst({
      where: {
        OR: [{ id: idOrCode }, { projectCode: idOrCode }],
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
        assignments: {
          include: {
            user: {
              select: { id: true, fullName: true, role: true, mobile: true, username: true },
            },
          },
        },
      },
    });

    if (!project) {
      return reply.status(404).send({ error: 'Project not found' });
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
        // Ignore race condition if created concurrently
      }
    }

    const visibleFolders =
      user.role === 'ADMIN'
        ? project.folders
        : project.folders.filter((f) => f.categoryCode !== SITE_PHOTOS_CATEGORY_CODE);

    const countedFolders = project.folders.filter(
      (f) => f.isCounted && !(f as any).isPhaseRoot && f.categoryCode !== SITE_PHOTOS_CATEGORY_CODE,
    );
    const totalCounted = countedFolders.length > 0 ? countedFolders.length : 16;
    const populatedCount = countedFolders.filter((f) => f.documents.length > 0).length;
    const progress = calculateProgress(populatedCount, totalCounted);

    const canSeePricing = user.role === 'ADMIN'
      ? true
      : user.role === 'STAFF'
      ? false
      : user.role === 'CLIENT_LEADER'
      ? project.showPricingClientLeader
      : project.showPricingClientViewer;

    const serializedFolders = visibleFolders.map((folder) => ({
      ...folder,
      documents: folder.documents.map((doc) => ({
        ...doc,
        fileSizeBytes: Number(doc.fileSizeBytes),
      })),
    }));

    return {
      ...project,
      folders: serializedFolders,
      totalAgreedFee: canSeePricing ? Number(project.totalAgreedFee) : 0,
      advancePaymentReceived: canSeePricing ? Number(project.advancePaymentReceived) : 0,
      completionPercentage: progress.percentage,
      populatedFolders: populatedCount,
    };
  });

  // Create Project (Admin only - Automatically generates all 16 standard folders)
  app.post('/api/projects', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only studio Admins can create projects.' });
    }

    const schema = z.object({
      projectCode: z
        .string()
        .trim()
        .regex(/^[A-Za-z0-9_-]{2,32}$/, 'Project code must be 2–32 characters (letters, numbers, - or _ only)'),
      name: z.string().trim().min(1, 'Project name is required').max(120),
      category: z.string().trim().min(1, 'Category is required').max(80),
      siteLocation: z.string().trim().min(1, 'Site location is required').max(200),
      totalAgreedFee: z.number().min(0, 'Total agreed fee cannot be negative').optional().default(0),
      advancePaymentReceived: z.number().min(0, 'Advance payment cannot be negative').optional().default(0),
      allowClientMeetings: z.boolean().optional().default(true),
      showPricingClientLeader: z.boolean().optional().default(true),
      showPricingClientViewer: z.boolean().optional().default(false),
    });

    const body = schema.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({ error: body.error.errors[0]?.message || 'Invalid project data' });
    }

    if (body.data.advancePaymentReceived > body.data.totalAgreedFee) {
      return reply.status(400).send({
        error: 'Advance payment received cannot exceed the total agreed fee.',
      });
    }

    const existing = await prisma.project.findUnique({
      where: { projectCode: body.data.projectCode.toUpperCase() },
    });

    if (existing) {
      return reply.status(409).send({ error: `Project with code '${body.data.projectCode}' already exists.` });
    }

    const project = await prisma.project.create({
      data: {
        projectCode: body.data.projectCode.toUpperCase(),
        name: body.data.name,
        category: body.data.category,
        siteLocation: body.data.siteLocation,
        totalAgreedFee: body.data.totalAgreedFee,
        advancePaymentReceived: body.data.advancePaymentReceived,
        allowClientMeetings: body.data.allowClientMeetings,
        showPricingClientLeader: body.data.showPricingClientLeader,
        showPricingClientViewer: body.data.showPricingClientViewer,
        folders: {
          create: STANDARD_FOLDERS.map((f) => ({
            categoryCode: f.categoryCode,
            folderName: f.folderName,
            phaseGroup: f.phaseGroup,
            displayOrder: f.displayOrder,
            isCounted: f.isCounted ?? true,
          })),
        },
      },
      include: {
        folders: true,
      },
    });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'CREATE_PROJECT',
      entityType: 'PROJECT',
      entityId: project.id,
      newData: { projectCode: project.projectCode, name: project.name },
    });

    try {
      const staffRecipients = await prisma.user.findMany({
        where: {
          role: UserRole.STAFF,
          status: 'ACTIVE',
          id: { not: user.id },
          OR: [
            { assignedProjects: { none: {} } },
            { assignedProjects: { some: { projectId: project.id } } },
          ],
        },
        select: { id: true },
      });
      if (staffRecipients.length > 0) {
        await prisma.notification.createMany({
          data: staffRecipients.map((s) => ({
            recipientId: s.id,
            projectId: project.id,
            category: 'PROJECT_UPDATE',
            title: `New Project Created: ${project.name}`,
            message: `${user.fullName} created ${project.name} (${project.projectCode}).`,
            deepLink: `/projects/${project.projectCode}`,
          })),
        });
      }
    } catch (notifErr) {
      console.error('[Projects] Failed to notify staff on project creation:', notifErr);
    }

    return {
      success: true,
      project: {
        ...project,
        totalAgreedFee: Number(project.totalAgreedFee),
        advancePaymentReceived: Number(project.advancePaymentReceived),
        completionPercentage: 0,
      },
    };
  });

  // Get Progress
  app.get('/api/projects/:id/progress', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (!userHasProjectAccess(user, request.params.id)) {
      return reply.status(403).send({ error: 'Access denied: You are not assigned to this project.' });
    }

    const folders = await prisma.projectFolder.findMany({
      where: { projectId: request.params.id },
      include: {
        _count: {
          select: { documents: true },
        },
      },
    });

    const populatedCount = folders.filter((f) => f._count.documents > 0).length;
    return calculateProgress(populatedCount, 16);
  });

  // Get Detailed 16-Category Progress Report (Admin, assigned Client Leader, assigned Client Viewer ONLY; Staff gets 403)
  app.get('/api/projects/:idOrCode/progress-report', async (
    request: FastifyRequest<{ Params: { idOrCode: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role === 'STAFF') {
      return reply.status(403).send({ error: 'Access denied: Progress Reports are restricted to Administrators and Clients.' });
    }

    const { idOrCode } = request.params;
    const project = await prisma.project.findFirst({
      where: { OR: [{ id: idOrCode }, { projectCode: idOrCode }] },
      include: {
        folders: {
          include: {
            documents: {
              select: { id: true, isApprovedDrawing: true, createdAt: true },
              orderBy: { createdAt: 'desc' },
            },
          },
          orderBy: { displayOrder: 'asc' },
        },
      },
    });

    if (!project) {
      return reply.status(404).send({ error: 'Project not found.' });
    }

    if (!userHasProjectAccess(user, project.id)) {
      return reply.status(403).send({ error: 'Access denied: You are not assigned to this project.' });
    }

    const countedFolders = project.folders.filter(
      (f) => f.isCounted && !(f as any).isPhaseRoot && f.categoryCode !== SITE_PHOTOS_CATEGORY_CODE,
    );
    const totalCounted = countedFolders.length > 0 ? countedFolders.length : 16;
    const populatedCategories = countedFolders.filter((f) => f.documents.length > 0).length;
    const pendingCategories = Math.max(0, totalCounted - populatedCategories);
    const overall = calculateProgress(populatedCategories, totalCounted);

    const conceptFolders = countedFolders.filter((f) => f.phaseGroup.toUpperCase().startsWith('CONCEPT'));
    const constructionFolders = countedFolders.filter((f) => f.phaseGroup.toUpperCase().startsWith('CONSTRUCTION'));
    const otherFolders = countedFolders.filter((f) => f.phaseGroup.toUpperCase() === 'OTHER');

    const summarizePhase = (list: typeof countedFolders) => {
      const total = list.length;
      const populated = list.filter((f) => f.documents.length > 0).length;
      const prog = calculateProgress(populated, total);
      return {
        total,
        populated,
        pending: Math.max(0, total - populated),
        percentage: prog.percentage,
      };
    };

    let latestTimestamp = project.updatedAt.getTime();
    const categories = project.folders
      .filter((f) => !(f as any).isPhaseRoot && f.categoryCode !== SITE_PHOTOS_CATEGORY_CODE)
      .map((f) => {
      const latestDoc = f.documents[0];
      if (latestDoc && latestDoc.createdAt.getTime() > latestTimestamp) {
        latestTimestamp = latestDoc.createdAt.getTime();
      }
      return {
        folderId: f.id,
        categoryCode: f.categoryCode,
        folderName: f.folderName,
        phaseGroup: f.phaseGroup,
        displayOrder: f.displayOrder,
        isPopulated: f.documents.length > 0,
        documentCount: f.documents.length,
        approvedCount: f.documents.filter((d) => d.isApprovedDrawing).length,
        lastUpdatedAt: latestDoc ? latestDoc.createdAt.toISOString() : null,
      };
    });

    const canSeePricing =
      user.role === 'ADMIN' ||
      (user.role === 'CLIENT_LEADER' && project.showPricingClientLeader) ||
      (isClientViewerLikeRole(user.role) && project.showPricingClientViewer);
    const totalAgreedFee = canSeePricing ? Number(project.totalAgreedFee || 0) : 0;
    const totalPaid = canSeePricing ? Number(project.advancePaymentReceived || 0) : 0;
    const paymentProgress =
      canSeePricing && totalAgreedFee > 0
        ? {
            totalAgreedFee,
            totalPaid,
            remainingAmount: Math.max(0, totalAgreedFee - totalPaid),
            percentage: Math.min(100, Math.round((totalPaid / totalAgreedFee) * 100)),
          }
        : null;

    return {
      projectId: project.id,
      projectCode: project.projectCode,
      projectName: project.name,
      completionPercentage: overall.percentage,
      populatedCategories,
      pendingCategories,
      totalCategories: totalCounted,
      lastUpdatedAt: new Date(latestTimestamp).toISOString(),
      paymentProgress,
      phaseBreakdown: {
        concept: summarizePhase(conceptFolders),
        construction: summarizePhase(constructionFolders),
        other: summarizePhase(otherFolders),
      },
      categories,
    };
  });

  // Get Per-Folder Download Permissions (Authenticated + Assigned)
  app.get('/api/projects/:id/folder-permissions', async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }

    const project = await prisma.project.findFirst({
      where: { OR: [{ id: request.params.id }, { projectCode: request.params.id }] },
      include: {
        folders: {
          include: { permissions: true },
          orderBy: { displayOrder: 'asc' },
        },
      },
    });

    if (!project) {
      return reply.status(404).send({ error: 'Project not found.' });
    }

    if (!userHasProjectAccess(user, project.id)) {
      return reply.status(403).send({ error: 'Access denied: You are not assigned to this project.' });
    }

    return {
      projectId: project.id,
      projectCode: project.projectCode,
      allowClientDownloads: project.allowClientDownloads,
      folders: project.folders.map((f) => ({
        folderId: f.id,
        categoryCode: f.categoryCode,
        folderName: f.folderName,
        phaseGroup: f.phaseGroup,
        displayOrder: f.displayOrder,
        permissions: f.permissions.map((perm) => ({
          id: perm.id,
          role: perm.role,
          accessLevel: perm.accessLevel,
        })),
      })),
    };
  });

  // Update Per-Folder Download Permissions (Admin Only)
  app.put('/api/projects/:id/folder-permissions', async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only Admins can update folder permissions.' });
    }

    const entrySchema = z.object({
      folderId: z.string().min(1),
      role: z.enum(['ADMIN', 'STAFF', 'CLIENT_LEADER', 'CLIENT_VIEWER', 'AGENCY']),
      accessLevel: z.enum(['VIEW_ONLY', 'VIEW_AND_DOWNLOAD']),
    });

    const schema = z.union([
      z.object({ permissions: z.array(entrySchema).min(1) }),
      entrySchema,
    ]);

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid folder permissions payload' });
    }

    const project = await prisma.project.findFirst({
      where: { OR: [{ id: request.params.id }, { projectCode: request.params.id }] },
      include: { folders: true, folderPermissions: true },
    });
    if (!project) {
      return reply.status(404).send({ error: 'Project not found.' });
    }

    const entries = 'permissions' in parsed.data ? parsed.data.permissions : [parsed.data];
    const validFolderIds = new Set(project.folders.map((f) => f.id));
    for (const entry of entries) {
      if (!validFolderIds.has(entry.folderId)) {
        return reply.status(400).send({ error: `Folder '${entry.folderId}' does not belong to this project.` });
      }
    }

    const upserted = await prisma.$transaction(
      entries.map((entry) =>
        prisma.projectFolderPermission.upsert({
          where: {
            projectId_folderId_role: {
              projectId: project.id,
              folderId: entry.folderId,
              role: entry.role as UserRole,
            },
          },
          create: {
            projectId: project.id,
            folderId: entry.folderId,
            role: entry.role as UserRole,
            accessLevel: entry.accessLevel as DownloadPermission,
          },
          update: {
            accessLevel: entry.accessLevel as DownloadPermission,
          },
        })
      )
    );

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'UPDATE_FOLDER_PERMISSIONS',
      entityType: 'PROJECT',
      entityId: project.id,
      oldData: project.folderPermissions.map((p) => ({
        folderId: p.folderId,
        role: p.role,
        accessLevel: p.accessLevel,
      })),
      newData: upserted.map((p) => ({
        folderId: p.folderId,
        role: p.role,
        accessLevel: p.accessLevel,
      })),
    });

    return {
      success: true,
      permissions: upserted,
    };
  });

  // Toggle Active / Inactive Status (Admin only - No Project Deletion Allowed)
  app.patch('/api/projects/:id/status', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only Admins can modify project status.' });
    }

    const schema = z.object({
      status: z.enum(['ACTIVE', 'INACTIVE']),
    });

    const body = schema.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'Status must be ACTIVE or INACTIVE' });
    }

    const currentProject = await prisma.project.findUnique({
      where: { id: request.params.id },
    });

    if (!currentProject) {
      return reply.status(404).send({ error: 'Project not found' });
    }

    if (!validateProjectStatusTransition(currentProject.status as any, body.data.status)) {
      return reply.status(400).send({ error: 'Invalid project status transition' });
    }

    const updated = await prisma.project.update({
      where: { id: request.params.id },
      data: { status: body.data.status },
      include: {
        assignments: { select: { userId: true } },
      },
    });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'UPDATE_PROJECT_STATUS',
      entityType: 'PROJECT',
      entityId: updated.id,
      oldData: { status: currentProject.status },
      newData: { status: updated.status },
    });

    if (updated.status === 'ACTIVE' && currentProject.status !== 'ACTIVE') {
      const unassignedStaff = await prisma.user.findMany({
        where: {
          role: UserRole.STAFF,
          status: 'ACTIVE',
          assignedProjects: { none: {} },
        },
        select: { id: true },
      });
      const recipientIds = Array.from(
        new Set([
          ...updated.assignments.map((a) => a.userId),
          ...unassignedStaff.map((s) => s.id),
        ])
      ).filter((id) => id !== user.id);
      if (recipientIds.length > 0) {
        await prisma.notification.createMany({
          data: recipientIds.map((recipientId) => ({
            recipientId,
            projectId: updated.id,
            category: 'PROJECT_UPDATE',
            title: `Project Reactivated: ${updated.name}`,
            message: `${updated.name} (${updated.projectCode}) is now active again.`,
            deepLink: `/projects/${updated.projectCode}`,
          })),
        });
      }
    }

    return {
      success: true,
      projectId: updated.id,
      status: updated.status,
    };
  });

  // Edit Project Details (Admin only)
  app.patch('/api/projects/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only Admins can edit project details.' });
    }

    const schema = z.object({
      name: z.string().trim().min(1, 'Project name is required').optional(),
      category: z.string().trim().min(1, 'Category is required').optional(),
      siteLocation: z.string().trim().optional(),
      totalAgreedFee: z.number().min(0, 'Total fee cannot be negative').optional(),
      advancePaymentReceived: z.number().min(0, 'Advance payment cannot be negative').optional(),
      status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
      assignedUserIds: z.array(z.string()).optional(),
      showPricingClientLeader: z.boolean().optional(),
      showPricingClientViewer: z.boolean().optional(),
      allowClientMeetings: z.boolean().optional(),
      allowClientDownloads: z.enum(['VIEW_ONLY', 'VIEW_AND_DOWNLOAD']).optional(),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.issues[0]?.message || 'Invalid project update payload' });
    }

    const currentProject = await prisma.project.findUnique({
      where: { id: request.params.id },
      include: { assignments: { select: { userId: true } } },
    });

    if (!currentProject) {
      return reply.status(404).send({ error: 'Project not found' });
    }

    const nextFee = parsed.data.totalAgreedFee ?? Number(currentProject.totalAgreedFee);
    const nextAdvance = parsed.data.advancePaymentReceived ?? Number(currentProject.advancePaymentReceived);
    if (nextAdvance > nextFee) {
      return reply.status(400).send({ error: 'Advance payment cannot exceed total agreed fee.' });
    }

    const { assignedUserIds, ...scalarFields } = parsed.data;

    const updated = await prisma.$transaction(async (tx) => {
      const proj = await tx.project.update({
        where: { id: request.params.id },
        data: scalarFields,
      });

      if (assignedUserIds !== undefined) {
        await tx.projectAssignment.deleteMany({ where: { projectId: proj.id } });
        if (assignedUserIds.length > 0) {
          await tx.projectAssignment.createMany({
            data: Array.from(new Set(assignedUserIds)).map((userId) => ({
              projectId: proj.id,
              userId,
            })),
            skipDuplicates: true,
          });
        }
      }

      return proj;
    });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'UPDATE_PROJECT',
      entityType: 'PROJECT',
      entityId: updated.id,
      oldData: {
        name: currentProject.name,
        category: currentProject.category,
        siteLocation: currentProject.siteLocation,
        status: currentProject.status,
        totalAgreedFee: Number(currentProject.totalAgreedFee),
        advancePaymentReceived: Number(currentProject.advancePaymentReceived),
      },
      newData: {
        name: updated.name,
        category: updated.category,
        siteLocation: updated.siteLocation,
        status: updated.status,
        totalAgreedFee: Number(updated.totalAgreedFee),
        advancePaymentReceived: Number(updated.advancePaymentReceived),
      },
    });

    // Notify assigned users & unassigned all-project STAFF if project is ACTIVE
    const finalAssignedIds = assignedUserIds ?? currentProject.assignments.map((a) => a.userId);
    if (updated.status === 'ACTIVE') {
      const unassignedStaff = await prisma.user.findMany({
        where: {
          role: UserRole.STAFF,
          status: 'ACTIVE',
          assignedProjects: { none: {} },
        },
        select: { id: true },
      });
      const recipients = Array.from(
        new Set([...finalAssignedIds, ...unassignedStaff.map((s) => s.id)])
      ).filter((id) => id !== user.id);
      if (recipients.length > 0) {
        await prisma.notification.createMany({
          data: recipients.map((recipientId) => ({
            recipientId,
            projectId: updated.id,
            category: 'PROJECT_UPDATE',
            title: `Project Updated: ${updated.name}`,
            message: `Project details for ${updated.name} (${updated.projectCode}) were updated.`,
            deepLink: `/projects/${updated.projectCode}`,
          })),
        });
      }
    }

    return {
      success: true,
      project: {
        id: updated.id,
        projectCode: updated.projectCode,
        name: updated.name,
        category: updated.category,
        siteLocation: updated.siteLocation,
        status: updated.status,
        totalAgreedFee: Number(updated.totalAgreedFee),
        advancePaymentReceived: Number(updated.advancePaymentReceived),
        allowClientDownloads: updated.allowClientDownloads,
        showPricingClientLeader: updated.showPricingClientLeader,
        showPricingClientViewer: updated.showPricingClientViewer,
        allowClientMeetings: updated.allowClientMeetings,
        assignedUserIds: finalAssignedIds,
      },
    };
  });

  // Delete Project Permanently (Admin only - cascades all related records)
  app.delete('/api/projects/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only Admins can delete projects.' });
    }

    const currentProject = await prisma.project.findUnique({
      where: { id: request.params.id },
      select: { id: true, projectCode: true, name: true, category: true, status: true },
    });

    if (!currentProject) {
      return reply.status(404).send({ error: 'Project not found' });
    }

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'DELETE_PROJECT',
      entityType: 'PROJECT',
      entityId: currentProject.id,
      oldData: currentProject,
      newData: { deleted: true },
    });

    await prisma.project.delete({
      where: { id: request.params.id },
    });

    return {
      success: true,
      deletedProjectId: currentProject.id,
      projectCode: currentProject.projectCode,
    };
  });

  // Update Project Settings (Admin only: Pricing visibility, Meetings toggle, Client downloads)
  app.patch('/api/projects/:id/settings', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only Admins can update project settings.' });
    }
    const schema = z.object({
      showPricingClientLeader: z.boolean().optional(),
      showPricingClientViewer: z.boolean().optional(),
      allowClientMeetings: z.boolean().optional(),
      allowClientDownloads: z.enum(['VIEW_ONLY', 'VIEW_AND_DOWNLOAD']).optional(),
    });

    const body = schema.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'Invalid settings payload' });
    }

    const currentProject = await prisma.project.findUnique({
      where: { id: request.params.id },
      select: {
        id: true,
        projectCode: true,
        showPricingClientLeader: true,
        showPricingClientViewer: true,
        allowClientMeetings: true,
        allowClientDownloads: true,
      },
    });

    if (!currentProject) {
      return reply.status(404).send({ error: 'Project not found' });
    }

    const updated = await prisma.project.update({
      where: { id: request.params.id },
      data: body.data,
    });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'UPDATE_PROJECT_SETTINGS',
      entityType: 'PROJECT',
      entityId: updated.id,
      oldData: currentProject,
      newData: {
        showPricingClientLeader: updated.showPricingClientLeader,
        showPricingClientViewer: updated.showPricingClientViewer,
        allowClientMeetings: updated.allowClientMeetings,
        allowClientDownloads: updated.allowClientDownloads,
      },
    });

    return {
      success: true,
      project: updated,
    };
  });
}
