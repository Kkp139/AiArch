import React, { useEffect, useState } from 'react';

export interface AuthenticatedChatAudioProps {
  src: string;
  headers?: Record<string, string>;
}

/**
 * Fetches protected `/api/chat/attachment` voice-note audio with Bearer auth
 * and plays it via an in-memory Blob URL (passing through `blob:`/`data:` previews).
 */
export const AuthenticatedChatAudio: React.FC<AuthenticatedChatAudioProps> = ({
  src,
  headers,
}) => {
  const isDirectUrl = src.startsWith('blob:') || src.startsWith('data:');
  const [resolvedSrc, setResolvedSrc] = useState<string>(isDirectUrl ? src : '');
  const [failed, setFailed] = useState<boolean>(false);

  const authHeader = headers?.Authorization || headers?.authorization || '';

  useEffect(() => {
    if (isDirectUrl) {
      setResolvedSrc(src);
      setFailed(false);
      return;
    }

    let cancelled = false;
    let objectUrl = '';
    setFailed(false);
    setResolvedSrc('');

    const controller = new AbortController();
    fetch(src, {
      headers: authHeader ? { Authorization: authHeader } : undefined,
      signal: controller.signal,
    })
      .then((res) => {
        if (!res.ok) throw new Error('Audio fetch failed');
        return res.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setResolvedSrc(objectUrl);
      })
      .catch((err) => {
        if (!cancelled && err?.name !== 'AbortError') {
          setFailed(true);
        }
      });

    return () => {
      cancelled = true;
      controller.abort();
      if (objectUrl && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [src, isDirectUrl, authHeader]);

  if (failed) {
    return (
      <div style={{ fontSize: 12, color: '#B42318', padding: '6px 10px' }}>
        Unable to load voice note.
      </div>
    );
  }
  if (!resolvedSrc) {
    return (
      <div style={{ fontSize: 12, color: '#686869', padding: '6px 10px' }}>
        Loading voice note...
      </div>
    );
  }
  return <audio controls src={resolvedSrc} style={{ maxWidth: 240, height: 34 }} />;
};
