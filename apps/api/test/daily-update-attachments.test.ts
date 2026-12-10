import { describe, expect, it } from 'vitest';
import {
  isValidWorkUpdateFileKey,
  MAX_ATTACHMENT_SIZE_BYTES,
  MAX_WORK_UPDATE_ATTACHMENTS,
  resolveAllowedAttachmentMime,
  sanitizeWorkUpdateAttachments,
} from '../src/modules/attendance/work-updates.service';

describe('Daily Work Update Attachments (API validation & sanitization)', () => {
  it('allows valid PDF, PNG, JPG, and JPEG extensions with matching or omitted MIME types', () => {
    expect(resolveAllowedAttachmentMime('site-photo.png', 'image/png')).toBe('image/png');
    expect(resolveAllowedAttachmentMime('elevation.jpg', 'image/jpeg')).toBe('image/jpeg');
    expect(resolveAllowedAttachmentMime('render.jpeg', 'image/jpg')).toBe('image/jpeg');
    expect(resolveAllowedAttachmentMime('plan.pdf', 'application/pdf')).toBe('application/pdf');
    expect(resolveAllowedAttachmentMime('sketch.PNG')).toBe('image/png');
  });

  it('rejects unsupported extensions and mismatched MIME types', () => {
    expect(resolveAllowedAttachmentMime('malware.exe', 'application/octet-stream')).toBeNull();
    expect(resolveAllowedAttachmentMime('notes.txt', 'text/plain')).toBeNull();
    expect(resolveAllowedAttachmentMime('fake.pdf', 'image/png')).toBeNull();
    expect(resolveAllowedAttachmentMime('fake.png', 'application/pdf')).toBeNull();
  });

  it('validates storage keys and blocks path traversal or external URLs', () => {
    expect(isValidWorkUpdateFileKey('daily-updates/user-1/1700000000_plan.pdf')).toBe(true);
    expect(isValidWorkUpdateFileKey('daily-updates/user-1/1700000000_site.jpg')).toBe(true);
    expect(isValidWorkUpdateFileKey('announcements/1700000000_site.jpg')).toBe(false);
    expect(isValidWorkUpdateFileKey('daily-updates/../secret.pdf')).toBe(false);
    expect(isValidWorkUpdateFileKey('daily-updates\\user-1\\site.jpg')).toBe(false);
    expect(isValidWorkUpdateFileKey('https://evil.com/photo.png')).toBe(false);
    expect(isValidWorkUpdateFileKey('data:image/png;base64,AAA')).toBe(false);
  });

  it('sanitizes stored attachments and enforces max 5 limit', () => {
    const raw = [
      { key: 'daily-updates/u1/1_a.png', name: 'a.png', mimeType: 'image/png', sizeBytes: 1024 },
      { key: 'https://evil.com/x.png', name: 'evil.png', mimeType: 'image/png', sizeBytes: 500 },
      { key: 'daily-updates/u1/2_b.pdf', name: 'b.pdf', mimeType: 'application/pdf', sizeBytes: 2048 },
      { key: 'daily-updates/u1/3_c.jpg', name: 'c.jpg', mimeType: 'image/jpeg', sizeBytes: 300 },
      { key: 'daily-updates/u1/4_d.jpeg', name: 'd.jpeg', mimeType: 'image/jpeg', sizeBytes: 400 },
      { key: 'daily-updates/u1/5_e.png', name: 'e.png', mimeType: 'image/png', sizeBytes: 500 },
      { key: 'daily-updates/u1/6_f.png', name: 'f.png', mimeType: 'image/png', sizeBytes: 600 },
    ];
    const sanitized = sanitizeWorkUpdateAttachments(raw);
    expect(sanitized).toHaveLength(MAX_WORK_UPDATE_ATTACHMENTS);
    expect(sanitized.map((s) => s.name)).toEqual(['a.png', 'b.pdf', 'c.jpg', 'd.jpeg', 'e.png']);
    expect(MAX_ATTACHMENT_SIZE_BYTES).toBe(10 * 1024 * 1024);
  });
});
