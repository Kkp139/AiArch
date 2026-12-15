import React, { useState, useEffect, useRef } from 'react';
import { Link2, Check } from 'lucide-react';
import { buildVaultDeepLinkUrl, copyTextToClipboard, VaultDeepLinkTarget } from '../../utils/deepLink';

export interface CopyLinkButtonProps {
  target: Omit<VaultDeepLinkTarget, 'nav'>;
  label?: string;
  compact?: boolean;
  title?: string;
  testId?: string;
  onCopied?: (url: string) => void;
  style?: React.CSSProperties;
}

/**
 * Reusable Copy Deep-Link button for Projects, Phases, Folders, and Drawings.
 * Stops click propagation so it works safely inside clickable cards and rows.
 */
export const CopyLinkButton: React.FC<CopyLinkButtonProps> = ({
  target,
  label = 'Copy Link',
  compact = false,
  title = 'Copy shareable link',
  testId,
  onCopied,
  style,
}) => {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const url = buildVaultDeepLinkUrl(target);
    await copyTextToClipboard(url);
    setCopied(true);
    onCopied?.(url);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopied(false), 1800);
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={copied ? 'Link copied!' : title}
      aria-label={copied ? 'Link copied' : 'Copy shareable link'}
      data-testid={testId}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: compact ? 0 : '5px',
        height: compact ? '28px' : '30px',
        padding: compact ? '0 7px' : '0 10px',
        borderRadius: '8px',
        border: copied ? '1px solid #ABEFC6' : '1px solid #E5DFD5',
        background: copied ? '#ECFDF3' : '#FFFFFF',
        color: copied ? '#027A48' : '#352618',
        fontSize: '12px',
        fontWeight: 600,
        cursor: 'pointer',
        flexShrink: 0,
        ...style,
      }}
    >
      {copied ? <Check size={13} /> : <Link2 size={13} />}
      {!compact && <span>{copied ? 'Copied!' : label}</span>}
    </button>
  );
};
