// Pure business-logic helpers for Announcements & Studio Policies.
// Parameter types use `string` so this module works regardless of which
// @prisma/client version (or mock) supplies the enum values to callers.

const UR = {
  ADMIN: 'ADMIN',
  STAFF: 'STAFF',
  CLIENT_LEADER: 'CLIENT_LEADER',
  CLIENT_VIEWER: 'CLIENT_VIEWER',
  AGENCY: 'AGENCY',
} as const;

const AA = {
  ALL: 'ALL',
  STAFF: 'STAFF',
  CLIENT_LEADERS: 'CLIENT_LEADERS',
  CLIENT_VIEWERS: 'CLIENT_VIEWERS',
  AGENCIES: 'AGENCIES',
} as const;

/**
 * Normalizes single or multi-select audience inputs into a canonical list and primary enum.
 */
export function normalizeAnnouncementAudiences(
  audience?: string,
  audiences?: unknown
): { primary: 'ALL' | 'STAFF' | 'CLIENT_LEADERS' | 'CLIENT_VIEWERS'; list: string[] } {
  const valid = new Set(['ALL', 'STAFF', 'CLIENT_LEADERS', 'CLIENT_VIEWERS', 'AGENCIES']);
  const prismaAudiences = new Set(['ALL', 'STAFF', 'CLIENT_LEADERS', 'CLIENT_VIEWERS']);
  let rawList: string[] = [];

  if (Array.isArray(audiences)) {
    rawList = audiences.map((v) => String(v)).filter((v) => valid.has(v));
  }
  if (rawList.length === 0 && audience && valid.has(audience)) {
    rawList = [audience];
  }
  if (rawList.length === 0 || rawList.includes(AA.ALL)) {
    return { primary: 'ALL', list: [AA.ALL] };
  }

  const deduped = Array.from(new Set(rawList));
  if (
    deduped.includes(AA.STAFF) &&
    deduped.includes(AA.CLIENT_LEADERS) &&
    deduped.includes(AA.CLIENT_VIEWERS) &&
    deduped.includes(AA.AGENCIES)
  ) {
    return { primary: 'ALL', list: [AA.ALL] };
  }

  const primaryCandidate = deduped.find((v) => prismaAudiences.has(v)) ?? AA.CLIENT_VIEWERS;
  return {
    primary: primaryCandidate as 'ALL' | 'STAFF' | 'CLIENT_LEADERS' | 'CLIENT_VIEWERS',
    list: deduped,
  };
}

/**
 * Normalizes project IDs for project-scoped announcements.
 * Returns a deduplicated list of non-empty trimmed project IDs (empty = studio-wide).
 */
export function normalizeAnnouncementProjectIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const cleaned = raw
    .filter((v): v is string => typeof v === 'string')
    .map((v) => v.trim())
    .filter((v) => v.length > 0);
  return Array.from(new Set(cleaned));
}

/**
 * Checks if a user's role (and project assignments when scoped) grants access to an announcement.
 * Admin accounts can read all announcements regardless of audience or project scope.
 */
export function canUserReadAnnouncement(
  userRole: string,
  primaryAudience: string,
  audiencesJson?: unknown,
  projectIdsJson?: unknown,
  userProjectIds?: string[],
): boolean {
  if (userRole === UR.ADMIN) return true;
  const list = Array.isArray(audiencesJson) && audiencesJson.length > 0 ? audiencesJson.map(String) : [primaryAudience];
  const roleMatches =
    list.includes(AA.ALL) ||
    (list.includes(AA.STAFF) && userRole === UR.STAFF) ||
    (list.includes(AA.CLIENT_LEADERS) && userRole === UR.CLIENT_LEADER) ||
    (list.includes(AA.CLIENT_VIEWERS) && userRole === UR.CLIENT_VIEWER) ||
    (list.includes(AA.AGENCIES) && userRole === UR.AGENCY);
  if (!roleMatches) return false;

  const scopedProjectIds = normalizeAnnouncementProjectIds(projectIdsJson);
  if (scopedProjectIds.length > 0) {
    if (userRole === UR.STAFF && (!userProjectIds || userProjectIds.length === 0)) {
      return true;
    }
    return (userProjectIds || []).some((pid) => scopedProjectIds.includes(pid));
  }
  return true;
}

/**
 * Returns audience filters applicable for a given user role.
 */
export function getAudiencesForRole(role: string): string[] {
  if (role === UR.ADMIN) {
    return [AA.ALL, AA.STAFF, AA.CLIENT_LEADERS, AA.CLIENT_VIEWERS, AA.AGENCIES];
  }
  if (role === UR.STAFF) {
    return [AA.ALL, AA.STAFF];
  }
  if (role === UR.CLIENT_LEADER) {
    return [AA.ALL, AA.CLIENT_LEADERS];
  }
  if (role === UR.CLIENT_VIEWER) {
    return [AA.ALL, AA.CLIENT_VIEWERS];
  }
  if (role === UR.AGENCY) {
    return [AA.ALL, AA.AGENCIES];
  }
  return [AA.ALL];
}

export const MAX_ANNOUNCEMENT_ATTACHMENTS = 5;
export const MAX_ATTACHMENT_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_ATTACHMENT_EXTENSIONS = ['.pdf', '.png', '.jpg', '.jpeg'] as const;
export const ALLOWED_ATTACHMENT_MIMES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
] as const;

export interface StoredAttachment {
  key: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
}

/**
 * Resolves a safe MIME type for an allowed announcement/policy attachment extension.
 * Returns null if the extension is not permitted.
 */
export function resolveAllowedAttachmentMime(filename: string, providedMime?: string): string | null {
  const lower = (filename || '').trim().toLowerCase();
  const dotIdx = lower.lastIndexOf('.');
  const ext = dotIdx >= 0 ? lower.slice(dotIdx) : '';

  if (ext === '.pdf') {
    if (providedMime && providedMime.toLowerCase() !== 'application/pdf') return null;
    return 'application/pdf';
  }
  if (ext === '.png') {
    if (providedMime && providedMime.toLowerCase() !== 'image/png') return null;
    return 'image/png';
  }
  if (ext === '.jpg' || ext === '.jpeg') {
    const mime = providedMime?.toLowerCase();
    if (mime && mime !== 'image/jpeg' && mime !== 'image/jpg') return null;
    return 'image/jpeg';
  }
  return null;
}

/**
 * Validates an uploaded storage key to ensure it belongs to the announcements namespace
 * and contains no path traversal or external URL schemes.
 */
export function isValidAnnouncementFileKey(key: unknown): key is string {
  if (typeof key !== 'string') return false;
  const trimmed = key.trim();
  if (!trimmed.startsWith('announcements/')) return false;
  if (trimmed.includes('..') || trimmed.includes('\\')) return false;
  if (/^https?:\/\//i.test(trimmed) || /^data:/i.test(trimmed)) return false;
  return resolveAllowedAttachmentMime(trimmed) !== null;
}

/**
 * Filters and normalizes stored attachments on read, stripping any legacy external URLs.
 */
export function sanitizeStoredAttachments(raw: unknown): StoredAttachment[] {
  if (!Array.isArray(raw)) return [];
  const result: StoredAttachment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (!isValidAnnouncementFileKey(obj.key)) continue;
    const mimeType = resolveAllowedAttachmentMime(obj.key) || 'application/octet-stream';
    const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : obj.key.split('/').pop() || 'Attachment';
    const sizeBytes = typeof obj.sizeBytes === 'number' && obj.sizeBytes > 0 ? obj.sizeBytes : 0;
    result.push({ key: obj.key, name, mimeType, sizeBytes });
    if (result.length >= MAX_ANNOUNCEMENT_ATTACHMENTS) break;
  }
  return result;
}
