import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import {
  ChevronLeft,
  Search,
  FileText,
  ChevronRight,
  Upload,
  Loader2,
  FolderKanban,
  Download,
  MoreVertical,
  FolderInput,
  Copy,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import { MobileViewToggle } from './MobileViewToggle';
import { AuthHeadersInput, formatShortDate, resolveAuthHeaders } from './mobileAuth';
import { isClientViewerLikeRole } from '../../utils/roleLabels';
import { downloadAuthenticatedFile } from '../../utils/fileDownload';
import { parseDrawingFilename } from '../../utils/drawingNaming';
import {
  VaultDocumentActionModal,
  type DocumentActionMode,
  type VaultFolderTarget,
} from '../shared/VaultActionModals';
import { CopyLinkButton } from '../shared/CopyLinkButton';

export interface DrawingItem {
  id: string;
  title: string;
  code: string;
  version: string;
  status: 'Approved' | 'Pending' | 'In Review';
  fileSize: string;
  uploadedBy: string;
  date: string;
  isDwg?: boolean;
  previewKey?: string | null;
  downloadUrl?: string;
  fileName?: string;
}

export interface MobileDrawingFolderViewProps {
  projectName: string;
  projectCode?: string;
  phaseName: string;
  phaseCode?: string;
  folderName: string;
  folderCategoryCode?: string;
  initialDocId?: string | null;
  isDeepLinkOpen?: boolean;
  onConsumeInitialDocId?: () => void;
  authHeaders?: Record<string, string>;
  getAuthHeaders?: AuthHeadersInput;
  userRole?: string;
  allowClientDownloads?: string;
  onBack: () => void;
  onNavigateProjects?: () => void;
  onNavigateDetail?: () => void;
  onSelectDrawing: (drawing: DrawingItem) => void;
  viewMode?: 'grid' | 'list';
  onViewModeChange?: (mode: 'grid' | 'list') => void;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

export const MobileDrawingFolderView: React.FC<MobileDrawingFolderViewProps> = ({
  projectName,
  projectCode,
  phaseName: _phaseName,
  phaseCode,
  folderName,
  folderCategoryCode,
  initialDocId,
  isDeepLinkOpen = false,
  onConsumeInitialDocId,
  authHeaders,
  getAuthHeaders,
  userRole,
  allowClientDownloads,
  onBack,
  onNavigateProjects,
  onNavigateDetail,
  onSelectDrawing,
  viewMode: propViewMode,
  onViewModeChange: propOnViewModeChange,
}) => {
  const [resolvedFolderCode, setResolvedFolderCode] = useState<string>(folderCategoryCode || folderName);
  const [resolvedPhaseCode, setResolvedPhaseCode] = useState<string>(phaseCode || 'CONCEPT');
  const [resolvedFolderTitle, setResolvedFolderTitle] = useState<string>(folderName);
  const [drawingsLoaded, setDrawingsLoaded] = useState(false);

  useEffect(() => {
    setResolvedFolderCode(folderCategoryCode || folderName);
    setResolvedFolderTitle(folderName);
  }, [folderCategoryCode, folderName]);

  useEffect(() => {
    if (phaseCode) setResolvedPhaseCode(phaseCode);
  }, [phaseCode]);
  const [internalViewMode, setInternalViewMode] = useState<'list' | 'grid'>('list');
  const [searchQuery, setSearchQuery] = useState('');
  const [drawings, setDrawings] = useState<DrawingItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const [projectStatus, setProjectStatus] = useState<string>('ACTIVE');
  const [effectiveDownloadPolicy, setEffectiveDownloadPolicy] = useState<string>(
    allowClientDownloads || 'VIEW_AND_DOWNLOAD'
  );
  const [statusBanner, setStatusBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [liveFolders, setLiveFolders] = useState<VaultFolderTarget[]>([]);
  const [openMenuDocId, setOpenMenuDocId] = useState<string | null>(null);
  const [docActionModal, setDocActionModal] = useState<{
    mode: DocumentActionMode;
    docId: string;
    docName: string;
    folderId: string;
  } | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionModalError, setActionModalError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const viewMode = propViewMode ?? internalViewMode;
  const setViewMode = propOnViewModeChange ?? setInternalViewMode;

  const fetchFolderDrawings = useCallback(async () => {
    if (!projectCode) return;
    setIsLoading(true);
    setDrawingsLoaded(false);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
      const res = await fetch(
        `/api/vault/projects/${encodeURIComponent(projectCode)}/documents`,
        { headers }
      );
      if (res.ok) {
        const data = await res.json();
        if (data.projectStatus) {
          setProjectStatus(String(data.projectStatus).toUpperCase());
        }
        if (data.allowClientDownloads) {
          setEffectiveDownloadPolicy(data.allowClientDownloads);
        }

        const mappedFolders: VaultFolderTarget[] = (data.folders || [])
          .filter((f: any) => String(f.categoryCode || '').toUpperCase() !== '17_SITE_PHOTOS')
          .map((f: any) => ({
            id: f.id,
            categoryCode: f.categoryCode,
            folderName: f.folderName,
            phaseGroup: f.phaseGroup,
            isCustom: Boolean(f.isCustom),
            isPhaseRoot: Boolean(f.isPhaseRoot),
            isCounted: f.isCounted !== false,
          }));
        setLiveFolders(mappedFolders);

        const lookupKey = folderCategoryCode || folderName;
        const normTarget = lookupKey.toLowerCase().replace(/[^a-z0-9]/g, '');
        const isOtherAlias = normTarget === '03other' || normTarget === '16other';
        const extractFolderKey = (s: string) =>
          s
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, ' ')
            .split(/\s+/)
            .find((w) => w && !/^\d+$/.test(w) && !['drgs', 'drawings', 'of', 'the', 'and'].includes(w)) || '';
        const targetKeyword = extractFolderKey(lookupKey);
        const matchedFolder =
          data.folders?.find((f: any) => {
            const normF = (f.folderName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
            const normCat = (f.categoryCode || '').toLowerCase().replace(/[^a-z0-9]/g, '');
            if (isOtherAlias && (normCat === '16other' || normF === '03other')) return true;
            return normF === normTarget || normCat === normTarget;
          }) ||
          data.folders?.find((f: any) => {
            const normF = (f.folderName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
            const normCat = (f.categoryCode || '').toLowerCase().replace(/[^a-z0-9]/g, '');
            return (
              normF.includes(normTarget) ||
              normTarget.includes(normF) ||
              normCat.includes(normTarget) ||
              normTarget.includes(normCat) ||
              (targetKeyword &&
                (extractFolderKey(f.folderName || '') === targetKeyword ||
                  extractFolderKey(f.categoryCode || '') === targetKeyword))
            );
          }) ||
          null;

        if (matchedFolder) {
          setActiveFolderId(matchedFolder.id);
          if (matchedFolder.categoryCode) setResolvedFolderCode(matchedFolder.categoryCode);
          if (matchedFolder.phaseGroup) setResolvedPhaseCode(matchedFolder.phaseGroup);
          if (matchedFolder.folderName) setResolvedFolderTitle(matchedFolder.folderName);
          if (matchedFolder.accessLevel) {
            setEffectiveDownloadPolicy(matchedFolder.accessLevel);
          }
          const mapped: DrawingItem[] = (matchedFolder.documents || []).map((doc: any) => {
            const cleanTitle = (doc.fileName || '')
              .replace(/\.[^/.]+$/, '')
              .replace(/^[A-Za-z0-9-]+_[a-z0-9]+_/i, '')
              .replace(/_/g, ' ');

            return {
              id: doc.id,
              title: cleanTitle || doc.fileName,
              fileName: doc.fileName,
              code: doc.isDwg ? 'DWG' : (doc.fileName?.split('.').pop() || 'FILE').toUpperCase(),
              version: doc.isApprovedDrawing ? 'Approved' : 'Draft',
              status: doc.isApprovedDrawing ? 'Approved' : 'Pending',
              fileSize: formatBytes(doc.fileSizeBytes),
              uploadedBy: doc.uploader?.fullName || 'Studio Architect',
              date: formatShortDate(doc.createdAt),
              isDwg: doc.isDwg,
              previewKey: doc.previewKey,
            };
          });
          setDrawings(mapped);
          setDrawingsLoaded(true);
        } else {
          setActiveFolderId(null);
          setDrawings([]);
          setDrawingsLoaded(true);
          if (isDeepLinkOpen || initialDocId) {
            setStatusBanner({
              type: 'error',
              message: 'Requested folder is no longer available.',
            });
            onConsumeInitialDocId?.();
          }
        }
      } else {
        const err = await res.json().catch(() => ({}));
        setStatusBanner({
          type: 'error',
          message: err.error || 'Unable to load vault folder documents.',
        });
        setDrawings([]);
      }
    } catch {
      setStatusBanner({ type: 'error', message: 'Network error while fetching folder documents.' });
      setDrawings([]);
    } finally {
      setIsLoading(false);
    }
  }, [projectCode, folderName, folderCategoryCode, isDeepLinkOpen, authHeaders, getAuthHeaders]);

  useEffect(() => {
    if (!initialDocId || !drawingsLoaded || isLoading) return;
    if (!activeFolderId) {
      setStatusBanner({
        type: 'error',
        message: 'Requested folder or drawing is no longer available.',
      });
      onConsumeInitialDocId?.();
      return;
    }
    const targetDoc = drawings.find((d) => d.id === initialDocId);
    if (targetDoc) {
      onSelectDrawing(targetDoc);
    } else {
      setStatusBanner({
        type: 'error',
        message: 'Requested drawing is no longer available.',
      });
    }
    onConsumeInitialDocId?.();
  }, [initialDocId, drawingsLoaded, isLoading, activeFolderId, drawings, onSelectDrawing, onConsumeInitialDocId]);

  useEffect(() => {
    fetchFolderDrawings();
  }, [fetchFolderDrawings]);

  useRealtimeSync(['documents', 'projects', 'verification'], () => {
    void fetchFolderDrawings();
  });

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !projectCode) return;

    const parsedName = parseDrawingFilename(file.name, projectCode);
    if (!parsedName.valid) {
      setStatusBanner({
        type: 'error',
        message: parsedName.errorMessage || 'Invalid filename format.',
      });
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setIsUploading(true);
    setStatusBanner(null);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
      const res = await fetch('/api/vault/presigned-upload', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          projectCode,
          filename: file.name,
          fileSizeBytes: file.size,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (data.fileKey) {
          const contentBase64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Failed to read selected file.'));
            reader.readAsDataURL(file);
          });
          if (contentBase64) {
            const bytesRes = await fetch('/api/vault/upload-bytes', {
              method: 'POST',
              headers,
              body: JSON.stringify({
                fileKey: data.fileKey,
                contentBase64,
                projectCode,
                documentId: data.documentId || data.document?.id,
              }),
            });
            if (!bytesRes.ok) {
              const errData = await bytesRes.json().catch(() => ({}));
              throw new Error(errData.error || 'Failed to persist drawing file bytes.');
            }
          }
        }
        setStatusBanner({
          type: 'success',
          message: `Drawing "${file.name}" uploaded to ${data.targetFolder?.folderName || folderName}.`,
        });
        await fetchFolderDrawings();
      } else {
        setStatusBanner({
          type: 'error',
          message: data.error || 'Upload rejected by studio validation.',
        });
      }
    } catch (err: any) {
      setStatusBanner({ type: 'error', message: err?.message || 'Upload failed due to a network error.' });
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleDownloadDrawing = async (e: React.MouseEvent, drawing: DrawingItem) => {
    e.stopPropagation();
    setStatusBanner(null);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
      const res = await fetch(`/api/vault/document/${encodeURIComponent(drawing.id)}/download`, {
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatusBanner({
          type: 'error',
          message: data.error || 'Download blocked by project permissions.',
        });
        return;
      }

      if (data.downloadUrl) {
        await downloadAuthenticatedFile(
          data.downloadUrl,
          headers,
          data.fileName || drawing.title
        );
      } else {
        setStatusBanner({
          type: 'success',
          message: `Verified sheet "${data.fileName || drawing.title}" is ready.`,
        });
      }
    } catch {
      setStatusBanner({ type: 'error', message: 'Unable to fetch drawing download URL.' });
    }
  };

  const runDocumentAction = async (
    url: string,
    method: 'POST' | 'PATCH' | 'DELETE',
    body: Record<string, unknown>,
    successMsg: string,
    fallbackErr: string,
  ) => {
    setActionBusy(true);
    setActionModalError(null);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
      const res = await fetch(url, {
        method,
        headers,
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || fallbackErr);
      setDocActionModal(null);
      setStatusBanner({ type: 'success', message: successMsg });
      await fetchFolderDrawings();
    } catch (err: any) {
      setActionModalError(err?.message || fallbackErr);
    } finally {
      setActionBusy(false);
    }
  };

  const handleMoveDocument = (docId: string, targetFolderId: string, reason: string) =>
    runDocumentAction(
      `/api/vault/document/${encodeURIComponent(docId)}/move`,
      'POST',
      { targetFolderId, reason },
      'File moved to destination folder.',
      'Move failed.',
    );

  const handleCopyDocument = (docId: string, targetFolderId: string, reason: string) =>
    runDocumentAction(
      `/api/vault/document/${encodeURIComponent(docId)}/copy`,
      'POST',
      { targetFolderId, reason },
      'File copied to destination folder.',
      'Copy failed.',
    );

  const handleRenameSubmit = (docId: string, newFileName: string, reason: string) =>
    runDocumentAction(
      `/api/vault/document/${encodeURIComponent(docId)}/rename`,
      'PATCH',
      { fileName: newFileName.trim(), reason },
      'Document renamed.',
      'Rename not supported or denied.',
    );

  const handleDeleteDocument = (docId: string, reason: string) =>
    runDocumentAction(
      `/api/vault/document/${encodeURIComponent(docId)}`,
      'DELETE',
      { reason },
      'Document deleted from folder.',
      'Delete rejected.',
    );

  const openDocumentAction = (mode: DocumentActionMode, drawing: DrawingItem) => {
    setOpenMenuDocId(null);
    setActionModalError(null);
    setDocActionModal({
      mode,
      docId: drawing.id,
      docName: drawing.fileName || drawing.title,
      folderId: activeFolderId || '',
    });
  };

  const renderDocumentActionMenu = (drawing: DrawingItem) => {
    if (!canManage) return null;
    const isMenuOpen = openMenuDocId === drawing.id;
    return (
      <div style={{ position: 'relative' }} onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          aria-label={`More actions for ${drawing.fileName || drawing.title}`}
          data-testid={`mobile-doc-actions-btn-${drawing.id}`}
          onClick={() => setOpenMenuDocId(isMenuOpen ? null : drawing.id)}
          style={{
            border: 'none',
            background: '#F5F5F7',
            borderRadius: '8px',
            padding: '6px',
            cursor: 'pointer',
            color: '#352618',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <MoreVertical size={14} />
        </button>
        {isMenuOpen && (
          <div
            style={{
              position: 'absolute',
              right: 0,
              top: '100%',
              marginTop: '4px',
              minWidth: '150px',
              background: '#FFFFFF',
              borderRadius: '12px',
              border: '1px solid #EAE5DD',
              boxShadow: '0 10px 25px rgba(0,0,0,0.12)',
              zIndex: 40,
              padding: '4px',
              display: 'flex',
              flexDirection: 'column',
              gap: '2px',
            }}
          >
            {([
              { mode: 'move' as const, label: 'Move to (Cut)', Icon: FolderInput, color: '#1D1D1F' },
              { mode: 'copy' as const, label: 'Copy to', Icon: Copy, color: '#1D1D1F' },
              { mode: 'rename' as const, label: 'Rename', Icon: Pencil, color: '#1D1D1F' },
              { mode: 'delete' as const, label: 'Delete', Icon: Trash2, color: '#B42318' },
            ]).map(({ mode, label, Icon, color }) => (
              <button
                key={mode}
                type="button"
                onClick={() => openDocumentAction(mode, drawing)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  width: '100%',
                  border: 'none',
                  background: 'transparent',
                  padding: '8px 10px',
                  borderRadius: '8px',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  color,
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <Icon size={13} /> {label}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };

  const filtered = drawings.filter(
    (d) =>
      d.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      d.code.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const isInactiveProject = projectStatus === 'INACTIVE';
  const canUpload = userRole === 'ADMIN';
  const canManage = (userRole === 'ADMIN' || userRole === 'STAFF') && !isInactiveProject;
  const isClientRole = userRole === 'CLIENT_LEADER' || isClientViewerLikeRole(userRole);
  const canDownload =
    !isClientViewerLikeRole(userRole) && (!isClientRole || effectiveDownloadPolicy !== 'VIEW_ONLY');

  return (
    <div
      style={{ flex: 1, paddingBottom: '120px', boxSizing: 'border-box', overflowX: 'hidden' }}
      onClick={() => openMenuDocId && setOpenMenuDocId(null)}
    >
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileUpload}
        accept=".pdf,.dwg,.dxf,.dgn,.jpg,.jpeg,.png,.webp"
        style={{ display: 'none' }}
      />

      {/* Subpage Header & Clickable Breadcrumbs */}
      <div className="figma-subpage-header">
        <div className="figma-breadcrumbs" style={{ flexWrap: 'wrap', wordBreak: 'break-word' }}>
          <span className="figma-breadcrumb-link" onClick={onNavigateProjects || onBack}>
            Projects
          </span>
          <span className="figma-breadcrumb-sep">&gt;</span>
          <span className="figma-breadcrumb-link" onClick={onNavigateDetail || onBack}>
            {projectName}
          </span>
          <span className="figma-breadcrumb-sep">&gt;</span>
          <span className="active" style={{ wordBreak: 'break-word' }}>{resolvedFolderTitle}</span>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            marginBottom: '14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
            <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Back">
              <ChevronLeft size={24} />
            </button>
            <h2
              style={{
                fontSize: '19px',
                fontWeight: 800,
                margin: 0,
                color: '#0C0C0D',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {resolvedFolderTitle}
            </h2>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
            {projectCode && (
              <CopyLinkButton
                target={{
                  projectCode,
                  phase: resolvedPhaseCode,
                  folder: resolvedFolderCode,
                }}
                compact
                title={`Copy link to ${folderName}`}
                testId="mobile-copy-link-folder-header"
              />
            )}
            {canUpload && (
              <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                backgroundColor: '#352618',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '10px',
                padding: '8px 12px',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              {isUploading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
              <span>{isUploading ? 'Uploading...' : 'Upload'}</span>
            </button>
          )}
          </div>
        </div>

        <div className="figma-search-row">
          <div className="figma-search-input-wrap">
            <Search size={18} />
            <input
              type="text"
              className="figma-search-input"
              placeholder="Search drawing title or format..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <MobileViewToggle viewMode={viewMode} onViewModeChange={setViewMode} />
        </div>
      </div>

      {statusBanner && (
        <div
          style={{
            margin: '12px 16px 0 16px',
            padding: '10px 14px',
            borderRadius: '12px',
            fontSize: '12px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            wordBreak: 'break-word',
            background: statusBanner.type === 'success' ? '#ECFDF3' : '#FEF3F2',
            color: statusBanner.type === 'success' ? '#027A48' : '#B42318',
            border: `1px solid ${statusBanner.type === 'success' ? '#ABEFC6' : '#FECDCA'}`,
          }}
        >
          <span style={{ minWidth: 0 }}>{statusBanner.message}</span>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit' }}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {isLoading && drawings.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '56px 20px', color: '#686869' }}>
          <Loader2 size={28} color="#352618" className="animate-spin" style={{ margin: '0 auto 10px' }} />
          <div style={{ fontSize: '13px' }}>Loading documents...</div>
        </div>
      ) : filtered.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '56px 20px' }}>
          <FolderKanban size={40} color="#BF935A" style={{ margin: '0 auto 12px auto', opacity: 0.75 }} />
          <h4 style={{ margin: '0 0 6px 0', fontSize: '16px', fontWeight: 700, color: '#0C0C0D' }}>
            {searchQuery ? `No drawings match "${searchQuery}"` : 'No documents uploaded yet'}
          </h4>
          <p style={{ margin: '0 0 16px 0', fontSize: '13px', color: '#686869' }}>
            {canUpload
              ? 'Upload PDF, DWG, DXF, or reference images directly to this folder.'
              : 'Documents uploaded by your studio team will appear here.'}
          </p>
          {canUpload && !searchQuery && (
            <button
              type="button"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              style={{
                backgroundColor: '#352618',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '12px',
                padding: '10px 18px',
                fontSize: '13px',
                fontWeight: 700,
                cursor: isUploading ? 'not-allowed' : 'pointer',
                opacity: isUploading ? 0.6 : 1,
              }}
            >
              {isUploading ? 'Uploading...' : 'Upload Drawing'}
            </button>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        <div className="figma-drawings-grid-container">
          {filtered.map((drawing) => {
            const isApproved = drawing.status === 'Approved';
            const dotColor = isApproved ? '#12B76A' : '#F79009';

            return (
              <div
                key={drawing.id}
                className="figma-drawing-grid-card"
                onClick={() => onSelectDrawing(drawing)}
                style={{ minWidth: 0, boxSizing: 'border-box' }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '12px',
                  }}
                >
                  <div
                    style={{
                      width: '38px',
                      height: '38px',
                      borderRadius: '10px',
                      background: '#352618',
                      color: '#FFFFFF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <FileText size={18} />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                    {projectCode && (
                      <CopyLinkButton
                        target={{
                          projectCode,
                          phase: resolvedPhaseCode,
                          folder: resolvedFolderCode,
                          docId: drawing.id,
                        }}
                        compact
                        title={`Copy link to ${drawing.title}`}
                        testId={`mobile-copy-link-doc-${drawing.id}`}
                      />
                    )}
                    {canDownload && (
                      <button
                        type="button"
                        title="Download"
                        onClick={(e) => handleDownloadDrawing(e, drawing)}
                        style={{
                          border: 'none',
                          background: '#F5F5F7',
                          borderRadius: '8px',
                          padding: '6px',
                          cursor: 'pointer',
                          color: '#352618',
                        }}
                      >
                        <Download size={14} />
                      </button>
                    )}
                    {renderDocumentActionMenu(drawing)}
                  </div>
                </div>

                <div
                  style={{
                    fontSize: '14px',
                    fontWeight: 700,
                    color: '#0C0C0D',
                    marginBottom: '6px',
                    lineHeight: 1.3,
                    wordBreak: 'break-word',
                  }}
                >
                  {drawing.title}
                </div>

                <div style={{ fontSize: '12px', color: '#686869', marginBottom: '10px' }}>
                  {drawing.code} • {drawing.fileSize}
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    borderTop: '1px solid #F0F0F2',
                    paddingTop: '10px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <span
                      style={{
                        width: '7px',
                        height: '7px',
                        borderRadius: '50%',
                        background: dotColor,
                      }}
                    />
                    <span style={{ fontSize: '11px', fontWeight: 600, color: '#4A4A4C' }}>
                      {drawing.status}
                    </span>
                  </div>
                  <span style={{ fontSize: '11px', color: '#979798' }}>{drawing.date}</span>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="figma-drawing-list-container">
          {filtered.map((drawing) => {
            const isApproved = drawing.status === 'Approved';
            const statusBg = isApproved ? '#ECFDF3' : '#FFFAEB';
            const statusColor = isApproved ? '#027A48' : '#B54708';

            return (
              <div
                key={drawing.id}
                className="figma-drawing-list-card"
                onClick={() => onSelectDrawing(drawing)}
              >
                <div
                  style={{
                    width: '44px',
                    height: '44px',
                    borderRadius: '12px',
                    background: '#352618',
                    color: '#FFFFFF',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <FileText size={20} />
                </div>

                <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                          marginBottom: '4px',
                        }}
                      >
                        <span
                          style={{
                            fontSize: '14px',
                            fontWeight: 700,
                            color: '#0C0C0D',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {drawing.title}
                        </span>
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: '6px',
                            background: statusBg,
                            color: statusColor,
                            flexShrink: 0,
                          }}
                        >
                          {drawing.status}
                        </span>
                      </div>

                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                          fontSize: '12px',
                          color: '#686869',
                          gap: '8px',
                        }}
                      >
                        <span style={{ minWidth: 0, wordBreak: 'break-word' }}>
                          {drawing.code} • {drawing.fileSize} • {drawing.uploadedBy}
                        </span>
                        <div
                          style={{ display: 'flex', alignItems: 'center', gap: '4px' }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          {projectCode && (
                            <CopyLinkButton
                              target={{
                                projectCode,
                                phase: resolvedPhaseCode,
                                folder: resolvedFolderCode,
                                docId: drawing.id,
                              }}
                              compact
                              title={`Copy link to ${drawing.title}`}
                              testId={`mobile-copy-link-doc-row-${drawing.id}`}
                            />
                          )}
                          {canDownload && (
                            <button
                              type="button"
                              title="Download"
                              onClick={(e) => handleDownloadDrawing(e, drawing)}
                              style={{
                                border: 'none',
                                background: '#F5F5F7',
                                borderRadius: '6px',
                                padding: '4px 6px',
                                cursor: 'pointer',
                                color: '#352618',
                              }}
                            >
                              <Download size={13} />
                            </button>
                          )}
                          {renderDocumentActionMenu(drawing)}
                        </div>
                      </div>
                </div>

                <ChevronRight size={18} color="#979798" style={{ flexShrink: 0 }} />
              </div>
            );
          })}
        </div>
      )}

      <VaultDocumentActionModal
        isOpen={Boolean(docActionModal)}
        mode={docActionModal?.mode || 'move'}
        documentId={docActionModal?.docId || ''}
        documentName={docActionModal?.docName || ''}
        currentFolderId={docActionModal?.folderId || ''}
        folders={liveFolders}
        busy={actionBusy}
        error={actionModalError}
        onClose={() => setDocActionModal(null)}
        onSubmitMove={handleMoveDocument}
        onSubmitCopy={handleCopyDocument}
        onSubmitRename={handleRenameSubmit}
        onSubmitDelete={handleDeleteDocument}
      />
    </div>
  );
};
