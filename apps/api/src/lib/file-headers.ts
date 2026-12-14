import path from 'path';
import { FastifyReply } from 'fastify';

/**
 * Builds a Content-Disposition header value with both an ASCII fallback filename
 * and an RFC 5987 UTF-8 encoded filename* parameter.
 */
export function buildContentDisposition(disposition: 'inline' | 'attachment', rawFileName: string): string {
  const safeBase = path.basename(rawFileName || 'file').replace(/[\r\n]/g, '').trim() || 'file';
  const asciiFallback = safeBase.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(safeBase).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

/**
 * Sets standard hardened file-streaming headers (nosniff + RFC 5987 Content-Disposition).
 */
export function setFileStreamingHeaders(
  reply: FastifyReply,
  options: {
    mimeType: string;
    disposition: 'inline' | 'attachment';
    fileName: string;
  },
): void {
  reply.header('Content-Type', options.mimeType);
  reply.header('X-Content-Type-Options', 'nosniff');
  reply.header('Content-Disposition', buildContentDisposition(options.disposition, options.fileName));
}
