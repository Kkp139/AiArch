import React, { useEffect, useState } from 'react';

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

  useEffect(() => {
    if (!needsAuthFetch) {
      setResolvedUrl(src);
      return;
    }
    let active = true;
    let objUrl: string | null = null;
    (async () => {
      try {
        const res = await fetch(src, { headers });
        if (!res.ok) return;
        const blob = await res.blob();
        if (!active) return;
        objUrl = URL.createObjectURL(blob);
        setResolvedUrl(objUrl);
      } catch {
        // Fallback silently
      }
    })();
    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [src, needsAuthFetch, headers]);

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

  return (
    <img
      src={resolvedUrl}
      alt={alt}
      onClick={onClick}
      style={style}
    />
  );
};
