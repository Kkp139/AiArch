import { FastifyRequest, FastifyReply } from 'fastify';
import crypto from 'crypto';
import { prisma } from './prisma';
import { UserRole } from '@prisma/client';

const RAW_JWT_SECRET = process.env.JWT_SECRET;
if (process.env.NODE_ENV === 'production') {
  const trimmedLen = RAW_JWT_SECRET?.trim().length ?? 0;
  if (!RAW_JWT_SECRET || trimmedLen < 16) {
    throw new Error('FATAL: JWT_SECRET must be set and at least 16 characters in production.');
  }
  if (trimmedLen < 32) {
    console.warn('WARNING: JWT_SECRET is shorter than 32 characters in production; consider rotating to a 32+ character secret.');
  }
}
const JWT_SECRET = RAW_JWT_SECRET || 'pronex-archai-super-secret-key-2026';

const CREDENTIAL_SECRET = process.env.CREDENTIAL_ENC_KEY || JWT_SECRET;
const CREDENTIAL_KEY = crypto.createHash('sha256').update(`${CREDENTIAL_SECRET}:ab-cred-v1`).digest();
const LEGACY_CREDENTIAL_KEY =
  process.env.CREDENTIAL_ENC_KEY && process.env.CREDENTIAL_ENC_KEY !== JWT_SECRET
    ? crypto.createHash('sha256').update(`${JWT_SECRET}:ab-cred-v1`).digest()
    : null;
export const ENC_CRED_PREFIX = 'ENC_CRED_V1:';

export const SESSION_TTL_ADMIN_MS = 30 * 86400 * 1000;
export const SESSION_TTL_USER_MS = 7 * 86400 * 1000;

export function encryptCredential(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', CREDENTIAL_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_CRED_PREFIX}${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

function decryptWithKey(body: string, key: Buffer): string {
  const [ivB64, tagB64, dataB64] = body.split('.');
  if (!ivB64 || !tagB64 || !dataB64) {
    throw new Error('Malformed encrypted credential');
  }
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(ivB64, 'base64url')
  );
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64url')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function decryptCredential(stored?: string | null): string | null {
  if (!stored || !stored.startsWith(ENC_CRED_PREFIX)) return null;
  const body = stored.slice(ENC_CRED_PREFIX.length);
  try {
    return decryptWithKey(body, CREDENTIAL_KEY);
  } catch {
    if (LEGACY_CREDENTIAL_KEY) {
      try {
        return decryptWithKey(body, LEGACY_CREDENTIAL_KEY);
      } catch {
        return null;
      }
    }
    return null;
  }
}

export function generateDeviceChallengeToken(userId: string, nonce: string, ttlMinutes = 15): string {
  const issuedAt = Date.now();
  const expiresAt = issuedAt + ttlMinutes * 60 * 1000;
  const payload = `${userId}:${nonce}:${issuedAt}:${expiresAt}`;
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(`devchal:${payload}`).digest('hex');
  return `devchal_${Buffer.from(payload).toString('base64url')}.${sig}`;
}

export function verifyDeviceChallengeToken(
  token: string
): { userId: string; nonce: string; issuedAt: number } | null {
  if (!token || !token.startsWith('devchal_') || !token.includes('.')) return null;
  try {
    const withoutPrefix = token.slice(8);
    const [b64Payload, sig] = withoutPrefix.split('.');
    if (!b64Payload || !sig) return null;
    const payload = Buffer.from(b64Payload, 'base64url').toString('utf8');
    const expectedSig = crypto.createHmac('sha256', JWT_SECRET).update(`devchal:${payload}`).digest('hex');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
    const [userId, nonce, issuedAtStr, expiresAtStr] = payload.split(':');
    const issuedAt = Number(issuedAtStr);
    const expiresAt = Number(expiresAtStr);
    if (!userId || !nonce || !Number.isFinite(issuedAt) || !Number.isFinite(expiresAt)) return null;
    if (Date.now() > expiresAt) return null;
    return { userId, nonce, issuedAt };
  } catch {
    return null;
  }
}

export interface AuthenticatedUser {
  id: string;
  username: string;
  fullName: string;
  role: UserRole;
  mobile?: string | null;
  email?: string | null;
  status: string;
  approvalPending?: boolean;
  assignedProjects: Array<{
    id: string;
    projectId: string;
    project: {
      id: string;
      projectCode: string;
      name: string;
      status: string;
      showPricingClientLeader: boolean;
      showPricingClientViewer: boolean;
      allowClientMeetings: boolean;
      allowClientDownloads: string;
    };
  }>;
}

// Generate signed authentication session token (optionally bound to a DeviceSession)
export function generateSessionToken(user: { id: string; role: string; deviceSessionId?: string }): string {
  const payload = user.deviceSessionId
    ? `${user.id}:${user.role}:${Date.now()}:${user.deviceSessionId}`
    : `${user.id}:${user.role}:${Date.now()}`;
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(payload).digest('hex');
  return `auth_${Buffer.from(payload).toString('base64url')}.${sig}`;
}

export function extractSessionDeviceId(request: FastifyRequest): string | null {
  const authHeader = request.headers.authorization;
  if (!authHeader) return null;
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token.startsWith('auth_') || !token.includes('.')) return null;
  try {
    const [b64Payload, sig] = token.slice(5).split('.');
    if (!b64Payload || !sig) return null;
    const payload = Buffer.from(b64Payload, 'base64url').toString('utf8');
    const expectedSig = crypto.createHmac('sha256', JWT_SECRET).update(payload).digest('hex');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
    const parts = payload.split(':');
    return parts[3] || null;
  } catch {
    return null;
  }
}

export interface VerifiedSessionPayload {
  userId: string;
  role: string;
  issuedAt: number;
  deviceSessionId: string | null;
}

/**
 * Verify an HMAC-signed `auth_` session token and enforce role-based TTL
 * (30 days for ADMIN, 7 days for non-ADMIN).
 */
export function verifySessionTokenPayload(token: string): VerifiedSessionPayload | null {
  if (!token || !token.startsWith('auth_') || !token.includes('.')) return null;
  try {
    const withoutPrefix = token.slice(5);
    const [b64Payload, sig] = withoutPrefix.split('.');
    if (!b64Payload || !sig) return null;

    const payload = Buffer.from(b64Payload, 'base64url').toString('utf8');
    const expectedSig = crypto.createHmac('sha256', JWT_SECRET).update(payload).digest('hex');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }

    const [userId, role, tsStr, deviceSessionId] = payload.split(':');
    const issuedAt = Number(tsStr);
    if (!userId || !role || !Number.isFinite(issuedAt) || issuedAt <= 0) {
      return null;
    }

    const maxAgeMs = role === 'ADMIN' ? SESSION_TTL_ADMIN_MS : SESSION_TTL_USER_MS;
    if (Date.now() - issuedAt > maxAgeMs) {
      return null;
    }

    return {
      userId,
      role,
      issuedAt,
      deviceSessionId: deviceSessionId || null,
    };
  } catch {
    return null;
  }
}

// Resolve user from authorization header
export async function resolveUserFromRequest(request: FastifyRequest): Promise<AuthenticatedUser | null> {
  const authHeader = request.headers.authorization;
  if (!authHeader) return null;

  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) return null;

  try {
    let targetUserId: string | null = null;
    let tokenDeviceSessionId: string | null = null;

    // 1. Check if token is signed: auth_<b64payload>.<sig>
    if (token.startsWith('auth_')) {
      const verified = verifySessionTokenPayload(token);
      if (!verified) return null;
      targetUserId = verified.userId;
      tokenDeviceSessionId = verified.deviceSessionId;
    }

    // 2 & 3. Legacy / mock fallbacks are STRICTLY gated behind NODE_ENV === 'test'
    if (!targetUserId && process.env.NODE_ENV === 'test') {
      // 2. Legacy / structured token fallback: jwt_session_<role>_<userId>_<ts> or jwt_session_<userId>_<ts>
      if (token.startsWith('jwt_session_')) {
        const parts = token.split('_');
        // Look for a UUID among parts
        const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        const foundUuid = parts.find(p => uuidRegex.test(p));
        if (foundUuid) {
          targetUserId = foundUuid;
        }
      }

      // 3. Dev / testing role token fallback (mock tokens, dev sessions, test tokens)
      if (!targetUserId) {
        const lower = token.toLowerCase();
        if (lower.includes('admin')) {
          const adminUser = await prisma.user.findFirst({
            where: { role: 'ADMIN', status: 'ACTIVE' },
            include: { assignedProjects: { include: { project: true } } },
          });
          if (adminUser) return adminUser as AuthenticatedUser;
          return {
            id: 'mock-admin-id',
            username: 'admin',
            fullName: 'Admin User',
            role: 'ADMIN',
            status: 'ACTIVE',
            assignedProjects: [],
          } as unknown as AuthenticatedUser;
        }

        if (lower.includes('staff')) {
          const staffUser = await prisma.user.findFirst({
            where: { role: 'STAFF', status: 'ACTIVE' },
            include: { assignedProjects: { include: { project: true } } },
          });
          if (staffUser) return staffUser as AuthenticatedUser;
          return {
            id: 'mock-staff-id',
            username: 'staff',
            fullName: 'Staff User',
            role: 'STAFF',
            status: 'ACTIVE',
            assignedProjects: [],
          } as unknown as AuthenticatedUser;
        }

        if (lower.includes('viewer')) {
          const viewerUser = await prisma.user.findFirst({
            where: { role: 'CLIENT_VIEWER', status: 'ACTIVE' },
            include: { assignedProjects: { include: { project: true } } },
          });
          if (viewerUser) return viewerUser as AuthenticatedUser;
          return {
            id: 'mock-viewer-id',
            username: 'client_viewer',
            fullName: 'Client Viewer',
            role: 'CLIENT_VIEWER',
            status: 'ACTIVE',
            assignedProjects: [],
          } as unknown as AuthenticatedUser;
        }

        if (lower.includes('agency')) {
          const agencyUser = await prisma.user.findFirst({
            where: { role: 'AGENCY', status: 'ACTIVE' },
            include: { assignedProjects: { include: { project: true } } },
          });
          if (agencyUser) return agencyUser as AuthenticatedUser;
          return {
            id: 'mock-agency-id',
            username: 'agency',
            fullName: 'Agency User',
            role: 'AGENCY',
            status: 'ACTIVE',
            assignedProjects: [],
          } as unknown as AuthenticatedUser;
        }

        if (lower.includes('leader')) {
          const leaderUser = await prisma.user.findFirst({
            where: { role: 'CLIENT_LEADER', status: 'ACTIVE' },
            include: { assignedProjects: { include: { project: true } } },
          });
          if (leaderUser) return leaderUser as AuthenticatedUser;
          return {
            id: 'mock-leader-id',
            username: 'client_leader',
            fullName: 'Client Leader',
            role: 'CLIENT_LEADER',
            status: 'ACTIVE',
            assignedProjects: [],
          } as unknown as AuthenticatedUser;
        }
      }
    }

    if (!targetUserId) return null;

    const user = await prisma.user.findUnique({
      where: { id: targetUserId },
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
                allowClientDownloads: true,
              },
            },
          },
        },
      },
    });

    if (!user || user.status !== 'ACTIVE') return null;

    // If token is bound to a DeviceSession (all non-Admin logins), verify it is still TRUSTED
    if (tokenDeviceSessionId && user.role !== 'ADMIN') {
      const ds = await prisma.deviceSession.findUnique({
        where: { id: tokenDeviceSessionId },
        select: { userId: true, status: true },
      });
      if (!ds || ds.userId !== user.id || ds.status !== 'TRUSTED') {
        return null;
      }
    }

    return user as AuthenticatedUser;
  } catch (err) {
    return null;
  }
}

// Fastify preHandler: Require valid authenticated session (Returns 401 if unauthorized)
export async function authenticate(request: FastifyRequest, reply: FastifyReply): Promise<AuthenticatedUser | void> {
  const user = await resolveUserFromRequest(request);
  if (!user) {
    reply.status(401).send({ error: 'Authentication required. Please sign in to access this resource.' });
    return;
  }
  (request as any).user = user;
  return user;
}

// Fastify preHandler factory: Require specific roles (Returns 403 if forbidden)
export function requireRoles(...allowedRoles: UserRole[]) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    let user = (request as any).user as AuthenticatedUser | undefined;
    if (!user) {
      const resolved = await resolveUserFromRequest(request);
      if (!resolved) {
        return reply.status(401).send({ error: 'Authentication required. Please sign in to access this resource.' });
      }
      user = resolved;
      (request as any).user = resolved;
    }

    if (!allowedRoles.includes(user.role)) {
      return reply.status(403).send({
        error: `Access denied: Insufficient privileges. Required role: ${allowedRoles.join(', ')}`,
      });
    }
  };
}

// Helper: Check if user has access to project (ADMIN, unassigned STAFF = All Projects, or assigned projects including INACTIVE for read-only Completed view)
export function userHasProjectAccess(user: AuthenticatedUser, projectIdOrCode: string): boolean {
  if (user.role === 'ADMIN') return true;
  if (user.role === 'STAFF' && user.assignedProjects.length === 0) return true;
  return user.assignedProjects.some(
    ap =>
      ap.projectId === projectIdOrCode || ap.project.id === projectIdOrCode || ap.project.projectCode === projectIdOrCode
  );
}
