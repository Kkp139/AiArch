import React, { useEffect, useState } from 'react';
import { Download, FileText, Loader2 } from 'lucide-react';
import { downloadAuthenticatedFile, extractFilenameFromUrl } from '../../utils/fileDownload';

export interface AuthenticatedFilePreviewProps {
  fileUrl?: string | null;
  fileName?: string;
  headers?: Record<string, string>;
  onDownload?: () => void;
  height?: string;
  zoomLevel?: number;
  rotationDeg?: number;
}

function getFileExtension(fileName?: string, fileUrl?: string | null): string {
  const candidate = fileName || (fileUrl ? extractFilenameFromUrl(fileUrl, '') : '');
  const clean = candidate.split('?')[0].split('#')[0];
  const parts = clean.split('.');
  if (parts.length < 2) return '';
  return parts.pop()?.toLowerCase() || '';
}

function resolveAuthHeadersForPreview(headers?: Record<string, string>): Record<string, string> {
  const merged: Record<string, string> = { ...(headers || {}) };
  if (!merged.Authorization && !merged.authorization) {
    try {
      const token = localStorage.getItem('pronex_auth_token');
      if (token) {
        merged.Authorization = `Bearer ${token}`;
      }
    } catch {
      // Ignore storage errors in SSR/tests
    }
  }
  return merged;
}

export const AuthenticatedFilePreview: React.FC<AuthenticatedFilePreviewProps> = ({
  fileUrl,
  fileName,
  headers,
  onDownload,
  height = '440px',
  zoomLevel = 100,
  rotationDeg = 0,
}) => {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [detectedMime, setDetectedMime] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ext = getFileExtension(fileName, fileUrl);
  const isImageByExt = ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext);
  const isPdfByExt = ext === 'pdf';
  const isUnsupportedByExt = Boolean(ext) && !isImageByExt && !isPdfByExt;

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    setBlobUrl(null);
    setDetectedMime('');
    setError(null);

    if (!fileUrl || isUnsupportedByExt) {
      setLoading(false);
      return;
    }

    if (fileUrl.startsWith('data:') || fileUrl.startsWith('blob:')) {
      setBlobUrl(fileUrl);
      setLoading(false);
      return;
    }

    const isTestEnv = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';
    if (isTestEnv && typeof globalThis.fetch !== 'function') {
      setLoading(false);
      return;
    }

    setLoading(true);
    fetch(fileUrl, { headers: resolveAuthHeadersForPreview(headers) })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`Unable to load preview (${res.status})`);
        }
        const rawBlob = await res.blob();
        const mime = rawBlob.type || (isPdfByExt ? 'application/pdf' : '');
        const normalizedBlob =
          isPdfByExt && rawBlob.type !== 'application/pdf'
            ? new Blob([rawBlob], { type: 'application/pdf' })
            : rawBlob;
        createdUrl = URL.createObjectURL(normalizedBlob);
        if (active) {
          setDetectedMime(mime);
          setBlobUrl(createdUrl);
        } else if (typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(createdUrl);
        }
      })
      .catch((err: any) => {
        if (active) {
          setError(err?.message || 'Unable to load preview');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (createdUrl && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [fileUrl, fileName, isUnsupportedByExt, isPdfByExt]);

  const handleFallbackDownload = async () => {
    if (onDownload) {
      onDownload();
      return;
    }
    if (!fileUrl) return;
    const dlUrl = fileUrl.includes('?')
      ? fileUrl.includes('download=')
        ? fileUrl
        : `${fileUrl}&download=1`
      : `${fileUrl}?download=1`;
    await downloadAuthenticatedFile(dlUrl, headers, fileName || 'download');
  };

  if (!fileUrl || isUnsupportedByExt) {
    return (
      <div
        data-testid="unsupported-file-preview"
        style={{
          minHeight: height,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          padding: '28px 20px',
          gap: '12px',
          background: '#FAFAFB',
          borderRadius: '10px',
        }}
      >
        <FileText size={36} style={{ color: '#BF935A' }} />
        <div style={{ fontSize: '14px', fontWeight: 600, color: '#1D1D1F' }}>
          In this format can&apos;t visible here, so download it.
        </div>
        {fileUrl && (
          <button
            type="button"
            onClick={() => void handleFallbackDownload()}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '9px 18px',
              borderRadius: '8px',
              border: 'none',
              background: '#BF935A',
              color: '#FFFFFF',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Download size={15} />
            <span>Download</span>
          </button>
        )}
      </div>
    );
  }

  if (loading) {
    return (
      <div
        data-testid="loading-file-preview"
        style={{
          minHeight: height,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '10px',
          color: '#686869',
          fontSize: '13px',
        }}
      >
        <Loader2 size={26} className="animate-spin" style={{ color: '#BF935A' }} />
        <span>Loading preview...</span>
      </div>
    );
  }

  if (error || !blobUrl) {
    return (
      <div
        data-testid="error-file-preview"
        style={{
          minHeight: height,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          padding: '24px 20px',
          gap: '12px',
          color: '#686869',
          fontSize: '13.5px',
        }}
      >
        <FileText size={32} style={{ color: '#BF935A' }} />
        <div style={{ color: '#1D1D1F', fontWeight: 600 }}>
          In this format can&apos;t visible here, so download it.
        </div>
        <button
          type="button"
          onClick={() => void handleFallbackDownload()}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '9px 18px',
            borderRadius: '8px',
            border: 'none',
            background: '#BF935A',
            color: '#FFFFFF',
            fontSize: '13px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <Download size={15} />
          <span>Download</span>
        </button>
      </div>
    );
  }

  const isImage = isImageByExt || detectedMime.startsWith('image/');
  if (isImage) {
    return (
      <div
        data-testid="image-file-preview"
        style={{
          width: '100%',
          minHeight: height,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'auto',
          background: '#FFFFFF',
          borderRadius: '8px',
        }}
      >
        <img
          src={blobUrl}
          alt={fileName || 'Drawing preview'}
          style={{
            maxWidth: '100%',
            maxHeight: height,
            objectFit: 'contain',
            transform: `scale(${zoomLevel / 100}) rotate(${rotationDeg}deg)`,
            transformOrigin: 'center center',
            transition: 'transform 0.15s ease-out',
          }}
        />
      </div>
    );
  }

  return (
    <iframe
      data-testid="pdf-file-preview"
      src={blobUrl}
      title={fileName || 'PDF Preview'}
      style={{
        width: '100%',
        height,
        border: 'none',
        borderRadius: '8px',
        background: '#FFFFFF',
        display: 'block',
      }}
    />
  );
};
