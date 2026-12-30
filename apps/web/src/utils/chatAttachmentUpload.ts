export const CHAT_MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB

const CHAT_ALLOWED_EXTS = new Set([
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'pdf',
  'webm',
  'ogg',
  'm4a',
  'mp3',
  'wav',
]);

export function validateChatAttachmentFile(file: File): string | null {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (!CHAT_ALLOWED_EXTS.has(ext)) {
    return `Unsupported file "${file.name}". Allowed: PNG, JPG, JPEG, WEBP, GIF, PDF, or audio voice notes.`;
  }
  if (file.size <= 0) {
    return `Attachment "${file.name}" is empty (0 bytes).`;
  }
  if (file.size > CHAT_MAX_ATTACHMENT_BYTES) {
    return `Attachment "${file.name}" exceeds the 10 MB studio limit.`;
  }
  return null;
}

function readFileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error(`Unable to read "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

export async function uploadChatAttachmentOriginal(
  projectCode: string,
  file: File,
  headers: Record<string, string>,
): Promise<{ attachmentKey: string; attachmentUrl: string; fileName: string }> {
  const err = validateChatAttachmentFile(file);
  if (err) throw new Error(err);

  const contentBase64 = await readFileBase64(file);
  const res = await fetch(`/api/chat/projects/${encodeURIComponent(projectCode)}/upload`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: file.name,
      contentBase64,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Failed to upload "${file.name}".`);
  }
  return {
    attachmentKey: data.attachmentKey,
    attachmentUrl: data.attachmentUrl,
    fileName: data.fileName || file.name,
  };
}
