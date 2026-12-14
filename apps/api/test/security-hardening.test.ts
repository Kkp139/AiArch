import { describe, expect, it, vi, beforeEach } from 'vitest';
import Fastify from 'fastify';
import {
  generateSessionToken,
  verifySessionTokenPayload,
} from '../src/lib/auth-guard';
import { createRateLimitHook } from '../src/lib/rate-limiter';
import { securityHeadersHook } from '../src/lib/security-headers';
import { buildContentDisposition, setFileStreamingHeaders } from '../src/lib/file-headers';
import { verifySetupToken } from '../src/modules/auth/auth.service';

describe('Cybersecurity Hardening (Session TTL, Setup Tokens, Rate Limiter, Headers)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('Session TTL: ADMIN tokens valid for 30 days, rejected after 30 days; non-ADMIN valid 7 days, rejected after 7 days', () => {
    const adminToken = generateSessionToken({ id: 'u-admin', role: 'ADMIN', deviceSessionId: 'ds-1' });
    const staffToken = generateSessionToken({ id: 'u-staff', role: 'STAFF', deviceSessionId: 'ds-2' });

    // Valid right now
    expect(verifySessionTokenPayload(adminToken)?.userId).toBe('u-admin');
    expect(verifySessionTokenPayload(staffToken)?.userId).toBe('u-staff');

    // 8 days later: ADMIN still valid, STAFF expired!
    const realNow = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(realNow + 8 * 86400 * 1000);
    expect(verifySessionTokenPayload(adminToken)?.userId).toBe('u-admin');
    expect(verifySessionTokenPayload(staffToken)).toBeNull();

    // 31 days later: ADMIN also expired!
    vi.spyOn(Date, 'now').mockReturnValue(realNow + 31 * 86400 * 1000);
    expect(verifySessionTokenPayload(adminToken)).toBeNull();
  });

  it('Rejects tampered or malformed auth_ tokens', () => {
    const token = generateSessionToken({ id: 'u-admin', role: 'ADMIN', deviceSessionId: 'ds-1' });
    const tampered = token.slice(0, -4) + 'dead';
    expect(verifySessionTokenPayload(tampered)).toBeNull();
    expect(verifySessionTokenPayload('not-a-valid-token')).toBeNull();
  });

  it('Setup Token hardening: rejects PENDING_DELETION:, SOFT_DELETED:, and ENC_CRED_V1: markers', () => {
    const future = new Date(Date.now() + 10 * 86400 * 1000);
    expect(verifySetupToken('PENDING_DELETION:2026-12-20T00:00:00.000Z', future)).toBe(false);
    expect(verifySetupToken('SOFT_DELETED:2026-12-20T00:00:00.000Z', future)).toBe(false);
    expect(verifySetupToken('ENC_CRED_V1:abcdef0123456789abcdef0123456789', future)).toBe(false);
  });

  it('Rate Limiter enforces 429 Too Many Requests with Retry-After header when threshold exceeded', async () => {
    const app = Fastify();
    const hook = createRateLimitHook({
      max: 2,
      windowMs: 60_000,
      enableInTest: true,
      keyFn: () => 'test-key',
    });
    app.post('/limited', { preHandler: hook }, async () => ({ ok: true }));

    const r1 = await app.inject({ method: 'POST', url: '/limited' });
    const r2 = await app.inject({ method: 'POST', url: '/limited' });
    const r3 = await app.inject({ method: 'POST', url: '/limited' });

    expect(r1.statusCode).toBe(200);
    expect(r2.statusCode).toBe(200);
    expect(r3.statusCode).toBe(429);
    expect(r3.headers['retry-after']).toBeDefined();
    await app.close();
  });

  it('Security Headers & File Streaming Headers prevent MIME sniffing and header injection', async () => {
    const app = Fastify();
    app.addHook('onSend', securityHeadersHook);
    app.get('/ping', async () => ({ ok: true }));
    const res = await app.inject({ method: 'GET', url: '/ping' });

    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');

    const disp = buildContentDisposition('inline', 'plan"\r\nX-Injected: 1.pdf');
    expect(disp).not.toContain('\r');
    expect(disp).not.toContain('\n');
    expect(disp).toContain("filename*=UTF-8''");
    await app.close();
  });
});
