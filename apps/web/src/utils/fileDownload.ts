/**
 * Shared authenticated file view & download helpers.
 * Direct `<a href="/api/...">` or `window.open('/api/...')` calls do not send
 * the `Authorization: Bearer <token>` header, causing 401 JSON responses
 * (`file.json - Try to sign in to the site`). These helpers fetch the binary
 * with auth headers and trigger a clean browser open or download via Blob URL.
 */

function resolveDownloadHeaders(headers?: Record<string, string>): Record<string, string> {
  const merged: Record<string, string> = { ...(headers || {}) };
  if (!merged.Authorization && !merged.authorization) {
    try {
      const token = localStorage.getItem('pronex_auth_token');
      if (token) {
        merged.Authorization = `Bearer ${token}`;
      }
    } catch {
      // Ignore storage access errors in SSR/test environments
    }
  }
  return merged;
}

function extractFilenameFromDisposition(disposition: string | null, fallback: string): string {
  if (!disposition) return fallback;
  const utf8Match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      return utf8Match[1].trim();
    }
  }
  const plainMatch = disposition.match(/filename="?([^";]+)"?/i);
  if (plainMatch?.[1]) {
    return plainMatch[1].trim();
  }
  return fallback;
}

export function extractFilenameFromUrl(url: string, fallback = 'download'): string {
  try {
    const parsed = new URL(url, 'http://localhost');
    const keyParam = parsed.searchParams.get('key');
    if (keyParam) {
      const base = keyParam.split('/').pop();
      if (base) return base;
    }
    const pathBase = parsed.pathname.split('/').pop();
    if (pathBase && pathBase !== 'file' && pathBase !== 'content' && pathBase !== 'download') {
      return decodeURIComponent(pathBase);
    }
  } catch {
    // Fallback below
  }
  return fallback;
}

async function fetchAuthenticatedFileBlob(
  url: string,
  headers?: Record<string, string>,
  fallbackName = 'download'
): Promise<{ blobUrl: string; fileName: string }> {
  const resolvedHeaders = resolveDownloadHeaders(headers);
  const res = await fetch(url, { headers: resolvedHeaders });
  if (!res.ok) {
    let message = `Unable to access file (${res.status})`;
    try {
      const err = await res.json();
      if (err?.error) message = err.error;
    } catch {
      // Non-JSON error body
    }
    throw new Error(message);
  }
  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  const disposition = res.headers?.get?.('Content-Disposition') ?? null;
  const fileName = extractFilenameFromDisposition(
    disposition,
    extractFilenameFromUrl(url, fallbackName)
  );
  return { blobUrl, fileName };
}

export async function downloadAuthenticatedFile(
  url: string,
  headers?: Record<string, string>,
  fallbackName = 'download'
): Promise<void> {
  if (url.startsWith('data:') || url.startsWith('blob:')) {
    const a = document.createElement('a');
    a.href = url;
    a.download = fallbackName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    return;
  }

  const { blobUrl, fileName } = await fetchAuthenticatedFileBlob(url, headers, fallbackName);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = fileName || fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
}

export async function openAuthenticatedFile(
  url: string,
  headers?: Record<string, string>,
  fallbackName = 'preview'
): Promise<void> {
  if (url.startsWith('data:') || url.startsWith('blob:')) {
    window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }

  const { blobUrl } = await fetchAuthenticatedFileBlob(url, headers, fallbackName);
  window.open(blobUrl, '_blank', 'noopener,noreferrer');
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
}
