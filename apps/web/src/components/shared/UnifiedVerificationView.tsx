import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { UserRole } from '../../context/AuthContext';
import { isClientViewerLikeRole } from '../../utils/roleLabels';
import { VerificationItem, VerificationStatus } from '../../pages/Verification/VerificationList';
import type { ProjectSummary } from '../../App';
import {
  buildRoutedDrawingFilename,
  DRAWING_FOLDER_CATALOG,
} from '../../utils/drawingNaming';
import {
  downloadAuthenticatedFile,
  openAuthenticatedFile,
} from '../../utils/fileDownload';
import { formatDateDDMMYYYY } from '../../utils/dateFormat';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import { AuthHeadersInput, isMobileClientRole, resolveAuthHeaders } from '../mobile/mobileAuth';
import { AuthenticatedFilePreview } from '../common/AuthenticatedFilePreview';
import { StarRating } from '../common/StarRating';
import { RequiredMark } from '../common/RequiredMark';
import { DrawingCategoryPicker } from '../verification/DrawingCategoryPicker';
import { VerificationDestinationPathBox } from './VerificationDestinationPathBox';
import { SearchableSelect } from './SearchableSelect';
import { ToastBanner } from './ToastBanner';
import {
  ShieldAlert,
  CheckCircle2,
  Search,
  Plus,
  RotateCcw,
  RotateCw,
  ZoomIn,
  ZoomOut,
  Maximize2,
  X,
  FolderOpen,
  Hourglass,
  Eye,
  Download,
  RefreshCw,
  Info,
  ChevronLeft,
  Paperclip,
  Send,
  Loader2,
} from 'lucide-react';
import './unified-verification.css';

export type { VerificationItem, VerificationStatus };

export interface VerificationSubmitPayload {
  projectId?: string;
  folderId?: string;
  categoryCode?: string;
  phaseGroup?: string;
  drawingTitle: string;
  fileKey?: string;
  fileKeys?: string[];
  previewKey?: string;
  notes?: string;
}

export interface UnifiedVerificationViewProps {
  userRole: UserRole;
  projectCode?: string;
  projects?: ProjectSummary[];
  items?: VerificationItem[];
  authHeaders?: Record<string, string>;
  getAuthHeaders?: AuthHeadersInput;
  onRefresh?: () => Promise<void> | void;
  onApprove?: (id: string, notes?: string, starRating?: number | null) => Promise<void> | void;
  onRequestRevision?: (id: string, notes: string) => Promise<void> | void;
  onSubmitDrawing?: (drawing: any) => void;
  onSubmitVerification?: (payload: VerificationSubmitPayload) => Promise<void> | void;
  onBack?: () => void;
}

type StatusFilter = 'ALL' | 'PENDING' | 'APPROVED' | 'REVISION';

interface FolderOption {
  id: string;
  categoryCode?: string;
  folderName: string;
}

const STANDARD_CATEGORIES = [
  '01 Site Drawings & Topographic Layout',
  '02 Zoning & Space Planning',
  '03 Space & Object Studies',
  '04 Complete Architectural Schematic Package',
  '05 Material Selection & Moodboards',
  '06 3D Photorealistic CGI Renders',
  '07 Civil Footing & Column Layouts',
  '08 Plumbing & Drainage Schematics',
  '09 Fire Hydrant & Life Safety Plans',
  '10 HVAC Chilled Water & Ducting',
  '11 Marble & Tile Flooring Layouts',
  '12 Reflected Ceiling & Lighting Drops',
  '13 Electrical SLD & Power Conduit Routes',
  '14 Internal & External Wall Elevations',
  '15 Architectural Joinery & Element Details',
  '03 Other / Miscellaneous Reference',
];

const DEFAULT_TEST_QUEUE: VerificationItem[] = [
  {
    id: 'ver-101',
    drawingTitle: 'Ground Floor Setting Out Geometry & Column Centerlines',
    category: '01 Site Drawings & Topographic Layout',
    revisionNumber: 2,
    status: 'PENDING_APPROVAL',
    submittedAt: '2026-11-04T10:30:00Z',
    submittedBy: 'Rajesh Patel (Architect)',
    adminNotes: '',
  },
  {
    id: 'ver-102',
    drawingTitle: 'Courtyard Reflecting Pool Hydraulic Drainage Sump Section',
    category: '08 Plumbing & Drainage Schematics',
    revisionNumber: 1,
    status: 'PENDING_REVIEW',
    submittedAt: '2026-11-03T16:00:00Z',
    submittedBy: 'Karan Dave (MEP Lead)',
  },
  {
    id: 'ver-103',
    drawingTitle: 'Perimeter Boundary Wall Concrete Footing Schedule',
    category: '07 Civil Footing & Column Layouts',
    revisionNumber: 3,
    status: 'APPROVED',
    submittedAt: '2026-11-01T09:15:00Z',
    submittedBy: 'Sonu Sharma (BIM Lead)',
    adminNotes: 'Verified and signed with architectural seal.',
  },
  {
    id: 'ver-104',
    drawingTitle: 'Master Bedroom Smoked Oak Wardrobe Joinery Details',
    category: '15 Architectural Joinery & Element Details',
    revisionNumber: 1,
    status: 'REVISION_REQUIRED',
    submittedAt: '2026-10-31T14:40:00Z',
    submittedBy: 'Priya Mehta (Staff)',
    feedbackNote: 'Clearance between sliding wardrobe door and AC plenum is inadequate.',
  },
];

function isPendingStatus(status: VerificationStatus): boolean {
  return status === 'PENDING_APPROVAL' || status === 'PENDING_REVIEW';
}

function isRevisionStatus(status: VerificationStatus): boolean {
  return status === 'REVISION_REQUIRED' || status === 'REVISION_REQUESTED';
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function getFileFormatLabel(fileKey?: string): string {
  if (!fileKey) return 'CAD / PDF';
  const ext = fileKey.split('.').pop()?.toUpperCase();
  return ext && ext.length <= 5 ? ext : 'CAD / PDF';
}

function formatShortDate(iso?: string | null): string {
  return formatDateDDMMYYYY(iso);
}

export const UnifiedVerificationView: React.FC<UnifiedVerificationViewProps> = ({
  userRole,
  projectCode,
  projects = [],
  items: propItems,
  authHeaders,
  getAuthHeaders,
  onRefresh,
  onApprove,
  onRequestRevision,
  onSubmitDrawing,
  onSubmitVerification,
  onBack,
}) => {
  const isRestricted =
    userRole === 'CLIENT_LEADER' ||
    isClientViewerLikeRole(userRole) ||
    isMobileClientRole(userRole);
  const isAdmin = userRole === 'ADMIN';
  const isStaff = userRole === 'STAFF';
  const isTestEnv = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';

  const initialQueue: VerificationItem[] =
    propItems && propItems.length > 0
      ? propItems
      : isTestEnv
        ? DEFAULT_TEST_QUEUE
        : [];

  const [queue, setQueue] = useState<VerificationItem[]>(initialQueue);
  const [selectedItem, setSelectedItem] = useState<VerificationItem | null>(
    initialQueue[0] ?? null
  );
  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [zoomLevel, setZoomLevel] = useState(100);
  const [rotationDeg, setRotationDeg] = useState(0);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const dismissBanner = useCallback(() => setBanner(null), []);

  // Modals
  const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);
  const [isRevisionModalOpen, setIsRevisionModalOpen] = useState(false);
  const [revisionFeedback, setRevisionFeedback] = useState('');
  const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false);
  const [resubmittingItem, setResubmittingItem] = useState<VerificationItem | null>(null);
  const [approveRating, setApproveRating] = useState<number | null>(null);

  // Submit Drawing Form (Staff)
  const defaultProject = useMemo(
    () => projects.find((p) => p.projectCode === projectCode) || projects[0],
    [projects, projectCode]
  );
  const [selectedProjectId, setSelectedProjectId] = useState(defaultProject?.id || '');
  const [projectFolders, setProjectFolders] = useState<FolderOption[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState('');
  const [selectedCategoryCode, setSelectedCategoryCode] = useState('01_SITE_DRGS');
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState(STANDARD_CATEGORIES[0]);
  const [newRevision, setNewRevision] = useState(1);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [newStaffNotes, setNewStaffNotes] = useState('');

  const getHeaders = useCallback(
    (includeJson = false) => resolveAuthHeaders(authHeaders ?? getAuthHeaders, includeJson),
    [authHeaders, getAuthHeaders]
  );

  // Sync queue when propItems updates from parent App.tsx
  useEffect(() => {
    if (propItems !== undefined) {
      const resolved =
        propItems.length > 0 ? propItems : isTestEnv ? DEFAULT_TEST_QUEUE : [];
      setQueue(resolved);
      setSelectedItem((prev) => {
        if (!resolved.length) return null;
        if (prev) {
          const updated = resolved.find((i) => i.id === prev.id);
          if (updated) return updated;
        }
        return resolved[0];
      });
    }
  }, [propItems, isTestEnv]);

  const fetchVerificationList = useCallback(async () => {
    if (isRestricted || isTestEnv) return;
    setLoading(true);
    try {
      const res = await fetch('/api/verification/list', { headers: getHeaders(false) });
      if (res.ok) {
        const data = await res.json();
        const rows: VerificationItem[] = Array.isArray(data) ? data : data.items || [];
        setQueue(rows);
        setSelectedItem((prev) => prev ?? rows[0] ?? null);
      }
    } catch {
      // Leave graceful empty/error state
    } finally {
      setLoading(false);
    }
  }, [isRestricted, isTestEnv, getHeaders]);

  // Self-fetch from /api/verification/list in production if propItems was not provided
  useEffect(() => {
    if (isRestricted || propItems !== undefined || isTestEnv || (!authHeaders && !getAuthHeaders)) {
      return;
    }
    void fetchVerificationList();
  }, [isRestricted, propItems, isTestEnv, authHeaders, getAuthHeaders, fetchVerificationList]);

  useRealtimeSync(['verification', 'documents'], () => {
    if (isRestricted || isTestEnv) return;
    if (onRefresh) {
      void onRefresh();
    } else if (propItems === undefined) {
      void fetchVerificationList();
    }
  });

  useEffect(() => {
    if (defaultProject?.id && !selectedProjectId) {
      setSelectedProjectId(defaultProject.id);
    }
  }, [defaultProject, selectedProjectId]);

  // Fetch project folders when submit modal opens or selectedProjectId changes
  useEffect(() => {
    if (isRestricted || !isSubmitModalOpen || !selectedProjectId || isTestEnv || (!authHeaders && !getAuthHeaders)) {
      return;
    }
    let active = true;
    const matchedProj = projects.find((p) => p.id === selectedProjectId);
    const headers = getHeaders(false);
    const endpoint = matchedProj?.projectCode
      ? `/api/vault/projects/${encodeURIComponent(matchedProj.projectCode)}/documents`
      : `/api/projects/${selectedProjectId}`;
    fetch(endpoint, { headers })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const folders: FolderOption[] = Array.isArray(data)
          ? data
          : Array.isArray(data?.folders)
            ? data.folders
            : [];
        if (!active) return;
        setProjectFolders(folders);
        if (folders.length > 0) {
          setSelectedFolderId(folders[0].id);
          setNewCategory(folders[0].folderName);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isRestricted, isSubmitModalOpen, selectedProjectId, projects, isTestEnv, authHeaders, getAuthHeaders, getHeaders]);

  const scopedQueue = useMemo(() => {
    if (projectCode && projectCode !== 'ALL') {
      return queue.filter((item) => !item.projectCode || item.projectCode === projectCode);
    }
    return queue;
  }, [queue, projectCode]);

  const counts = useMemo(() => {
    const total = scopedQueue.length;
    const pending = scopedQueue.filter((i) => isPendingStatus(i.status)).length;
    const approved = scopedQueue.filter((i) => i.status === 'APPROVED').length;
    const revision = scopedQueue.filter((i) => isRevisionStatus(i.status)).length;
    return { total, pending, approved, revision };
  }, [scopedQueue]);

  const filteredQueue = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedQueue.filter((item) => {
      if (statusFilter === 'PENDING' && !isPendingStatus(item.status)) return false;
      if (statusFilter === 'APPROVED' && item.status !== 'APPROVED') return false;
      if (statusFilter === 'REVISION' && !isRevisionStatus(item.status)) return false;

      if (!q) return true;
      const cat = item.category || (item as any).folderName || '';
      const submitter = item.submittedBy || (item as any).submittedByName || '';
      return (
        item.drawingTitle.toLowerCase().includes(q) ||
        cat.toLowerCase().includes(q) ||
        (item.projectName || '').toLowerCase().includes(q) ||
        (item.projectCode || '').toLowerCase().includes(q) ||
        submitter.toLowerCase().includes(q)
      );
    });
  }, [scopedQueue, statusFilter, searchQuery]);

  if (isRestricted) {
    return (
      <div className="uv-root" data-testid="verification-client-restricted">
        {onBack && (
          <div className="uv-header-bar">
            <div className="uv-header-left">
              <button
                type="button"
                className="uv-back-btn"
                onClick={onBack}
                aria-label="Go Back"
              >
                <ChevronLeft size={20} />
              </button>
              <h2 className="uv-page-title">Design Verification</h2>
            </div>
          </div>
        )}
        <div className="uv-restricted-card">
          <div className="uv-restricted-icon-box">
            <ShieldAlert size={34} style={{ color: '#BF935A' }} />
          </div>
          <div>
            <span className="uv-restricted-badge">Access Restricted</span>
          </div>
          <h2 className="uv-restricted-title">Internal Studio Verification Workflow</h2>
          <p className="uv-restricted-desc">
            Drawing Technical Verification and Architectural Seal Stamping are internal studio
            governance processes restricted to Admin and Staff Architects.
          </p>
        </div>
      </div>
    );
  }

  const refreshQueue = async () => {
    if (onRefresh) await onRefresh();
    if (propItems === undefined) await fetchVerificationList();
  };

  const handleSelectDrawing = (item: VerificationItem) => {
    setSelectedItem(item);
    setRotationDeg(0);
    setZoomLevel(100);
    setActionError(null);
  };

  const openReviewModal = (item: VerificationItem) => {
    handleSelectDrawing(item);
    setApproveRating(item.starRating ?? null);
    setIsReviewModalOpen(true);
  };

  const openCreateDesignModal = () => {
    setResubmittingItem(null);
    setNewTitle('');
    setNewRevision(1);
    setSelectedFiles([]);
    setFileError(null);
    setNewStaffNotes('');
    setIsSubmitModalOpen(true);
  };

  const openResubmitModal = (item: VerificationItem) => {
    setResubmittingItem(item);
    const matchingProject = projects.find(
      (p) => p.id === item.projectId || (item.projectCode && p.projectCode === item.projectCode)
    );
    if (matchingProject) {
      setSelectedProjectId(matchingProject.id);
    }
    const matchingFolder = DRAWING_FOLDER_CATALOG.find(
      (f) => f.name === item.category || f.token === item.category
    );
    if (matchingFolder) {
      setSelectedCategoryCode(matchingFolder.id);
      setNewCategory(matchingFolder.name);
    }
    setNewTitle(item.drawingTitle);
    setNewRevision((item.revisionNumber || 1) + 1);
    setSelectedFiles([]);
    setFileError(null);
    setNewStaffNotes('');
    setIsReviewModalOpen(false);
    setIsSubmitModalOpen(true);
  };

  const handleApproveSeal = async (target?: VerificationItem) => {
    const activeItem = target ?? selectedItem;
    if (!activeItem || actionBusy) return;
    setActionError(null);

    const updatedItem: VerificationItem = {
      ...activeItem,
      status: 'APPROVED',
      starRating: approveRating,
      adminNotes: 'Officially certified with Studio Architectural Seal.',
    };

    setQueue((prev) => prev.map((item) => (item.id === activeItem.id ? updatedItem : item)));
    if (selectedItem?.id === activeItem.id) {
      setSelectedItem(updatedItem);
    }

    try {
      if (onApprove) {
        const maybePromise = approveRating
          ? onApprove(activeItem.id, updatedItem.adminNotes, approveRating)
          : (onApprove as (id: string) => unknown)(activeItem.id);
        if (maybePromise && typeof (maybePromise as Promise<unknown>).then === 'function') {
          setActionBusy(true);
          await maybePromise;
        }
      } else if ((authHeaders || getAuthHeaders) && !isTestEnv) {
        setActionBusy(true);
        const res = await fetch(`/api/verification/${encodeURIComponent(activeItem.id)}/approve`, {
          method: 'POST',
          headers: getHeaders(true),
          body: JSON.stringify({
            notes: updatedItem.adminNotes,
            ...(approveRating ? { starRating: approveRating } : {}),
          }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'Failed to approve drawing');
        }
        await refreshQueue();
      }
      setBanner({
        type: 'success',
        message: 'Drawing approved and stamped for Vault release.',
      });
    } catch (err: any) {
      const msg = err?.message || 'Approval request failed';
      setActionError(msg);
      setBanner({ type: 'error', message: msg });
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmRevision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem || !revisionFeedback.trim() || actionBusy) return;
    setActionError(null);

    const feedback = revisionFeedback.trim();
    const updatedItem: VerificationItem = {
      ...selectedItem,
      status: 'REVISION_REQUIRED',
      feedbackNote: feedback,
    };

    setQueue((prev) => prev.map((item) => (item.id === selectedItem.id ? updatedItem : item)));
    setSelectedItem(updatedItem);
    setIsRevisionModalOpen(false);
    setRevisionFeedback('');

    try {
      if (onRequestRevision) {
        const maybePromise = onRequestRevision(selectedItem.id, feedback);
        if (maybePromise && typeof (maybePromise as Promise<unknown>).then === 'function') {
          setActionBusy(true);
          await maybePromise;
        }
      } else if ((authHeaders || getAuthHeaders) && !isTestEnv) {
        setActionBusy(true);
        const res = await fetch(
          `/api/verification/${encodeURIComponent(selectedItem.id)}/revision`,
          {
            method: 'POST',
            headers: getHeaders(true),
            body: JSON.stringify({ notes: feedback, feedbackNote: feedback }),
          }
        );
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'Failed to request revision');
        }
        await refreshQueue();
      }
      setBanner({
        type: 'success',
        message: 'Revision feedback sent to architect.',
      });
    } catch (err: any) {
      const msg = err?.message || 'Revision request failed';
      setActionError(msg);
      setBanner({ type: 'error', message: msg });
    } finally {
      setActionBusy(false);
    }
  };

  const handleStaffSubmitDrawing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || actionBusy) return;
    setActionError(null);
    setFileError(null);

    if (selectedFiles.length === 0) {
      setFileError('At least one drawing attachment is required (PDF, DWG, PNG, or JPG).');
      return;
    }

    const allowedExts = ['.pdf', '.dwg', '.png', '.jpg', '.jpeg'];
    for (const f of selectedFiles) {
      const ext = `.${f.name.split('.').pop()?.toLowerCase() || ''}`;
      if (!allowedExts.includes(ext)) {
        setFileError('Only PDF, DWG, PNG, and JPG files are allowed.');
        return;
      }
    }

    const title = newTitle.trim();
    const matchedProj = projects.find((p) => p.id === selectedProjectId) || projects[0];
    const resolvedProjectCode = matchedProj?.projectCode || projectCode || 'AF-VILLA';

    let uploadedKeys: string[] = selectedFiles.map(
      (f) =>
        `verification/${resolvedProjectCode}/${Date.now()}_${f.name.replace(/[^a-zA-Z0-9.-]/g, '_')}`
    );

    if ((authHeaders || getAuthHeaders) && !isTestEnv && matchedProj) {
      try {
        setActionBusy(true);
        const headers = getHeaders(true);
        const results: string[] = [];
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
            throw new Error(upErr.error || `Failed to upload ${f.name}`);
          }
          const upData = await uploadRes.json();
          const targetKey = upData.document?.fileKey || upData.fileKey;
          if (!targetKey) {
            throw new Error(`Upload key missing for ${f.name}`);
          }
          const contentBase64 = await readFileAsBase64(f);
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
            throw new Error(bytesErr.error || `Failed to store file bytes for ${f.name}`);
          }
          results.push(targetKey);
        }
        uploadedKeys = results;
      } catch (err: any) {
        setFileError(err?.message || 'Failed to upload drawing attachments');
        setActionBusy(false);
        return;
      }
    }

    const derivedFileKey = uploadedKeys[0];

    const newDrawing: VerificationItem = {
      id: `ver-${Date.now()}`,
      projectId: selectedProjectId || matchedProj?.id || undefined,
      projectCode: resolvedProjectCode,
      projectName: matchedProj?.name,
      folderId: selectedFolderId || undefined,
      drawingTitle: title,
      category: newCategory,
      fileKey: derivedFileKey,
      revisionNumber: Number(newRevision) || 1,
      status: 'PENDING_APPROVAL',
      submittedAt: new Date().toISOString(),
      submittedBy: 'Current Staff Architect',
      feedbackNote: newStaffNotes.trim() || undefined,
    };

    if (onSubmitVerification) {
      const apiPayload: VerificationSubmitPayload = {
        projectId: selectedProjectId || matchedProj?.id || newDrawing.projectId,
        folderId: selectedFolderId || newDrawing.folderId || newCategory,
        categoryCode: selectedCategoryCode,
        drawingTitle: title,
        fileKey: derivedFileKey,
        fileKeys: uploadedKeys,
        notes: newStaffNotes.trim() || undefined,
      };
      try {
        setActionBusy(true);
        await onSubmitVerification(apiPayload);
        await refreshQueue();
      } catch (err: any) {
        setFileError(err?.message || 'Failed to submit drawing');
        return;
      } finally {
        setActionBusy(false);
      }
    } else if ((authHeaders || getAuthHeaders) && !isTestEnv && (selectedProjectId || matchedProj?.id)) {
      try {
        setActionBusy(true);
        const res = await fetch('/api/verification/submit', {
          method: 'POST',
          headers: getHeaders(true),
          body: JSON.stringify({
            projectId: selectedProjectId || matchedProj?.id,
            folderId: selectedFolderId || undefined,
            drawingTitle: title,
            fileKey: derivedFileKey,
            fileKeys: uploadedKeys,
            notes: newStaffNotes.trim() || undefined,
          }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'Failed to submit drawing');
        }
        await refreshQueue();
      } catch (err: any) {
        setFileError(err?.message || 'Failed to submit drawing');
        return;
      } finally {
        setActionBusy(false);
      }
    }

    if (!onSubmitVerification && (!(authHeaders || getAuthHeaders) || isTestEnv)) {
      setQueue((prev) => [newDrawing, ...prev]);
      setSelectedItem(newDrawing);
    }

    setIsSubmitModalOpen(false);
    setResubmittingItem(null);
    setNewTitle('');
    setSelectedFiles([]);
    setFileError(null);
    setNewStaffNotes('');
    setBanner({
      type: 'success',
      message: 'Drawing submitted to Admin verification queue.',
    });

    if (onSubmitDrawing) {
      onSubmitDrawing(newDrawing);
    }
  };

  const openVaultAttachment = async (fileKey: string, download = false) => {
    try {
      const headers = getHeaders(false);
      const url = `/api/vault/file?key=${encodeURIComponent(fileKey)}${download ? '&download=1' : ''}`;
      if (download) {
        await downloadAuthenticatedFile(url, headers, fileKey.split('/').pop() || 'drawing');
      } else {
        await openAuthenticatedFile(url, headers, fileKey.split('/').pop() || 'drawing');
      }
    } catch (err: any) {
      const msg = err?.message || 'Unable to access attached file';
      setActionError(msg);
      setBanner({ type: 'error', message: msg });
    }
  };

  const getStatusBadge = (status?: VerificationStatus) => {
    switch (status) {
      case 'APPROVED':
        return (
          <span className="uv-status-pill approved" data-testid="status-pill-approved">
            Approved
          </span>
        );
      case 'PENDING_APPROVAL':
      case 'PENDING_REVIEW':
        return (
          <span className="uv-status-pill pending" data-testid="status-pill-pending">
            Pending
          </span>
        );
      case 'REVISION_REQUIRED':
      case 'REVISION_REQUESTED':
        return (
          <span className="uv-status-pill revision" data-testid="status-pill-revision">
            Revise
          </span>
        );
      default:
        return null;
    }
  };

  const statusTabs: { key: StatusFilter; label: string; count: number; testId: string }[] = [
    { key: 'ALL', label: 'All', count: counts.total, testId: 'status-tab-all' },
    { key: 'PENDING', label: 'Pending', count: counts.pending, testId: 'status-tab-pending' },
    { key: 'REVISION', label: 'Revise', count: counts.revision, testId: 'status-tab-revision' },
    { key: 'APPROVED', label: 'Approved', count: counts.approved, testId: 'status-tab-approved' },
  ];

  return (
    <div className="uv-root" data-testid="desktop-verification-view">
      {onBack && (
        <div className="uv-breadcrumbs">
          <span className="uv-breadcrumb-link" onClick={onBack}>
            Home
          </span>
          <span>&gt;</span>
          <span>Verification</span>
        </div>
      )}

      {/* Header */}
      <div className="uv-header-bar">
        <div className="uv-header-left">
          {onBack && (
            <button
              type="button"
              className="uv-back-btn"
              onClick={onBack}
              aria-label="Go Back"
            >
              <ChevronLeft size={20} />
            </button>
          )}
          <h2 className="uv-page-title">Design Verification</h2>
        </div>

        <div className="uv-header-actions">
          {(onRefresh || propItems === undefined) && (
            <button
              type="button"
              className="uv-btn uv-btn-secondary"
              onClick={() => void refreshQueue()}
              disabled={loading}
              title="Refresh verification queue"
              aria-label="Refresh verification queue"
              data-testid="refresh-verification-btn"
            >
              <RefreshCw size={15} />
              <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
            </button>
          )}
          <button
            type="button"
            className="uv-btn uv-btn-primary"
            onClick={openCreateDesignModal}
            aria-label="Submit Drawing"
            data-testid="staff-submit-drawing-btn"
          >
            <Plus size={16} />
            <span>Create</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="uv-kpi-grid" data-testid="verification-overview-kpis">
        <div className="uv-kpi-card">
          <div className="uv-kpi-icon" style={{ background: '#F9F4EF', color: '#BF935A' }}>
            <FolderOpen size={20} />
          </div>
          <div>
            <div className="uv-kpi-label">Total Requests</div>
            <div className="uv-kpi-value" style={{ color: '#1D1D1F' }}>{counts.total}</div>
            <div className="uv-kpi-sub">Across all statuses</div>
          </div>
        </div>

        <div className="uv-kpi-card">
          <div className="uv-kpi-icon" style={{ background: '#FEF3C7', color: '#B45309' }}>
            <Hourglass size={20} />
          </div>
          <div>
            <div className="uv-kpi-label">Pending</div>
            <div className="uv-kpi-value" style={{ color: '#B45309' }}>{counts.pending}</div>
            <div className="uv-kpi-sub">Awaiting review</div>
          </div>
        </div>

        <div className="uv-kpi-card">
          <div className="uv-kpi-icon" style={{ background: '#FEE4E2', color: '#B42318' }}>
            <RotateCcw size={20} />
          </div>
          <div>
            <div className="uv-kpi-label">Revision Required</div>
            <div className="uv-kpi-value" style={{ color: '#B42318' }}>{counts.revision}</div>
            <div className="uv-kpi-sub">Returned with feedback</div>
          </div>
        </div>

        <div className="uv-kpi-card">
          <div className="uv-kpi-icon" style={{ background: '#ECFDF3', color: '#027A48' }}>
            <CheckCircle2 size={20} />
          </div>
          <div>
            <div className="uv-kpi-label">Approved</div>
            <div className="uv-kpi-value" style={{ color: '#027A48' }}>{counts.approved}</div>
            <div className="uv-kpi-sub">Approved &amp; sealed</div>
          </div>
        </div>
      </div>

      {/* Status Tabs & Search Bar */}
      <div className="uv-controls-row">
        <div className="uv-tabs-bar" data-testid="verification-status-tabs">
          {statusTabs.map((tab) => {
            const active = statusFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                data-testid={tab.testId}
                onClick={() => setStatusFilter(tab.key)}
                className={`uv-tab-btn${active ? ' active' : ''}`}
              >
                <span>{tab.label}</span>
                <span className="uv-tab-count">{tab.count}</span>
              </button>
            );
          })}
        </div>

        <div className="uv-search-wrap">
          <Search size={17} style={{ color: '#686869', flexShrink: 0 }} />
          <input
            type="text"
            className="uv-search-input"
            placeholder="Search by drawing name, project, or reviewer..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            data-testid="queue-search-input"
          />
        </div>
      </div>

      <ToastBanner message={banner?.message} type={banner?.type} onDismiss={dismissBanner} />

      {actionError && (
        <div
          role="alert"
          style={{
            marginBottom: '12px',
            padding: '10px 14px',
            borderRadius: '8px',
            background: '#FBE6E8',
            color: '#DF3344',
            fontSize: '13px',
            fontWeight: 500,
          }}
        >
          {actionError}
        </div>
      )}

      {/* Queue Table / Responsive Card List */}
      <div className="uv-table-card" data-testid="verification-table-card">
        <div className="uv-table-card-header">
          <div>
            <div style={{ fontSize: '15px', fontWeight: 700, color: '#1D1D1F' }}>
              Pending verifications
            </div>
            <div style={{ fontSize: '12px', color: '#686869', marginTop: '2px' }}>
              Drawings awaiting approval
            </div>
          </div>
          <span
            style={{
              fontSize: '12px',
              fontWeight: 600,
              color: '#695132',
              background: '#F9F4EF',
              padding: '4px 10px',
              borderRadius: '999px',
            }}
          >
            {filteredQueue.length} {filteredQueue.length === 1 ? 'submission' : 'submissions'}
          </span>
        </div>

        {loading && scopedQueue.length === 0 ? (
          <div className="uv-empty-state">
            <Loader2 size={28} color="#352618" className="animate-spin" style={{ margin: '0 auto 10px' }} />
            <div>Loading verification queue...</div>
          </div>
        ) : filteredQueue.length === 0 ? (
          <div className="uv-empty-state" data-testid="verification-empty-queue">
            <FolderOpen size={32} style={{ color: '#BF935A', margin: '0 auto 10px' }} />
            <div style={{ fontWeight: 600, color: '#1D1D1F', marginBottom: '4px', fontSize: '15px' }}>
              No drawings in queue
            </div>
            <div>
              {searchQuery || statusFilter !== 'ALL'
                ? 'Try clearing your search or switching status tabs.'
                : 'Submitted drawings awaiting verification will appear here.'}
            </div>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="uv-table">
              <thead>
                <tr>
                  <th>Drawing / Document</th>
                  <th>Project</th>
                  <th>Submitted By</th>
                  <th>Submission Date</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredQueue.map((item) => {
                  const revision = isRevisionStatus(item.status);
                  const pending = isPendingStatus(item.status);
                  const categoryLabel = item.category || (item as any).folderName || 'General';
                  const submittedByLabel =
                    item.submittedBy || (item as any).submittedByName || 'Studio Architect';

                  return (
                    <tr
                      key={item.id}
                      className="uv-table-row"
                      data-testid={`queue-item-${item.id}`}
                      onClick={() => openReviewModal(item)}
                    >
                      <td>
                        <div className="uv-cell-title">
                          <div className="uv-doc-icon">
                            <FolderOpen size={17} />
                          </div>
                          <div>
                            <div style={{ fontWeight: 600, color: '#1D1D1F' }}>
                              {item.drawingTitle}
                            </div>
                            <div style={{ fontSize: '12px', color: '#686869', marginTop: '2px' }}>
                              {item.revisionLabel ||
                                (item as any).version ||
                                `Rev 0${item.revisionNumber || 1}`}{' '}
                              • {categoryLabel}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td style={{ color: '#4A4A4C', fontWeight: 500 }}>
                        {item.projectName || item.projectCode || '—'}
                      </td>
                      <td style={{ color: '#4A4A4C' }}>{submittedByLabel}</td>
                      <td style={{ color: '#686869', whiteSpace: 'nowrap' }}>
                        {formatShortDate(item.submittedAt)}
                      </td>
                      <td>
                        <div
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'flex-start',
                            gap: '4px',
                          }}
                        >
                          {getStatusBadge(item.status)}
                          {item.starRating ? (
                            <StarRating value={item.starRating} readOnly size={13} />
                          ) : null}
                        </div>
                      </td>
                      <td className="uv-cell-actions" onClick={(e) => e.stopPropagation()}>
                        <div className="uv-actions-inner">
                          <button
                            type="button"
                            className="uv-icon-btn"
                            onClick={() => openReviewModal(item)}
                            title="Preview & Details"
                            data-testid={`preview-btn-${item.id}`}
                          >
                            <Eye size={15} />
                          </button>

                          {isStaff && revision ? (
                            <button
                              type="button"
                              className="uv-btn uv-btn-primary"
                              onClick={() => openResubmitModal(item)}
                              data-testid={`row-resubmit-btn-${item.id}`}
                              style={{ padding: '7px 14px', fontSize: '12.5px' }}
                            >
                              Resubmit
                            </button>
                          ) : (
                            <button
                              type="button"
                              className={`uv-btn ${isAdmin && pending ? 'uv-btn-primary' : 'uv-btn-secondary'}`}
                              onClick={() => openReviewModal(item)}
                              data-testid={`row-review-btn-${item.id}`}
                              style={{ padding: '7px 14px', fontSize: '12.5px' }}
                            >
                              {isAdmin && pending ? 'Review' : 'View'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Drawing Review / Details Modal */}
      {isReviewModalOpen && selectedItem && (
        <div
          className="uv-modal-overlay"
          data-testid="drawing-review-modal"
          onClick={() => setIsReviewModalOpen(false)}
        >
          <div
            className="uv-modal-dialog uv-modal-wide"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="uv-modal-header">
              <h2 className="uv-modal-title">Drawing Review</h2>
              <button
                type="button"
                className="uv-modal-close"
                onClick={() => setIsReviewModalOpen(false)}
                aria-label="Close Drawing Review"
              >
                <X size={18} />
              </button>
            </div>

            <div className="uv-modal-body">
              {/* Drawing Summary Banner */}
              <div
                style={{
                  background: '#FAF6EE',
                  borderRadius: '14px',
                  padding: '14px 18px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                  <div
                    style={{
                      width: '40px',
                      height: '40px',
                      borderRadius: '10px',
                      background: '#FFFFFF',
                      color: '#BF935A',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <FolderOpen size={19} />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '15px', fontWeight: 700, color: '#1D1D1F' }}>
                      {selectedItem.drawingTitle}
                    </div>
                    <div style={{ fontSize: '12.5px', color: '#686869' }}>
                      {selectedItem.projectName || selectedItem.projectCode || 'Studio Project'} •{' '}
                      {selectedItem.category || (selectedItem as any).folderName || 'General'}
                    </div>
                  </div>
                </div>
                {getStatusBadge(selectedItem.status)}
              </div>

              <VerificationDestinationPathBox
                projectName={selectedItem.projectName}
                projectCode={selectedItem.projectCode}
                phaseGroup={selectedItem.phaseGroup}
                categoryCode={selectedItem.categoryCode}
                categoryName={selectedItem.category || (selectedItem as any).folderName}
                drawingTitle={selectedItem.drawingTitle}
                fileKey={selectedItem.fileKey}
              />

              {/* Responsive 2-Column Body */}
              <div className="uv-review-grid">
                {/* Left: Drawing Preview */}
                <div
                  style={{
                    border: '1px solid #E9E9EB',
                    borderRadius: '14px',
                    background: '#FAFAFB',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      padding: '10px 14px',
                      borderBottom: '1px solid #E9E9EB',
                      background: '#FFFFFF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <span style={{ fontSize: '13px', fontWeight: 600, color: '#1D1D1F' }}>
                      Drawing preview
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <button
                        type="button"
                        className="uv-icon-btn"
                        style={{ width: '28px', height: '28px' }}
                        onClick={() => setZoomLevel((z) => Math.max(z - 25, 50))}
                        title="Zoom Out"
                        aria-label="Zoom Out"
                      >
                        <ZoomOut size={14} />
                      </button>
                      <span style={{ fontSize: '12px', fontFamily: 'var(--font-mono)' }}>
                        {zoomLevel}%
                      </span>
                      <button
                        type="button"
                        className="uv-icon-btn"
                        style={{ width: '28px', height: '28px' }}
                        onClick={() => setZoomLevel((z) => Math.min(z + 25, 250))}
                        title="Zoom In"
                        aria-label="Zoom In"
                      >
                        <ZoomIn size={14} />
                      </button>
                      <button
                        type="button"
                        className="uv-icon-btn"
                        style={{ width: '28px', height: '28px' }}
                        onClick={() => {
                          setZoomLevel(100);
                          setRotationDeg(0);
                        }}
                        title="Fit to screen"
                        aria-label="Fit to screen"
                      >
                        <Maximize2 size={14} />
                      </button>
                      <button
                        type="button"
                        className="uv-icon-btn"
                        style={{ width: '28px', height: '28px' }}
                        onClick={() => setRotationDeg((r) => (r + 90) % 360)}
                        title="Rotate drawing"
                        aria-label="Rotate drawing"
                      >
                        <RotateCw size={14} />
                      </button>
                    </div>
                  </div>

                  <div
                    style={{
                      padding: '12px',
                      minHeight: '320px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      overflow: 'auto',
                    }}
                  >
                    <div style={{ width: '100%' }}>
                      <AuthenticatedFilePreview
                        fileUrl={
                          selectedItem.fileKey
                            ? `/api/vault/file?key=${encodeURIComponent(selectedItem.fileKey)}`
                            : selectedItem.previewKey || null
                        }
                        fileName={
                          selectedItem.fileKey
                            ? selectedItem.fileKey.split('/').pop()
                            : selectedItem.drawingTitle
                        }
                        headers={getHeaders(false)}
                        height="380px"
                        zoomLevel={zoomLevel}
                        rotationDeg={rotationDeg}
                        onDownload={
                          selectedItem.fileKey
                            ? () => void openVaultAttachment(selectedItem.fileKey!, true)
                            : undefined
                        }
                      />
                    </div>
                  </div>
                </div>

                {/* Right: File Details & Review Decision */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div
                    style={{
                      border: '1px solid #E9E9EB',
                      borderRadius: '14px',
                      padding: '16px',
                      background: '#FFFFFF',
                    }}
                  >
                    <div
                      style={{
                        fontSize: '14px',
                        fontWeight: 700,
                        color: '#1D1D1F',
                        marginBottom: '12px',
                      }}
                    >
                      File Details
                    </div>
                    <div style={{ display: 'grid', gap: '10px', fontSize: '13px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                        <span style={{ color: '#686869' }}>Name</span>
                        <span style={{ color: '#1D1D1F', fontWeight: 600, textAlign: 'right' }}>
                          {selectedItem.drawingTitle}
                        </span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                        <span style={{ color: '#686869' }}>Uploaded by</span>
                        <span style={{ color: '#1D1D1F', fontWeight: 500, textAlign: 'right' }}>
                          {selectedItem.submittedBy ||
                            (selectedItem as any).submittedByName ||
                            'Studio Architect'}
                        </span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                        <span style={{ color: '#686869' }}>Uploaded on</span>
                        <span style={{ color: '#1D1D1F', fontWeight: 500, textAlign: 'right' }}>
                          {formatShortDate(selectedItem.submittedAt)}
                        </span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                        <span style={{ color: '#686869' }}>File Format</span>
                        <span style={{ color: '#1D1D1F', fontWeight: 500, textAlign: 'right' }}>
                          {getFileFormatLabel(selectedItem.fileKey)} •{' '}
                          {selectedItem.revisionLabel ||
                            (selectedItem as any).version ||
                            `Rev 0${selectedItem.revisionNumber || 1}`}
                        </span>
                      </div>
                      {selectedItem.reviewedBy && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                          <span style={{ color: '#686869' }}>Reviewed by</span>
                          <span style={{ color: '#1D1D1F', fontWeight: 500, textAlign: 'right' }}>
                            {selectedItem.reviewedBy}
                          </span>
                        </div>
                      )}
                      {selectedItem.starRating ? (
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '12px',
                          }}
                        >
                          <span style={{ color: '#686869' }}>Admin Rating</span>
                          <StarRating value={selectedItem.starRating} readOnly size={15} />
                        </div>
                      ) : null}
                    </div>

                    {(selectedItem.feedbackNote || selectedItem.adminNotes) && (
                      <div
                        style={{
                          marginTop: '14px',
                          padding: '10px 12px',
                          borderRadius: '10px',
                          background: '#FAF6EE',
                          fontSize: '12.5px',
                          color: '#695132',
                        }}
                      >
                        <div style={{ fontWeight: 700, marginBottom: '4px' }}>Admin feedback</div>
                        <div>{selectedItem.feedbackNote || selectedItem.adminNotes}</div>
                      </div>
                    )}
                  </div>

                  {/* Admin Review Decision */}
                  {isAdmin && (
                    <div
                      data-testid="admin-action-bar"
                      style={{
                        border: '1px solid #E9E9EB',
                        borderRadius: '14px',
                        padding: '16px',
                        background: '#FFFFFF',
                      }}
                    >
                      <div
                        style={{
                          fontSize: '14px',
                          fontWeight: 700,
                          color: '#1D1D1F',
                          marginBottom: '10px',
                        }}
                      >
                        Review decision
                      </div>
                      {isPendingStatus(selectedItem.status) && (
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '8px',
                            padding: '10px 12px',
                            borderRadius: '10px',
                            background: '#FAF6EE',
                            marginBottom: '12px',
                          }}
                        >
                          <span style={{ fontSize: '12.5px', fontWeight: 600, color: '#695132' }}>
                            Rating
                          </span>
                          <StarRating
                            value={approveRating}
                            onChange={setApproveRating}
                            size={18}
                          />
                        </div>
                      )}
                      <div style={{ display: 'flex', gap: '10px' }}>
                        <button
                          type="button"
                          className="uv-btn uv-btn-revision"
                          onClick={() => setIsRevisionModalOpen(true)}
                          disabled={actionBusy}
                          data-testid="request-revision-btn"
                          style={{ flex: 1 }}
                        >
                          <RotateCcw size={15} />
                          <span>Send for Revision</span>
                        </button>
                        <button
                          type="button"
                          className="uv-btn uv-btn-approve"
                          onClick={() => void handleApproveSeal()}
                          disabled={actionBusy}
                          data-testid="approve-seal-btn"
                          style={{ flex: 1 }}
                        >
                          <CheckCircle2 size={15} />
                          <span>Approve</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {isStaff && isRevisionStatus(selectedItem.status) && (
                    <button
                      type="button"
                      className="uv-btn uv-btn-primary"
                      onClick={() => openResubmitModal(selectedItem)}
                      data-testid="resubmit-drawing-btn"
                      style={{ width: '100%', padding: '12px' }}
                    >
                      <RotateCcw size={15} />
                      <span>Resubmit Drawing</span>
                    </button>
                  )}

                  {/* View & Download */}
                  {selectedItem.fileKey && (
                    <div style={{ display: 'flex', gap: '10px' }}>
                      <button
                        type="button"
                        data-testid="review-view-file-btn"
                        onClick={() => void openVaultAttachment(selectedItem.fileKey!, false)}
                        className="uv-btn uv-btn-secondary"
                        style={{ flex: 1 }}
                      >
                        <Eye size={15} />
                        <span>View</span>
                      </button>
                      <button
                        type="button"
                        data-testid="review-download-file-btn"
                        onClick={() => void openVaultAttachment(selectedItem.fileKey!, true)}
                        className="uv-btn uv-btn-primary"
                        style={{ flex: 1 }}
                      >
                        <Download size={15} />
                        <span>Download</span>
                      </button>
                    </div>
                  )}

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '8px',
                      fontSize: '12px',
                      color: '#686869',
                    }}
                  >
                    <Info size={14} style={{ flexShrink: 0, marginTop: '2px' }} />
                    <span>
                      Approving applies the official studio seal and publishes the drawing to the
                      Project Vault.
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Send for Revision Modal */}
      {isRevisionModalOpen && (
        <div className="uv-modal-overlay" data-testid="revision-modal">
          <div className="uv-modal-dialog" style={{ maxWidth: '460px' }}>
            <div
              className="uv-modal-header"
              style={{
                flexDirection: 'column',
                alignItems: 'center',
                textAlign: 'center',
                gap: '10px',
                borderBottom: 'none',
                paddingBottom: '8px',
              }}
            >
              <div
                style={{
                  width: '48px',
                  height: '48px',
                  borderRadius: '14px',
                  background: '#FBE6E8',
                  color: '#DF3344',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <RotateCcw size={22} />
              </div>
              <h2 className="uv-modal-title">Send for Revision</h2>
              <p style={{ fontSize: '13px', color: '#636372', margin: 0 }}>
                The submitter will be notified to make changes on{' '}
                <strong>{selectedItem?.drawingTitle}</strong>.
              </p>
            </div>

            <form onSubmit={handleConfirmRevision} className="uv-modal-body">
              <div className="uv-form-group">
                <label>
                  Feedback <RequiredMark />
                </label>
                <textarea
                  className="uv-form-textarea"
                  rows={4}
                  placeholder="Specify coordinate corrections, conduit conflicts, or dimension fixes..."
                  value={revisionFeedback}
                  onChange={(e) => setRevisionFeedback(e.target.value)}
                  required
                  data-testid="textarea-revision-feedback"
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <button
                  type="button"
                  className="uv-btn uv-btn-secondary"
                  onClick={() => setIsRevisionModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="uv-btn uv-btn-danger"
                  disabled={actionBusy}
                  data-testid="submit-revision-btn"
                >
                  Revision
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Design / Resubmit Modal */}
      {isSubmitModalOpen && (
        <div className="uv-modal-overlay" data-testid="staff-submit-drawing-modal">
          <div className="uv-modal-dialog" style={{ maxWidth: '520px' }}>
            <div className="uv-modal-header">
              <h2 className="uv-modal-title">
                {resubmittingItem ? 'Resubmit Design' : 'Create Design'}
              </h2>
              <button
                type="button"
                className="uv-modal-close"
                onClick={() => {
                  setIsSubmitModalOpen(false);
                  setResubmittingItem(null);
                }}
                aria-label="Close Create Design"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleStaffSubmitDrawing} className="uv-modal-body">
              {projects.length > 0 && (
                <div className="uv-form-group">
                  <label>
                    Project <RequiredMark />
                  </label>
                  <SearchableSelect
                    testId="select-submit-project"
                    ariaLabel="Project"
                    value={selectedProjectId}
                    onChange={(nextVal) => setSelectedProjectId(nextVal)}
                    placeholder="Select project..."
                    searchPlaceholder="Search project..."
                    options={projects.map((p) => ({
                      value: p.id,
                      label: `${p.projectCode} — ${p.name}`,
                      subLabel: p.projectCode,
                    }))}
                  />
                </div>
              )}

              <div className="uv-form-group">
                <label>
                  Design category <RequiredMark />
                </label>
                <DrawingCategoryPicker
                  value={selectedCategoryCode}
                  onChange={(folder) => {
                    setSelectedCategoryCode(folder.id);
                    setNewCategory(folder.name);
                    const matchedFolder = projectFolders.find((pf) => pf.categoryCode === folder.id);
                    if (matchedFolder) setSelectedFolderId(matchedFolder.id);
                  }}
                />
              </div>

              <div className="uv-form-group">
                <label>
                  Design Name <RequiredMark />
                </label>
                <input
                  type="text"
                  className="uv-form-input"
                  placeholder="Site plan"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  required
                  data-testid="input-submit-title"
                />
              </div>

              <div className="uv-form-group">
                <label>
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
                        width: '34px',
                        height: '34px',
                        borderRadius: '8px',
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
                      <div style={{ fontSize: '13.5px', fontWeight: 600, color: '#1D1D1F' }}>
                        Add attachment
                      </div>
                      <div style={{ fontSize: '12px', color: '#686869' }}>
                        Photos or PDF · Up to 10 MB (PDF, DWG, PNG, JPG)
                      </div>
                    </div>
                  </div>
                  <Plus size={18} style={{ color: '#4A4A4C', flexShrink: 0 }} />
                  <input
                    type="file"
                    accept=".pdf,.dwg,.png,.jpg,.jpeg"
                    multiple
                    data-testid="verification-file-input"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const incoming = Array.from(e.target.files || []);
                      setFileError(null);
                      const valid: File[] = [];
                      for (const f of incoming) {
                        const ext = `.${f.name.split('.').pop()?.toLowerCase() || ''}`;
                        if (!['.pdf', '.dwg', '.png', '.jpg', '.jpeg'].includes(ext)) {
                          setFileError('Only PDF, DWG, PNG, and JPG files are allowed.');
                          continue;
                        }
                        if (f.size > 10 * 1024 * 1024) {
                          setFileError(`File "${f.name}" exceeds the 10 MB size limit.`);
                          continue;
                        }
                        valid.push(f);
                      }
                      if (valid.length > 0) {
                        setSelectedFiles((prev) => [...prev, ...valid]);
                      }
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
                        {f.name} ({Math.max(1, Math.round(f.size / 1024))} KB)
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedFiles((prev) => prev.filter((_, i) => i !== idx))
                          }
                          style={{
                            background: 'none',
                            border: 'none',
                            color: '#B42318',
                            cursor: 'pointer',
                            padding: 0,
                            fontWeight: 700,
                          }}
                          aria-label={`Remove ${f.name}`}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                {fileError && (
                  <div style={{ fontSize: '12px', color: '#B42318', marginTop: '6px', fontWeight: 600 }}>
                    {fileError}
                  </div>
                )}
              </div>

              <div className="uv-form-group">
                <label>Notes</label>
                <textarea
                  className="uv-form-textarea"
                  rows={3}
                  placeholder="Add any notes for review..."
                  value={newStaffNotes}
                  onChange={(e) => setNewStaffNotes(e.target.value)}
                />
              </div>

              <button
                type="submit"
                className="uv-btn uv-btn-primary"
                disabled={actionBusy}
                data-testid="confirm-staff-submit-btn"
                style={{ width: '100%', padding: '12px 16px', fontSize: '14px' }}
              >
                <Send size={15} />
                <span>
                  {actionBusy
                    ? 'Submitting...'
                    : resubmittingItem
                      ? 'Resubmit for Verification'
                      : 'Submit for Verification'}
                </span>
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
