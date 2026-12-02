import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { downloadAuthenticatedFile, openAuthenticatedFile, extractFilenameFromUrl } from '../src/utils/fileDownload';

describe('Authenticated File Download & View Helpers', () => {
  const originalFetch = globalThis.fetch;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    localStorage.clear();
    URL.createObjectURL = vi.fn(() => 'blob:http://localhost/test-blob');
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    vi.restoreAllMocks();
  });

  it('extracts clean filename from /api/vault/file?key=... URLs', () => {
    expect(
      extractFilenameFromUrl('/api/vault/file?key=projects/AF-KAM/06_3D/1234_Site_Plan.pdf&download=1')
    ).toBe('1234_Site_Plan.pdf');
    expect(extractFilenameFromUrl('/api/vault/document/doc-1/content?download=1', 'fallback.pdf')).toBe(
      'fallback.pdf'
    );
  });

  it('sends Authorization header from localStorage fallback and triggers download with Content-Disposition filename', async () => {
    localStorage.setItem('pronex_auth_token', 'jwt-token-123');
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      headers: {
        get: (name: string) =>
          name.toLowerCase() === 'content-disposition' ? 'attachment; filename="AF_Site_Plan.pdf"' : null,
      },
      blob: async () => new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
    });
    globalThis.fetch = mockFetch as any;

    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    await downloadAuthenticatedFile('/api/vault/file?key=projects/AF/Site.pdf&download=1', undefined, 'Site.pdf');

    expect(mockFetch).toHaveBeenCalledWith('/api/vault/file?key=projects/AF/Site.pdf&download=1', {
      headers: { Authorization: 'Bearer jwt-token-123' },
    });
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it('throws readable API error when server returns 401/403 instead of downloading error JSON', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ error: 'Authentication required' }),
    });
    globalThis.fetch = mockFetch as any;

    await expect(
      downloadAuthenticatedFile('/api/vault/file?key=projects/AF/Site.pdf')
    ).rejects.toThrow('Authentication required');
  });

  it('opens authenticated file in new tab via Blob URL', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => null },
      blob: async () => new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
    });
    globalThis.fetch = mockFetch as any;
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

    await openAuthenticatedFile('/api/vault/file?key=projects/AF/Site.pdf', {
      Authorization: 'Bearer explicit-token',
    });

    expect(mockFetch).toHaveBeenCalledWith('/api/vault/file?key=projects/AF/Site.pdf', {
      headers: { Authorization: 'Bearer explicit-token' },
    });
    expect(openSpy).toHaveBeenCalledWith('blob:http://localhost/test-blob', '_blank', 'noopener,noreferrer');
  });
});
