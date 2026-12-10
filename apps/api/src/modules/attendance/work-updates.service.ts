import {
  MAX_ATTACHMENT_SIZE_BYTES,
  resolveAllowedAttachmentMime,
  type StoredAttachment,
} from '../announcements/announcements.service';

export const MAX_WORK_UPDATE_ATTACHMENTS = 5;
export { MAX_ATTACHMENT_SIZE_BYTES, resolveAllowedAttachmentMime };
export type { StoredAttachment };

/**
 * Validates an uploaded storage key for daily work updates to ensure it belongs
 * to the daily-updates namespace and contains no path traversal or external URLs.
 */
export function isValidWorkUpdateFileKey(key: unknown): key is string {
  if (typeof key !== 'string') return false;
  const trimmed = key.trim();
  if (!trimmed.startsWith('daily-updates/')) return false;
  if (trimmed.includes('..') || trimmed.includes('\\')) return false;
  if (/^https?:\/\//i.test(trimmed) || /^data:/i.test(trimmed)) return false;
  return resolveAllowedAttachmentMime(trimmed) !== null;
}

/**
 * Normalizes stored daily work update attachments on read, stripping invalid entries.
 */
export function sanitizeWorkUpdateAttachments(raw: unknown): StoredAttachment[] {
  if (!Array.isArray(raw)) return [];
  const result: StoredAttachment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (!isValidWorkUpdateFileKey(obj.key)) continue;
    const mimeType = resolveAllowedAttachmentMime(obj.key) || 'application/octet-stream';
    const name =
      typeof obj.name === 'string' && obj.name.trim()
        ? obj.name.trim()
        : obj.key.split('/').pop() || 'Attachment';
    const sizeBytes = typeof obj.sizeBytes === 'number' && obj.sizeBytes > 0 ? obj.sizeBytes : 0;
    result.push({ key: obj.key, name, mimeType, sizeBytes });
    if (result.length >= MAX_WORK_UPDATE_ATTACHMENTS) break;
  }
  return result;
}

export interface DailyWorkUpdateDto {
  userId: string;
  projectId: string;
  attendanceId: string;
  workSummary: string;
  scheduledSlot: string;
}

export class WorkUpdatesService {
  private updates: DailyWorkUpdateDto[] = [];

  submitUpdate(update: DailyWorkUpdateDto) {
    this.updates.push(update);
    return {
      success: true,
      message: 'Daily work update submitted successfully.',
      update,
    };
  }

  getSubmittedSlotsForSession(attendanceId: string): string[] {
    return this.updates
      .filter(u => u.attendanceId === attendanceId)
      .map(u => u.scheduledSlot);
  }
}

export const workUpdatesService = new WorkUpdatesService();
