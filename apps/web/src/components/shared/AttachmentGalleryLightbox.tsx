import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileText,
  Image as ImageIcon,
  Maximize2,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { AuthenticatedFilePreview } from '../common/AuthenticatedFilePreview';
import { resolveAuthHeaders, type AuthHeadersInput } from '../mobile/mobileAuth';
import { downloadAuthenticatedFile } from '../../utils/fileDownload';
import {
  buildWorkUpdateFileUrl,
  formatAttachmentSize,
  type WorkUpdateAttachment,
} from '../../utils/workUpdateAttachments';

export interface AttachmentGalleryLightboxProps {
  attachments: WorkUpdateAttachment[];
  headers?: AuthHeadersInput;
  buildFileUrl?: (key: string, download?: boolean) => string;
  emptyText?: string;
  title?: string;
  compact?: boolean;
}

const AuthenticatedImageThumbnail: React.FC<{
  attachment: WorkUpdateAttachment;
  headers?: AuthHeadersInput;
  buildFileUrl: (key: string, download?: boolean) => string;
  compact?: boolean;
  onClick: () => void;
}> = ({ attachment, headers, buildFileUrl, compact = false, onClick }) => {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [hovered, setHovered] = useState(false);
  const headersRef = useRef(headers);
  headersRef.current = headers;

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    const url = buildFileUrl(attachment.key, false);

    (async () => {
      try {
        const res = await fetch(url, { headers: resolveAuthHeaders(headersRef.current) });
        if (!res.ok) throw new Error('Failed');
        const blob = await res.blob();
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setThumbUrl(objectUrl);
      } catch {
        if (active) setFailed(true);
      }
    })();

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attachment.key, buildFileUrl]);

  return (
    <button
      type="button"
      onClick={onClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      aria-label={`Preview ${attachment.name}`}
      style={{
        position: 'relative',
        borderRadius: compact ? '10px' : '12px',
        overflow: 'hidden',
        border: hovered ? '1px solid #BF935A' : '1px solid #E7E1D8',
        background: '#FAF8F5',
        aspectRatio: '4 / 3',
        padding: 0,
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
        boxShadow: hovered ? '0 4px 12px rgba(53, 38, 24, 0.12)' : 'none',
      }}
    >
      {thumbUrl && !failed ? (
        <img
          src={thumbUrl}
          alt={attachment.name}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            display: 'block',
            transform: hovered ? 'scale(1.03)' : 'scale(1)',
            transition: 'transform 0.2s ease',
          }}
        />
      ) : (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '4px',
            color: '#8A8175',
            padding: '8px',
            maxWidth: '100%',
          }}
        >
          <ImageIcon size={compact ? 18 : 22} />
          <span
            style={{
              fontSize: '11px',
              fontWeight: 600,
              maxWidth: '100%',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {attachment.name}
          </span>
        </div>
      )}

      {/* Hover zoom indicator */}
      <div
        style={{
          position: 'absolute',
          top: '8px',
          right: '8px',
          width: '26px',
          height: '26px',
          borderRadius: '8px',
          background: 'rgba(15, 15, 18, 0.65)',
          color: '#FFFFFF',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          opacity: hovered ? 1 : 0,
          transition: 'opacity 0.15s ease',
          pointerEvents: 'none',
        }}
      >
        <ZoomIn size={13} />
      </div>

      <div
        style={{
          position: 'absolute',
          inset: 'auto 0 0 0',
          padding: compact ? '5px 7px' : '6px 8px',
          background: 'linear-gradient(to top, rgba(15,15,18,0.78), rgba(15,15,18,0.25) 65%, transparent)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '6px',
          color: '#FFFFFF',
          fontSize: '11px',
          fontWeight: 600,
          textAlign: 'left',
        }}
      >
        <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '1px' }}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {attachment.name}
          </span>
          {attachment.sizeBytes > 0 && (
            <span style={{ fontSize: '10px', color: 'rgba(255,255,255,0.78)', fontWeight: 500 }}>
              {formatAttachmentSize(attachment.sizeBytes)}
            </span>
          )}
        </div>
        <Maximize2 size={12} style={{ flexShrink: 0 }} />
      </div>
    </button>
  );
};

export const AttachmentGalleryLightbox: React.FC<AttachmentGalleryLightboxProps> = ({
  attachments,
  headers,
  buildFileUrl = buildWorkUpdateFileUrl,
  emptyText = 'No attachments uploaded.',
  title,
  compact = false,
}) => {
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [zoomLevel, setZoomLevel] = useState(100);
  const [rotationDeg, setRotationDeg] = useState(0);

  useEffect(() => {
    if (previewIndex !== null && previewIndex >= attachments.length) {
      setPreviewIndex(null);
      setZoomLevel(100);
      setRotationDeg(0);
    }
  }, [attachments.length, previewIndex]);

  useEffect(() => {
    if (previewIndex === null) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPreviewIndex(null);
      } else if (e.key === 'ArrowLeft' && attachments.length > 1) {
        setPreviewIndex((prev) => (prev === null ? null : (prev - 1 + attachments.length) % attachments.length));
        setZoomLevel(100);
        setRotationDeg(0);
      } else if (e.key === 'ArrowRight' && attachments.length > 1) {
        setPreviewIndex((prev) => (prev === null ? null : (prev + 1) % attachments.length));
        setZoomLevel(100);
        setRotationDeg(0);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [attachments.length, previewIndex]);

  const imageAttachments = attachments.filter((a) => a.mimeType !== 'application/pdf');
  const pdfAttachments = attachments.filter((a) => a.mimeType === 'application/pdf');
  const activePreview = previewIndex !== null ? attachments[previewIndex] || null : null;

  const openPreviewAt = (att: WorkUpdateAttachment) => {
    const idx = attachments.findIndex((a) => a.key === att.key);
    setPreviewIndex(idx >= 0 ? idx : 0);
    setZoomLevel(100);
    setRotationDeg(0);
  };

  return (
    <>
      <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? '8px' : '10px' }}>
        {title && (
          <div style={{ fontSize: compact ? '11.5px' : '12px', fontWeight: 700, color: '#352618' }}>
            {title} ({attachments.length})
          </div>
        )}

        {attachments.length === 0 ? (
          <div style={{ fontSize: compact ? '12px' : '12.5px', color: '#8A8175', fontStyle: 'italic' }}>
            {emptyText}
          </div>
        ) : (
          <>
            {imageAttachments.length > 0 && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: compact
                    ? 'repeat(auto-fill, minmax(120px, 1fr))'
                    : 'repeat(auto-fill, minmax(150px, 1fr))',
                  gap: compact ? '8px' : '10px',
                }}
              >
                {imageAttachments.map((att) => (
                  <AuthenticatedImageThumbnail
                    key={att.key}
                    attachment={att}
                    headers={headers}
                    buildFileUrl={buildFileUrl}
                    compact={compact}
                    onClick={() => openPreviewAt(att)}
                  />
                ))}
              </div>
            )}

            {pdfAttachments.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? '6px' : '8px' }}>
                {pdfAttachments.map((att) => (
                  <div
                    key={att.key}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px',
                      padding: compact ? '8px 10px' : '10px 12px',
                      borderRadius: compact ? '10px' : '12px',
                      border: '1px solid #EAE5DD',
                      background: '#FFFFFF',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                      <div
                        style={{
                          width: compact ? '30px' : '34px',
                          height: compact ? '30px' : '34px',
                          borderRadius: '9px',
                          background: '#FEF3F2',
                          color: '#B42318',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        <FileText size={compact ? 15 : 17} />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: compact ? '12px' : '13px',
                            fontWeight: 700,
                            color: '#1D1D1F',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {att.name}
                        </div>
                        <div style={{ fontSize: '11px', color: '#686869' }}>
                          PDF Document {att.sizeBytes ? `• ${formatAttachmentSize(att.sizeBytes)}` : ''}
                        </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                      <button
                        type="button"
                        onClick={() => openPreviewAt(att)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: compact ? '5px 8px' : '6px 10px',
                          borderRadius: '8px',
                          border: 'none',
                          background: '#352618',
                          color: '#FFFFFF',
                          fontSize: '12px',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        <Eye size={13} /> Preview
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void downloadAuthenticatedFile(
                            buildFileUrl(att.key, true),
                            resolveAuthHeaders(headers),
                            att.name,
                          )
                        }
                        aria-label={`Download ${att.name}`}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: '32px',
                          height: '30px',
                          borderRadius: '8px',
                          border: '1px solid #E5DFD5',
                          background: '#F9F4EF',
                          color: '#352618',
                          cursor: 'pointer',
                        }}
                      >
                        <Download size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* Google Drive-style Fullscreen Attachment Lightbox */}
      {activePreview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Attachment Preview"
          data-testid="attachment-gallery-lightbox"
          onClick={() => setPreviewIndex(null)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1300,
            background: 'rgba(12, 12, 14, 0.86)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {/* Top Toolbar */}
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: compact ? '10px 12px' : '12px 18px',
              background: 'rgba(20, 20, 22, 0.9)',
              color: '#FFFFFF',
              gap: '12px',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: '1 1 160px' }}>
              <span style={{ fontSize: '13.5px', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {activePreview.name}
              </span>
              {attachments.length > 1 && previewIndex !== null && (
                <span style={{ fontSize: '12px', color: '#A1A1AA', flexShrink: 0 }}>
                  ({previewIndex + 1} / {attachments.length})
                </span>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
              <button
                type="button"
                onClick={() => setZoomLevel((z) => Math.max(50, z - 25))}
                aria-label="Zoom out"
                style={{
                  padding: '6px 8px',
                  borderRadius: '8px',
                  border: '1px solid rgba(255,255,255,0.2)',
                  background: 'transparent',
                  color: '#FFFFFF',
                  cursor: 'pointer',
                }}
              >
                <ZoomOut size={15} />
              </button>
              <span style={{ fontSize: '12px', minWidth: '42px', textAlign: 'center' }}>{zoomLevel}%</span>
              <button
                type="button"
                onClick={() => setZoomLevel((z) => Math.min(250, z + 25))}
                aria-label="Zoom in"
                style={{
                  padding: '6px 8px',
                  borderRadius: '8px',
                  border: '1px solid rgba(255,255,255,0.2)',
                  background: 'transparent',
                  color: '#FFFFFF',
                  cursor: 'pointer',
                }}
              >
                <ZoomIn size={15} />
              </button>
              {activePreview.mimeType !== 'application/pdf' && (
                <button
                  type="button"
                  onClick={() => setRotationDeg((r) => (r + 90) % 360)}
                  aria-label="Rotate image"
                  style={{
                    padding: '6px 8px',
                    borderRadius: '8px',
                    border: '1px solid rgba(255,255,255,0.2)',
                    background: 'transparent',
                    color: '#FFFFFF',
                    cursor: 'pointer',
                  }}
                >
                  <RotateCw size={15} />
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  void downloadAuthenticatedFile(
                    buildFileUrl(activePreview.key, true),
                    resolveAuthHeaders(headers),
                    activePreview.name,
                  )
                }
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '6px 12px',
                  borderRadius: '8px',
                  border: 'none',
                  background: '#BF935A',
                  color: '#FFFFFF',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <Download size={14} /> Download
              </button>
              <button
                type="button"
                onClick={() => setPreviewIndex(null)}
                aria-label="Close preview"
                style={{
                  padding: '6px 8px',
                  borderRadius: '8px',
                  border: '1px solid rgba(255,255,255,0.2)',
                  background: 'transparent',
                  color: '#FFFFFF',
                  cursor: 'pointer',
                }}
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {/* Preview Canvas */}
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: compact ? '10px' : '16px',
              position: 'relative',
              overflow: 'auto',
            }}
          >
            {attachments.length > 1 && previewIndex !== null && (
              <button
                type="button"
                onClick={() => {
                  setPreviewIndex((previewIndex - 1 + attachments.length) % attachments.length);
                  setZoomLevel(100);
                  setRotationDeg(0);
                }}
                aria-label="Previous attachment"
                style={{
                  position: 'absolute',
                  left: '16px',
                  zIndex: 10,
                  width: '40px',
                  height: '40px',
                  borderRadius: '999px',
                  border: '1px solid rgba(255,255,255,0.25)',
                  background: 'rgba(20,20,22,0.75)',
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <ChevronLeft size={20} />
              </button>
            )}

            <div style={{ width: '100%', maxWidth: '920px', background: '#FFFFFF', borderRadius: '14px', overflow: 'hidden' }}>
              <AuthenticatedFilePreview
                fileUrl={buildFileUrl(activePreview.key, false)}
                fileName={activePreview.name}
                headers={resolveAuthHeaders(headers)}
                height={compact ? '65vh' : '72vh'}
                zoomLevel={zoomLevel}
                rotationDeg={rotationDeg}
                onDownload={() =>
                  void downloadAuthenticatedFile(
                    buildFileUrl(activePreview.key, true),
                    resolveAuthHeaders(headers),
                    activePreview.name,
                  )
                }
              />
            </div>

            {attachments.length > 1 && previewIndex !== null && (
              <button
                type="button"
                onClick={() => {
                  setPreviewIndex((previewIndex + 1) % attachments.length);
                  setZoomLevel(100);
                  setRotationDeg(0);
                }}
                aria-label="Next attachment"
                style={{
                  position: 'absolute',
                  right: '16px',
                  zIndex: 10,
                  width: '40px',
                  height: '40px',
                  borderRadius: '999px',
                  border: '1px solid rgba(255,255,255,0.25)',
                  background: 'rgba(20,20,22,0.75)',
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <ChevronRight size={20} />
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
};
