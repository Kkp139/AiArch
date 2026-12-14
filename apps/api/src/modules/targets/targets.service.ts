// Pure business-logic helpers for Staff Targets.
// Parameter types use `string` so this module works regardless of which
// @prisma/client version (or mock) supplies the enum values to callers.

import {
  MAX_ATTACHMENT_SIZE_BYTES,
  resolveAllowedAttachmentMime,
  type StoredAttachment,
} from '../announcements/announcements.service';

export const MAX_TARGET_ATTACHMENTS = 5;
export const MAX_TARGET_ATTACHMENT_SIZE_BYTES = MAX_ATTACHMENT_SIZE_BYTES; // 10 MB

export type TargetAttachment = StoredAttachment;

/**
 * Validates an uploaded storage key for staff target attachments to ensure it
 * belongs to the targets namespace and contains no path traversal or external URLs.
 */
export function isValidTargetFileKey(key: unknown): key is string {
  if (typeof key !== 'string') return false;
  const trimmed = key.trim();
  if (!trimmed.startsWith('targets/')) return false;
  if (trimmed.includes('..') || trimmed.includes('\\')) return false;
  if (/^https?:\/\//i.test(trimmed) || /^data:/i.test(trimmed)) return false;
  const baseName = trimmed.split('/').pop() || '';
  if (!baseName || baseName.startsWith('.')) return false;
  return resolveAllowedAttachmentMime(trimmed) !== null;
}

/**
 * Normalizes and validates target attachments (PDF/PNG/JPG/JPEG, > 0 and <= 10 MB, max 5).
 * When `ownerUserId` is provided, also enforces that each key starts with `targets/${ownerUserId}/`.
 */
export function sanitizeTargetAttachments(raw: unknown, ownerUserId?: string): TargetAttachment[] {
  if (!Array.isArray(raw)) return [];
  const result: TargetAttachment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (!isValidTargetFileKey(obj.key)) continue;
    const trimmedKey = obj.key.trim();
    if (ownerUserId && !trimmedKey.startsWith(`targets/${ownerUserId}/`)) continue;

    const providedMime = typeof obj.mimeType === 'string' ? obj.mimeType : undefined;
    const mimeType = resolveAllowedAttachmentMime(trimmedKey, providedMime);
    if (!mimeType) continue;

    const sizeBytes = typeof obj.sizeBytes === 'number' && Number.isFinite(obj.sizeBytes) ? obj.sizeBytes : 0;
    if (sizeBytes <= 0 || sizeBytes > MAX_TARGET_ATTACHMENT_SIZE_BYTES) continue;

    const name =
      typeof obj.name === 'string' && obj.name.trim()
        ? obj.name.trim()
        : trimmedKey.split('/').pop() || 'Attachment';

    result.push({ key: trimmedKey, name, mimeType, sizeBytes });
    if (result.length >= MAX_TARGET_ATTACHMENTS) break;
  }
  return result;
}

const TS = {
  PENDING: 'PENDING',
  IN_PROGRESS: 'IN_PROGRESS',
  SUBMITTED: 'SUBMITTED',
  COMPLETED: 'COMPLETED',
  OVERDUE: 'OVERDUE',
} as const;

const UR = {
  ADMIN: 'ADMIN',
  STAFF: 'STAFF',
  CLIENT_LEADER: 'CLIENT_LEADER',
  CLIENT_VIEWER: 'CLIENT_VIEWER',
  AGENCY: 'AGENCY',
} as const;

/**
 * Dynamically computes target status, ensuring that overdue targets
 * are accurately represented when due date passes before completion.
 */
export function computeEffectiveTargetStatus(status: string, dueDate: Date): string {
  if (status === TS.COMPLETED) {
    return TS.COMPLETED;
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const due = new Date(dueDate);
  due.setHours(0, 0, 0, 0);

  if (due.getTime() < today.getTime()) {
    return TS.OVERDUE;
  }

  return status;
}

/**
 * Validates target status transition based on actor role.
 * Rule (Master Spec Section 10.2): Staff marks work complete and submits it for Admin review.
 * It becomes Completed ONLY after Admin approval. Staff cannot approve their own targets.
 */
export function validateTargetStatusTransition(
  userRole: string,
  currentStatus: string,
  targetStatus: string
): { allowed: boolean; error?: string } {
  // Clients are never permitted to touch targets
  if (userRole === UR.CLIENT_LEADER || userRole === UR.CLIENT_VIEWER || userRole === UR.AGENCY) {
    return { allowed: false, error: 'Access denied: Clients cannot access staff productivity targets.' };
  }

  // Admin can perform all valid status transitions
  if (userRole === UR.ADMIN) {
    return { allowed: true };
  }

  // Staff transitions
  if (userRole === UR.STAFF) {
    // Staff CANNOT approve their own target to COMPLETED
    if (targetStatus === TS.COMPLETED) {
      return {
        allowed: false,
        error: 'Access denied: Staff members cannot approve their own completed targets. Submission for Admin review is required.',
      };
    }

    // Staff can start a target (PENDING -> IN_PROGRESS)
    if (currentStatus === TS.PENDING && targetStatus === TS.IN_PROGRESS) {
      return { allowed: true };
    }

    // Staff can submit for review (PENDING, IN_PROGRESS, or OVERDUE -> SUBMITTED)
    if (
      (currentStatus === TS.PENDING || currentStatus === TS.IN_PROGRESS || currentStatus === TS.OVERDUE) &&
      targetStatus === TS.SUBMITTED
    ) {
      return { allowed: true };
    }

    return {
      allowed: false,
      error: `Invalid status transition from ${currentStatus} to ${targetStatus} for Staff role.`,
    };
  }

  return { allowed: false, error: 'Unauthorized role.' };
}
