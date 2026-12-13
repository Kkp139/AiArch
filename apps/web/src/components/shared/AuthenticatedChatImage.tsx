import React, { useEffect, useRef, useState } from 'react';

interface AuthenticatedChatImageProps {
  src: string;
  alt: string;
  headers: Record<string, string>;
  onClick?: () => void;
  style?: React.CSSProperties;
}

export const AuthenticatedChatImage: React.FC<AuthenticatedChatImageProps> = ({
  src,
  alt,
  headers,
  onClick,
  style,
}) => {
  const needsAuthFetch = src.startsWith('/api/');
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(needsAuthFetch ? null : src);
  const [failed, setFailed] = useState(false);
  const headersRef = useRef(headers);
  headersRef.current = headers;

  useEffect(() => {
    setFailed(false);
    if (!needsAuthFetch) {
      setResolvedUrl(src);
      return;
    }
    let active = true;
    let objUrl: string | null = null;
    (async () => {
      try {
        const res = await fetch(src, { headers: headersRef.current });
        if (!res.ok) {
          if (active) setFailed(true);
          return;
        }
        const blob = await res.blob();
        if (!active) return;
        objUrl = URL.createObjectURL(blob);
        setResolvedUrl(objUrl);
      } catch {
        if (active) setFailed(true);
      }
    })();
    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [src, needsAuthFetch]);

  if (failed) {
    return (
      <div
        style={{
          width: style?.width || '180px',
          height: '96px',
          borderRadius: style?.borderRadius || '10px',
          background: 'rgba(0,0,0,0.06)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '11px',
          color: '#686869',
        }}
      >
        Preview unavailable
      </div>
    );
  }

  if (!resolvedUrl) {
    return (
      <div
        style={{
          width: style?.width || '180px',
          height: '120px',
          borderRadius: style?.borderRadius || '10px',
          background: 'rgba(0,0,0,0.06)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '11px',
          color: '#686869',
        }}
      >
        Loading image...
      </div>
    );
  }

  return <img src={resolvedUrl} alt={alt} onClick={onClick} style={style} />;
};
