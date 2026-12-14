import { FastifyRequest, FastifyReply } from 'fastify';

/**
 * Fastify onSend hook that attaches baseline HTTP security headers.
 */
export async function securityHeadersHook(
  _request: FastifyRequest,
  reply: FastifyReply,
  payload: unknown
) {
  reply.header('X-Content-Type-Options', 'nosniff');
  reply.header('X-Frame-Options', 'SAMEORIGIN');
  reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (process.env.NODE_ENV === 'production') {
    reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  return payload;
}

/**
 * Parse comma-separated CORS_ORIGINS and CLIENT_APP_URL into a deduplicated allowlist.
 */
export function getCorsAllowedOrigins(): string[] {
  const raw = [process.env.CORS_ORIGINS || '', process.env.CLIENT_APP_URL || '']
    .join(',')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return Array.from(new Set(raw));
}
