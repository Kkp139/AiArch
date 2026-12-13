import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Pencil,
  RotateCw,
  Trash2,
  UploadCloud,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { AuthenticatedFilePreview } from '../common/AuthenticatedFilePreview';
import { downloadAuthenticatedFile } from '../../utils/fileDownload';

export interface SitePhotoDocItem {
  id: string;
  fileName: string;
  fileSizeBytes?: number;
  mimeType?: string;
  createdAt?: string;
}

interface SitePhotosGalleryViewProps {
  projectCode: string;
  projectName: string;
  documents: SitePhotoDocItem[];
  headers: Record<string, string>;
  onBack: () => void;
  onRefresh: () => Promise<void> | void;
  compact?: boolean;
  portfolioProjectId?: string;
  title?: string;
}

const SITE_PHOTOS_MAX_BYTES = 50 * 1024 * 1024;
const SITE_PHOTOS_ACCEPT = '.png,.jpg,.jpeg,.webp,.pdf,.mp4,.mov,.webm,.mkv';
const VIDEO_EXTS = new Set(['mp4', 'mov', 'webm', 'mkv']);
const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp']);

function getExt(fileName: string): string {
  const parts = fileName.toLowerCase().split('.');
  return parts.length > 1 ? parts.pop() || '' : '';
}

function formatSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Unable to read "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

const AuthenticatedSitePhotoThumb: React.FC<{
  doc: SitePhotoDocItem;
  headers: Record<string, string>;
  contentUrl: string;
  onClick: () => void;
}> = ({ doc, headers, contentUrl, onClick }) => {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let objUrl: string | null = null;
    (async () => {
      try {
        const res = await fetch(contentUrl, { headers });
        if (!res.ok) return;
        const blob = await res.blob();
        if (!active) return;
        objUrl = URL.createObjectURL(blob);
        setUrl(objUrl);
      } catch {
        // Fallback to icon
      }
    })();
    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [contentUrl, headers]);

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Preview ${doc.fileName}`}
      style={{
        width: '100%',
        aspectRatio: '4 / 3',
        borderRadius: '12px',
        overflow: 'hidden',
        border: '1px solid #EAE5DD',
        background: '#FAF8F5',
        padding: 0,
        cursor: 'pointer',
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {url ? (
        <img
          src={url}
          alt={doc.fileName}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
      ) : (
        <ImageIcon size={24} color="#BF935A" />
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
          color: '#FFFFFF',
          fontSize: '11px',
          fontWeight: 600,
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{doc.fileName}</span>
        <Maximize2 size={12} style={{ flexShrink: 0 }} />
      </div>
    </button>
  );
};

export const SitePhotosGalleryView: React.FC<SitePhotosGalleryViewProps> = ({
  projectCode,
  projectName,
  documents,
  headers,
  onBack,
  onRefresh,
  compact = false,
  portfolioProjectId,
  title = 'Site Photos',
}) => {
  const isPortfolio = Boolean(portfolioProjectId);
  const getContentUrl = (docId: string, download = false) => {
    const base = isPortfolio
      ? `/api/portfolio/items/${encodeURIComponent(docId)}/content`
      : `/api/vault/document/${encodeURIComponent(docId)}/content`;
    return download ? `${base}?download=1` : base;
  };
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<SitePhotoDocItem | null>(null);
  const [zoom, setZoom] = useState(100);
  const [rotate, setRotate] = useState(0);

  const imageDocs = documents.filter((d) => IMAGE_EXTS.has(getExt(d.fileName)));
  const videoDocs = documents.filter((d) => VIDEO_EXTS.has(getExt(d.fileName)));
  const pdfDocs = documents.filter((d) => getExt(d.fileName) === 'pdf');
  const previewableDocs = [...imageDocs, ...pdfDocs];

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBanner(null);
    const list = Array.from(files);

    for (const file of list) {
      const ext = getExt(file.name);
      if (!IMAGE_EXTS.has(ext) && !VIDEO_EXTS.has(ext) && ext !== 'pdf') {
        setBanner({
          type: 'error',
          text: `"${file.name}" is not supported. Allowed: Images, PDF, and Videos (MP4/MOV/WEBM/MKV).`,
        });
        return;
      }
      if (file.size <= 0) {
        setBanner({ type: 'error', text: `"${file.name}" is empty (0 KB) and cannot be uploaded.` });
        return;
      }
      if (file.size > SITE_PHOTOS_MAX_BYTES) {
        setBanner({ type: 'error', text: `"${file.name}" exceeds the 50 MB maximum file size limit.` });
        return;
      }
    }

    setUploading(true);
    try {
      for (const file of list) {
        const presignUrl = isPortfolio
          ? `/api/portfolio/projects/${encodeURIComponent(portfolioProjectId!)}/presigned-upload`
          : '/api/vault/presigned-upload';
        const presignBody = isPortfolio
          ? { fileName: file.name, fileSizeBytes: file.size }
          : {
              projectCode,
              filename: file.name,
              categoryCode: '17_SITE_PHOTOS',
              fileSizeBytes: file.size,
              createDocument: true,
            };
        const presignRes = await fetch(presignUrl, {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify(presignBody),
        });
        const presignData = await presignRes.json().catch(() => ({}));
        if (!presignRes.ok) {
          throw new Error(presignData.error || `Failed to upload "${file.name}".`);
        }
        const contentBase64 = await readFileAsBase64(file);
        const bytesUrl = isPortfolio
          ? `/api/portfolio/projects/${encodeURIComponent(portfolioProjectId!)}/upload-bytes`
          : '/api/vault/upload-bytes';
        const bytesBody = isPortfolio
          ? { fileKey: presignData.fileKey, fileName: file.name, contentBase64 }
          : {
              fileKey: presignData.fileKey,
              contentBase64,
              projectCode,
              documentId: presignData.documentId,
            };
        const bytesRes = await fetch(bytesUrl, {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify(bytesBody),
        });
        if (!bytesRes.ok) {
          const err = await bytesRes.json().catch(() => ({}));
          throw new Error(err.error || `Failed to save "${file.name}".`);
        }
      }
      setBanner({ type: 'success', text: `Uploaded ${list.length} file(s) to ${title}.` });
      await onRefresh();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Upload failed.' });
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleQuickRename = async (docId: string) => {
    const next = renameDraft.trim();
    if (!next) return;
    setBusyId(docId);
    setBanner(null);
    try {
      const renameUrl = isPortfolio
        ? `/api/portfolio/items/${encodeURIComponent(docId)}/rename`
        : `/api/vault/document/${encodeURIComponent(docId)}/rename`;
      const res = await fetch(renameUrl, {
        method: 'PATCH',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Rename failed.');
      setRenamingId(null);
      setRenameDraft('');
      setBanner({ type: 'success', text: 'File renamed.' });
      await onRefresh();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Rename failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleQuickDelete = async (doc: SitePhotoDocItem) => {
    setBusyId(doc.id);
    setBanner(null);
    try {
      const deleteUrl = isPortfolio
        ? `/api/portfolio/items/${encodeURIComponent(doc.id)}`
        : `/api/vault/document/${encodeURIComponent(doc.id)}`;
      const res = await fetch(deleteUrl, {
        method: 'DELETE',
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Delete failed.');
      setBanner({ type: 'success', text: `Deleted "${doc.fileName}".` });
      await onRefresh();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Delete failed.' });
    } finally {
      setBusyId(null);
    }
  };

  const renderQuickActions = (doc: SitePhotoDocItem) =>
    renamingId === doc.id ? (
      <div style={{ display: 'flex', gap: '4px', alignItems: 'center', marginTop: '6px' }}>
        <input
          type="text"
          value={renameDraft}
          onChange={(e) => setRenameDraft(e.target.value)}
          style={{
            flex: 1,
            minWidth: 0,
            padding: '5px 8px',
            borderRadius: '7px',
            border: '1px solid #D5CEC4',
            fontSize: '12px',
          }}
        />
        <button
          type="button"
          disabled={busyId === doc.id}
          onClick={() => void handleQuickRename(doc.id)}
          aria-label="Save rename"
          style={{ padding: '5px 7px', borderRadius: '7px', border: 'none', background: '#352618', color: '#FFFFFF', cursor: 'pointer' }}
        >
          <Check size={13} />
        </button>
        <button
          type="button"
          onClick={() => setRenamingId(null)}
          aria-label="Cancel rename"
          style={{ padding: '5px 7px', borderRadius: '7px', border: '1px solid #E5DFD5', background: '#FAF8F5', color: '#352618', cursor: 'pointer' }}
        >
          <X size={13} />
        </button>
      </div>
    ) : (
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <button
          type="button"
          aria-label={`Download ${doc.fileName}`}
          onClick={() =>
            void downloadAuthenticatedFile(
              getContentUrl(doc.id, true),
              headers,
              doc.fileName,
            )
          }
          style={{
            padding: '5px 8px',
            borderRadius: '8px',
            border: '1px solid #E5DFD5',
            background: '#FAF8F5',
            color: '#352618',
            fontSize: '11.5px',
            fontWeight: 700,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            cursor: 'pointer',
          }}
        >
          <Download size={12} /> Download
        </button>
        <button
          type="button"
          aria-label={`Rename ${doc.fileName}`}
          onClick={() => {
            setRenamingId(doc.id);
            setRenameDraft(doc.fileName);
          }}
          style={{ padding: '5px', borderRadius: '8px', border: '1px solid #E5DFD5', background: '#FFFFFF', color: '#352618', cursor: 'pointer' }}
        >
          <Pencil size={12} />
        </button>
        <button
          type="button"
          disabled={busyId === doc.id}
          aria-label={`Delete ${doc.fileName}`}
          onClick={() => void handleQuickDelete(doc)}
          style={{ padding: '5px', borderRadius: '8px', border: '1px solid #FECDCA', background: '#FEF3F2', color: '#B42318', cursor: 'pointer' }}
        >
          <Trash2 size={12} />
        </button>
      </div>
    );

  const previewIndex = previewDoc ? previewableDocs.findIndex((d) => d.id === previewDoc.id) : -1;

  return (
    <div data-testid="site-photos-gallery-view" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          flexWrap: 'wrap',
          background: '#FFFFFF',
          borderRadius: '16px',
          padding: compact ? '12px 14px' : '16px 20px',
          border: '1px solid #EAE5DD',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button
            type="button"
            onClick={onBack}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              padding: '7px 11px',
              borderRadius: '10px',
              border: '1px solid #E5DFD5',
              background: '#FAF8F5',
              color: '#352618',
              fontSize: '12.5px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <ChevronLeft size={15} /> Back
          </button>
          <div>
            <h2 style={{ margin: 0, fontSize: compact ? '16px' : '18px', fontWeight: 800, color: '#1D1D1F' }}>
              {title}
            </h2>
            <div style={{ fontSize: '12px', color: '#686869' }}>
              {projectName} • {documents.length} {documents.length === 1 ? 'item' : 'items'}
            </div>
          </div>
        </div>

        <div>
          <input
            ref={inputRef}
            type="file"
            accept={SITE_PHOTOS_ACCEPT}
            multiple
            disabled={uploading}
            onChange={(e) => void handleUploadFiles(e.target.files)}
            style={{ display: 'none' }}
            data-testid="site-photos-file-input"
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
            data-testid="site-photos-upload-btn"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
              padding: '9px 14px',
              borderRadius: '10px',
              border: 'none',
              background: '#352618',
              color: '#FFFFFF',
              fontSize: '12.5px',
              fontWeight: 700,
              cursor: uploading ? 'not-allowed' : 'pointer',
            }}
          >
            {uploading ? <Loader2 size={14} className="animate-spin" /> : <UploadCloud size={15} />}
            <span>{uploading ? 'Uploading...' : 'Upload Media / PDF'}</span>
          </button>
        </div>
      </div>

      {banner && (
        <div
          role="alert"
          style={{
            padding: '10px 14px',
            borderRadius: '12px',
            fontSize: '12.5px',
            fontWeight: 600,
            background: banner.type === 'success' ? '#ECFDF3' : '#FEF3F2',
            color: banner.type === 'success' ? '#027A48' : '#B42318',
            border: `1px solid ${banner.type === 'success' ? '#ABEFC6' : '#FECDCA'}`,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit' }}>
            <X size={14} />
          </button>
        </div>
      )}

      {documents.length === 0 ? (
        <div
          style={{
            background: '#FFFFFF',
            borderRadius: '18px',
            border: '1px solid #EAE5DD',
            padding: '44px 20px',
            textAlign: 'center',
          }}
        >
          <ImageIcon size={36} color="#BF935A" style={{ margin: '0 auto 10px' }} />
          <h4 style={{ margin: '0 0 6px', fontSize: '15px', fontWeight: 700, color: '#1D1D1F' }}>
            No site photos or media yet
          </h4>
          <p style={{ margin: 0, fontSize: '12.5px', color: '#686869' }}>
            Upload site photos, videos (up to 50 MB), or PDF reports here.
          </p>
        </div>
      ) : (
        <>
          {imageDocs.length > 0 && (
            <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '16px', border: '1px solid #EAE5DD' }}>
              <div style={{ fontSize: '13px', fontWeight: 800, color: '#352618', marginBottom: '10px' }}>
                Photos ({imageDocs.length})
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: compact ? 'repeat(2, minmax(0, 1fr))' : 'repeat(auto-fill, minmax(190px, 1fr))',
                  gap: '12px',
                }}
              >
                {imageDocs.map((doc) => (
                  <div key={doc.id} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <AuthenticatedSitePhotoThumb
                      doc={doc}
                      headers={headers}
                      contentUrl={getContentUrl(doc.id)}
                      onClick={() => {
                        setPreviewDoc(doc);
                        setZoom(100);
                        setRotate(0);
                      }}
                    />
                    {renderQuickActions(doc)}
                  </div>
                ))}
              </div>
            </div>
          )}

          {videoDocs.length > 0 && (
            <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '16px', border: '1px solid #EAE5DD', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ fontSize: '13px', fontWeight: 800, color: '#352618' }}>
                Videos ({videoDocs.length})
              </div>
              {videoDocs.map((doc) => (
                <div
                  key={doc.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    flexWrap: 'wrap',
                    padding: '10px 12px',
                    borderRadius: '12px',
                    border: '1px solid #EFECE6',
                    background: '#FAF8F5',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                    <div style={{ width: '34px', height: '34px', borderRadius: '9px', background: '#EDE9FE', color: '#5B21B6', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Film size={16} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '13px', fontWeight: 700, color: '#1D1D1F', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {doc.fileName}
                      </div>
                      <div style={{ fontSize: '11px', color: '#686869' }}>
                        Video {doc.fileSizeBytes ? `• ${formatSize(doc.fileSizeBytes)}` : ''}
                      </div>
                    </div>
                  </div>
                  {renderQuickActions(doc)}
                </div>
              ))}
            </div>
          )}

          {pdfDocs.length > 0 && (
            <div style={{ background: '#FFFFFF', borderRadius: '16px', padding: '16px', border: '1px solid #EAE5DD', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ fontSize: '13px', fontWeight: 800, color: '#352618' }}>
                PDF Documents ({pdfDocs.length})
              </div>
              {pdfDocs.map((doc) => (
                <div
                  key={doc.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    flexWrap: 'wrap',
                    padding: '10px 12px',
                    borderRadius: '12px',
                    border: '1px solid #EFECE6',
                    background: '#FAF8F5',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                    <div style={{ width: '34px', height: '34px', borderRadius: '9px', background: '#FEF3F2', color: '#B42318', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <FileText size={16} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '13px', fontWeight: 700, color: '#1D1D1F', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {doc.fileName}
                      </div>
                      <div style={{ fontSize: '11px', color: '#686869' }}>
                        PDF {doc.fileSizeBytes ? `• ${formatSize(doc.fileSizeBytes)}` : ''}
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewDoc(doc);
                        setZoom(100);
                        setRotate(0);
                      }}
                      style={{
                        padding: '5px 9px',
                        borderRadius: '8px',
                        border: 'none',
                        background: '#352618',
                        color: '#FFFFFF',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        cursor: 'pointer',
                      }}
                    >
                      <Eye size={12} /> Preview
                    </button>
                    {renderQuickActions(doc)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* Google Drive-style Lightbox for Photos & PDFs */}
      {previewDoc && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="site-photos-lightbox"
          onClick={() => setPreviewDoc(null)}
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
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '12px 18px',
              background: 'rgba(20, 20, 22, 0.92)',
              color: '#FFFFFF',
              gap: '10px',
            }}
          >
            <span style={{ fontSize: '13.5px', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {previewDoc.fileName}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
              <button type="button" onClick={() => setZoom((z) => Math.max(50, z - 25))} style={{ padding: '6px 8px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.2)', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}>
                <ZoomOut size={15} />
              </button>
              <span style={{ fontSize: '12px' }}>{zoom}%</span>
              <button type="button" onClick={() => setZoom((z) => Math.min(250, z + 25))} style={{ padding: '6px 8px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.2)', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}>
                <ZoomIn size={15} />
              </button>
              {getExt(previewDoc.fileName) !== 'pdf' && (
                <button type="button" onClick={() => setRotate((r) => (r + 90) % 360)} style={{ padding: '6px 8px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.2)', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}>
                  <RotateCw size={15} />
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  void downloadAuthenticatedFile(
                    getContentUrl(previewDoc.id, true),
                    headers,
                    previewDoc.fileName,
                  )
                }
                style={{ padding: '6px 11px', borderRadius: '8px', border: 'none', background: '#BF935A', color: '#FFFFFF', fontSize: '12px', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
              >
                <Download size={13} /> Download
              </button>
              <button type="button" onClick={() => setPreviewDoc(null)} aria-label="Close preview" style={{ padding: '6px 8px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.2)', background: 'transparent', color: '#FFFFFF', cursor: 'pointer' }}>
                <X size={15} />
              </button>
            </div>
          </div>

          <div onClick={(e) => e.stopPropagation()} style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', position: 'relative' }}>
            {previewableDocs.length > 1 && previewIndex >= 0 && (
              <button
                type="button"
                onClick={() => setPreviewDoc(previewableDocs[(previewIndex - 1 + previewableDocs.length) % previewableDocs.length])}
                style={{ position: 'absolute', left: '16px', zIndex: 10, width: '38px', height: '38px', borderRadius: '999px', border: '1px solid rgba(255,255,255,0.25)', background: 'rgba(20,20,22,0.75)', color: '#FFFFFF', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <ChevronLeft size={18} />
              </button>
            )}
            <div style={{ width: '100%', maxWidth: '920px', background: '#FFFFFF', borderRadius: '14px', overflow: 'hidden' }}>
              <AuthenticatedFilePreview
                fileUrl={getContentUrl(previewDoc.id)}
                fileName={previewDoc.fileName}
                headers={headers}
                height="72vh"
                zoomLevel={zoom}
                rotationDeg={rotate}
              />
            </div>
            {previewableDocs.length > 1 && previewIndex >= 0 && (
              <button
                type="button"
                onClick={() => setPreviewDoc(previewableDocs[(previewIndex + 1) % previewableDocs.length])}
                style={{ position: 'absolute', right: '16px', zIndex: 10, width: '38px', height: '38px', borderRadius: '999px', border: '1px solid rgba(255,255,255,0.25)', background: 'rgba(20,20,22,0.75)', color: '#FFFFFF', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <ChevronRight size={18} />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
