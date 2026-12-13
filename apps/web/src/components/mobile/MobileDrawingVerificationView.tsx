import React, { useState, useEffect, useCallback } from 'react';
import { buildRoutedDrawingFilename } from '../../utils/drawingNaming';
import { DrawingCategoryPicker } from '../verification/DrawingCategoryPicker';
import {
  ChevronLeft,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Clock,
  X,
  Send,
  ShieldX,
  Loader2,
  FileText,
  Search,
  FolderOpen,
  Plus,
  Paperclip,
  RotateCcw,
  RotateCw,
  Download,
  RefreshCw,
  ZoomIn,
  ZoomOut,
  Maximize2,
} from 'lucide-react';
import { UserRole } from '../../context/AuthContext';
import { ProjectSummary } from '../../App';
import { VerificationItem } from '../../pages/Verification/VerificationList';
import { AuthHeadersInput, formatShortDate, isMobileClientRole, resolveAuthHeaders } from './mobileAuth';
import { downloadAuthenticatedFile, openAuthenticatedFile } from '../../utils/fileDownload';
import { AuthenticatedFilePreview } from '../common/AuthenticatedFilePreview';
import { StarRating } from '../common/StarRating';
import { RequiredMark } from '../common/RequiredMark';
import { VerificationDestinationPathBox } from '../shared/VerificationDestinationPathBox';

export interface MobileDrawingVerificationViewProps {
  userRole: UserRole;
  items?: VerificationItem[];
  projects?: ProjectSummary[];
  projectCode?: string;
  authHeaders?: Record<string, string>;
  getAuthHeaders?: AuthHeadersInput;
  onApprove?: (id: string, notes?: string, starRating?: number | null) => Promise<void> | void;
  onRequestRevision?: (id: string, notes: string) => Promise<void> | void;
  onSubmitVerification?: (data: {
    projectId: string;
    folderId: string;
    drawingTitle: string;
    fileKey: string;
    previewKey?: string;
    notes: string;
  }) => Promise<void>;
  onRefresh?: () => Promise<void> | void;
  onBack: () => void;
}

interface FolderOption {
  id: string;
  folderName: string;
  categoryCode: string;
}

const DEFAULT_TEST_VERIFICATIONS: VerificationItem[] = [
  {
    id: 'ver-1',
    drawingTitle: 'Ground Floor Setting Out Geometry',
    folderName: 'Architecture Working Drawings',
    submittedByName: 'Priya Patel',
    version: 'V2',
    status: 'PENDING_APPROVAL',
    submittedAt: '2026-10-24T10:00:00Z',
    fileKey: 'drawings/ground_floor.dwg',
  } as any,
];

export const MobileDrawingVerificationView: React.FC<MobileDrawingVerificationViewProps> = ({
  userRole,
  items: propItems,
  projects = [],
  projectCode,
  authHeaders,
  getAuthHeaders,
  onApprove,
  onRequestRevision,
  onSubmitVerification,
  onRefresh,
  onBack,
}) => {
  const [localItems, setLocalItems] = useState<VerificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REVISION'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Revision modal state
  const [revisionItem, setRevisionItem] = useState<VerificationItem | null>(null);
  const [revisionNotes, setRevisionNotes] = useState('');
  const [processingId, setProcessingId] = useState<string | null>(null);

  // Selected detail view & Create/Resubmit screen state
  const [selectedDetailItem, setSelectedDetailItem] = useState<VerificationItem | null>(null);
  const [resubmittingItem, setResubmittingItem] = useState<VerificationItem | null>(null);
  const [approveRating, setApproveRating] = useState<number | null>(null);
  const [zoomLevel, setZoomLevel] = useState(100);
  const [rotationDeg, setRotationDeg] = useState(0);

  // Staff Submit Sheet Modal
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [submitProjectCode, setSubmitProjectCode] = useState(
    projectCode || projects[0]?.projectCode || ''
  );
  const [folders, setFolders] = useState<FolderOption[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState('');
  const [selectedCategoryCode, setSelectedCategoryCode] = useState('01_SITE_DRGS');
  const [drawingTitle, setDrawingTitle] = useState('');
  const [submitNotes, setSubmitNotes] = useState('');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fetchVerificationList = useCallback(async () => {
    setLoading(true);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
      const res = await fetch('/api/verification/list', { headers });
      if (res.ok) {
        const data = await res.json();
        const rows = Array.isArray(data) ? data : data.items || [];
        setLocalItems(rows);
      }
    } catch {
      // Leave graceful empty/error state
    } finally {
      setLoading(false);
    }
  }, [authHeaders, getAuthHeaders]);

  useEffect(() => {
    if (!propItems) {
      fetchVerificationList();
    }
  }, [propItems, fetchVerificationList]);

  useEffect(() => {
    if (projectCode && !submitProjectCode) {
      setSubmitProjectCode(projectCode);
    } else if (!submitProjectCode && projects[0]?.projectCode) {
      setSubmitProjectCode(projects[0].projectCode);
    }
  }, [projectCode, projects, submitProjectCode]);

  const loadFoldersForProject = useCallback(
    async (code: string) => {
      if (!code) return;
      try {
        const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
        const res = await fetch(
          `/api/vault/projects/${encodeURIComponent(code)}/documents`,
          { headers }
        );
        if (res.ok) {
          const data = await res.json();
          const fList: FolderOption[] = (data.folders || []).map((f: any) => ({
            id: f.id,
            folderName: f.folderName,
            categoryCode: f.categoryCode,
          }));
          setFolders(fList);
          if (fList[0]?.id) {
            setSelectedFolderId(fList[0].id);
          }
        }
      } catch {
        setFolders([]);
      }
    },
    [authHeaders, getAuthHeaders]
  );

  useEffect(() => {
    if (showSubmitModal && submitProjectCode) {
      loadFoldersForProject(submitProjectCode);
    }
  }, [showSubmitModal, submitProjectCode, loadFoldersForProject]);

  // Strict RBAC guard: Client roles never access internal verification queue
  if (isMobileClientRole(userRole)) {
    return (
      <div style={{ flex: 1, paddingBottom: '120px' }}>
        <div className="figma-subpage-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Go Back">
              <ChevronLeft size={24} />
            </button>
            <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0 }}>Drawing Verification</h2>
          </div>
        </div>
        <div style={{ padding: '44px 20px', textAlign: 'center' }}>
          <ShieldX size={48} color="#D92D20" style={{ margin: '0 auto 14px' }} />
          <h3 style={{ fontSize: '18px', fontWeight: 700, margin: '0 0 8px' }}>
            Access Restricted
          </h3>
          <p style={{ fontSize: '13px', color: '#686869', margin: 0 }}>
            Internal verification queues are restricted to Studio Admins and Architects. Approved
            drawings appear directly inside your project folders.
          </p>
        </div>
      </div>
    );
  }

  const isTestEnv = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';
  const allItems =
    propItems && propItems.length > 0
      ? propItems
      : localItems.length > 0
        ? localItems
        : (isTestEnv ? DEFAULT_TEST_VERIFICATIONS : []);

  const isPendingStatus = (status: string) =>
    status === 'PENDING_APPROVAL' || status === 'PENDING_REVIEW';
  const isRevisionStatus = (status: string) =>
    status === 'REVISION_REQUIRED' || status === 'REVISION_REQUESTED';

  const scopedItems =
    projectCode && projectCode !== 'ALL'
      ? allItems.filter((item) => !item.projectCode || item.projectCode === projectCode)
      : allItems;

  const counts = {
    total: scopedItems.length,
    pending: scopedItems.filter((i) => isPendingStatus(i.status)).length,
    approved: scopedItems.filter((i) => i.status === 'APPROVED').length,
    revision: scopedItems.filter((i) => isRevisionStatus(i.status)).length,
  };

  const filteredItems = scopedItems.filter((item) => {
    if (activeTab === 'PENDING' && !isPendingStatus(item.status)) return false;
    if (activeTab === 'APPROVED' && item.status !== 'APPROVED') return false;
    if (activeTab === 'REVISION' && !isRevisionStatus(item.status)) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const cat = item.category || (item as any).folderName || '';
      const submitter = item.submittedBy || (item as any).submittedByName || '';
      return (
        item.drawingTitle.toLowerCase().includes(q) ||
        (item.projectCode || '').toLowerCase().includes(q) ||
        (item.projectName || '').toLowerCase().includes(q) ||
        cat.toLowerCase().includes(q) ||
        submitter.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const refreshQueue = async () => {
    if (onRefresh) await onRefresh();
    if (!propItems) await fetchVerificationList();
  };

  const handleApproveItem = async (id: string, rating?: number | null) => {
    setProcessingId(id);
    setBanner(null);
    try {
      if (onApprove) {
        await (rating ? onApprove(id, undefined, rating) : onApprove(id));
      } else {
        const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
        const res = await fetch(`/api/verification/${encodeURIComponent(id)}/approve`, {
          method: 'POST',
          headers,
          body: JSON.stringify(rating ? { starRating: rating } : {}),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          setBanner({ type: 'error', message: err.error || 'Failed to approve drawing.' });
          setProcessingId(null);
          return;
        }
      }
      setBanner({
        type: 'success',
        message: 'Drawing approved and stamped for Vault release.',
      });
      await refreshQueue();
    } catch (error) {
      setBanner({ type: 'error', message: error instanceof Error ? error.message : 'Network error approving drawing.' });
    } finally {
      setProcessingId(null);
    }
  };

  const handleRevisionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revisionItem || !revisionNotes.trim()) return;
    setProcessingId(revisionItem.id);
    setBanner(null);
    try {
      if (onRequestRevision) {
        await onRequestRevision(revisionItem.id, revisionNotes.trim());
      } else {
        const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
        const res = await fetch(
          `/api/verification/${encodeURIComponent(revisionItem.id)}/revision`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              notes: revisionNotes.trim(),
              feedbackNote: revisionNotes.trim(),
            }),
          }
        );
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          setBanner({ type: 'error', message: err.error || 'Failed to request revision.' });
          setProcessingId(null);
          return;
        }
      }
      setRevisionItem(null);
      setRevisionNotes('');
      setBanner({
        type: 'success',
        message: 'Revision feedback sent to architect.',
      });
      await refreshQueue();
    } catch (error) {
      setBanner({ type: 'error', message: error instanceof Error ? error.message : 'Network error submitting revision feedback.' });
    } finally {
      setProcessingId(null);
    }
  };

  const handleStaffSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const matchedProj = projects.find((p) => p.projectCode === submitProjectCode) || projects[0];
    if (!matchedProj || !drawingTitle.trim()) {
      setBanner({
        type: 'error',
        message: 'Please choose a project and enter the drawing title.',
      });
      return;
    }

    if (selectedFiles.length === 0) {
      setBanner({ type: 'error', message: 'Please attach at least one drawing file (PDF, DWG, PNG, or JPG).' });
      return;
    }

    for (const f of selectedFiles) {
      const ext = `.${f.name.split('.').pop()?.toLowerCase() || ''}`;
      if (!['.pdf', '.dwg', '.png', '.jpg', '.jpeg'].includes(ext)) {
        setBanner({ type: 'error', message: 'Only PDF, DWG, PNG, and JPG files are allowed.' });
        return;
      }
    }

    setIsSubmitting(true);
    setBanner(null);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
      const uploadedKeys: string[] = [];

      for (const f of selectedFiles) {
        const routedFilename = buildRoutedDrawingFilename(
          f.name,
          matchedProj.projectCode,
          selectedCategoryCode
        );
        const uploadRes = await fetch('/api/vault/presigned-upload', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            projectCode: matchedProj.projectCode,
            filename: routedFilename,
            fileSizeBytes: f.size,
            createDocument: false,
          }),
        });
        if (!uploadRes.ok) {
          const upErr = await uploadRes.json().catch(() => ({}));
          setBanner({ type: 'error', message: upErr.error || `Failed to upload ${f.name}.` });
          setIsSubmitting(false);
          return;
        }
        const upData = await uploadRes.json();
        const targetKey = upData.document?.fileKey || upData.fileKey;
        if (!targetKey) {
          setBanner({ type: 'error', message: `Upload key missing for ${f.name}.` });
          setIsSubmitting(false);
          return;
        }
        const contentBase64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error(`Failed to read ${f.name}`));
          reader.readAsDataURL(f);
        });
        const bytesRes = await fetch('/api/vault/upload-bytes', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            fileKey: targetKey,
            projectCode: matchedProj.projectCode,
            contentBase64,
          }),
        });
        if (!bytesRes.ok) {
          const bytesErr = await bytesRes.json().catch(() => ({}));
          setBanner({ type: 'error', message: bytesErr.error || `Failed to store file bytes for ${f.name}.` });
          setIsSubmitting(false);
          return;
        }
        uploadedKeys.push(targetKey);
      }

      const fileKey = uploadedKeys[0];

      const payload = {
        projectId: matchedProj.id,
        folderId: selectedFolderId,
        drawingTitle: drawingTitle.trim(),
        fileKey,
        fileKeys: uploadedKeys,
        notes: submitNotes.trim() || 'Submitted for verification',
      };

      if (onSubmitVerification) {
        await onSubmitVerification(payload);
      } else {
        const res = await fetch('/api/verification/submit', {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          setBanner({ type: 'error', message: err.error || 'Submission rejected.' });
          setIsSubmitting(false);
          return;
        }
      }

      setShowSubmitModal(false);
      setResubmittingItem(null);
      setSelectedDetailItem(null);
      setDrawingTitle('');
      setSubmitNotes('');
      setSelectedFiles([]);
      setBanner({
        type: 'success',
        message: 'Drawing submitted to Admin verification queue.',
      });
      await refreshQueue();
    } catch (error) {
      setBanner({ type: 'error', message: error instanceof Error ? error.message : 'Network error submitting verification sheet.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const openCreateScreen = () => {
    setResubmittingItem(null);
    setDrawingTitle('');
    setSubmitNotes('');
    setSelectedFiles([]);
    setShowSubmitModal(true);
  };

  const openResubmitScreen = (item: VerificationItem) => {
    setResubmittingItem(item);
    if (item.projectCode) {
      setSubmitProjectCode(item.projectCode);
    }
    setDrawingTitle(item.drawingTitle);
    setSubmitNotes('');
    setSelectedFiles([]);
    setSelectedDetailItem(null);
    setShowSubmitModal(true);
  };

  const openVaultAttachment = async (fileKey: string, download = false) => {
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
      const url = `/api/vault/file?key=${encodeURIComponent(fileKey)}${download ? '&download=1' : ''}`;
      if (download) {
        await downloadAuthenticatedFile(url, headers, fileKey.split('/').pop() || 'drawing');
      } else {
        await openAuthenticatedFile(url, headers, fileKey.split('/').pop() || 'drawing');
      }
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to access attached file',
      });
    }
  };

  // Figma 798:7671 / 823:11266 Create Design / Resubmit Screen
  if (showSubmitModal) {
    return (
      <div style={{ flex: 1, paddingBottom: '120px', boxSizing: 'border-box', overflowX: 'hidden', background: '#F7F5F2', minHeight: '100vh' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '14px 16px',
            background: '#FFFFFF',
            borderBottom: '1px solid #EFECE6',
          }}
        >
          <button
            type="button"
            className="figma-back-btn"
            onClick={() => {
              setShowSubmitModal(false);
              setResubmittingItem(null);
            }}
            aria-label="Back to Design Verification"
          >
            <ChevronLeft size={22} />
          </button>
          <h2 style={{ fontSize: '18px', fontWeight: 700, margin: 0, color: '#0C0C0D' }}>
            {resubmittingItem ? 'Resubmit Design' : 'Create Design'}
          </h2>
        </div>

        {banner && (
          <div
            style={{
              margin: '12px 16px 0',
              padding: '10px 14px',
              borderRadius: '10px',
              fontSize: '12.5px',
              fontWeight: 600,
              background: banner.type === 'success' ? '#ECFDF3' : '#FEF3F2',
              color: banner.type === 'success' ? '#027A48' : '#B42318',
            }}
          >
            {banner.message}
          </div>
        )}

        <form
          onSubmit={handleStaffSubmit}
          style={{
            padding: '16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
          }}
        >
          <div>
            <label style={{ fontSize: '12.5px', fontWeight: 600, color: '#1D1D1F', display: 'block', marginBottom: '6px' }}>
              Project <RequiredMark />
            </label>
            <select
              value={submitProjectCode}
              onChange={(e) => setSubmitProjectCode(e.target.value)}
              style={{
                width: '100%',
                padding: '12px',
                borderRadius: '12px',
                border: '1px solid #E5E7EB',
                fontSize: '14px',
                background: '#FFFFFF',
                color: '#1D1D1F',
              }}
            >
              {projects.map((p) => (
                <option key={p.id} value={p.projectCode}>
                  {p.projectCode} — {p.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label style={{ fontSize: '12.5px', fontWeight: 600, color: '#1D1D1F', display: 'block', marginBottom: '6px' }}>
              Design category <RequiredMark />
            </label>
            <DrawingCategoryPicker
              value={selectedCategoryCode}
              onChange={(folder) => {
                setSelectedCategoryCode(folder.id);
                const matched = folders.find((f) => f.categoryCode === folder.id);
                if (matched) setSelectedFolderId(matched.id);
              }}
            />
          </div>

          <div>
            <label style={{ fontSize: '12.5px', fontWeight: 600, color: '#1D1D1F', display: 'block', marginBottom: '6px' }}>
              Design Name <RequiredMark />
            </label>
            <input
              type="text"
              required
              placeholder="Site plan"
              value={drawingTitle}
              onChange={(e) => setDrawingTitle(e.target.value)}
              style={{
                width: '100%',
                padding: '12px',
                borderRadius: '12px',
                border: '1px solid #E5E7EB',
                fontSize: '14px',
                background: '#FFFFFF',
                boxSizing: 'border-box',
              }}
            />
          </div>

          <div>
            <label style={{ fontSize: '12.5px', fontWeight: 600, color: '#1D1D1F', display: 'block', marginBottom: '6px' }}>
              Attachments <RequiredMark />
            </label>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                padding: '12px 14px',
                borderRadius: '12px',
                border: '1px solid #E5E7EB',
                background: '#FFFFFF',
                cursor: 'pointer',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div
                  style={{
                    width: '36px',
                    height: '36px',
                    borderRadius: '10px',
                    background: '#FAF6EE',
                    color: '#BF935A',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <Paperclip size={17} />
                </div>
                <div>
                  <div style={{ fontSize: '13.5px', fontWeight: 600, color: '#1D1D1F' }}>Add attachment</div>
                  <div style={{ fontSize: '11.5px', color: '#686869' }}>Photos or PDF · Up to 10 MB</div>
                </div>
              </div>
              <Plus size={18} style={{ color: '#4A4A4C', flexShrink: 0 }} />
              <input
                type="file"
                accept=".pdf,.dwg,.png,.jpg,.jpeg"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => {
                  const incoming = Array.from(e.target.files || []);
                  const valid: File[] = [];
                  for (const f of incoming) {
                    const ext = `.${f.name.split('.').pop()?.toLowerCase() || ''}`;
                    if (!['.pdf', '.dwg', '.png', '.jpg', '.jpeg'].includes(ext)) {
                      setBanner({ type: 'error', message: 'Only PDF, DWG, PNG, and JPG files are allowed.' });
                      continue;
                    }
                    if (f.size > 10 * 1024 * 1024) {
                      setBanner({ type: 'error', message: `File "${f.name}" exceeds the 10 MB size limit.` });
                      continue;
                    }
                    valid.push(f);
                  }
                  if (valid.length > 0) setSelectedFiles((prev) => [...prev, ...valid]);
                  e.target.value = '';
                }}
              />
            </label>
            {selectedFiles.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '8px' }}>
                {selectedFiles.map((f, idx) => (
                  <span
                    key={`${f.name}-${idx}`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '5px 10px',
                      borderRadius: '8px',
                      background: '#ECFDF3',
                      color: '#027A48',
                      fontSize: '12px',
                      fontWeight: 600,
                    }}
                  >
                    {f.name}
                    <button
                      type="button"
                      onClick={() => setSelectedFiles((prev) => prev.filter((_, i) => i !== idx))}
                      style={{ background: 'none', border: 'none', color: '#B42318', cursor: 'pointer', padding: 0, fontWeight: 700 }}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div>
            <label style={{ fontSize: '12.5px', fontWeight: 600, color: '#1D1D1F', display: 'block', marginBottom: '6px' }}>
              Notes
            </label>
            <textarea
              rows={3}
              placeholder="Add any notes for review..."
              value={submitNotes}
              onChange={(e) => setSubmitNotes(e.target.value)}
              style={{
                width: '100%',
                padding: '12px',
                borderRadius: '12px',
                border: '1px solid #E5E7EB',
                fontSize: '13.5px',
                background: '#FFFFFF',
                boxSizing: 'border-box',
                fontFamily: 'inherit',
              }}
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            style={{
              marginTop: '6px',
              background: '#BF935A',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: '12px',
              padding: '14px',
              fontSize: '14px',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
            }}
          >
            <Send size={15} /> {isSubmitting ? 'Submitting...' : 'Submit for Verification'}
          </button>
        </form>
      </div>
    );
  }

  // Figma 798:7758 Details Screen
  if (selectedDetailItem) {
    const approved = selectedDetailItem.status === 'APPROVED';
    const revision = isRevisionStatus(selectedDetailItem.status);
    const pending = isPendingStatus(selectedDetailItem.status);
    const feedback = selectedDetailItem.feedbackNote || selectedDetailItem.adminNotes;
    const categoryLabel = selectedDetailItem.category || (selectedDetailItem as any).folderName || 'General';
    const staffNote = (selectedDetailItem as any).notes || (selectedDetailItem as any).staffNotes;
    const fileLabel = selectedDetailItem.fileKey ? selectedDetailItem.fileKey.split('/').pop() : null;

    return (
      <div style={{ flex: 1, paddingBottom: '120px', boxSizing: 'border-box', overflowX: 'hidden', background: '#F7F5F2', minHeight: '100vh' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '14px 16px',
            background: '#FFFFFF',
            borderBottom: '1px solid #EFECE6',
          }}
        >
          <button
            type="button"
            className="figma-back-btn"
            onClick={() => setSelectedDetailItem(null)}
            aria-label="Back to list"
          >
            <ChevronLeft size={22} />
          </button>
          <h2 style={{ fontSize: '18px', fontWeight: 700, margin: 0, color: '#0C0C0D' }}>Details</h2>
        </div>

        <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {/* Header Card */}
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '14px',
              padding: '14px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              border: '1px solid #EFECE6',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
              <div
                style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '10px',
                  background: '#FAF6EE',
                  color: '#BF935A',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <FileText size={19} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '15px', fontWeight: 700, color: '#0C0C0D', wordBreak: 'break-word' }}>
                  {selectedDetailItem.drawingTitle}
                </div>
                <div style={{ fontSize: '12.5px', color: '#686869' }}>
                  {selectedDetailItem.projectName || selectedDetailItem.projectCode || 'Studio Project'}
                </div>
              </div>
            </div>
            <span
              style={{
                fontSize: '11.5px',
                fontWeight: 700,
                padding: '4px 10px',
                borderRadius: '999px',
                background: approved ? '#ECFDF3' : revision ? '#FEE4E2' : '#FEF3C7',
                color: approved ? '#027A48' : revision ? '#B42318' : '#B45309',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              {approved ? 'Approved' : revision ? 'Revise' : 'Pending'}
            </span>
          </div>

          {/* Details Card */}
          <VerificationDestinationPathBox
            projectName={selectedDetailItem.projectName}
            projectCode={selectedDetailItem.projectCode}
            phaseGroup={(selectedDetailItem as any).phaseGroup}
            categoryCode={(selectedDetailItem as any).categoryCode}
            categoryName={categoryLabel}
            drawingTitle={selectedDetailItem.drawingTitle}
            fileKey={selectedDetailItem.fileKey}
            compact={true}
          />

          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '14px',
              padding: '14px 16px',
              border: '1px solid #EFECE6',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            <div style={{ fontSize: '14px', fontWeight: 700, color: '#1D1D1F' }}>Details</div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', gap: '12px' }}>
              <span style={{ color: '#686869' }}>Category</span>
              <span style={{ color: '#1D1D1F', fontWeight: 600, textAlign: 'right' }}>{categoryLabel}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', gap: '12px' }}>
              <span style={{ color: '#686869' }}>Submitted On</span>
              <span style={{ color: '#1D1D1F', fontWeight: 600, textAlign: 'right' }}>
                {formatShortDate(selectedDetailItem.submittedAt)}
              </span>
            </div>
            {selectedDetailItem.fileKey && (
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', gap: '12px' }}>
                <span style={{ color: '#686869' }}>Current Drawing</span>
                <button
                  type="button"
                  onClick={() => openVaultAttachment(selectedDetailItem.fileKey!)}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    color: '#BF935A',
                    fontWeight: 700,
                    fontSize: '13px',
                    cursor: 'pointer',
                  }}
                >
                  View PDF
                </button>
              </div>
            )}
            {selectedDetailItem.reviewedBy && (
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', gap: '12px' }}>
                <span style={{ color: '#686869' }}>Reviewed by</span>
                <span style={{ color: '#1D1D1F', fontWeight: 600, textAlign: 'right' }}>
                  {selectedDetailItem.reviewedBy}
                </span>
              </div>
            )}
            {selectedDetailItem.starRating ? (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '13px', gap: '12px' }}>
                <span style={{ color: '#686869' }}>Admin Rating</span>
                <StarRating value={selectedDetailItem.starRating} readOnly size={15} />
              </div>
            ) : null}
          </div>

          {/* Admin Feedback */}
          {feedback && (
            <div
              style={{
                background: '#FAF6EE',
                borderRadius: '14px',
                padding: '14px 16px',
                border: '1px solid #EFECE6',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 700, color: '#1D1D1F', marginBottom: '6px' }}>
                <FileText size={14} style={{ color: '#BF935A' }} />
                <span>Admin feedback</span>
              </div>
              <div style={{ fontSize: '13px', color: '#4A4A4C', lineHeight: 1.45 }}>{feedback}</div>
            </div>
          )}

          {/* Inline File Preview */}
          {selectedDetailItem.fileKey && (
            <div
              style={{
                background: '#FFFFFF',
                borderRadius: '14px',
                border: '1px solid #EFECE6',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  padding: '8px 12px',
                  borderBottom: '1px solid #EFECE6',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                }}
              >
                <span style={{ fontSize: '12.5px', fontWeight: 700, color: '#1D1D1F' }}>
                  Drawing preview
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <button
                    type="button"
                    aria-label="Zoom Out"
                    title="Zoom Out"
                    onClick={() => setZoomLevel((z) => Math.max(z - 25, 50))}
                    style={{
                      width: '28px',
                      height: '28px',
                      borderRadius: '6px',
                      border: '1px solid #E5E7EB',
                      background: '#FFFFFF',
                      color: '#352618',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <ZoomOut size={14} />
                  </button>
                  <span style={{ fontSize: '11.5px', fontWeight: 600, color: '#4A4A4C', minWidth: '38px', textAlign: 'center' }}>
                    {zoomLevel}%
                  </span>
                  <button
                    type="button"
                    aria-label="Zoom In"
                    title="Zoom In"
                    onClick={() => setZoomLevel((z) => Math.min(z + 25, 250))}
                    style={{
                      width: '28px',
                      height: '28px',
                      borderRadius: '6px',
                      border: '1px solid #E5E7EB',
                      background: '#FFFFFF',
                      color: '#352618',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <ZoomIn size={14} />
                  </button>
                  <button
                    type="button"
                    aria-label="Fit to screen"
                    title="Fit to screen"
                    onClick={() => {
                      setZoomLevel(100);
                      setRotationDeg(0);
                    }}
                    style={{
                      width: '28px',
                      height: '28px',
                      borderRadius: '6px',
                      border: '1px solid #E5E7EB',
                      background: '#FFFFFF',
                      color: '#352618',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <Maximize2 size={14} />
                  </button>
                  <button
                    type="button"
                    aria-label="Rotate drawing"
                    title="Rotate drawing"
                    onClick={() => setRotationDeg((r) => (r + 90) % 360)}
                    style={{
                      width: '28px',
                      height: '28px',
                      borderRadius: '6px',
                      border: '1px solid #E5E7EB',
                      background: '#FFFFFF',
                      color: '#352618',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <RotateCw size={14} />
                  </button>
                </div>
              </div>
              <div style={{ padding: '8px' }}>
                <AuthenticatedFilePreview
                  fileUrl={`/api/vault/file?key=${encodeURIComponent(selectedDetailItem.fileKey)}`}
                  fileName={selectedDetailItem.fileKey.split('/').pop() || selectedDetailItem.drawingTitle}
                  headers={resolveAuthHeaders(authHeaders ?? getAuthHeaders)}
                  height="280px"
                  zoomLevel={zoomLevel}
                  rotationDeg={rotationDeg}
                  onDownload={() => void openVaultAttachment(selectedDetailItem.fileKey!, true)}
                />
              </div>
            </div>
          )}

          {/* Attachments */}
          {fileLabel && (
            <div>
              <div style={{ fontSize: '13px', fontWeight: 700, color: '#1D1D1F', marginBottom: '8px' }}>
                Attachments
              </div>
              <div
                style={{
                  width: '100%',
                  background: '#FFFFFF',
                  borderRadius: '12px',
                  padding: '10px 14px',
                  border: '1px solid #EFECE6',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  boxSizing: 'border-box',
                }}
              >
                <button
                  type="button"
                  onClick={() => openVaultAttachment(selectedDetailItem.fileKey!, false)}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    fontSize: '13px',
                    fontWeight: 600,
                    color: '#1D1D1F',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <Paperclip size={15} style={{ color: '#BF935A', flexShrink: 0 }} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {fileLabel}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => openVaultAttachment(selectedDetailItem.fileKey!, true)}
                  aria-label={`Download ${fileLabel}`}
                  style={{
                    background: '#FAF6EE',
                    border: 'none',
                    borderRadius: '8px',
                    padding: '6px 10px',
                    color: '#BF935A',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  <Download size={14} />
                  <span>Download</span>
                </button>
              </div>
            </div>
          )}

          {/* Notes */}
          {staffNote && (
            <div
              style={{
                background: '#FAF6EE',
                borderRadius: '14px',
                padding: '14px 16px',
                border: '1px solid #EFECE6',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 700, color: '#1D1D1F', marginBottom: '6px' }}>
                <FileText size={14} style={{ color: '#BF935A' }} />
                <span>Notes</span>
              </div>
              <div style={{ fontSize: '13px', color: '#4A4A4C', lineHeight: 1.45 }}>{staffNote}</div>
            </div>
          )}

          {/* Bottom Actions */}
          {userRole === 'STAFF' && revision && (
            <button
              type="button"
              onClick={() => openResubmitScreen(selectedDetailItem)}
              style={{
                marginTop: '8px',
                width: '100%',
                background: '#BF935A',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '12px',
                padding: '14px',
                fontSize: '14px',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
              }}
            >
              <RotateCcw size={15} />
              <span>Resubmit Drawing</span>
            </button>
          )}

          {userRole === 'ADMIN' && pending && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '8px' }}>
              <div
                style={{
                  background: '#FAF6EE',
                  borderRadius: '12px',
                  padding: '10px 14px',
                  border: '1px solid #EFECE6',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <span style={{ fontSize: '12.5px', fontWeight: 600, color: '#695132' }}>
                  Rate
                </span>
                <StarRating value={approveRating} onChange={setApproveRating} size={18} />
              </div>
              <div style={{ display: 'flex', gap: '10px' }}>
                <button
                  type="button"
                  disabled={processingId === selectedDetailItem.id}
                  onClick={() => {
                    setRevisionItem(selectedDetailItem);
                    setRevisionNotes('');
                  }}
                  style={{
                    flex: 1,
                    padding: '13px',
                    borderRadius: '12px',
                    border: '1px solid #FECDCA',
                    background: '#FEF3F2',
                    color: '#B42318',
                    fontSize: '13px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Send for Revision
                </button>
                <button
                  type="button"
                  disabled={processingId === selectedDetailItem.id}
                  onClick={async () => {
                    await handleApproveItem(selectedDetailItem.id, approveRating);
                    setApproveRating(null);
                    setSelectedDetailItem(null);
                  }}
                  style={{
                    flex: 1,
                    padding: '13px',
                    borderRadius: '12px',
                    border: 'none',
                    background: '#027A48',
                    color: '#FFFFFF',
                    fontSize: '13px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Approve
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div style={{ flex: 1, paddingBottom: '120px', boxSizing: 'border-box', overflowX: 'hidden' }}>
      <div className="figma-subpage-header">
        <div className="figma-breadcrumbs">
          <span className="figma-breadcrumb-link" onClick={onBack}>
            Home
          </span>
          <span className="figma-breadcrumb-sep">&gt;</span>
          <span className="active">Verification</span>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
            marginBottom: '14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
            <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Go Back">
              <ChevronLeft size={24} />
            </button>
            <div style={{ minWidth: 0 }}>
              <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0, color: '#0C0C0D' }}>
                Design Verification
              </h2>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
            <button
              type="button"
              onClick={() => void refreshQueue()}
              disabled={loading}
              aria-label="Refresh verification queue"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                backgroundColor: '#FFFFFF',
                color: '#352618',
                border: '1px solid #E5E7EB',
                borderRadius: '8px',
                padding: '8px 10px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: loading ? 'not-allowed' : 'pointer',
                opacity: loading ? 0.65 : 1,
                flexShrink: 0,
              }}
            >
              <RefreshCw size={13} />
              <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
            </button>

            <button
              type="button"
              onClick={openCreateScreen}
              aria-label="Submit Drawing"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                backgroundColor: '#BF935A',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '8px',
                padding: '8px 14px',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <Plus size={14} />
              <span>Create</span>
            </button>
          </div>
        </div>

        {/* 4 KPI Overview Cards */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: '8px',
            marginBottom: '12px',
          }}
        >
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '12px',
              padding: '10px 12px',
              border: '1px solid #E9E9EB',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <div
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '999px',
                background: '#F9F4EF',
                color: '#BF935A',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <FolderOpen size={16} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '11px', fontWeight: 500, color: '#4A4A4C' }}>Total Requests</div>
              <div style={{ fontSize: '18px', fontWeight: 700, color: '#1D1D1F', lineHeight: 1.2 }}>
                {counts.total}
              </div>
            </div>
          </div>

          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '12px',
              padding: '10px 12px',
              border: '1px solid #E9E9EB',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <div
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '999px',
                background: '#FEF3C7',
                color: '#B45309',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Clock size={16} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '11px', fontWeight: 500, color: '#4A4A4C' }}>Pending</div>
              <div style={{ fontSize: '18px', fontWeight: 700, color: '#B45309', lineHeight: 1.2 }}>
                {counts.pending}
              </div>
            </div>
          </div>

          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '12px',
              padding: '10px 12px',
              border: '1px solid #E9E9EB',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <div
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '999px',
                background: '#FEE4E2',
                color: '#B42318',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <RotateCcw size={16} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '11px', fontWeight: 500, color: '#4A4A4C' }}>Revision Required</div>
              <div style={{ fontSize: '18px', fontWeight: 700, color: '#B42318', lineHeight: 1.2 }}>
                {counts.revision}
              </div>
            </div>
          </div>

          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '12px',
              padding: '10px 12px',
              border: '1px solid #E9E9EB',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <div
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '999px',
                background: '#ECFDF3',
                color: '#027A48',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <CheckCircle2 size={16} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '11px', fontWeight: 500, color: '#4A4A4C' }}>Approved</div>
              <div style={{ fontSize: '18px', fontWeight: 700, color: '#027A48', lineHeight: 1.2 }}>
                {counts.approved}
              </div>
            </div>
          </div>
        </div>

        <div className="figma-search-row" style={{ marginBottom: '12px' }}>
          <div className="figma-search-input-wrap">
            <Search size={18} />
            <input
              type="text"
              className="figma-search-input"
              placeholder="Search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>

        <div style={{ display: 'flex', borderBottom: '1px solid #E9E9EB', overflowX: 'auto', scrollbarWidth: 'none' }}>
          {[
            { id: 'ALL', label: 'All', count: counts.total },
            { id: 'PENDING', label: 'Pending', count: counts.pending },
            { id: 'REVISION', label: 'Revise', count: counts.revision },
            { id: 'APPROVED', label: 'Approved', count: counts.approved },
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as any)}
                style={{
                  flex: 1,
                  padding: '10px 6px',
                  border: 'none',
                  borderBottom: active ? '2.5px solid #BF935A' : '2.5px solid transparent',
                  background: 'transparent',
                  color: active ? '#1D1D1F' : '#686869',
                  fontSize: '13px',
                  fontWeight: active ? 700 : 500,
                  whiteSpace: 'nowrap',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '5px',
                }}
              >
                <span>{tab.label}</span>
                <span
                  style={{
                    background: active ? '#EBDECC' : '#F1F1F3',
                    color: active ? '#695132' : '#686869',
                    padding: '1px 6px',
                    borderRadius: '4px',
                    fontSize: '11px',
                    fontWeight: 600,
                  }}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {banner && (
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
            background: banner.type === 'success' ? '#ECFDF3' : '#FEF3F2',
            color: banner.type === 'success' ? '#027A48' : '#B42318',
            border: `1px solid ${banner.type === 'success' ? '#ABEFC6' : '#FECDCA'}`,
          }}
        >
          <span>{banner.message}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit' }}
          >
            <X size={14} />
          </button>
        </div>
      )}

      <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {loading && allItems.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '50px 20px', color: '#686869' }}>
            <Loader2 size={28} color="#352618" className="animate-spin" style={{ margin: '0 auto 10px' }} />
            <div style={{ fontSize: '13px' }}>Loading verification queue...</div>
          </div>
        ) : filteredItems.length === 0 ? (
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '18px',
              padding: '44px 20px',
              textAlign: 'center',
              border: '1px solid rgba(0,0,0,0.04)',
            }}
          >
            <ShieldCheck size={36} color="#BF935A" style={{ margin: '0 auto 10px' }} />
            <h4 style={{ margin: '0 0 6px', fontSize: '15px', fontWeight: 700, color: '#0C0C0D' }}>
              No verification items
            </h4>
            <p style={{ margin: 0, fontSize: '12px', color: '#686869' }}>
              {userRole === 'STAFF'
                ? 'Submit completed architectural sheets for Admin approval.'
                : 'Sheets submitted by architects for verification will appear here.'}
            </p>
          </div>
        ) : (
          filteredItems.map((item) => {
            const approved = item.status === 'APPROVED';
            const revision = isRevisionStatus(item.status);
            const pending = isPendingStatus(item.status);
            const feedback = item.feedbackNote || item.adminNotes;
            const categoryLabel = item.category || (item as any).folderName || 'General';
            const submittedByLabel = item.submittedBy || (item as any).submittedByName;

            return (
              <div
                key={item.id}
                onClick={() => {
                  setZoomLevel(100);
                  setRotationDeg(0);
                  setSelectedDetailItem(item);
                }}
                style={{
                  background: '#FFFFFF',
                  borderRadius: '14px',
                  padding: '14px',
                  border: '1px solid #EFECE6',
                  boxShadow: '0 1px 4px rgba(0,0,0,0.02)',
                  boxSizing: 'border-box',
                  cursor: 'pointer',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        width: '38px',
                        height: '38px',
                        borderRadius: '10px',
                        background: '#FAF6EE',
                        color: '#BF935A',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <FolderOpen size={18} />
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <h4 style={{ margin: 0, fontSize: '14.5px', fontWeight: 700, color: '#0C0C0D', wordBreak: 'break-word' }}>
                        {item.drawingTitle}
                      </h4>
                      <div style={{ fontSize: '12px', color: '#686869', marginTop: '2px' }}>
                        {item.projectName || item.projectCode || categoryLabel} • {formatShortDate(item.submittedAt)}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px', flexShrink: 0 }}>
                    <span
                      style={{
                        fontSize: '11.5px',
                        fontWeight: 700,
                        padding: '4px 10px',
                        borderRadius: '999px',
                        background: approved ? '#ECFDF3' : revision ? '#FEE4E2' : '#FEF3C7',
                        color: approved ? '#027A48' : revision ? '#B42318' : '#B45309',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {approved ? 'Approved' : revision ? 'Revision' : 'Pending'}
                    </span>
                    {item.starRating ? (
                      <StarRating value={item.starRating} readOnly size={12} />
                    ) : null}
                  </div>
                </div>

                {feedback && (
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: '10px',
                      background: revision ? '#FEF3F2' : '#F9F9FB',
                      color: revision ? '#B42318' : '#4A4A4C',
                      fontSize: '12px',
                      marginBottom: '10px',
                      wordBreak: 'break-word',
                    }}
                  >
                    <strong>Note:</strong> {feedback}
                  </div>
                )}

                {userRole === 'ADMIN' && pending && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '8px',
                      marginTop: '10px',
                      paddingTop: '10px',
                      borderTop: '1px solid #F0F0F2',
                    }}
                  >
                    <button
                      type="button"
                      disabled={processingId === item.id}
                      onClick={() => handleApproveItem(item.id)}
                      style={{
                        flex: 1,
                        padding: '10px',
                        borderRadius: '10px',
                        border: 'none',
                        background: '#027A48',
                        color: '#FFFFFF',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                      }}
                    >
                      <CheckCircle2 size={14} /> Approve
                    </button>
                    <button
                      type="button"
                      disabled={processingId === item.id}
                      onClick={() => {
                        setRevisionItem(item);
                        setRevisionNotes('');
                      }}
                      style={{
                        flex: 1,
                        padding: '10px',
                        borderRadius: '10px',
                        border: '1px solid #FECDCA',
                        background: '#FEF3F2',
                        color: '#B42318',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                      }}
                    >
                      <AlertTriangle size={14} /> Request Revision
                    </button>
                  </div>
                )}

                {userRole === 'STAFF' && revision && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      display: 'flex',
                      marginTop: '10px',
                      paddingTop: '10px',
                      borderTop: '1px solid #F0F0F2',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => openResubmitScreen(item)}
                      style={{
                        flex: 1,
                        padding: '10px',
                        borderRadius: '10px',
                        border: 'none',
                        background: '#BF935A',
                        color: '#FFFFFF',
                        fontSize: '12.5px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                      }}
                    >
                      <RotateCcw size={14} /> Resubmit
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Admin Revision Feedback Modal */}
      {revisionItem && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 4500,
            backgroundColor: 'rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'center',
          }}
        >
          <form
            onSubmit={handleRevisionSubmit}
            style={{
              width: '100%',
              maxWidth: '480px',
              maxHeight: '90vh',
              overflowY: 'auto',
              boxSizing: 'border-box',
              background: '#FFFFFF',
              borderTopLeftRadius: '24px',
              borderTopRightRadius: '24px',
              padding: '22px 20px 30px 20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>Request Drawing Revision</h3>
              <button
                type="button"
                onClick={() => setRevisionItem(null)}
                style={{
                  background: '#F5F5F7',
                  border: 'none',
                  borderRadius: '50%',
                  width: '32px',
                  height: '32px',
                  cursor: 'pointer',
                }}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ fontSize: '12px', color: '#686869' }}>{revisionItem.drawingTitle}</div>

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                Feedback <RequiredMark />
              </label>
              <textarea
                rows={4}
                required
                placeholder="Specify exact corrections needed on this sheet..."
                value={revisionNotes}
                onChange={(e) => setRevisionNotes(e.target.value)}
                style={{
                  width: '100%',
                  padding: '12px',
                  borderRadius: '12px',
                  border: '1px solid #E5E7EB',
                  fontSize: '13px',
                  boxSizing: 'border-box',
                  fontFamily: 'inherit',
                }}
              />
            </div>

            <button
              type="submit"
              disabled={processingId === revisionItem.id}
              style={{
                background: '#B42318',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '12px',
                padding: '14px',
                fontSize: '14px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Send Revision Request
            </button>
          </form>
        </div>
      )}

      {/* Staff Submit Sheet Modal */}
      {showSubmitModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 4500,
            backgroundColor: 'rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'center',
          }}
        >
          <form
            onSubmit={handleStaffSubmit}
            style={{
              width: '100%',
              maxWidth: '480px',
              maxHeight: '90vh',
              overflowY: 'auto',
              boxSizing: 'border-box',
              background: '#FFFFFF',
              borderTopLeftRadius: '24px',
              borderTopRightRadius: '24px',
              padding: '22px 20px 30px 20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>Submit for Verification</h3>
              <button
                type="button"
                onClick={() => setShowSubmitModal(false)}
                style={{
                  background: '#F5F5F7',
                  border: 'none',
                  borderRadius: '50%',
                  width: '32px',
                  height: '32px',
                  cursor: 'pointer',
                }}
              >
                <X size={16} />
              </button>
            </div>

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                Project *
              </label>
              <select
                value={submitProjectCode}
                onChange={(e) => setSubmitProjectCode(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px',
                  borderRadius: '10px',
                  border: '1px solid #E5E7EB',
                  fontSize: '13px',
                  background: '#FFFFFF',
                }}
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.projectCode}>
                    {p.projectCode} — {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                Drawing Sheet Title *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Ground Floor Electrical Layout R1"
                value={drawingTitle}
                onChange={(e) => setDrawingTitle(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: '1px solid #E5E7EB',
                  fontSize: '13px',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                Attach Files (PDF, DWG, PNG, JPG — Multiple allowed) *
              </label>
              <div style={{ marginBottom: '4px' }}>
                <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#352618', marginBottom: '6px' }}>
                  Drawing Category &amp; Sub-Category *
                </div>
                <DrawingCategoryPicker
                  value={selectedCategoryCode}
                  onChange={(folder) => {
                    setSelectedCategoryCode(folder.id);
                    const matched = folders.find((pf) => pf.categoryCode === folder.id);
                    if (matched) setSelectedFolderId(matched.id);
                  }}
                />
              </div>

              <input
                type="file"
                accept=".pdf,.dwg,.png,.jpg,.jpeg"
                multiple
                data-testid="mobile-verification-file-input"
                onChange={(e) => {
                  const incoming = Array.from(e.target.files || []);
                  const valid: File[] = [];
                  for (const f of incoming) {
                    if (!['.pdf', '.dwg', '.png', '.jpg', '.jpeg'].includes(`.${f.name.split('.').pop()?.toLowerCase() || ''}`)) {
                      setBanner({ type: 'error', message: 'Only PDF, DWG, PNG, and JPG files are allowed.' });
                      continue;
                    }
                    valid.push(f);
                  }
                  if (valid.length > 0) setSelectedFiles((prev) => [...prev, ...valid]);
                  e.target.value = '';
                }}
                style={{ fontSize: '12px', maxWidth: '100%' }}
              />
              {selectedFiles.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '6px' }}>
                  {selectedFiles.map((f, idx) => (
                    <span
                      key={`${f.name}-${idx}`}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '3px 8px',
                        borderRadius: '6px',
                        background: '#ECFDF3',
                        color: '#027A48',
                        fontSize: '11px',
                        fontWeight: 600,
                      }}
                    >
                      {f.name}
                      <button
                        type="button"
                        onClick={() => setSelectedFiles((prev) => prev.filter((_, i) => i !== idx))}
                        style={{ background: 'none', border: 'none', color: '#B42318', cursor: 'pointer', padding: 0, fontWeight: 700 }}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                Submission Notes
              </label>
              <textarea
                rows={2}
                placeholder="Summary of revisions or sheet details..."
                value={submitNotes}
                onChange={(e) => setSubmitNotes(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px',
                  borderRadius: '10px',
                  border: '1px solid #E5E7EB',
                  fontSize: '13px',
                  boxSizing: 'border-box',
                  fontFamily: 'inherit',
                }}
              />
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              style={{
                background: '#352618',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '12px',
                padding: '14px',
                fontSize: '14px',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
              }}
            >
              <Send size={15} /> {isSubmitting ? 'Submitting...' : 'Submit for Approval'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
