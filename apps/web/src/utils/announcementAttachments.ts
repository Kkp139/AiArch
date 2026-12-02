export const MAX_ANNOUNCEMENT_ATTACHMENTS = 5;
export const MAX_ATTACHMENT_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
export const ALLOWED_ATTACHMENT_ACCEPT = '.pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg';

export interface StoredAnnouncementAttachment {
  key: string;
  name: string;
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg';
  sizeBytes: number;
}

/**
 * Normalizes stored attachments from the API, strictly excluding any legacy external URLs.
 */
export function normalizeStoredAttachments(raw: unknown): StoredAnnouncementAttachment[] {
  if (!Array.isArray(raw)) return [];
  const result: StoredAnnouncementAttachment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.key !== 'string' || !obj.key.startsWith('announcements/')) continue;
    const mimeType =
      obj.mimeType === 'application/pdf' || obj.mimeType === 'image/png' || obj.mimeType === 'image/jpeg'
        ? obj.mimeType
        : obj.key.toLowerCase().endsWith('.pdf')
          ? 'application/pdf'
          : obj.key.toLowerCase().endsWith('.png')
            ? 'image/png'
            : 'image/jpeg';
    const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : 'Attachment';
    const sizeBytes = typeof obj.sizeBytes === 'number' && obj.sizeBytes > 0 ? obj.sizeBytes : 0;
    result.push({ key: obj.key, name, mimeType, sizeBytes });
    if (result.length >= MAX_ANNOUNCEMENT_ATTACHMENTS) break;
  }
  return result;
}

export function formatAttachmentSize(sizeBytes?: number): string {
  if (!sizeBytes || sizeBytes <= 0) return '';
  if (sizeBytes < 1024) return `${sizeBytes} B`;
  if (sizeBytes < 1024 * 1024) return `${(sizeBytes / 1024).toFixed(1)} KB`;
  return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
}

function validateAttachmentFile(file: File): string | null {
  const lower = (file.name || '').toLowerCase();
  const validExt =
    lower.endsWith('.pdf') || lower.endsWith('.png') || lower.endsWith('.jpg') || lower.endsWith('.jpeg');
  if (!validExt) {
    return `"${file.name}" is not supported. Only PDF, PNG, JPG, and JPEG files are allowed.`;
  }
  if (file.size <= 0) {
    return `"${file.name}" is empty (0 KB) and cannot be uploaded.`;
  }
  if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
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

export async function uploadAnnouncementAttachment(
  file: File,
  headers: Record<string, string>,
): Promise<StoredAnnouncementAttachment> {
  const validationError = validateAttachmentFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const contentBase64 = await readFileAsBase64(file);
  const res = await fetch('/api/announcements/upload', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: JSON.stringify({
      filename: file.name,
      mimeType: file.type || undefined,
      contentBase64,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.attachment) {
    throw new Error(data.error || `Failed to upload "${file.name}".`);
  }
  return data.attachment as StoredAnnouncementAttachment;
}

export async function openOrDownloadAnnouncementAttachment(
  att: StoredAnnouncementAttachment,
  headers: Record<string, string>,
  download = false,
): Promise<void> {
  const url = `/api/announcements/file?key=${encodeURIComponent(att.key)}${download ? '&download=1' : ''}`;
  const res = await fetch(url, { headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Unable to load attachment.');
  }
  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  if (download) {
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = att.name || 'attachment';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
  } else {
    window.open(blobUrl, '_blank', 'noopener,noreferrer');
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
  }
}
