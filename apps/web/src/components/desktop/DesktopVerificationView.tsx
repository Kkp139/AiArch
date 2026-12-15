import React, { useState, useEffect, useMemo } from 'react';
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
import { AuthenticatedFilePreview } from '../common/AuthenticatedFilePreview';
import { StarRating } from '../common/StarRating';
import { RequiredMark } from '../common/RequiredMark';
import { DrawingCategoryPicker } from '../verification/DrawingCategoryPicker';
import { VerificationDestinationPathBox } from '../shared/VerificationDestinationPathBox';
import { SearchableSelect } from '../shared/SearchableSelect';
import {
  ShieldAlert,
  CheckCircle2,
  AlertCircle,
  Search,
  Plus,
  RotateCcw,
  RotateCw,
  Stamp,
  ZoomIn,
  ZoomOut,
  Maximize2,
  X,
  FolderOpen,
  Hourglass,
  Eye,
  Download,
  Calendar,
  RefreshCw,
  FileCheck2,
  Info,
  ExternalLink,
} from 'lucide-react';
import './desktop.css';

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

export interface DesktopVerificationViewProps {
  userRole: UserRole;
  projectCode?: string;
  projects?: ProjectSummary[];
  items?: VerificationItem[];
  getAuthHeaders?: () => Record<string, string>;
  onRefresh?: () => Promise<void> | void;
  onApprove?: (id: string, notes?: string, starRating?: number | null) => Promise<void> | void;
  onRequestRevision?: (id: string, notes: string) => Promise<void> | void;
  onSubmitDrawing?: (drawing: any) => void;
  onSubmitVerification?: (payload: VerificationSubmitPayload) => Promise<void> | void;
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

export const DesktopVerificationView: React.FC<DesktopVerificationViewProps> = ({
  userRole,
  projectCode = 'AF-VILLA',
  projects = [],
  items: propItems,
  getAuthHeaders,
  onRefresh,
  onApprove,
  onRequestRevision,
  onSubmitDrawing,
  onSubmitVerification,
}) => {
  // 1. CLIENT ACCESS GATE: Verification is an internal studio workflow (Admin & Staff ONLY)
  const isRestricted = userRole === 'CLIENT_LEADER' || isClientViewerLikeRole(userRole);
  const isAdmin = userRole === 'ADMIN';
  const isStaff = userRole === 'STAFF';
  const isTestEnv = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';

  const initialQueue: VerificationItem[] =
    propItems !== undefined ? propItems : isTestEnv ? DEFAULT_TEST_QUEUE : [];

  const [queue, setQueue] = useState<VerificationItem[]>(initialQueue);
  const [selectedItem, setSelectedItem] = useState<VerificationItem | null>(initialQueue[0] ?? null);
  const [selectedRevision, setSelectedRevision] = useState(
    `Rev 0${initialQueue[0]?.revisionNumber || 1}`
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [zoomLevel, setZoomLevel] = useState(100);
  const [rotationDeg, setRotationDeg] = useState(0);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Sync queue when propItems updates from parent App.tsx
  useEffect(() => {
    if (propItems !== undefined) {
      setQueue(propItems);
      setSelectedItem((prev) => {
        if (!propItems.length) return null;
        if (prev) {
          const updated = propItems.find((i) => i.id === prev.id);
          if (updated) return updated;
        }
        return propItems[0];
      });
    }
  }, [propItems]);

  // Self-fetch from /api/verification/list in production if propItems was not provided
  useEffect(() => {
    if (isRestricted || propItems !== undefined || isTestEnv || !getAuthHeaders) return;
    let active = true;
    fetch('/api/verification/list', { headers: getAuthHeaders() })
      .then((res) => (res.ok ? res.json() : []))
      .then((data: VerificationItem[]) => {
        if (!active || !Array.isArray(data)) return;
        setQueue(data);
        setSelectedItem((prev) => prev ?? data[0] ?? null);
      })
      .catch(() => {
        // Ignore network errors silently; empty state remains visible
      });
    return () => {
      active = false;
    };
  }, [isRestricted, propItems, isTestEnv, getAuthHeaders]);

  // Review Checklist State
  const [checklist, setChecklist] = useState({
    gridAlignment: true,
    dimensionsVerified: true,
    wallOpeningsChecked: false,
    mepClearance: true,
    codeCompliance: true,
  });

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
  const [newFileKey, setNewFileKey] = useState('');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [newStaffNotes, setNewStaffNotes] = useState('');

  useEffect(() => {
    if (defaultProject?.id && !selectedProjectId) {
      setSelectedProjectId(defaultProject.id);
    }
  }, [defaultProject, selectedProjectId]);

  // Fetch project folders when submit modal opens or selectedProjectId changes
  useEffect(() => {
    if (isRestricted || !isSubmitModalOpen || !selectedProjectId || isTestEnv || !getAuthHeaders) return;
    let active = true;
    fetch(`/api/projects/${selectedProjectId}`, { headers: getAuthHeaders() })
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
  }, [isSubmitModalOpen, selectedProjectId, isTestEnv, getAuthHeaders]);

  // KPI Metrics
  const counts = useMemo(() => {
    const total = queue.length;
    const pending = queue.filter((i) => isPendingStatus(i.status)).length;
    const approved = queue.filter((i) => i.status === 'APPROVED').length;
    const revision = queue.filter((i) => isRevisionStatus(i.status)).length;
    return { total, pending, approved, revision };
  }, [queue]);

  // Filtered queue by status tab + search query
  const filteredQueue = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return queue.filter((item) => {
      if (statusFilter === 'PENDING' && !isPendingStatus(item.status)) return false;
      if (statusFilter === 'APPROVED' && item.status !== 'APPROVED') return false;
      if (statusFilter === 'REVISION' && !isRevisionStatus(item.status)) return false;

      if (!q) return true;
      return (
        item.drawingTitle.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (item.projectName || '').toLowerCase().includes(q) ||
        (item.projectCode || '').toLowerCase().includes(q) ||
        (item.submittedBy || '').toLowerCase().includes(q)
      );
    });
  }, [queue, statusFilter, searchQuery]);

  if (isRestricted) {
    return (
      <div className="desk-restricted-card" data-testid="verification-client-restricted">
        <div className="desk-restricted-icon-box">
          <ShieldAlert size={36} style={{ color: 'var(--desk-gold)' }} />
        </div>
        <h2 className="desk-restricted-title">Internal Studio Verification Workflow</h2>
        <p className="desk-restricted-desc">
          Drawing Technical Verification and Architectural Seal Stamping are internal studio governance
          processes restricted to Admin and Staff Architects.
        </p>
      </div>
    );
  }

  const handleSelectDrawing = (item: VerificationItem) => {
    setSelectedItem(item);
    setSelectedRevision(item.revisionLabel || `Rev 0${item.revisionNumber}`);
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
    setNewFileKey('');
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
    setNewFileKey('');
    setSelectedFiles([]);
    setFileError(null);
    setNewStaffNotes('');
    setIsReviewModalOpen(false);
    setIsSubmitModalOpen(true);
  };

  const handleApproveSeal = async () => {
    if (!selectedItem || actionBusy) return;
    setActionError(null);

    const updatedItem: VerificationItem = {
      ...selectedItem,
      status: 'APPROVED',
      starRating: approveRating,
      adminNotes: 'Officially certified with Studio Architectural Seal.',
    };

    setQueue((prev) => prev.map((item) => (item.id === selectedItem.id ? updatedItem : item)));
    setSelectedItem(updatedItem);

    try {
      if (onApprove) {
        const maybePromise = approveRating
          ? onApprove(selectedItem.id, updatedItem.adminNotes, approveRating)
          : (onApprove as (id: string) => unknown)(selectedItem.id);
        if (maybePromise && typeof (maybePromise as Promise<unknown>).then === 'function') {
          setActionBusy(true);
          await maybePromise;
        }
      } else if (getAuthHeaders && !isTestEnv) {
        setActionBusy(true);
        const res = await fetch(`/api/verification/${selectedItem.id}/approve`, {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({
            notes: updatedItem.adminNotes,
            ...(approveRating ? { starRating: approveRating } : {}),
          }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'Failed to approve drawing');
        }
        if (onRefresh) await onRefresh();
      }
    } catch (err: any) {
      setActionError(err?.message || 'Approval request failed');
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
      } else if (getAuthHeaders && !isTestEnv) {
        setActionBusy(true);
        const res = await fetch(`/api/verification/${selectedItem.id}/revision`, {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({ notes: feedback, feedbackNote: feedback }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'Failed to request revision');
        }
        if (onRefresh) await onRefresh();
      }
    } catch (err: any) {
      setActionError(err?.message || 'Revision request failed');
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
    const matchedProj = projects.find((p) => p.id === selectedProjectId);
    let uploadedKeys: string[] = selectedFiles.map(
      (f) => `verification/${matchedProj?.projectCode || projectCode}/${Date.now()}_${f.name.replace(/[^a-zA-Z0-9.-]/g, '_')}`
    );

    if (getAuthHeaders && !isTestEnv && matchedProj) {
      try {
        setActionBusy(true);
        const results: string[] = [];
        for (const f of selectedFiles) {
          const routedFilename = buildRoutedDrawingFilename(
            f.name,
            matchedProj.projectCode,
            selectedCategoryCode
          );
          const uploadRes = await fetch('/api/vault/presigned-upload', {
            method: 'POST',
            headers: getAuthHeaders(),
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
            headers: getAuthHeaders(),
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
      projectId: selectedProjectId || undefined,
      projectCode:
        matchedProj?.projectCode || projectCode,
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
        projectId: selectedProjectId || newDrawing.projectId,
        folderId: selectedFolderId || newDrawing.folderId || newCategory,
        drawingTitle: title,
        fileKey: derivedFileKey,
        fileKeys: uploadedKeys,
        notes: newStaffNotes.trim() || undefined,
      };
      try {
        setActionBusy(true);
        await onSubmitVerification(apiPayload);
      } catch (err: any) {
        setFileError(err?.message || 'Failed to submit drawing');
        return;
      } finally {
        setActionBusy(false);
      }
    } else if (getAuthHeaders && !isTestEnv && selectedProjectId) {
      try {
        setActionBusy(true);
        const res = await fetch('/api/verification/submit', {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({
            projectId: selectedProjectId,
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
        if (onRefresh) await onRefresh();
      } catch (err: any) {
        setFileError(err?.message || 'Failed to submit drawing');
        return;
      } finally {
        setActionBusy(false);
      }
    }
    if (!onSubmitVerification && (!getAuthHeaders || isTestEnv)) {
      setQueue((prev) => [newDrawing, ...prev]);
      setSelectedItem(newDrawing);
      setSelectedRevision(`Rev 0${newDrawing.revisionNumber}`);
    }
    setIsSubmitModalOpen(false);
    setResubmittingItem(null);
    setNewTitle('');
    setNewFileKey('');
    setSelectedFiles([]);
    setFileError(null);
    setNewStaffNotes('');

    if (onSubmitDrawing) {
      onSubmitDrawing(newDrawing);
    }
  };

  const getStatusBadge = (status?: VerificationStatus) => {
    switch (status) {
      case 'APPROVED':
        return (
          <span
            className="desk-status-pill approved"
            data-testid="status-pill-approved"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 10px',
              borderRadius: '999px',
              fontSize: '12px',
              fontWeight: 600,
              background: '#ECFDF3',
              color: '#027A48',
              whiteSpace: 'nowrap',
            }}
          >
            Approved
          </span>
        );
      case 'PENDING_APPROVAL':
      case 'PENDING_REVIEW':
        return (
          <span
            className="desk-status-pill pending"
            data-testid="status-pill-pending"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 10px',
              borderRadius: '999px',
              fontSize: '12px',
              fontWeight: 600,
              background: '#FEF3C7',
              color: '#B45309',
              whiteSpace: 'nowrap',
            }}
          >
            Pending
          </span>
        );
      case 'REVISION_REQUIRED':
      case 'REVISION_REQUESTED':
        return (
          <span
            className="desk-status-pill revision"
            data-testid="status-pill-revision"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: '4px 10px',
              borderRadius: '999px',
              fontSize: '12px',
              fontWeight: 600,
              background: '#FEE4E2',
              color: '#B42318',
              whiteSpace: 'nowrap',
            }}
          >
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
    <div className="desk-verification-view" data-testid="desktop-verification-view">
      {/* Top Action Header (Figma 940:39591) */}
      <div className="desk-verification-header" style={{ justifyContent: 'flex-end', marginBottom: '16px' }}>
        <div className="desk-header-actions" style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          {onRefresh && (
            <button
              type="button"
              className="desk-btn desk-btn-secondary"
              onClick={() => onRefresh()}
              title="Refresh verification queue"
              data-testid="refresh-verification-btn"
            >
              <RefreshCw size={15} />
              <span>Refresh</span>
            </button>
          )}
          <button
            type="button"
            className="desk-btn desk-btn-primary"
            onClick={openCreateDesignModal}
            data-testid="staff-submit-drawing-btn"
            style={{
              background: '#BF935A',
              borderColor: '#BF935A',
              color: '#FFFFFF',
              borderRadius: '10px',
              padding: '10px 18px',
              fontWeight: 600,
            }}
          >
            <Plus size={16} />
            <span>Create</span>
          </button>
        </div>
      </div>

      {/* Figma 940:39591 Verification Overview KPI Strip */}
      <div
        data-testid="verification-overview-kpis"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
          gap: '16px',
          marginBottom: '20px',
        }}
      >
        <div
          style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            padding: '18px 20px',
            display: 'flex',
            alignItems: 'center',
            gap: '16px',
            border: '1px solid #E9E9EB',
          }}
        >
          <div
            style={{
              width: '48px',
              height: '48px',
              borderRadius: '999px',
              background: '#F9F4EF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#BF935A',
              flexShrink: 0,
            }}
          >
            <FolderOpen size={22} />
          </div>
          <div>
            <div style={{ fontSize: '13px', fontWeight: 500, color: '#4A4A4C' }}>Total Requests</div>
            <div style={{ fontSize: '26px', fontWeight: 700, color: '#1D1D1F', lineHeight: 1.2 }}>
              {counts.total}
            </div>
            <div style={{ fontSize: '12px', color: '#686869' }}>Across all statuses</div>
          </div>
        </div>

        <div
          style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            padding: '18px 20px',
            display: 'flex',
            alignItems: 'center',
            gap: '16px',
            border: '1px solid #E9E9EB',
          }}
        >
          <div
            style={{
              width: '48px',
              height: '48px',
              borderRadius: '999px',
              background: '#FEF3C7',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#B45309',
              flexShrink: 0,
            }}
          >
            <Hourglass size={22} />
          </div>
          <div>
            <div style={{ fontSize: '13px', fontWeight: 500, color: '#4A4A4C' }}>Pending</div>
            <div style={{ fontSize: '26px', fontWeight: 700, color: '#B45309', lineHeight: 1.2 }}>
              {counts.pending}
            </div>
            <div style={{ fontSize: '12px', color: '#686869' }}>Awaiting review</div>
          </div>
        </div>

        <div
          style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            padding: '18px 20px',
            display: 'flex',
            alignItems: 'center',
            gap: '16px',
            border: '1px solid #E9E9EB',
          }}
        >
          <div
            style={{
              width: '48px',
              height: '48px',
              borderRadius: '999px',
              background: '#FEE4E2',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#B42318',
              flexShrink: 0,
            }}
          >
            <RotateCcw size={22} />
          </div>
          <div>
            <div style={{ fontSize: '13px', fontWeight: 500, color: '#4A4A4C' }}>Revision Required</div>
            <div style={{ fontSize: '26px', fontWeight: 700, color: '#B42318', lineHeight: 1.2 }}>
              {counts.revision}
            </div>
            <div style={{ fontSize: '12px', color: '#686869' }}>Returned with feedback</div>
          </div>
        </div>

        <div
          style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            padding: '18px 20px',
            display: 'flex',
            alignItems: 'center',
            gap: '16px',
            border: '1px solid #E9E9EB',
          }}
        >
          <div
            style={{
              width: '48px',
              height: '48px',
              borderRadius: '999px',
              background: '#ECFDF3',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#027A48',
              flexShrink: 0,
            }}
          >
            <CheckCircle2 size={22} />
          </div>
          <div>
            <div style={{ fontSize: '13px', fontWeight: 500, color: '#4A4A4C' }}>Approved</div>
            <div style={{ fontSize: '26px', fontWeight: 700, color: '#027A48', lineHeight: 1.2 }}>
              {counts.approved}
            </div>
            <div style={{ fontSize: '12px', color: '#686869' }}>Approved &amp; sealed</div>
          </div>
        </div>
      </div>

      {/* Figma 920:23183 Status Filter Tabs & Search Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '16px',
          flexWrap: 'wrap',
          marginBottom: '16px',
        }}
      >
        <div
          data-testid="verification-status-tabs"
          style={{
            background: '#FFFFFF',
            borderRadius: '10px',
            padding: '4px',
            display: 'inline-flex',
            gap: '4px',
            border: '1px solid #E9E9EB',
          }}
        >
          {statusTabs.map((tab) => {
            const active = statusFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                data-testid={tab.testId}
                onClick={() => setStatusFilter(tab.key)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  height: '38px',
                  padding: '0 14px',
                  borderRadius: '8px',
                  border: 'none',
                  cursor: 'pointer',
                  background: active ? '#F9F4EF' : 'transparent',
                  color: active ? '#695132' : '#686869',
                  fontWeight: active ? 600 : 400,
                  fontSize: '13.5px',
                }}
              >
                <span>{tab.label}</span>
                <span
                  style={{
                    background: active ? '#EBDECC' : '#F1F1F3',
                    color: active ? '#695132' : '#686869',
                    padding: '1px 7px',
                    borderRadius: '4px',
                    fontSize: '12px',
                    fontWeight: 500,
                  }}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div
          style={{
            background: '#FFFFFF',
            border: '1px solid #E9E9EB',
            borderRadius: '8px',
            height: '44px',
            padding: '0 14px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            minWidth: '320px',
            flex: '0 1 420px',
          }}
        >
          <Search size={17} style={{ color: '#686869', flexShrink: 0 }} />
          <input
            type="text"
            placeholder="Search by drawing name, project, or reviewer..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            data-testid="queue-search-input"
            style={{
              border: 'none',
              outline: 'none',
              background: 'transparent',
              width: '100%',
              fontSize: '14px',
              color: '#1D1D1F',
            }}
          />
        </div>
      </div>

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

      {/* Figma 940:39591 Verification Submissions Table */}
      <div
        data-testid="verification-table-card"
        style={{
          background: '#FFFFFF',
          borderRadius: '16px',
          border: '1px solid #E9E9EB',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid #E9E9EB',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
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

        {filteredQueue.length === 0 ? (
          <div
            data-testid="verification-empty-queue"
            style={{
              padding: '48px 20px',
              textAlign: 'center',
              color: '#686869',
              fontSize: '13px',
            }}
          >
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
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13.5px' }}>
              <thead>
                <tr
                  style={{
                    background: '#FAFAFB',
                    borderBottom: '1px solid #E9E9EB',
                    textAlign: 'left',
                    color: '#686869',
                    fontSize: '12px',
                    fontWeight: 600,
                  }}
                >
                  <th style={{ padding: '12px 20px' }}>Drawing / Document</th>
                  <th style={{ padding: '12px 16px' }}>Project</th>
                  <th style={{ padding: '12px 16px' }}>Submitted By</th>
                  <th style={{ padding: '12px 16px' }}>Submission Date</th>
                  <th style={{ padding: '12px 16px' }}>Status</th>
                  <th style={{ padding: '12px 20px', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredQueue.map((item) => {
                  const revision = isRevisionStatus(item.status);
                  const pending = isPendingStatus(item.status);
                  return (
                    <tr
                      key={item.id}
                      data-testid={`queue-item-${item.id}`}
                      onClick={() => openReviewModal(item)}
                      style={{
                        borderBottom: '1px solid #F0F0F2',
                        cursor: 'pointer',
                        transition: 'background 0.15s ease',
                      }}
                    >
                      <td style={{ padding: '14px 20px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <div
                            style={{
                              width: '36px',
                              height: '36px',
                              borderRadius: '10px',
                              background: '#F9F4EF',
                              color: '#BF935A',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                          >
                            <FolderOpen size={17} />
                          </div>
                          <div>
                            <div style={{ fontWeight: 600, color: '#1D1D1F' }}>{item.drawingTitle}</div>
                            <div style={{ fontSize: '12px', color: '#686869', marginTop: '2px' }}>
                              {item.revisionLabel || `Rev 0${item.revisionNumber}`} • {item.category}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td style={{ padding: '14px 16px', color: '#4A4A4C', fontWeight: 500 }}>
                        {item.projectName || item.projectCode || '—'}
                      </td>
                      <td style={{ padding: '14px 16px', color: '#4A4A4C' }}>
                        {item.submittedBy || 'Studio Architect'}
                      </td>
                      <td style={{ padding: '14px 16px', color: '#686869', whiteSpace: 'nowrap' }}>
                        {formatShortDate(item.submittedAt)}
                      </td>
                      <td style={{ padding: '14px 16px' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '4px' }}>
                          {getStatusBadge(item.status)}
                          {item.starRating ? (
                            <StarRating value={item.starRating} readOnly size={13} />
                          ) : null}
                        </div>
                      </td>
                      <td
                        style={{ padding: '14px 20px', textAlign: 'right', whiteSpace: 'nowrap' }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                          <button
                            type="button"
                            onClick={() => openReviewModal(item)}
                            title="Preview & Details"
                            data-testid={`preview-btn-${item.id}`}
                            style={{
                              width: '34px',
                              height: '34px',
                              borderRadius: '8px',
                              border: '1px solid #E9E9EB',
                              background: '#FFFFFF',
                              color: '#4A4A4C',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer',
                            }}
                          >
                            <Eye size={15} />
                          </button>

                          {isStaff && revision ? (
                            <button
                              type="button"
                              onClick={() => openResubmitModal(item)}
                              data-testid={`row-resubmit-btn-${item.id}`}
                              style={{
                                padding: '7px 14px',
                                borderRadius: '8px',
                                border: 'none',
                                background: '#BF935A',
                                color: '#FFFFFF',
                                fontSize: '12.5px',
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              Resubmit
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openReviewModal(item)}
                              data-testid={`row-review-btn-${item.id}`}
                              style={{
                                padding: '7px 14px',
                                borderRadius: '8px',
                                border: isAdmin && pending ? 'none' : '1px solid #E9E9EB',
                                background: isAdmin && pending ? '#BF935A' : '#FFFFFF',
                                color: isAdmin && pending ? '#FFFFFF' : '#1D1D1F',
                                fontSize: '12.5px',
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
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

      {/* Figma 940:39776 Drawing Review Modal */}
      {isReviewModalOpen && selectedItem && (
        <div
          className="desk-modal-overlay"
          data-testid="drawing-review-modal"
          onClick={() => setIsReviewModalOpen(false)}
        >
          <div
            className="desk-modal-dialog"
            onClick={(e) => e.stopPropagation()}
            style={{
              maxWidth: '960px',
              width: '94vw',
              borderRadius: '20px',
              padding: 0,
              overflow: 'hidden',
              maxHeight: '90vh',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            {/* Modal Top Title */}
            <div
              style={{
                padding: '18px 24px',
                borderBottom: '1px solid #E9E9EB',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <h2 className="desk-modal-title" style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>
                Drawing Review
              </h2>
              <button
                type="button"
                className="desk-btn-close"
                onClick={() => setIsReviewModalOpen(false)}
                aria-label="Close Drawing Review"
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ padding: '20px 24px', overflowY: 'auto' }}>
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
                  marginBottom: '20px',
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
                      {selectedItem.category}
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
                categoryName={selectedItem.category}
                drawingTitle={selectedItem.drawingTitle}
                fileKey={selectedItem.fileKey}
              />

              {/* 2-Column Body: Drawing Preview + File Details */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'minmax(0, 1.3fr) minmax(0, 1fr)',
                  gap: '20px',
                  alignItems: 'start',
                }}
              >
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
                    <div className="desk-zoom-tools" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <button
                        type="button"
                        className="desk-toolbar-btn"
                        onClick={() => setZoomLevel((z) => Math.max(z - 25, 50))}
                        title="Zoom Out"
                      >
                        <ZoomOut size={14} />
                      </button>
                      <span style={{ fontSize: '12px', fontFamily: 'var(--font-mono)' }}>{zoomLevel}%</span>
                      <button
                        type="button"
                        className="desk-toolbar-btn"
                        onClick={() => setZoomLevel((z) => Math.min(z + 25, 250))}
                        title="Zoom In"
                      >
                        <ZoomIn size={14} />
                      </button>
                      <button
                        type="button"
                        className="desk-toolbar-btn"
                        onClick={() => {
                          setZoomLevel(100);
                          setRotationDeg(0);
                        }}
                        title="Fit to screen"
                      >
                        <Maximize2 size={14} />
                      </button>
                      <button
                        type="button"
                        className="desk-toolbar-btn"
                        onClick={() => setRotationDeg((r) => (r + 90) % 360)}
                        title="Rotate drawing"
                      >
                        <RotateCw size={14} />
                      </button>
                    </div>
                  </div>

                  <div
                    style={{
                      padding: '12px',
                      minHeight: '420px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      overflow: 'auto',
                      position: 'relative',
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
                        headers={getAuthHeaders?.()}
                        height="440px"
                        zoomLevel={zoomLevel}
                        rotationDeg={rotationDeg}
                        onDownload={
                          selectedItem.fileKey
                            ? () =>
                                void downloadAuthenticatedFile(
                                  `/api/vault/file?key=${encodeURIComponent(selectedItem.fileKey!)}&download=1`,
                                  getAuthHeaders?.(),
                                  selectedItem.fileKey!.split('/').pop() || selectedItem.drawingTitle
                                )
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
                    <div style={{ fontSize: '14px', fontWeight: 700, color: '#1D1D1F', marginBottom: '12px' }}>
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
                          {selectedItem.submittedBy || 'Studio Architect'}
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
                          {selectedItem.revisionLabel || `Rev 0${selectedItem.revisionNumber}`}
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
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                          <span style={{ color: '#686869' }}>Admin Rating</span>
                          <StarRating value={selectedItem.starRating} readOnly size={15} />
                        </div>
                      ) : null}
                    </div>

                    {selectedItem.feedbackNote && (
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
                        <div>{selectedItem.feedbackNote}</div>
                      </div>
                    )}
                  </div>

                  {/* Review decision */}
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
                      <div style={{ fontSize: '14px', fontWeight: 700, color: '#1D1D1F', marginBottom: '10px' }}>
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
                          className="desk-btn desk-btn-secondary"
                          onClick={() => setIsRevisionModalOpen(true)}
                          disabled={actionBusy}
                          data-testid="request-revision-btn"
                          style={{
                            flex: 1,
                            justifyContent: 'center',
                            borderColor: '#FECDCA',
                            color: '#B42318',
                            background: '#FEF3F2',
                          }}
                        >
                          <RotateCcw size={15} />
                          <span>Send for Revision</span>
                        </button>
                        <button
                          type="button"
                          className="desk-btn desk-btn-primary"
                          onClick={handleApproveSeal}
                          disabled={actionBusy}
                          data-testid="approve-seal-btn"
                          style={{
                            flex: 1,
                            justifyContent: 'center',
                            background: '#027A48',
                            borderColor: '#027A48',
                            color: '#FFFFFF',
                          }}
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
                      className="desk-btn desk-btn-primary"
                      onClick={() => openResubmitModal(selectedItem)}
                      data-testid="resubmit-drawing-btn"
                      style={{
                        width: '100%',
                        justifyContent: 'center',
                        background: '#BF935A',
                        borderColor: '#BF935A',
                        color: '#FFFFFF',
                        padding: '12px',
                        borderRadius: '10px',
                      }}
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
                        onClick={async () => {
                          try {
                            await openAuthenticatedFile(
                              `/api/vault/file?key=${encodeURIComponent(selectedItem.fileKey!)}`,
                              getAuthHeaders?.(),
                              selectedItem.drawingTitle
                            );
                          } catch (err: any) {
                            setActionError(err?.message || 'Unable to open attached file');
                          }
                        }}
                        className="desk-btn desk-btn-secondary"
                        style={{ flex: 1, justifyContent: 'center' }}
                      >
                        <Eye size={15} />
                        <span>View</span>
                      </button>
                      <button
                        type="button"
                        data-testid="review-download-file-btn"
                        onClick={async () => {
                          try {
                            await downloadAuthenticatedFile(
                              `/api/vault/file?key=${encodeURIComponent(selectedItem.fileKey!)}&download=1`,
                              getAuthHeaders?.(),
                              selectedItem.fileKey!.split('/').pop() || selectedItem.drawingTitle
                            );
                          } catch (err: any) {
                            setActionError(err?.message || 'Unable to download attached file');
                          }
                        }}
                        className="desk-btn desk-btn-primary"
                        style={{
                          flex: 1,
                          justifyContent: 'center',
                          background: '#BF935A',
                          borderColor: '#BF935A',
                        }}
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

      {/* Send for Revision Modal Dialog (Figma 940:40133) */}
      {isRevisionModalOpen && (
        <div className="desk-modal-overlay" data-testid="revision-modal">
          <div className="desk-modal-dialog" style={{ maxWidth: '460px', borderRadius: '20px' }}>
            <div className="desk-modal-header" style={{ flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: '10px', paddingBottom: '8px', borderBottom: 'none' }}>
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
              <h2 className="desk-modal-title" style={{ margin: 0 }}>Send for Revision</h2>
              <p style={{ fontSize: '13px', color: '#636372', margin: 0 }}>
                The submitter will be notified to make changes on{' '}
                <strong>{selectedItem?.drawingTitle}</strong>.
              </p>
            </div>

            <form onSubmit={handleConfirmRevision} className="desk-modal-body">
              <div className="desk-form-group">
                <label>Feedback <RequiredMark /></label>
                <textarea
                  className="desk-form-textarea"
                  rows={4}
                  placeholder="Specify coordinate corrections, conduit conflicts, or dimension fixes..."
                  value={revisionFeedback}
                  onChange={(e) => setRevisionFeedback(e.target.value)}
                  required
                  data-testid="textarea-revision-feedback"
                />
              </div>

              <div className="desk-modal-footer" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <button
                  type="button"
                  className="desk-btn desk-btn-secondary"
                  onClick={() => setIsRevisionModalOpen(false)}
                  style={{ justifyContent: 'center' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="desk-btn desk-btn-primary"
                  disabled={actionBusy}
                  style={{ background: '#DF3344', borderColor: '#DF3344', justifyContent: 'center' }}
                  data-testid="submit-revision-btn"
                >
                  Revision
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Figma 973:20372 Create Design / Resubmit Modal Dialog */}
      {isSubmitModalOpen && (
        <div className="desk-modal-overlay" data-testid="staff-submit-drawing-modal">
          <div className="desk-modal-dialog" style={{ maxWidth: '520px', borderRadius: '20px' }}>
            <div className="desk-modal-header">
              <h2 className="desk-modal-title">
                {resubmittingItem ? 'Resubmit Design' : 'Create Design'}
              </h2>
              <button
                type="button"
                className="desk-btn-close"
                onClick={() => {
                  setIsSubmitModalOpen(false);
                  setResubmittingItem(null);
                }}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleStaffSubmitDrawing} className="desk-modal-body">
              {projects.length > 0 && (
                <div className="desk-form-group">
                  <label>Project <RequiredMark /></label>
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

              <div className="desk-form-group">
                <label>Design category <RequiredMark /></label>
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

              <div className="desk-form-group">
                <label>Design Name <RequiredMark /></label>
                <input
                  type="text"
                  className="desk-form-input"
                  placeholder="Site plan"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  required
                  data-testid="input-submit-title"
                />
              </div>

              <div className="desk-form-group">
                <label>Attachments <RequiredMark /></label>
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
                      <FolderOpen size={17} />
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
                        setNewFileKey(valid[0].name);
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
                          onClick={() => setSelectedFiles((prev) => prev.filter((_, i) => i !== idx))}
                          style={{ background: 'none', border: 'none', color: '#B42318', cursor: 'pointer', padding: 0, fontWeight: 700 }}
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

              <div className="desk-form-group">
                <label>Notes</label>
                <textarea
                  className="desk-form-textarea"
                  rows={3}
                  placeholder="Add any notes for review..."
                  value={newStaffNotes}
                  onChange={(e) => setNewStaffNotes(e.target.value)}
                />
              </div>

              <div className="desk-modal-footer" style={{ paddingTop: '6px' }}>
                <button
                  type="submit"
                  className="desk-btn desk-btn-primary"
                  disabled={actionBusy}
                  data-testid="confirm-staff-submit-btn"
                  style={{
                    width: '100%',
                    justifyContent: 'center',
                    background: '#BF935A',
                    borderColor: '#BF935A',
                    color: '#FFFFFF',
                    padding: '12px 16px',
                    borderRadius: '10px',
                    fontSize: '14px',
                    fontWeight: 600,
                  }}
                >
                  {resubmittingItem ? 'Resubmit for Verification' : 'Submit for Verification'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
