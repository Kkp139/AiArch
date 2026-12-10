import React, { useEffect, useState } from 'react';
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
import { UpdateStarRating } from './UpdateStarRating';
import { downloadAuthenticatedFile } from '../../utils/fileDownload';
import {
  buildWorkUpdateFileUrl,
  formatAttachmentSize,
  type WorkUpdateAttachment,
} from '../../utils/workUpdateAttachments';

export interface WorkUpdateDetailItem {
  id: string;
  staffName: string;
  slot: string;
  projectCode?: string;
  projectName?: string;
  workSummary: string;
  status: 'SUBMITTED' | 'PENDING' | 'NOT_APPLICABLE';
  updatedOn: string;
  adminRating?: number | null;
  ratingNote?: string | null;
  attachments?: WorkUpdateAttachment[];
}

interface WorkUpdateDetailModalProps {
  item: WorkUpdateDetailItem | null;
  canRate: boolean;
  headers?: Record<string, string>;
  onRate: (updateId: string, rating: number | null, ratingNote?: string | null) => Promise<void> | void;
  onClose: () => void;
}

function resolveAuthHeaders(headers?: Record<string, string>): Record<string, string> {
  const merged: Record<string, string> = { ...(headers || {}) };
  if (!merged.Authorization && !merged.authorization) {
    try {
      const token = localStorage.getItem('pronex_auth_token');
      if (token) merged.Authorization = `Bearer ${token}`;
    } catch {
      // Ignore storage errors in SSR/tests
    }
  }
  return merged;
}

const AuthenticatedImageThumbnail: React.FC<{
  attachment: WorkUpdateAttachment;
  headers?: Record<string, string>;
  onClick: () => void;
}> = ({ attachment, headers, onClick }) => {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    const url = buildWorkUpdateFileUrl(attachment.key, false);

    (async () => {
      try {
        const res = await fetch(url, { headers: resolveAuthHeaders(headers) });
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
  }, [attachment.key, headers]);

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Preview ${attachment.name}`}
      style={{
        position: 'relative',
        borderRadius: '12px',
        overflow: 'hidden',
        border: '1px solid #E7E1D8',
        background: '#FAF8F5',
        aspectRatio: '4 / 3',
        padding: 0,
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        group: 'true',
      } as React.CSSProperties}
    >
      {thumbUrl && !failed ? (
        <img
          src={thumbUrl}
          alt={attachment.name}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', color: '#8A8175', padding: '8px' }}>
          <ImageIcon size={22} />
          <span style={{ fontSize: '11px', fontWeight: 600, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {attachment.name}
          </span>
        </div>
      )}
      <div
        style={{
          position: 'absolute',
          inset: 'auto 0 0 0',
          padding: '6px 8px',
          background: 'linear-gradient(to top, rgba(15,15,18,0.72), transparent)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '6px',
          color: '#FFFFFF',
          fontSize: '11px',
          fontWeight: 600,
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {attachment.name}
        </span>
        <Maximize2 size={12} style={{ flexShrink: 0 }} />
      </div>
    </button>
  );
};

export const WorkUpdateDetailModal: React.FC<WorkUpdateDetailModalProps> = ({
  item,
  canRate,
  headers,
  onRate,
  onClose,
}) => {
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [zoomLevel, setZoomLevel] = useState(100);
  const [rotationDeg, setRotationDeg] = useState(0);

  useEffect(() => {
    setPreviewIndex(null);
    setZoomLevel(100);
    setRotationDeg(0);
  }, [item?.id]);

  if (!item) return null;

  const attachments = item.attachments || [];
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
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Work Update Details"
        data-testid="work-update-detail-modal"
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 1100,
          background: 'rgba(18, 16, 14, 0.56)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '16px',
        }}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            width: '100%',
            maxWidth: '680px',
            maxHeight: '90vh',
            background: '#FFFFFF',
            borderRadius: '20px',
            boxShadow: '0 24px 64px rgba(0,0,0,0.22)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          {/* Header */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '16px 20px',
              borderBottom: '1px solid #EFECE6',
              gap: '12px',
            }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#1D1D1F' }}>
                  {item.staffName}
                </h3>
                {item.status === 'SUBMITTED' ? (
                  <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#027A48', background: '#ECFDF3', padding: '3px 10px', borderRadius: '999px' }}>
                    Submitted
                  </span>
                ) : item.status === 'NOT_APPLICABLE' ? (
                  <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#52525B', background: '#F3F4F6', padding: '3px 10px', borderRadius: '999px' }}>
                    Not Applicable
                  </span>
                ) : (
                  <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#B54708', background: '#FFFAEB', padding: '3px 10px', borderRadius: '999px' }}>
                    Pending
                  </span>
                )}
              </div>
              <div style={{ fontSize: '12px', color: '#686869', marginTop: '3px' }}>
                {item.updatedOn}
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close update details"
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '10px',
                border: '1px solid #EAE5DD',
                background: '#FAF8F5',
                color: '#352618',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <X size={16} />
            </button>
          </div>

          {/* Body */}
          <div style={{ padding: '18px 20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Slot & Project Pills */}
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: '12px', fontWeight: 700, color: '#027A48', background: '#ECFDF3', padding: '4px 10px', borderRadius: '8px' }}>
                {item.slot}
              </span>
              {(item.projectName || item.projectCode) && (
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#695132', background: '#F9F4EF', padding: '4px 10px', borderRadius: '8px' }}>
                  {item.projectName || item.projectCode}
                </span>
              )}
            </div>

            {/* Work Summary */}
            <div
              style={{
                background: '#FAF8F5',
                border: '1px solid #EFECE6',
                borderRadius: '14px',
                padding: '14px 16px',
              }}
            >
              <div style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#8A8175', marginBottom: '6px' }}>
                Work Summary
              </div>
              <div style={{ fontSize: '13.5px', color: '#1D1D1F', lineHeight: 1.55, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                {item.workSummary}
              </div>
            </div>

            {/* Attachments (Google Drive Style) */}
            {item.status === 'SUBMITTED' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#352618' }}>
                  Attachments ({attachments.length})
                </div>

                {attachments.length === 0 ? (
                  <div style={{ fontSize: '12.5px', color: '#8A8175', fontStyle: 'italic' }}>
                    No attachments uploaded for this update.
                  </div>
                ) : (
                  <>
                    {imageAttachments.length > 0 && (
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))',
                          gap: '10px',
                        }}
                      >
                        {imageAttachments.map((att) => (
                          <AuthenticatedImageThumbnail
                            key={att.key}
                            attachment={att}
                            headers={headers}
                            onClick={() => openPreviewAt(att)}
                          />
                        ))}
                      </div>
                    )}

                    {pdfAttachments.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {pdfAttachments.map((att) => (
                          <div
                            key={att.key}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '10px',
                              padding: '10px 12px',
                              borderRadius: '12px',
                              border: '1px solid #EAE5DD',
                              background: '#FFFFFF',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                              <div
                                style={{
                                  width: '34px',
                                  height: '34px',
                                  borderRadius: '9px',
                                  background: '#FEF3F2',
                                  color: '#B42318',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0,
                                }}
                              >
                                <FileText size={17} />
                              </div>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontSize: '13px', fontWeight: 700, color: '#1D1D1F', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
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
                                  padding: '6px 10px',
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
                                    buildWorkUpdateFileUrl(att.key, true),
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
            )}

            {/* Rating Section */}
            {item.status === 'SUBMITTED' && (
              <div
                style={{
                  borderTop: '1px solid #EFECE6',
                  paddingTop: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#352618' }}>
                  Admin Rating
                </div>
                <UpdateStarRating
                  updateId={item.id}
                  rating={item.adminRating}
                  ratingNote={item.ratingNote}
                  canRate={canRate}
                  onRate={onRate}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Google Drive-style Fullscreen Attachment Lightbox */}
      {activePreview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Attachment Preview"
          data-testid="work-update-attachment-lightbox"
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
              padding: '12px 18px',
              background: 'rgba(20, 20, 22, 0.9)',
              color: '#FFFFFF',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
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
                style={{ padding: '6px 8px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.2)', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}
              >
                <ZoomOut size={15} />
              </button>
              <span style={{ fontSize: '12px', minWidth: '42px', textAlign: 'center' }}>{zoomLevel}%</span>
              <button
                type="button"
                onClick={() => setZoomLevel((z) => Math.min(250, z + 25))}
                aria-label="Zoom in"
                style={{ padding: '6px 8px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.2)', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}
              >
                <ZoomIn size={15} />
              </button>
              {activePreview.mimeType !== 'application/pdf' && (
                <button
                  type="button"
                  onClick={() => setRotationDeg((r) => (r + 90) % 360)}
                  aria-label="Rotate image"
                  style={{ padding: '6px 8px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.2)', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}
                >
                  <RotateCw size={15} />
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  void downloadAuthenticatedFile(
                    buildWorkUpdateFileUrl(activePreview.key, true),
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
                style={{ padding: '6px 8px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.2)', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}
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
              padding: '16px',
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
                fileUrl={buildWorkUpdateFileUrl(activePreview.key, false)}
                fileName={activePreview.name}
                headers={resolveAuthHeaders(headers)}
                height="72vh"
                zoomLevel={zoomLevel}
                rotationDeg={rotationDeg}
                onDownload={() =>
                  void downloadAuthenticatedFile(
                    buildWorkUpdateFileUrl(activePreview.key, true),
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
