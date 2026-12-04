import React from 'react';
import { Download, X } from 'lucide-react';
import { AuthenticatedFilePreview } from '../common/AuthenticatedFilePreview';
import { downloadAuthenticatedFile } from '../../utils/fileDownload';

export interface ChatAttachmentPreviewTarget {
  url: string;
  name?: string;
}

interface ChatAttachmentPreviewModalProps {
  attachment: ChatAttachmentPreviewTarget | null;
  headers?: Record<string, string>;
  onClose: () => void;
}

export function ChatAttachmentPreviewModal({
  attachment,
  headers,
  onClose,
}: ChatAttachmentPreviewModalProps) {
  if (!attachment) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1200,
        background: 'rgba(12, 12, 13, 0.72)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '760px',
          maxHeight: '90vh',
          background: '#FFFFFF',
          borderRadius: '18px',
          overflow: 'hidden',
          boxShadow: '0 24px 64px rgba(0,0,0,0.35)',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 16px',
            borderBottom: '1px solid #EFEFF2',
            gap: '12px',
          }}
        >
          <span
            style={{
              fontSize: '13.5px',
              fontWeight: 700,
              color: '#1D1D1F',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {attachment.name || 'Attachment Preview'}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
            <button
              type="button"
              onClick={() =>
                void downloadAuthenticatedFile(
                  attachment.url,
                  headers,
                  attachment.name || 'attachment'
                )
              }
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '6px 10px',
                borderRadius: '8px',
                border: '1px solid #E5DFD5',
                background: '#F9F4EF',
                color: '#352618',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <Download size={13} /> Download
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              style={{
                width: '30px',
                height: '30px',
                borderRadius: '50%',
                border: 'none',
                background: '#F4F4F6',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <X size={16} />
            </button>
          </div>
        </div>
        <div style={{ padding: '12px', overflow: 'auto' }}>
          <AuthenticatedFilePreview
            fileUrl={attachment.url}
            fileName={attachment.name}
            headers={headers}
            height="68vh"
          />
        </div>
      </div>
    </div>
  );
}
