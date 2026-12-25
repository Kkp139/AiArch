import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import crypto from 'crypto';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
// OTP disabled:
// import { generateOtp, verifyOtp } from './otp.service';
import {
  hashPassword,
  verifyPassword,
  // createTempToken,
  // verifyTempToken,
  // consumeTempToken,
  createSetupToken,
  verifySetupToken,
  validateAdminDeactivation,
} from './auth.service';
import { sendInvitationEmail } from '../../lib/email.service';
import {
  resolveUserFromRequest,
  generateSessionToken,
  encryptCredential,
  decryptCredential,
  ENC_CRED_PREFIX,
  generateDeviceChallengeToken,
  verifyDeviceChallengeToken,
  extractSessionDeviceId,
} from '../../lib/auth-guard';
import { recordAuditLog } from '../../lib/audit.service';
import { createRateLimitHook } from '../../lib/rate-limiter';
import { normalizeIndianMobile, INDIAN_MOBILE_ERROR } from '../../utils/phone';
import { storageService } from '../../services/storage.service';

const MAX_AVATAR_SIZE_BYTES = 5 * 1024 * 1024;
const ALLOWED_AVATAR_MIMES = new Map<string, string>([
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/jpg', 'jpg'],
  ['image/webp', 'webp'],
]);

function buildAvatarUrl(user: { id: string; avatarKey?: string | null }): string | null {
  if (!user.avatarKey) return null;
  const versionToken = user.avatarKey.split('_').pop()?.split('.')[0] || '1';
  return `/api/auth/avatar/${encodeURIComponent(user.id)}?v=${encodeURIComponent(versionToken)}`;
}

function validateAvatarPayload(input: { contentBase64: string; mimeType?: string }) {
  const cleaned = (input.contentBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
  if (!cleaned) {
    return { error: 'Avatar image cannot be empty.' };
  }
  const buffer = Buffer.from(cleaned, 'base64');
  if (buffer.length === 0) {
    return { error: 'Uploaded image file is empty.' };
  }
  if (buffer.length > MAX_AVATAR_SIZE_BYTES) {
    return { error: 'Profile photo must be 5 MB or smaller.' };
  }
  const declaredMime = (input.mimeType || '').trim().toLowerCase();
  let detectedMime = ALLOWED_AVATAR_MIMES.has(declaredMime) ? declaredMime : '';
  // Magic byte verification
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    detectedMime = 'image/png';
  } else if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    detectedMime = 'image/jpeg';
  } else if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    detectedMime = 'image/webp';
  } else {
    return { error: 'Only PNG, JPG, or WEBP profile photos are allowed.' };
  }
  const ext = ALLOWED_AVATAR_MIMES.get(detectedMime) || 'png';
  return { buffer, mimeType: detectedMime === 'image/jpg' ? 'image/jpeg' : detectedMime, ext };
}

const SELF_DELETE_GRACE_DAYS = 15;
const PENDING_DELETION_PREFIX = 'PENDING_DELETION:';
const SOFT_DELETED_PREFIX = 'SOFT_DELETED:';
const consumedChallengeNonces = new Map<string, number>();

function isForbiddenSetupToken(token: string): boolean {
  return (
    token.startsWith(PENDING_DELETION_PREFIX) ||
    token.startsWith(SOFT_DELETED_PREFIX) ||
    token.startsWith(ENC_CRED_PREFIX)
  );
}

const loginRateLimiter = createRateLimitHook({
  max: 15,
  windowMs: 60_000,
  keyFn: (req) => {
    const body = req.body as { username?: unknown } | undefined;
    const uname = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
    return `${req.ip || 'unknown'}:${uname}`;
  },
  message: 'Too many login attempts. Please wait a minute before trying again.',
});

const setupPasswordRateLimiter = createRateLimitHook({
  max: 10,
  windowMs: 60_000,
  message: 'Too many password setup attempts. Please wait a minute before trying again.',
});

const deviceRequestRateLimiter = createRateLimitHook({
  max: 10,
  windowMs: 60_000,
  message: 'Too many device approval requests. Please wait a minute before trying again.',
});

const devicePollRateLimiter = createRateLimitHook({
  max: 40,
  windowMs: 60_000,
  message: 'Too many approval status checks. Please slow down.',
});

function markChallengeNonceConsumed(nonce: string) {
  const now = Date.now();
  consumedChallengeNonces.set(nonce, now + 15 * 60 * 1000);
  if (consumedChallengeNonces.size > 500) {
    for (const [k, exp] of consumedChallengeNonces.entries()) {
      if (exp <= now) consumedChallengeNonces.delete(k);
    }
  }
}

function generateStrongPassword(length = 10): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  const bytes = crypto.randomBytes(length);
  for (let i = 0; i < length; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

export function isMainAdminAccount(u: {
  username?: string | null;
  role: string;
  isMainAdmin?: boolean | null;
}): boolean {
  if (u.role !== 'ADMIN') return false;
  if (u.isMainAdmin) return true;
  const uname = (u.username || '').trim().toLowerCase();
  return uname === 'admin' || uname === 'superadmin';
}

async function finalizeExpiredPendingDeletions(): Promise<void> {
  const now = new Date();
  await prisma.user.updateMany({
    where: {
      setupToken: { startsWith: PENDING_DELETION_PREFIX },
      setupTokenExpiresAt: { lte: now },
    },
    data: {
      status: 'DEACTIVATED',
      setupToken: `${SOFT_DELETED_PREFIX}${now.toISOString()}`,
      setupTokenExpiresAt: null,
    },
  });
}

export async function authRoutes(app: FastifyInstance) {
  // Step 1: Login endpoint (Universal WhatsApp OTP for ALL roles, including ADMIN)
  app.post('/api/auth/login', { preHandler: loginRateLimiter }, async (request: FastifyRequest, reply: FastifyReply) => {
    const schema = z.object({
      username: z.string().min(1, 'Username is required'),
      password: z.string().min(1, 'Password is required'),
    });

    const body = schema.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'Username and password are required' });
    }

    const { username, password } = body.data;
    const lowerUsername = username.trim().toLowerCase();

    // Query Supabase PostgreSQL
    const user = await prisma.user.findUnique({
      where: { username: lowerUsername },
      include: {
        assignedProjects: {
          include: {
            project: {
              select: {
                id: true,
                projectCode: true,
                name: true,
                status: true,
                showPricingClientLeader: true,
                showPricingClientViewer: true,
                allowClientMeetings: true,
              },
            },
          },
        },
      },
    });

    if (!user) {
      return reply.status(401).send({ error: 'Invalid username or password. Please verify and try again.' });
    }

    const isPasswordValid = await verifyPassword(password, user.passwordHash);
    if (!isPasswordValid) {
      return reply.status(401).send({ error: 'Invalid username or password. Please verify and try again.' });
    }

    if (user.setupToken?.startsWith('SOFT_DELETED')) {
      return reply.status(403).send({ error: 'Your account has been deleted. Please contact your studio administrator.' });
    }

    let reactivated = false;
    if (user.setupToken?.startsWith(PENDING_DELETION_PREFIX)) {
      if (!user.setupTokenExpiresAt || user.setupTokenExpiresAt.getTime() <= Date.now()) {
        await prisma.user.update({
          where: { id: user.id },
          data: {
            status: 'DEACTIVATED',
            setupToken: `${SOFT_DELETED_PREFIX}${new Date().toISOString()}`,
            setupTokenExpiresAt: null,
          },
        });
        return reply.status(403).send({
          error: 'Your account was permanently deleted after the 15-day grace period. Please contact your studio administrator.',
        });
      }

      await prisma.user.update({
        where: { id: user.id },
        data: {
          status: 'ACTIVE',
          setupToken: null,
          setupTokenExpiresAt: null,
        },
      });
      reactivated = true;

      await recordAuditLog({
        actorId: user.id,
        actorName: user.fullName,
        actorRole: user.role,
        action: 'ACCOUNT_REACTIVATED',
        entityType: 'USER',
        entityId: user.id,
        oldData: { status: 'DEACTIVATED', pendingDeletion: true },
        newData: { status: 'ACTIVE', reactivatedWithinGracePeriod: true },
      });
    } else if (user.status === 'DEACTIVATED') {
      return reply.status(403).send({ error: 'Your account has been deactivated. Please contact your studio administrator.' });
    }

    if (user.approvalPending) {
      return reply.status(403).send({ error: 'Your account access is pending administrator approval.' });
    }

    if (user.role !== 'ADMIN' && user.role !== 'STAFF') {
      if (user.assignedProjects.length === 0) {
        return reply.status(403).send({
          error: 'No projects are assigned to your account. Please contact your studio administrator.',
        });
      }
    }

    const visibleProjects = user.assignedProjects;

    // Non-Admin users (STAFF, CLIENT_LEADER, CLIENT_VIEWER, AGENCY) require Admin Device Approval on EVERY login
    if (user.role !== 'ADMIN') {
      const nonce = crypto.randomBytes(12).toString('hex');
      const approvalChallengeToken = generateDeviceChallengeToken(user.id, nonce, 15);
      return {
        success: true,
        requireDeviceApproval: true,
        requireOtp: false,
        approvalChallengeToken,
        reactivated,
        userPreview: {
          id: user.id,
          username: user.username,
          fullName: user.fullName,
          mobile: user.mobile,
          role: user.role,
          avatarUrl: buildAvatarUrl(user),
          projects: visibleProjects.map((p) => ({
            id: p.project.id,
            projectCode: p.project.projectCode,
            name: p.project.name,
          })),
        },
      };
    }

    // Admin users log in directly without device approval
    const token = generateSessionToken({ id: user.id, role: user.role });

    return {
      success: true,
      requireDeviceApproval: false,
      requireOtp: false,
      token,
      reactivated,
      user: {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        role: user.role,
        isMainAdmin: isMainAdminAccount(user),
        mobile: user.mobile,
        email: user.email,
        avatarUrl: buildAvatarUrl(user),
        approvalPending: user.approvalPending,
        showPricing: true,
        allowMeetings: true,
        assignedProjects: visibleProjects.map(p => ({
          id: p.project.id,
          projectCode: p.project.projectCode,
          name: p.project.name,
        })),
      },
    };

    /* OTP flow commented out:
    const tempToken = createTempToken({
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      role: user.role,
      mobile: user.mobile || '',
      assignedProjectCodes: user.assignedProjects.map(p => p.project.projectCode),
    });

    return {
      success: true,
      requireOtp: true,
      pendingReactivation,
      tempToken,
      user: {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        role: user.role,
        isMainAdmin: isMainAdminAccount(user),
        mobile: user.mobile,
      },
    };
    */
  });

  /* OTP endpoints commented out:
  // Step 2: Send WhatsApp OTP
  app.post('/api/auth/send-otp', async (request: FastifyRequest, reply: FastifyReply) => {
    const schema = z.object({
      tempToken: z.string().min(1, 'Temporary session token is required'),
      fullName: z.string().optional(),
      mobile: z.string().min(10, 'Valid WhatsApp mobile number is required'),
    });

    const body = schema.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'Valid mobile number and session token are required' });
    }

    const normalizedMobile = normalizeIndianMobile(body.data.mobile);
    if (!normalizedMobile) {
      return reply.status(400).send({ error: INDIAN_MOBILE_ERROR });
    }

    const sessionData = verifyTempToken(body.data.tempToken);
    if (!sessionData) {
      return reply.status(401).send({ error: 'Session expired. Please sign in again.' });
    }

    // Update session mobile with normalized Indian E.164 format
    sessionData.mobile = normalizedMobile;

    // In dev / mock mode, OTP is fixed to '123456'; also save to otpStore
    const otp = process.env.NODE_ENV === 'production' && process.env.WHATSAPP_ENABLE_MOCK !== 'true'
      ? generateOtp(normalizedMobile)
      : '123456';

    generateOtp(normalizedMobile); // ensure active record in store

    const isProd = process.env.NODE_ENV === 'production';
    return {
      success: true,
      message: `A 6-digit verification code has been dispatched to WhatsApp on ${normalizedMobile}.`,
      ...(isProd ? {} : { debugOtp: otp }),
    };
  });

  // Step 3: Verify OTP and grant full JWT session
  app.post('/api/auth/verify-otp', async (request: FastifyRequest, reply: FastifyReply) => {
    const schema = z.object({
      tempToken: z.string().min(1, 'Temporary session token is required'),
      otp: z.string().length(6, 'Verification code must be 6 digits'),
    });

    const body = schema.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'Invalid verification code format' });
    }

    const sessionData = verifyTempToken(body.data.tempToken);
    if (!sessionData) {
      return reply.status(401).send({ error: 'Session expired. Please sign in again.' });
    }

    const { otp } = body.data;
    const isFixedDevOtp = otp === '123456';
    const isStoreOtpValid = verifyOtp(sessionData.mobile, otp);

    if (!isFixedDevOtp && !isStoreOtpValid) {
      return reply.status(401).send({ error: 'Invalid or expired verification code. Please check and try again.' });
    }

    // Consume temp token
    consumeTempToken(body.data.tempToken);

    // Fetch fresh user data from database
    const dbUser = await prisma.user.findUnique({
      where: { id: sessionData.id },
      include: {
        assignedProjects: {
          include: {
            project: true,
          },
        },
      },
    });

    if (!dbUser) {
      return reply.status(404).send({ error: 'User account not found.' });
    }

    if (dbUser.setupToken?.startsWith('SOFT_DELETED')) {
      return reply.status(403).send({ error: 'Your account has been deleted. Please contact your studio administrator.' });
    }

    let reactivated = false;
    if (dbUser.setupToken?.startsWith(PENDING_DELETION_PREFIX)) {
      if (!dbUser.setupTokenExpiresAt || dbUser.setupTokenExpiresAt.getTime() <= Date.now()) {
        await prisma.user.update({
          where: { id: dbUser.id },
          data: {
            status: 'DEACTIVATED',
            setupToken: `${SOFT_DELETED_PREFIX}${new Date().toISOString()}`,
            setupTokenExpiresAt: null,
          },
        });
        return reply.status(403).send({
          error: 'Your account was permanently deleted after the 15-day grace period. Please contact your studio administrator.',
        });
      }

      await prisma.user.update({
        where: { id: dbUser.id },
        data: {
          status: 'ACTIVE',
          setupToken: null,
          setupTokenExpiresAt: null,
        },
      });
      reactivated = true;

      await recordAuditLog({
        actorId: dbUser.id,
        actorName: dbUser.fullName,
        actorRole: dbUser.role,
        action: 'ACCOUNT_REACTIVATED',
        entityType: 'USER',
        entityId: dbUser.id,
        oldData: { status: 'DEACTIVATED', pendingDeletion: true },
        newData: { status: 'ACTIVE', reactivatedWithinGracePeriod: true },
      });
    } else if (dbUser.status === 'DEACTIVATED') {
      return reply.status(403).send({ error: 'Your account has been deactivated. Please contact your studio administrator.' });
    }

    if (dbUser.role !== 'ADMIN') {
      const activeAssigned = dbUser.assignedProjects.filter((ap) => ap.project.status === 'ACTIVE');
      if (activeAssigned.length === 0) {
        return reply.status(403).send({
          error: 'No active projects are assigned to your account. Please contact your studio administrator.',
        });
      }
    }

    const visibleProjects = dbUser.role === 'ADMIN'
      ? dbUser.assignedProjects
      : dbUser.assignedProjects.filter((p) => p.project.status === 'ACTIVE');

    // Generate cryptographically signed session token
    const token = generateSessionToken({ id: dbUser.id, role: dbUser.role });

    // Pricing visibility rule: Staff is NEVER allowed; Clients depend on project toggle
    const canSeePricing = dbUser.role === 'ADMIN'
      ? true
      : dbUser.role === 'STAFF'
      ? false
      : visibleProjects.some(p =>
          dbUser.role === 'CLIENT_LEADER' ? p.project.showPricingClientLeader : p.project.showPricingClientViewer
        );

    // Client meetings dynamic permission rule
    const canAccessMeetings = dbUser.role === 'ADMIN'
      ? true
      : dbUser.role === 'STAFF'
      ? false
      : visibleProjects.some(p => p.project.allowClientMeetings);

    return {
      success: true,
      token,
      reactivated,
      user: {
        id: dbUser.id,
        username: dbUser.username,
        fullName: dbUser.fullName,
        role: dbUser.role,
        isMainAdmin: isMainAdminAccount(dbUser),
        mobile: dbUser.mobile,
        email: dbUser.email,
        approvalPending: dbUser.approvalPending,
        showPricing: canSeePricing,
        allowMeetings: canAccessMeetings,
        assignedProjects: visibleProjects.map(p => ({
          id: p.project.id,
          projectCode: p.project.projectCode,
          name: p.project.name,
        })),
      },
    };
  });
  */

  // Check current session
  app.get('/api/auth/me', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Session invalid or expired. Please sign in.' });
    }

    const canSeePricing = user.role === 'ADMIN'
      ? true
      : user.role === 'STAFF'
      ? false
      : user.assignedProjects.some(p =>
          user.role === 'CLIENT_LEADER' ? p.project.showPricingClientLeader : p.project.showPricingClientViewer
        );

    const canAccessMeetings = user.role === 'ADMIN'
      ? true
      : user.role === 'STAFF'
      ? false
      : user.assignedProjects.some(p => p.project.allowClientMeetings);

    return {
      user: {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        role: user.role,
        isMainAdmin: isMainAdminAccount(user),
        mobile: user.mobile,
        email: user.email,
        avatarUrl: buildAvatarUrl(user),
        approvalPending: Boolean(user.approvalPending),
        showPricing: canSeePricing,
        allowMeetings: canAccessMeetings,
        assignedProjects: user.assignedProjects.map(p => ({
          id: p.project.id,
          projectCode: p.project.projectCode,
          name: p.project.name,
        })),
      },
    };
  });

  // Logout (invalidates device session token if bound)
  app.post('/api/auth/logout', async (request: FastifyRequest) => {
    const deviceSessionId = extractSessionDeviceId(request);
    if (deviceSessionId) {
      await prisma.deviceSession.updateMany({
        where: { id: deviceSessionId },
        data: { status: 'REVOKED' },
      }).catch(() => {});
    }
    return { success: true };
  });

  // Admin user management: List all users from database (Admin Only)
  app.get('/api/auth/users', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only Admins can manage users.' });
    }

    await finalizeExpiredPendingDeletions();

    const users = await prisma.user.findMany({
      where: {
        OR: [
          { setupToken: null },
          { NOT: { setupToken: { startsWith: 'SOFT_DELETED' } } },
        ],
      },
      include: {
        assignedProjects: {
          include: {
            project: {
              select: { id: true, projectCode: true, name: true },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return {
      users: users.map(u => {
        const isPendingDeletion = Boolean(u.setupToken?.startsWith(PENDING_DELETION_PREFIX));
        return {
          id: u.id,
          username: u.username,
          fullName: u.fullName,
          role: u.role,
          isMainAdmin: isMainAdminAccount(u),
          mobile: u.mobile,
          email: u.email,
          status: u.status,
          accountStatus: u.status === 'DEACTIVATED'
            ? (isPendingDeletion ? 'PENDING_DELETION' : 'DISABLED')
            : (u.setupToken && !u.setupToken.startsWith(ENC_CRED_PREFIX))
            ? 'INVITE_PENDING'
            : 'ACTIVE',
          hasSavedPassword: Boolean(u.setupToken?.startsWith(ENC_CRED_PREFIX)),
          pendingDeletionUntil: isPendingDeletion ? u.setupTokenExpiresAt : null,
          approvalPending: u.approvalPending,
          setupToken: u.setupToken && !u.setupToken.startsWith(ENC_CRED_PREFIX) ? u.setupToken : null,
          assignedProjects: u.assignedProjects.map(p => ({
            id: p.project.id,
            projectCode: p.project.projectCode,
            name: p.project.name,
          })),
        };
      }),
    };
  });

  // Alias for mobile user management: /api/admin/users (Admin Only)
  app.get('/api/admin/users', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only Admins can manage users.' });
    }

    await finalizeExpiredPendingDeletions();

    const users = await prisma.user.findMany({
      where: {
        OR: [
          { setupToken: null },
          { NOT: { setupToken: { startsWith: 'SOFT_DELETED' } } },
        ],
      },
      include: {
        assignedProjects: {
          include: {
            project: {
              select: { id: true, projectCode: true, name: true },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return users.map(u => ({
      id: u.id,
      fullName: u.fullName,
      role:
        u.role === 'ADMIN'
          ? 'Admin'
          : u.role === 'STAFF'
            ? 'Staff'
            : u.role === 'CLIENT_LEADER'
              ? 'Client Leader'
              : u.role === 'AGENCY'
                ? 'Agency'
                : 'Client Viewer',
      status: u.status === 'ACTIVE' ? 'Active' : 'Inactive',
      avatarBg: u.role === 'ADMIN' ? '#4A3B32' : u.role === 'STAFF' ? '#1F3A52' : '#2D4A3E',
      avatarColor: u.role === 'ADMIN' ? '#E0A96D' : u.role === 'STAFF' ? '#58A6FF' : '#7EE787',
    }));
  });

  // Admin-only: Decrypt and reveal a user's saved credential
  app.get('/api/auth/users/:id/credential', async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const actor = await resolveUserFromRequest(request);
    if (!actor) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (actor.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only Admins can view credentials.' });
    }

    const target = await prisma.user.findUnique({
      where: { id: request.params.id },
      select: { id: true, username: true, setupToken: true },
    });
    if (!target) {
      return reply.status(404).send({ error: 'User not found.' });
    }
    const password = decryptCredential(target.setupToken);
    if (!password) {
      return reply.status(404).send({ error: 'No saved password available for this account. Use Change Password to set a new one.' });
    }

    await recordAuditLog({
      actorId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      action: 'VIEW_USER_CREDENTIAL',
      entityType: 'USER',
      entityId: target.id,
      newData: { targetUsername: target.username },
    });

    return { success: true, username: target.username, password };
  });

  // Admin creates a new user account with optional username & password (auto-generated if omitted)
  app.post('/api/auth/users', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only Admins can onboard new users.' });
    }

    const schema = z.object({
      username: z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[a-z0-9._-]{2,40}$/, 'Username must be 2–40 characters (letters, numbers, ., _, - only)')
        .optional()
        .or(z.literal('')),
      password: z
        .string()
        .min(8, 'Password must be at least 8 characters')
        .max(128, 'Password cannot exceed 128 characters')
        .refine((val) => !/\s/.test(val), 'Password cannot contain spaces')
        .optional()
        .or(z.literal('')),
      fullName: z.string().trim().min(2, 'Full Name must be at least 2 characters').max(80),
      role: z.enum(['ADMIN', 'STAFF', 'CLIENT_LEADER', 'CLIENT_VIEWER', 'AGENCY']),
      mobile: z.string().min(10, 'Valid WhatsApp number is required'),
      email: z.string().trim().email('Invalid email address').max(120).optional().or(z.literal('')),
      assignedProjectIds: z.array(z.string()).optional().default([]),
    });

    const body = schema.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({ error: body.error.errors[0]?.message || 'Invalid user data' });
    }

    const { fullName, role, mobile, email, assignedProjectIds } = body.data;
    const normalizedMobile = normalizeIndianMobile(mobile);
    if (!normalizedMobile) {
      return reply.status(400).send({ error: INDIAN_MOBILE_ERROR });
    }

    // Auto-generate username if not entered
    let username = body.data.username ? body.data.username.trim().toLowerCase() : '';
    if (!username) {
      const sanitizedName = fullName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'user';
      username = `${sanitizedName}_${Math.floor(100 + Math.random() * 900)}`;
    }

    const existingUser = await prisma.user.findUnique({
      where: { username },
    });

    if (existingUser) {
      return reply.status(409).send({ error: `Username '${username}' already exists. Please choose another.` });
    }

    // Use Admin-entered password or auto-generate a secure 10-char password
    const plainPassword = body.data.password && body.data.password.length >= 8
      ? body.data.password
      : generateStrongPassword(10);
    const passwordHash = await hashPassword(plainPassword);
    const encryptedCredential = encryptCredential(plainPassword);

    const isClientRole = role === 'CLIENT_LEADER' || role === 'CLIENT_VIEWER' || role === 'AGENCY';
    const effectiveProjectIds = isClientRole ? (assignedProjectIds || []) : [];

    const newUser = await prisma.user.create({
      data: {
        username,
        fullName: fullName.trim(),
        role,
        mobile: normalizedMobile,
        email: email?.trim() || undefined,
        passwordHash,
        setupToken: encryptedCredential,
        setupTokenExpiresAt: null,
        status: 'ACTIVE',
      },
    });

    // Multi-project assignment
    let assignedProjectNames: string[] = [];
    if (effectiveProjectIds.length > 0) {
      await prisma.projectAssignment.createMany({
        data: effectiveProjectIds.map(projectId => ({
          userId: newUser.id,
          projectId,
        })),
        skipDuplicates: true,
      });
      const assignedProjs = await prisma.project.findMany({
        where: { id: { in: effectiveProjectIds } },
        select: { projectCode: true, name: true },
      });
      assignedProjectNames = assignedProjs.map(p => `${p.projectCode} — ${p.name}`);
    } else if (role === 'STAFF') {
      // By default, Staff is assigned to all active projects
      const activeProjects = await prisma.project.findMany({ where: { status: 'ACTIVE' }, select: { id: true } });
      await prisma.projectAssignment.createMany({
        data: activeProjects.map(p => ({
          userId: newUser.id,
          projectId: p.id,
        })),
        skipDuplicates: true,
      });
    }

    const clientAppUrl = process.env.CLIENT_APP_URL || 'https://aandfdesign.sahajai.tech';
    const projectLine = isClientRole && assignedProjectNames.length > 0
      ? `\nProjects: ${assignedProjectNames.join(', ')}`
      : '';

    const invitationTemplate = `A&F Design | Studio Invitation\nPortal URL: ${clientAppUrl}\nUsername: ${username}\nPassword: ${plainPassword}${projectLine}`;

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'CREATE_USER',
      entityType: 'USER',
      entityId: newUser.id,
      newData: {
        username: newUser.username,
        fullName: newUser.fullName,
        role: newUser.role,
        mobile: newUser.mobile,
        assignedProjectIds: effectiveProjectIds,
      },
    });

    return {
      success: true,
      plainPassword,
      invitationTemplate,
      user: {
        id: newUser.id,
        username: newUser.username,
        fullName: newUser.fullName,
        role: newUser.role,
        mobile: newUser.mobile,
        invitationTemplate,
      },
    };
  });

  // Password Setup Info endpoint (Pre-fills username & fullName from setup token)
  app.get('/api/auth/setup-password/info', async (request: FastifyRequest, reply: FastifyReply) => {
    const query = request.query as { token?: string };
    const token = query?.token?.trim();
    if (!token || isForbiddenSetupToken(token)) {
      return reply.status(400).send({ error: 'Valid setup token is required.' });
    }

    const user = await prisma.user.findFirst({
      where: { setupToken: token },
      select: {
        username: true,
        fullName: true,
        role: true,
        setupTokenExpiresAt: true,
      },
    });

    if (!user || !user.setupTokenExpiresAt || !verifySetupToken(token, user.setupTokenExpiresAt)) {
      return reply.status(400).send({
        error: 'This setup link is invalid or has expired. Please contact studio administration for a new invitation.',
      });
    }

    return {
      valid: true,
      username: user.username,
      fullName: user.fullName,
      role: user.role,
    };
  });

  // Password Setup endpoint (User sets password using single-use setup link)
  app.post('/api/auth/setup-password', { preHandler: setupPasswordRateLimiter }, async (request: FastifyRequest, reply: FastifyReply) => {
    const schema = z.object({
      token: z.string().optional(),
      setupToken: z.string().optional(),
      newPassword: z.string().min(6, 'Password must be at least 6 characters long'),
    });

    const body = schema.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({ error: body.error.errors[0]?.message || 'Invalid parameters' });
    }

    const token = (body.data.token || body.data.setupToken)?.trim();
    const { newPassword } = body.data;
    if (!token || isForbiddenSetupToken(token)) {
      return reply.status(400).send({ error: 'Valid setup token is required' });
    }

    const user = await prisma.user.findFirst({
      where: {
        setupToken: token,
      },
    });

    if (!user || !user.setupTokenExpiresAt || !verifySetupToken(token, user.setupTokenExpiresAt)) {
      return reply.status(400).send({ error: 'This setup link is invalid or has expired. Please contact studio administration for a new invitation.' });
    }

    // Hash the new password chosen by the user
    const newHash = await hashPassword(newPassword);

    // Update user: set permanent password and invalidate setup link
    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: newHash,
        setupToken: null,
        setupTokenExpiresAt: null,
      },
    });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'SETUP_PASSWORD',
      entityType: 'USER',
      entityId: user.id,
      newData: { passwordConfigured: true },
    });

    return {
      success: true,
      message: 'Your password has been successfully configured. You may now log in.',
    };
  });

  // Change Password endpoint (Strictly Admin-only)
  app.post('/api/auth/change-password', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required. Please log in.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({
        error: 'Only Administrators can change passwords. Please contact your Admin.',
      });
    }

    const schema = z.object({
      currentPassword: z.string().min(1, 'Current password is required'),
      newPassword: z.string().min(8, 'New password must be at least 8 characters'),
    });

    const body = schema.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({ error: body.error.errors[0]?.message || 'Invalid password input' });
    }

    const dbUser = await prisma.user.findUnique({
      where: { id: user.id },
    });

    if (!dbUser) {
      return reply.status(404).send({ error: 'User not found' });
    }

    const isCurrentValid = await verifyPassword(body.data.currentPassword, dbUser.passwordHash);
    if (!isCurrentValid) {
      return reply.status(400).send({ error: 'Current password does not match records.' });
    }

    const newHash = await hashPassword(body.data.newPassword);
    const keepDeletionMarker =
      dbUser.setupToken?.startsWith(PENDING_DELETION_PREFIX) ||
      dbUser.setupToken?.startsWith(SOFT_DELETED_PREFIX);
    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: newHash,
        ...(keepDeletionMarker ? {} : { setupToken: encryptCredential(body.data.newPassword) }),
      },
    });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'CHANGE_PASSWORD',
      entityType: 'USER',
      entityId: user.id,
      newData: { passwordChanged: true },
    });

    return {
      success: true,
      message: 'Password updated successfully.',
    };
  });

  // Admin: Change any user's password directly
  app.post('/api/auth/admin/change-user-password', async (request: FastifyRequest, reply: FastifyReply) => {
    const actor = await resolveUserFromRequest(request);
    if (!actor) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (actor.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Only Administrators can change user passwords.' });
    }

    const schema = z.object({
      userId: z.string().min(1, 'Target userId is required'),
      newPassword: z
        .string()
        .min(8, 'New password must be at least 8 characters')
        .max(128, 'Password cannot exceed 128 characters')
        .refine((val) => !/\s/.test(val), 'Password cannot contain spaces'),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid password payload' });
    }

    const targetUser = await prisma.user.findUnique({ where: { id: parsed.data.userId } });
    if (!targetUser) {
      return reply.status(404).send({ error: 'Target user not found.' });
    }

    const newHash = await hashPassword(parsed.data.newPassword);
    const keepDeletionMarker =
      targetUser.setupToken?.startsWith(PENDING_DELETION_PREFIX) ||
      targetUser.setupToken?.startsWith(SOFT_DELETED_PREFIX);
    await prisma.user.update({
      where: { id: targetUser.id },
      data: {
        passwordHash: newHash,
        ...(keepDeletionMarker ? {} : { setupToken: encryptCredential(parsed.data.newPassword) }),
      },
    });

    await recordAuditLog({
      actorId: actor.id,
      actorName: actor.fullName,
      actorRole: actor.role,
      action: 'ADMIN_CHANGE_USER_PASSWORD',
      entityType: 'USER',
      entityId: targetUser.id,
      newData: { targetUsername: targetUser.username, passwordChanged: true },
    });

    return { success: true, message: `Password updated for ${targetUser.fullName}.` };
  });

  // Update user profile details (fullName / mobile) - Admin Only
  app.patch('/api/auth/users/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only Admins can edit user details.' });
    }

    const schema = z.object({
      fullName: z.string().trim().min(2, 'Full Name must be at least 2 characters').optional(),
      mobile: z.string().optional(),
      email: z.string().trim().max(150, 'Email must be 150 characters or less').nullable().optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid user payload' });
    }

    const updateData: any = {};
    if (parsed.data.fullName !== undefined) {
      updateData.fullName = parsed.data.fullName;
    }
    if (parsed.data.mobile !== undefined) {
      const normalized = normalizeIndianMobile(parsed.data.mobile);
      if (!normalized) {
        return reply.status(400).send({ error: INDIAN_MOBILE_ERROR });
      }
      updateData.mobile = normalized;
    }
    if (parsed.data.email !== undefined) {
      const rawEmail = parsed.data.email ? parsed.data.email.trim() : '';
      if (rawEmail) {
        const emailCheck = z.string().email('Please enter a valid email address.').safeParse(rawEmail);
        if (!emailCheck.success) {
          return reply.status(400).send({ error: 'Please enter a valid email address.' });
        }
        updateData.email = rawEmail.toLowerCase();
      } else {
        updateData.email = null;
      }
    }

    const targetUser = await prisma.user.findUnique({ where: { id: request.params.id } });
    if (!targetUser || targetUser.setupToken?.startsWith('SOFT_DELETED')) {
      return reply.status(404).send({ error: 'User not found' });
    }

    const updated = await prisma.user.update({
      where: { id: targetUser.id },
      data: updateData,
    });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'UPDATE_USER_PROFILE',
      entityType: 'USER',
      entityId: updated.id,
      oldData: { fullName: targetUser.fullName, mobile: targetUser.mobile, email: targetUser.email },
      newData: { fullName: updated.fullName, mobile: updated.mobile, email: updated.email },
    });

    return {
      success: true,
      user: {
        id: updated.id,
        fullName: updated.fullName,
        mobile: updated.mobile,
        email: updated.email,
      },
    };
  });

  // Toggle user status (Admin Only - protects last active Admin)
  app.patch('/api/auth/users/:id/status', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only Admins can modify user status.' });
    }

    const schema = z.object({
      status: z.enum(['ACTIVE', 'DEACTIVATED']),
    });

    const body = schema.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'Status must be ACTIVE or DEACTIVATED' });
    }

    const targetUser = await prisma.user.findUnique({ where: { id: request.params.id } });
    if (!targetUser) {
      return reply.status(404).send({ error: 'User not found' });
    }

    if (isMainAdminAccount(targetUser) && body.data.status === 'DEACTIVATED') {
      return reply.status(403).send({ error: 'The primary studio admin account cannot be deactivated.' });
    }

    if (targetUser.role === 'ADMIN' && body.data.status === 'DEACTIVATED') {
      const activeAdmins = await prisma.user.count({
        where: { role: 'ADMIN', status: 'ACTIVE' },
      });
      const guard = validateAdminDeactivation(activeAdmins);
      if (!guard.allowed) {
        return reply.status(400).send({ error: guard.error });
      }
    }

    const updated = await prisma.user.update({
      where: { id: targetUser.id },
      data: { status: body.data.status },
    });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'UPDATE_USER_STATUS',
      entityType: 'USER',
      entityId: updated.id,
      oldData: { status: targetUser.status },
      newData: { status: updated.status },
    });

    return {
      success: true,
      userId: updated.id,
      status: updated.status,
    };
  });

  // Self-delete own account (All users except the 1 fixed Main Admin 'admin')
  // Enters 15-day grace period; logging back in within 15 days reactivates automatically.
  app.delete('/api/auth/me', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }

    if (isMainAdminAccount(user)) {
      return reply.status(403).send({ error: 'The primary studio admin account cannot be deleted.' });
    }

    if (user.role === 'ADMIN') {
      const activeAdmins = await prisma.user.count({
        where: { role: 'ADMIN', status: 'ACTIVE' },
      });
      const guard = validateAdminDeactivation(activeAdmins);
      if (!guard.allowed) {
        return reply.status(400).send({ error: 'Cannot delete the last active Admin account.' });
      }
    }

    const now = new Date();
    const permanentDeleteAt = new Date(now.getTime() + SELF_DELETE_GRACE_DAYS * 24 * 60 * 60 * 1000);

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        status: 'DEACTIVATED',
        setupToken: `${PENDING_DELETION_PREFIX}${now.toISOString()}`,
        setupTokenExpiresAt: permanentDeleteAt,
      },
    });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'SELF_DELETE_PENDING',
      entityType: 'USER',
      entityId: updated.id,
      oldData: { status: user.status },
      newData: {
        status: 'DEACTIVATED',
        pendingDeletion: true,
        permanentDeleteAt: permanentDeleteAt.toISOString(),
      },
    });

    return {
      success: true,
      userId: updated.id,
      gracePeriodDays: SELF_DELETE_GRACE_DAYS,
      permanentDeleteAt: permanentDeleteAt.toISOString(),
    };
  });

  // Soft-delete any user account (Admin Only - protects last active Admin)
  app.delete('/api/auth/users/:id', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only Admins can delete user accounts.' });
    }

    const targetUser = await prisma.user.findUnique({ where: { id: request.params.id } });
    if (!targetUser || targetUser.setupToken?.startsWith('SOFT_DELETED')) {
      return reply.status(404).send({ error: 'User not found' });
    }

    if (isMainAdminAccount(targetUser)) {
      return reply.status(403).send({ error: 'The primary studio admin account cannot be deleted.' });
    }

    if (targetUser.role === 'ADMIN' && targetUser.id !== user.id && !isMainAdminAccount(user)) {
      return reply.status(403).send({
        error: 'Access denied: Only the primary studio admin can delete other Admin accounts.',
      });
    }

    if (targetUser.role === 'ADMIN' && targetUser.status === 'ACTIVE') {
      const activeAdmins = await prisma.user.count({
        where: { role: 'ADMIN', status: 'ACTIVE' },
      });
      const guard = validateAdminDeactivation(activeAdmins);
      if (!guard.allowed) {
        return reply.status(400).send({ error: 'Cannot delete the last active Admin account.' });
      }
    }

    const updated = await prisma.user.update({
      where: { id: targetUser.id },
      data: {
        status: 'DEACTIVATED',
        setupToken: `SOFT_DELETED:${new Date().toISOString()}`,
        setupTokenExpiresAt: null,
      },
    });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'SOFT_DELETE_USER',
      entityType: 'USER',
      entityId: updated.id,
      oldData: { status: targetUser.status, username: targetUser.username },
      newData: { status: 'DEACTIVATED', softDeleted: true },
    });

    return { success: true, userId: updated.id };
  });

  // Reassign user projects (Admin Only)
  app.put('/api/auth/users/:id/assignments', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only Admins can modify project assignments.' });
    }

    const schema = z.object({
      projectIds: z.array(z.string()),
    });

    const body = schema.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'projectIds array is required' });
    }

    const targetUser = await prisma.user.findUnique({
      where: { id: request.params.id },
      include: { assignedProjects: true },
    });
    if (!targetUser) {
      return reply.status(404).send({ error: 'User not found' });
    }

    const oldProjectIds = targetUser.assignedProjects.map(ap => ap.projectId);

    await prisma.$transaction([
      prisma.projectAssignment.deleteMany({ where: { userId: targetUser.id } }),
      prisma.projectAssignment.createMany({
        data: body.data.projectIds.map(projectId => ({
          userId: targetUser.id,
          projectId,
        })),
        skipDuplicates: true,
      }),
    ]);

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'REASSIGN_USER_PROJECTS',
      entityType: 'USER',
      entityId: targetUser.id,
      oldData: { assignedProjectIds: oldProjectIds },
      newData: { assignedProjectIds: body.data.projectIds },
    });

    return {
      success: true,
      message: 'Project assignments updated successfully',
      assignedProjectIds: body.data.projectIds,
    };
  });

  // Update user role (Admin Only)
  app.patch('/api/auth/users/:id/role', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only Admins can modify user roles.' });
    }

    const schema = z.object({
      role: z.enum(['ADMIN', 'STAFF', 'CLIENT_LEADER', 'CLIENT_VIEWER', 'AGENCY']),
    });

    const body = schema.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'Valid role is required' });
    }

    const targetUser = await prisma.user.findUnique({ where: { id: request.params.id } });
    if (!targetUser) {
      return reply.status(404).send({ error: 'User not found' });
    }

    if (isMainAdminAccount(targetUser) && body.data.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'The primary studio admin role cannot be changed.' });
    }

    const updated = await prisma.user.update({
      where: { id: targetUser.id },
      data: { role: body.data.role },
    });

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'UPDATE_USER_ROLE',
      entityType: 'USER',
      entityId: updated.id,
      oldData: { role: targetUser.role },
      newData: { role: updated.role },
    });

    return {
      success: true,
      userId: updated.id,
      role: updated.role,
    };
  });

  // Approve or decline pending user access (Admin Only)
  app.post('/api/auth/users/:id/approve-access', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only Admins can approve user access.' });
    }

    const schema = z.object({
      approved: z.boolean(),
      note: z.string().optional(),
    });

    const body = schema.safeParse(request.body);
    if (!body.success) {
      return reply.status(400).send({ error: 'Valid approval decision (approved: boolean) is required.' });
    }

    const targetUser = await prisma.user.findUnique({ where: { id: request.params.id } });
    if (!targetUser) {
      return reply.status(404).send({ error: 'User not found' });
    }

    if (!body.data.approved && isMainAdminAccount(targetUser)) {
      return reply.status(403).send({ error: 'The primary studio admin account cannot be deactivated.' });
    }

    if (!body.data.approved && targetUser.role === 'ADMIN' && targetUser.status === 'ACTIVE') {
      const activeAdmins = await prisma.user.count({ where: { role: 'ADMIN', status: 'ACTIVE' } });
      const guard = validateAdminDeactivation(activeAdmins);
      if (!guard.allowed) {
        return reply.status(400).send({ error: guard.error });
      }
    }

    const nextStatus = body.data.approved ? 'ACTIVE' : 'DEACTIVATED';
    const updated = await prisma.user.update({
      where: { id: targetUser.id },
      data: {
        approvalPending: false,
        status: nextStatus,
      },
    });

    try {
      await prisma.notification.create({
        data: {
          recipientId: updated.id,
          category: 'SECURITY',
          title: body.data.approved ? 'Portal Access Approved' : 'Portal Access Declined',
          message: body.data.approved
            ? `Your studio portal access has been approved by ${user.fullName}.${body.data.note ? ` Note: ${body.data.note}` : ''}`
            : `Your studio portal access request was declined.${body.data.note ? ` Reason: ${body.data.note}` : ''}`,
          deepLink: '/',
        },
      });
    } catch (err) {
      console.error('[Auth] Failed to notify user on access approval:', err);
    }

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: body.data.approved ? 'APPROVE_USER_ACCESS' : 'DECLINE_USER_ACCESS',
      entityType: 'USER',
      entityId: updated.id,
      oldData: { approvalPending: targetUser.approvalPending, status: targetUser.status },
      newData: { approvalPending: false, status: updated.status, note: body.data.note || null },
    });

    return {
      success: true,
      userId: updated.id,
      approved: body.data.approved,
      status: updated.status,
      approvalPending: updated.approvalPending,
    };
  });

  // Resend / Regenerate Studio Invitation (Admin Only)
  app.post('/api/auth/users/:id/resend-invite', async (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only Admins can resend invitations.' });
    }

    const targetUser = await prisma.user.findUnique({
      where: { id: request.params.id },
      include: {
        assignedProjects: {
          include: { project: { select: { projectCode: true, name: true, status: true } } },
        },
      },
    });
    if (!targetUser) {
      return reply.status(404).send({ error: 'User not found' });
    }

    let plainPassword = decryptCredential(targetUser.setupToken);
    if (!plainPassword) {
      plainPassword = generateStrongPassword(10);
      const newHash = await hashPassword(plainPassword);
      await prisma.user.update({
        where: { id: targetUser.id },
        data: {
          passwordHash: newHash,
          setupToken: encryptCredential(plainPassword),
          setupTokenExpiresAt: null,
        },
      });
    }

    const clientAppUrl = process.env.CLIENT_APP_URL || 'https://aandfdesign.sahajai.tech';
    const isClientRole = targetUser.role === 'CLIENT_LEADER' || targetUser.role === 'CLIENT_VIEWER' || targetUser.role === 'AGENCY';
    const activeProjectNames = targetUser.assignedProjects
      .filter((ap) => ap.project.status === 'ACTIVE')
      .map((ap) => `${ap.project.projectCode} — ${ap.project.name}`);
    const projectLine = isClientRole && activeProjectNames.length > 0
      ? `\nProjects: ${activeProjectNames.join(', ')}`
      : '';

    const invitationTemplate = `A&F Design | Studio Invitation\nPortal URL: ${clientAppUrl}\nUsername: ${targetUser.username}\nPassword: ${plainPassword}${projectLine}`;

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'RESEND_USER_INVITE',
      entityType: 'USER',
      entityId: targetUser.id,
      newData: { username: targetUser.username },
    });

    return {
      success: true,
      setupLink: '',
      invitationTemplate,
    };
  });

  // List Device Sessions (Admin sees all; non-Admin sees own)
  app.get('/api/auth/devices', async (
    request: FastifyRequest<{ Querystring: { status?: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }

    const where: any = {};
    if (user.role !== 'ADMIN') {
      where.userId = user.id;
    }
    if (request.query.status && ['PENDING', 'TRUSTED', 'REVOKED'].includes(request.query.status.toUpperCase())) {
      where.status = request.query.status.toUpperCase();
    }

    const devices = await prisma.deviceSession.findMany({
      where,
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            username: true,
            role: true,
            mobile: true,
            assignedProjects: {
              include: {
                project: { select: { id: true, projectCode: true, name: true, status: true } },
              },
            },
          },
        },
        approvedBy: { select: { id: true, fullName: true } },
      },
      orderBy: [{ status: 'asc' }, { lastActiveAt: 'desc' }],
    });

    return {
      devices: devices.map((d) => ({
        id: d.id,
        userId: d.userId,
        userName: d.user.fullName,
        username: d.user.username,
        userRole: d.user.role,
        userMobile: d.user.mobile || null,
        assignedProjects: d.user.assignedProjects
          .filter((ap) => ap.project.status === 'ACTIVE')
          .map((ap) => ({
            id: ap.project.id,
            projectCode: ap.project.projectCode,
            name: ap.project.name,
          })),
        deviceName: d.deviceName,
        deviceType: d.deviceType,
        os: d.os,
        fingerprint: d.fingerprint,
        ipAddress: d.ipAddress,
        location: d.location,
        status: d.status,
        approvedById: d.approvedById,
        approvedByName: d.approvedBy?.fullName || null,
        lastActiveAt: d.lastActiveAt.toISOString(),
        createdAt: d.createdAt.toISOString(),
      })),
    };
  });

  // Pre-login: Submit Device Approval Request (requires valid approvalChallengeToken from /login)
  app.post('/api/auth/devices/request-approval', { preHandler: deviceRequestRateLimiter }, async (request: FastifyRequest, reply: FastifyReply) => {
    const schema = z.object({
      approvalChallengeToken: z.string().min(10, 'Approval challenge token is required'),
      deviceName: z.string().min(1, 'Device name is required').max(120),
      deviceType: z.string().optional().default('WEB'),
      os: z.string().min(1, 'Operating system is required').max(80),
      fingerprint: z.string().min(4, 'Device fingerprint is required').max(160),
      location: z.string().optional(),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid device request payload' });
    }

    const challenge = verifyDeviceChallengeToken(parsed.data.approvalChallengeToken);
    if (!challenge || consumedChallengeNonces.has(challenge.nonce)) {
      return reply.status(401).send({ error: 'Login session expired. Please sign in again.' });
    }

    const user = await prisma.user.findUnique({
      where: { id: challenge.userId },
      select: { id: true, fullName: true, username: true, role: true, status: true, mobile: true },
    });
    if (!user || user.status !== 'ACTIVE') {
      return reply.status(403).send({ error: 'Account is inactive or unavailable.' });
    }

    const ipAddress = request.ip || null;
    const fp = parsed.data.fingerprint.trim();

    // Always set status to PENDING so every login request requires fresh Admin approval
    const device = await prisma.deviceSession.upsert({
      where: {
        userId_fingerprint: {
          userId: user.id,
          fingerprint: fp,
        },
      },
      update: {
        deviceName: parsed.data.deviceName.trim(),
        deviceType: parsed.data.deviceType.trim().toUpperCase(),
        os: parsed.data.os.trim(),
        ipAddress,
        location: parsed.data.location?.trim() || null,
        status: 'PENDING',
        approvedById: null,
        lastActiveAt: new Date(),
      },
      create: {
        userId: user.id,
        deviceName: parsed.data.deviceName.trim(),
        deviceType: parsed.data.deviceType.trim().toUpperCase(),
        os: parsed.data.os.trim(),
        fingerprint: fp,
        ipAddress,
        location: parsed.data.location?.trim() || null,
        status: 'PENDING',
      },
    });

    try {
      const admins = await prisma.user.findMany({
        where: { role: 'ADMIN', status: 'ACTIVE' },
        select: { id: true },
      });
      if (admins.length > 0) {
        await prisma.notification.createMany({
          data: admins.map((a) => ({
            recipientId: a.id,
            category: 'SECURITY',
            title: 'New Device Approval Request',
            message: `${user.fullName} (@${user.username}) requested login approval from ${device.deviceName} (${device.os}).`,
            deepLink: '/devices',
          })),
        });
      }
    } catch (err) {
      console.error('[Devices] Failed to notify admins:', err);
    }

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'REQUEST_DEVICE_APPROVAL',
      entityType: 'DEVICE_SESSION',
      entityId: device.id,
      newData: { deviceName: device.deviceName, deviceType: device.deviceType, os: device.os, status: 'PENDING' },
    });

    return {
      success: true,
      status: 'PENDING',
      deviceId: device.id,
    };
  });

  // Pre-login: Upload Profile Photo (authorized strictly by signed device approval challenge token)
  app.post(
    '/api/auth/devices/upload-avatar',
    { preHandler: deviceRequestRateLimiter, bodyLimit: 8 * 1024 * 1024 },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const schema = z.object({
        approvalChallengeToken: z.string().min(10, 'Approval challenge token is required'),
        mimeType: z.string().optional(),
        contentBase64: z.string().min(1, 'Image data is required'),
      });
      const parsed = schema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid avatar upload payload' });
      }
      const challenge = verifyDeviceChallengeToken(parsed.data.approvalChallengeToken);
      if (!challenge || consumedChallengeNonces.has(challenge.nonce)) {
        return reply.status(401).send({ error: 'Login challenge expired. Please sign in again.' });
      }
      const validated = validateAvatarPayload(parsed.data);
      if ('error' in validated) {
        return reply.status(400).send({ error: validated.error });
      }
      const existing = await prisma.user.findUnique({ where: { id: challenge.userId }, select: { id: true, avatarKey: true, status: true } });
      if (!existing || existing.status !== 'ACTIVE') {
        return reply.status(403).send({ error: 'Account is inactive.' });
      }
      const avatarKey = `avatars/${existing.id}_${Date.now()}.${validated.ext}`;
      await storageService.saveFile(avatarKey, validated.buffer);
      await prisma.user.update({ where: { id: existing.id }, data: { avatarKey } });
      if (existing.avatarKey && existing.avatarKey !== avatarKey) {
        void storageService.deleteFile(existing.avatarKey).catch(() => {});
      }
      return {
        success: true,
        avatarKey,
        avatarUrl: buildAvatarUrl({ id: existing.id, avatarKey }),
      };
    }
  );

  // Authenticated: Upload or replace own profile photo
  app.post(
    '/api/auth/avatar',
    { bodyLimit: 8 * 1024 * 1024 },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const user = await resolveUserFromRequest(request);
      if (!user) {
        return reply.status(401).send({ error: 'Authentication required.' });
      }
      const schema = z.object({
        mimeType: z.string().optional(),
        contentBase64: z.string().min(1, 'Image data is required'),
      });
      const parsed = schema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid avatar upload payload' });
      }
      const validated = validateAvatarPayload(parsed.data);
      if ('error' in validated) {
        return reply.status(400).send({ error: validated.error });
      }
      const existing = await prisma.user.findUnique({ where: { id: user.id }, select: { id: true, avatarKey: true } });
      if (!existing) {
        return reply.status(404).send({ error: 'User not found.' });
      }
      const avatarKey = `avatars/${existing.id}_${Date.now()}.${validated.ext}`;
      await storageService.saveFile(avatarKey, validated.buffer);
      await prisma.user.update({ where: { id: existing.id }, data: { avatarKey } });
      if (existing.avatarKey && existing.avatarKey !== avatarKey) {
        void storageService.deleteFile(existing.avatarKey).catch(() => {});
      }
      return {
        success: true,
        avatarKey,
        avatarUrl: buildAvatarUrl({ id: existing.id, avatarKey }),
      };
    }
  );

  // Serve profile photo bytes
  app.get('/api/auth/avatar/:userId', async (
    request: FastifyRequest<{ Params: { userId: string } }>,
    reply: FastifyReply
  ) => {
    const userId = (request.params.userId || '').trim();
    if (!userId) {
      return reply.status(400).send({ error: 'Invalid user ID.' });
    }
    const target = await prisma.user.findUnique({ where: { id: userId }, select: { avatarKey: true } });
    if (!target || !target.avatarKey) {
      return reply.status(404).send({ error: 'Profile photo not found.' });
    }
    const buf = await storageService.readFile(target.avatarKey);
    if (!buf) {
      return reply.status(404).send({ error: 'Profile photo file missing.' });
    }
    const ext = target.avatarKey.split('.').pop()?.toLowerCase();
    const contentType = ext === 'webp' ? 'image/webp' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : 'image/png';
    return reply
      .header('Content-Type', contentType)
      .header('Cache-Control', 'public, max-age=3600')
      .header('X-Content-Type-Options', 'nosniff')
      .send(buf);
  });

  // Pre-login: Poll Device Approval Status & exchange for JWT once Admin approves
  app.post('/api/auth/devices/poll-approval', { preHandler: devicePollRateLimiter }, async (request: FastifyRequest, reply: FastifyReply) => {
    const schema = z.object({
      approvalChallengeToken: z.string().min(10, 'Approval challenge token is required'),
      fingerprint: z.string().min(4, 'Device fingerprint is required').max(160),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid poll payload' });
    }

    const challenge = verifyDeviceChallengeToken(parsed.data.approvalChallengeToken);
    if (!challenge || consumedChallengeNonces.has(challenge.nonce)) {
      return reply.status(401).send({ error: 'Login challenge expired or already used. Please sign in again.' });
    }

    const device = await prisma.deviceSession.findUnique({
      where: {
        userId_fingerprint: {
          userId: challenge.userId,
          fingerprint: parsed.data.fingerprint.trim(),
        },
      },
    });

    if (!device) {
      return { status: 'NONE' };
    }
    if (device.status === 'PENDING') {
      return { status: 'PENDING' };
    }
    if (device.status === 'REVOKED') {
      return {
        status: 'REVOKED',
        error: 'Your device approval request was declined or revoked by Administrator.',
      };
    }

    // Must be approved after this login challenge was created
    if (device.updatedAt.getTime() < challenge.issuedAt) {
      return { status: 'PENDING' };
    }

    const user = await prisma.user.findUnique({
      where: { id: challenge.userId },
      include: {
        assignedProjects: {
          include: {
            project: {
              select: {
                id: true,
                projectCode: true,
                name: true,
                status: true,
                showPricingClientLeader: true,
                showPricingClientViewer: true,
                allowClientMeetings: true,
              },
            },
          },
        },
      },
    });

    if (!user || user.status !== 'ACTIVE') {
      return reply.status(403).send({ error: 'Account is inactive. Please contact your studio administrator.' });
    }

    const visibleProjects = user.assignedProjects;

    if (user.role !== 'ADMIN' && user.role !== 'STAFF' && visibleProjects.length === 0) {
      return reply.status(403).send({ error: 'No projects are assigned to your account.' });
    }

    // Single-use exchange: consume challenge nonce so it cannot be replayed
    markChallengeNonceConsumed(challenge.nonce);

    const token = generateSessionToken({
      id: user.id,
      role: user.role,
      deviceSessionId: device.id,
    });

    const canSeePricing = user.role === 'ADMIN'
      ? true
      : user.role === 'STAFF'
      ? false
      : visibleProjects.some(p =>
          user.role === 'CLIENT_LEADER' ? p.project.showPricingClientLeader : p.project.showPricingClientViewer
        );

    const canAccessMeetings = user.role === 'ADMIN'
      ? true
      : user.role === 'STAFF'
      ? false
      : visibleProjects.some(p => p.project.allowClientMeetings);

    return {
      status: 'TRUSTED',
      success: true,
      token,
      user: {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        role: user.role,
        isMainAdmin: isMainAdminAccount(user),
        mobile: user.mobile,
        email: user.email,
        avatarUrl: buildAvatarUrl(user),
        approvalPending: user.approvalPending,
        showPricing: canSeePricing,
        allowMeetings: canAccessMeetings,
        assignedProjects: visibleProjects.map(p => ({
          id: p.project.id,
          projectCode: p.project.projectCode,
          name: p.project.name,
        })),
      },
    };
  });

  // Register Current Device Session (Authenticated)
  app.post('/api/auth/devices/register', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }

    const schema = z.object({
      deviceName: z.string().min(1, 'Device name is required'),
      deviceType: z.string().optional().default('MOBILE'),
      os: z.string().min(1, 'Operating system is required'),
      fingerprint: z.string().min(4, 'Device fingerprint is required'),
      ipAddress: z.string().optional(),
      location: z.string().optional(),
    });

    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.errors[0]?.message || 'Invalid device registration payload' });
    }

    const existing = await prisma.deviceSession.findUnique({
      where: {
        userId_fingerprint: {
          userId: user.id,
          fingerprint: parsed.data.fingerprint,
        },
      },
    });

    const ipAddress = parsed.data.ipAddress || request.ip || null;

    const device = existing
      ? await prisma.deviceSession.update({
          where: { id: existing.id },
          data: {
            deviceName: parsed.data.deviceName.trim(),
            deviceType: parsed.data.deviceType.trim().toUpperCase(),
            os: parsed.data.os.trim(),
            ipAddress,
            location: parsed.data.location?.trim() || existing.location,
            lastActiveAt: new Date(),
          },
          include: {
            user: { select: { id: true, fullName: true, role: true } },
          },
        })
      : await prisma.deviceSession.create({
          data: {
            userId: user.id,
            deviceName: parsed.data.deviceName.trim(),
            deviceType: parsed.data.deviceType.trim().toUpperCase(),
            os: parsed.data.os.trim(),
            fingerprint: parsed.data.fingerprint.trim(),
            ipAddress,
            location: parsed.data.location?.trim() || null,
            status: 'PENDING',
          },
          include: {
            user: { select: { id: true, fullName: true, role: true } },
          },
        });

    if (!existing) {
      // Notify Admins of new pending hardware registration
      try {
        const admins = await prisma.user.findMany({
          where: { role: 'ADMIN', status: 'ACTIVE' },
          select: { id: true },
        });
        if (admins.length > 0) {
          await prisma.notification.createMany({
            data: admins.map((a) => ({
              recipientId: a.id,
              category: 'SECURITY',
              title: 'New Device Approval Request',
              message: `${user.fullName} registered ${device.deviceName} (${device.os}).`,
              deepLink: '/devices',
            })),
          });
        }
      } catch (err) {
        console.error('[Devices] Failed to notify admins:', err);
      }

      await recordAuditLog({
        actorId: user.id,
        actorName: user.fullName,
        actorRole: user.role,
        action: 'REGISTER_DEVICE',
        entityType: 'DEVICE_SESSION',
        entityId: device.id,
        newData: { deviceName: device.deviceName, deviceType: device.deviceType, os: device.os, status: device.status },
      });
    }

    return {
      success: true,
      device: {
        id: device.id,
        userId: device.userId,
        userName: device.user.fullName,
        userRole: device.user.role,
        deviceName: device.deviceName,
        deviceType: device.deviceType,
        os: device.os,
        fingerprint: device.fingerprint,
        ipAddress: device.ipAddress,
        location: device.location,
        status: device.status,
        lastActiveAt: device.lastActiveAt.toISOString(),
        createdAt: device.createdAt.toISOString(),
      },
    };
  });

  // Approve Device Session (Admin Only)
  app.post('/api/auth/devices/:id/approve', async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only Admins can approve device sessions.' });
    }

    const existing = await prisma.deviceSession.findUnique({ where: { id: request.params.id } });
    if (!existing) {
      return reply.status(404).send({ error: 'Device session not found.' });
    }

    const updated = await prisma.deviceSession.update({
      where: { id: existing.id },
      data: {
        status: 'TRUSTED',
        approvedById: user.id,
        lastActiveAt: new Date(),
      },
      include: {
        user: { select: { id: true, fullName: true, role: true } },
        approvedBy: { select: { id: true, fullName: true } },
      },
    });

    try {
      await prisma.notification.create({
        data: {
          recipientId: updated.userId,
          category: 'SECURITY',
          title: 'Device Approved',
          message: `Your device "${updated.deviceName}" is approved by ${user.fullName}. You can now log in to the studio portal.`,
          deepLink: '/devices',
        },
      });
    } catch (err) {
      console.error('[Devices] Failed to notify user on device approval:', err);
    }

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'APPROVE_DEVICE',
      entityType: 'DEVICE_SESSION',
      entityId: updated.id,
      oldData: { status: existing.status },
      newData: { status: updated.status, deviceName: updated.deviceName },
    });

    return {
      success: true,
      device: {
        id: updated.id,
        userId: updated.userId,
        userName: updated.user.fullName,
        userRole: updated.user.role,
        deviceName: updated.deviceName,
        deviceType: updated.deviceType,
        os: updated.os,
        fingerprint: updated.fingerprint,
        ipAddress: updated.ipAddress,
        location: updated.location,
        status: updated.status,
        approvedById: updated.approvedById,
        approvedByName: updated.approvedBy?.fullName || null,
        lastActiveAt: updated.lastActiveAt.toISOString(),
      },
    };
  });

  // Revoke Device Session (Admin Only)
  app.post('/api/auth/devices/:id/revoke', async (
    request: FastifyRequest<{ Params: { id: string } }>,
    reply: FastifyReply
  ) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Only Admins can revoke device sessions.' });
    }

    const existing = await prisma.deviceSession.findUnique({ where: { id: request.params.id } });
    if (!existing) {
      return reply.status(404).send({ error: 'Device session not found.' });
    }

    const updated = await prisma.deviceSession.update({
      where: { id: existing.id },
      data: {
        status: 'REVOKED',
        approvedById: user.id,
      },
      include: {
        user: { select: { id: true, fullName: true, role: true } },
        approvedBy: { select: { id: true, fullName: true } },
      },
    });

    try {
      await prisma.notification.create({
        data: {
          recipientId: updated.userId,
          category: 'SECURITY',
          title: 'Device Access Revoked',
          message: `Access for device "${updated.deviceName}" has been revoked by ${user.fullName}.`,
          deepLink: '/devices',
        },
      });
    } catch (err) {
      console.error('[Devices] Failed to notify user on device revocation:', err);
    }

    await recordAuditLog({
      actorId: user.id,
      actorName: user.fullName,
      actorRole: user.role,
      action: 'REVOKE_DEVICE',
      entityType: 'DEVICE_SESSION',
      entityId: updated.id,
      oldData: { status: existing.status },
      newData: { status: updated.status, deviceName: updated.deviceName },
    });

    return {
      success: true,
      device: {
        id: updated.id,
        userId: updated.userId,
        userName: updated.user.fullName,
        userRole: updated.user.role,
        deviceName: updated.deviceName,
        deviceType: updated.deviceType,
        os: updated.os,
        fingerprint: updated.fingerprint,
        ipAddress: updated.ipAddress,
        location: updated.location,
        status: updated.status,
        approvedById: updated.approvedById,
        approvedByName: updated.approvedBy?.fullName || null,
        lastActiveAt: updated.lastActiveAt.toISOString(),
      },
    };
  });
}
