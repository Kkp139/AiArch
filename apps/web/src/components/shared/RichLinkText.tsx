import React from 'react';
import { ExternalLink, FolderKanban } from 'lucide-react';
import {
  describeVaultDeepLink,
  splitTextWithVaultLinks,
  VaultDeepLinkTarget,
} from '../../utils/deepLink';

export interface RichLinkTextProps {
  text: string;
  onOpenDeepLink?: (target: VaultDeepLinkTarget, rawUrl: string) => void;
  variant?: 'default' | 'on-dark';
  allowedOrigin?: string;
}

/**
 * Renders text safely while converting same-origin Vault deep-link URLs
 * into clickable in-app navigation chips. External URLs stay plain text.
 */
export const RichLinkText: React.FC<RichLinkTextProps> = ({
  text,
  onOpenDeepLink,
  variant = 'default',
  allowedOrigin,
}) => {
  if (!text) return null;
  const segments = splitTextWithVaultLinks(text, allowedOrigin);
  const isOnDark = variant === 'on-dark';

  return (
    <>
      {segments.map((seg, idx) => {
        if (seg.type === 'vault-link' && seg.target && onOpenDeepLink) {
          const label = describeVaultDeepLink(seg.target);
          return (
            <button
              key={`${seg.value}-${idx}`}
              type="button"
              data-testid="vault-deep-link-chip"
              title={seg.value}
              onClick={(e) => {
                e.stopPropagation();
                onOpenDeepLink(seg.target!, seg.value);
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                margin: '2px 2px',
                padding: '3px 9px',
                borderRadius: '999px',
                border: isOnDark ? '1px solid rgba(255,255,255,0.35)' : '1px solid #DFD2C0',
                background: isOnDark ? 'rgba(255,255,255,0.16)' : '#FAF4EC',
                color: isOnDark ? '#FFFFFF' : '#7B5427',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
                verticalAlign: 'middle',
                maxWidth: '100%',
                textAlign: 'left',
              }}
            >
              <FolderKanban size={12} style={{ flexShrink: 0 }} />
              <span
                style={{
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                Open: {label}
              </span>
              <ExternalLink size={11} style={{ flexShrink: 0, opacity: 0.8 }} />
            </button>
          );
        }
        return <React.Fragment key={idx}>{seg.value}</React.Fragment>;
      })}
    </>
  );
};
