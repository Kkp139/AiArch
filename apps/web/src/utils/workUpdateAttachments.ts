import { formatAttachmentSize } from './announcementAttachments';
import { resolveAuthHeaders, type AuthHeadersInput } from '../components/mobile/mobileAuth';

export const MAX_WORK_UPDATE_ATTACHMENTS = 5;
export const MAX_WORK_UPDATE_ATTACHMENT_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
export const ALLOWED_WORK_UPDATE_ACCEPT = '.pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg';

export { formatAttachmentSize, formatAttachmentSize as formatAttachmentBytes };

export interface WorkUpdateAttachment {
  key: string;
  name: string;
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg';
  sizeBytes: number;
}

export function normalizeScopedAttachments(
  raw: unknown,
  allowedPrefix: string
): WorkUpdateAttachment[] {
  if (!Array.isArray(raw)) return [];
  const result: WorkUpdateAttachment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.key !== 'string' || !obj.key.startsWith(allowedPrefix)) continue;
    const lowerKey = obj.key.toLowerCase();
    const mimeType: WorkUpdateAttachment['mimeType'] =
      obj.mimeType === 'application/pdf' || obj.mimeType === 'image/png' || obj.mimeType === 'image/jpeg'
        ? obj.mimeType
        : lowerKey.endsWith('.pdf')
          ? 'application/pdf'
          : lowerKey.endsWith('.png')
            ? 'image/png'
            : 'image/jpeg';
    const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : 'Attachment';
    const sizeBytes = typeof obj.sizeBytes === 'number' && obj.sizeBytes > 0 ? obj.sizeBytes : 0;
    result.push({ key: obj.key, name, mimeType, sizeBytes });
    if (result.length >= MAX_WORK_UPDATE_ATTACHMENTS) break;
  }
  return result;
}

export function normalizeWorkUpdateAttachments(raw: unknown): WorkUpdateAttachment[] {
  return normalizeScopedAttachments(raw, 'daily-updates/');
}

export function normalizeTargetAttachments(raw: unknown): WorkUpdateAttachment[] {
  return normalizeScopedAttachments(raw, 'targets/');
}

export function validateWorkUpdateAttachmentFile(file: File): string | null {
  const lower = (file.name || '').toLowerCase();
  const validExt =
    lower.endsWith('.pdf') || lower.endsWith('.png') || lower.endsWith('.jpg') || lower.endsWith('.jpeg');
  if (!validExt) {
    return `"${file.name}" is not supported. Only PDF, PNG, JPG, and JPEG files are allowed.`;
  }
  if (file.size <= 0) {
    return `"${file.name}" is empty (0 KB) and cannot be uploaded.`;
  }
  if (file.size > MAX_WORK_UPDATE_ATTACHMENT_SIZE_BYTES) {
    return `"${file.name}" exceeds the 10 MB maximum file size limit.`;
  }
  return null;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Unable to read "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

async function uploadImageOrPdfToEndpoint(
  endpoint: string,
  file: File,
  headers?: AuthHeadersInput,
): Promise<WorkUpdateAttachment> {
  const validationError = validateWorkUpdateAttachmentFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const contentBase64 = await readFileAsBase64(file);
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: resolveAuthHeaders(headers, true),
    body: JSON.stringify({
      filename: file.name,
      mimeType: file.type || undefined,
      contentBase64,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.attachment) {
    throw new Error(data?.error || `Failed to upload "${file.name}".`);
  }
  return data.attachment as WorkUpdateAttachment;
}

function buildScopedAttachmentUrl(endpoint: string, key: string, download = false): string {
  const params = new URLSearchParams({ key });
  if (download) params.set('download', '1');
  return `${endpoint}?${params.toString()}`;
}

export async function uploadWorkUpdateAttachment(
  file: File,
  headers?: AuthHeadersInput,
): Promise<WorkUpdateAttachment> {
  return uploadImageOrPdfToEndpoint('/api/attendance/daily-update/upload', file, headers);
}

export function buildWorkUpdateFileUrl(key: string, download = false): string {
  return buildScopedAttachmentUrl('/api/attendance/daily-update/file', key, download);
}

export async function uploadTargetAttachment(
  file: File,
  headers?: AuthHeadersInput,
): Promise<WorkUpdateAttachment> {
  return uploadImageOrPdfToEndpoint('/api/targets/upload', file, headers);
}

export function buildTargetFileUrl(key: string, download = false): string {
  return buildScopedAttachmentUrl('/api/targets/file', key, download);
}
