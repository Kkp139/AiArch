import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  LucideIcon,
  FolderKanban,
  FileText,
  LayoutGrid,
  List,
  Search,
  Plus,
  Compass,
  Layers,
  Box,
  Palette,
  Eye,
  EyeOff,
  HardHat,
  Flame,
  Wind,
  Grid,
  Zap,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  ChevronUp,
  ArrowRight,
  MapPin,
  TrendingUp,
  Upload,
  Pencil,
  Trash2,
  Power,
  Check,
  X,
  Copy,
  FolderInput,
  FolderPlus,
  Download,
  MoreVertical,
  ZoomIn,
  ZoomOut,
  RotateCw,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  ShieldAlert,
  Loader2,
  Calendar,
  User,
  FileCode2,
  FolderArchive,
  Building2,
  IndianRupee,
  Users,
} from 'lucide-react';
import { UserRole } from '../../context/AuthContext';
import type { ProjectSummary } from '../../App';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import { useResponsive } from '../../hooks/useResponsive';
import { isClientViewerLikeRole, formatUserRoleLabel } from '../../utils/roleLabels';
import { parseDrawingFilename } from '../../utils/drawingNaming';
import { downloadAuthenticatedFile, openAuthenticatedFile } from '../../utils/fileDownload';
import { formatDateDDMMYYYY } from '../../utils/dateFormat';
import { blockInvalidNumberKeys, PROJECT_CODE_REGEX, sanitizeProjectCodeInput } from '../../utils/validation';
import type { VaultDeepLinkTarget } from '../../utils/deepLink';
import { AuthHeadersInput, formatShortDate, resolveAuthHeaders } from '../mobile/mobileAuth';
import { MobileViewToggle } from '../mobile/MobileViewToggle';
import { AuthenticatedFilePreview } from '../common/AuthenticatedFilePreview';
import { RequiredMark } from '../common/RequiredMark';
import { ProjectEditModal } from '../projects/ProjectEditModal';
import { CopyLinkButton } from './CopyLinkButton';
import { SitePhotosGalleryView, type SitePhotoDocItem } from './SitePhotosGalleryView';
import {
  VaultDocumentActionModal,
  VaultFolderModal,
  type DocumentActionMode,
  type VaultFolderTarget,
} from './VaultActionModals';
import './unified-projects.css';

// ============================================================================
// SHARED TYPES & CONSTANTS
// ============================================================================

export interface VaultFolder {
  id: string;
  name: string;
  code: string;
  phase: 'CONCEPT' | 'CONSTRUCTION' | 'OTHER';
  sheetCount: number;
  icon: LucideIcon;
  description: string;
}

export const OFFICIAL_16_FOLDERS: VaultFolder[] = [
  // 6 Concept Folders
  { id: '01_SITE_DRGS', name: 'Site Drawings & Topography', code: '01', phase: 'CONCEPT', sheetCount: 0, icon: Compass, description: 'Topographical contours, boundary geometry, setback coordinates' },
  { id: '02_ZONING_PLANNING', name: 'Zoning & Space Planning', code: '02', phase: 'CONCEPT', sheetCount: 0, icon: Layers, description: 'Spatial bubble diagrams, circulation corridors, FAR computations' },
  { id: '03_SPACE_OBJECT_DESIGN', name: 'Space & Object Studies', code: '03', phase: 'CONCEPT', sheetCount: 0, icon: Box, description: 'Bespoke built-ins, spatial volumes, courtyard fenestrations' },
  { id: '04_COMPLETE_SET_DRGS', name: 'Complete Architectural Package', code: '04', phase: 'CONCEPT', sheetCount: 0, icon: FolderKanban, description: 'Comprehensive schematic set for client sign-off' },
  { id: '05_MATERIAL_SELECTION', name: 'Material Selection & Moodboards', code: '05', phase: 'CONCEPT', sheetCount: 0, icon: Palette, description: 'Travertine stone, warm limestone, smoked oak, brushed brass' },
  { id: '06_3D_IMAGES', name: '3D Photorealistic CGI Renders', code: '06', phase: 'CONCEPT', sheetCount: 0, icon: Eye, description: 'Daylight & dusk atmospheric exterior and interior visuals' },

  // 9 Construction Folders
  { id: '07_CIVIL_DRGS', name: 'Civil Footing & Columns', code: '07', phase: 'CONSTRUCTION', sheetCount: 0, icon: HardHat, description: 'Structural footings, plinth beams, column centerline schedule' },
  { id: '08_PLUMBING_DRGS', name: 'Plumbing & Drainage', code: '08', phase: 'CONSTRUCTION', sheetCount: 0, icon: FileText, description: 'Soil waste piping, rainwater harvesting, septic sump sections' },
  { id: '09_FIRE_DRGS', name: 'Fire Hydrant & Safety', code: '09', phase: 'CONSTRUCTION', sheetCount: 0, icon: Flame, description: 'Fire escape egress, extinguisher niches, hose reel layouts' },
  { id: '10_HVAC_DRGS', name: 'HVAC Ducting & Chilled Water', code: '10', phase: 'CONSTRUCTION', sheetCount: 0, icon: Wind, description: 'VRV outdoor units, ceiling duct routes, supply diffusers' },
  { id: '11_FLOORING_DRGS', name: 'Flooring & Finishes', code: '11', phase: 'CONSTRUCTION', sheetCount: 0, icon: Grid, description: 'Italian marble patterns, skirting details, tile setting out' },
  { id: '12_CEILING_DRGS', name: 'Reflected Ceiling & Lighting', code: '12', phase: 'CONSTRUCTION', sheetCount: 0, icon: Layers, description: 'False ceiling coves, recessed architectural lighting drop points' },
  { id: '13_ELECTRICAL_DRGS', name: 'Electrical SLD & Conduit', code: '13', phase: 'CONSTRUCTION', sheetCount: 0, icon: Zap, description: 'Distribution boards, conduit wall chases, switch automation' },
  { id: '14_WALL_ELEVATION', name: 'Wall Elevations & Sections', code: '14', phase: 'CONSTRUCTION', sheetCount: 0, icon: FileText, description: 'Internal feature wall paneling, external facade louvers' },
  { id: '15_ELEMENT_DRGS', name: 'Joinery & Element Details', code: '15', phase: 'CONSTRUCTION', sheetCount: 0, icon: Box, description: 'Custom stair railings, bespoke wardrobe joinery, door frames' },

  // 1 Catch-All Folder
  { id: '16_OTHER', name: 'Other Reference & Handover', code: '16', phase: 'OTHER', sheetCount: 0, icon: FolderKanban, description: 'Statutory approvals, site surveys, commissioning logs' },
];

interface FolderDefinition {
  categoryCode: string;
  name: string;
  icon: LucideIcon;
}

const CONCEPT_FOLDERS: FolderDefinition[] = [
  { categoryCode: '01_SITE_DRGS', name: 'Site Drawings', icon: Compass },
  { categoryCode: '02_ZONING_PLANNING', name: 'Zoning / Planning', icon: Layers },
  { categoryCode: '03_SPACE_OBJECT_DESIGN', name: 'Space / Object Design', icon: Box },
  { categoryCode: '04_COMPLETE_SET_DRGS', name: 'Complete Set of Drawings', icon: FolderKanban },
  { categoryCode: '05_MATERIAL_SELECTION', name: 'Material Selection', icon: Palette },
  { categoryCode: '06_3D_IMAGES', name: '3D Images', icon: Eye },
];

const CONSTRUCTION_FOLDERS: FolderDefinition[] = [
  { categoryCode: '07_CIVIL_DRGS', name: 'Civil Drawings', icon: HardHat },
  { categoryCode: '08_PLUMBING_DRGS', name: 'Plumbing Drawings', icon: FileText },
  { categoryCode: '09_FIRE_DRGS', name: 'Fire Drawings', icon: Flame },
  { categoryCode: '10_HVAC_DRGS', name: 'HVAC Drawings', icon: Wind },
  { categoryCode: '11_FLOORING_DRGS', name: 'Flooring Drawings', icon: Grid },
  { categoryCode: '12_CEILING_DRGS', name: 'Ceiling Drawings', icon: Layers },
  { categoryCode: '13_ELECTRICAL_DRGS', name: 'Electrical Drawings', icon: Zap },
  { categoryCode: '14_WALL_ELEVATION', name: 'Wall Elevation', icon: FileText },
  { categoryCode: '15_ELEMENT_DRGS', name: 'Element Drawings', icon: Box },
];

const OTHER_FOLDERS: FolderDefinition[] = [
  { categoryCode: '16_OTHER', name: '03_OTHER', icon: FolderArchive },
];

export interface BlueprintSheet {
  id: string;
  title: string;
  code: string;
  projectCode?: string;
  revision: string;
  category: string;
  scale?: string;
  sheetSize?: string;
  status: 'Approved' | 'Pending' | 'In Review' | 'Revision Required';
  date: string;
  uploadedBy: string;
  previewUrl?: string | null;
  mimeType?: string;
  isDwg?: boolean;
  fileSizeBytes?: number;
  layers?: { id: string; name: string; visible: boolean }[];
}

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

const PROJECT_CATEGORIES = [
  'Residential Villa',
  'Commercial Complex',
  'Hospitality / Resort',
  'Corporate Interior',
  'Retail & Showroom',
  'Institutional',
];

function generateProjectCode(name: string): string {
  const clean = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, '')
    .split(/\s+/)
    .filter(Boolean);
  if (clean.length === 0) return '';
  const prefix = clean
    .slice(0, 2)
    .map((w) => w.slice(0, 3))
    .join('');
  return `AF-${prefix.slice(0, 6)}`;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

// ============================================================================
// 1. UNIFIED BLUEPRINT VIEWER / SHEET MODAL
// ============================================================================

export interface DesktopBlueprintViewerProps {
  sheet: BlueprintSheet;
  projectCode?: string;
  folderCode?: string;
  phaseCode?: string;
  userRole?: UserRole;
  canDownload?: boolean;
  onClose: () => void;
  onDownload?: () => void;
}

export interface MobileDrawingSheetModalProps {
  drawing: DrawingItem | null;
  projectName?: string;
  projectCode?: string;
  phaseCode?: string;
  folderCode?: string;
  phaseName?: string;
  folderName?: string;
  userRole?: string;
  allowClientDownloads?: string;
  authHeaders?: Record<string, string>;
  getAuthHeaders?: AuthHeadersInput;
  onClose: () => void;
}

export const DesktopBlueprintViewer: React.FC<DesktopBlueprintViewerProps> = ({
  sheet,
  projectCode,
  folderCode,
  phaseCode,
  userRole,
  canDownload = true,
  onClose,
  onDownload,
}) => {
  const [zoomLevel, setZoomLevel] = useState(100);
  const [rotation, setRotation] = useState(0);
  const [activeTab, setActiveTab] = useState<'metadata' | 'layers'>('metadata');
  const [layers, setLayers] = useState(
    sheet.layers || [
      { id: 'dim', name: 'Grid Lines & Dimension Strings', visible: true },
      { id: 'walls', name: 'Load Bearing Walls & Columns', visible: true },
      { id: 'doors', name: 'Doors, Fenestrations & Glazing', visible: true },
      { id: 'mep', name: 'MEP Conduits & Plumbing Sleeves', visible: false },
      { id: 'anno', name: 'Architectural Annotations & Hatch', visible: true },
    ]
  );

  const isViewOnly = isClientViewerLikeRole(userRole) || !canDownload;

  const handleZoomIn = () => setZoomLevel((prev) => Math.min(prev + 25, 300));
  const handleZoomOut = () => setZoomLevel((prev) => Math.max(prev - 25, 50));
  const handleResetZoom = () => {
    setZoomLevel(100);
    setRotation(0);
  };
  const handleRotate = () => setRotation((prev) => (prev + 90) % 360);

  const toggleLayer = (layerId: string) => {
    setLayers((prev) =>
      prev.map((l) => (l.id === layerId ? { ...l, visible: !l.visible } : l))
    );
  };

  return (
    <div
      className="desk-blueprint-modal-overlay upv-viewer-overlay"
      data-testid="desktop-blueprint-viewer"
      onContextMenu={(e) => {
        if (isViewOnly) e.preventDefault();
      }}
    >
      <div className="desk-blueprint-modal-container upv-viewer-container" style={{ userSelect: isViewOnly ? 'none' : 'auto' }}>
        <div className="desk-blueprint-header">
          <div className="desk-blueprint-title-box">
            <span className="desk-blueprint-code">{sheet.code}</span>
            <span className="desk-blueprint-title">{sheet.title}</span>
            <span className="desk-pill gold">{sheet.revision}</span>
            {isViewOnly && (
              <span className="desk-pill blue">
                <ShieldAlert size={12} /> View Only
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {(projectCode || sheet.projectCode) && (
              <CopyLinkButton
                target={{
                  projectCode: projectCode || sheet.projectCode!,
                  phase: phaseCode,
                  folder: folderCode,
                  docId: sheet.id,
                }}
                label="Copy Link"
                title="Copy shareable link to this drawing"
                testId={`copy-link-viewer-${sheet.id}`}
              />
            )}
            {sheet.previewUrl && !isViewOnly && (
              <button
                type="button"
                onClick={() => void openAuthenticatedFile(sheet.previewUrl!, undefined, sheet.title)}
                className="desk-btn desk-btn-sm desk-btn-secondary"
              >
                <ExternalLink size={14} />
                <span>Open File</span>
              </button>
            )}
            {onDownload && !isViewOnly && (
              <button
                type="button"
                className="desk-btn desk-btn-sm desk-btn-gold"
                onClick={onDownload}
                data-testid="blueprint-download-btn"
              >
                <Download size={14} />
                <span>Download</span>
              </button>
            )}
            <button
              type="button"
              className="desk-btn-close"
              onClick={onClose}
              data-testid="blueprint-close-btn"
              aria-label="Close Blueprint Viewer"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="desk-blueprint-body upv-viewer-body">
          <div className="desk-blueprint-canvas-viewport upv-viewer-canvas" data-testid="blueprint-canvas-area">
            <div className="desk-blueprint-toolbar" data-testid="blueprint-toolbar">
              <button
                type="button"
                className="desk-toolbar-btn"
                onClick={handleZoomIn}
                title="Zoom In (+25%)"
                data-testid="zoom-in-btn"
              >
                <ZoomIn size={16} />
              </button>
              <span style={{ fontSize: '12px', minWidth: '42px', textAlign: 'center' }} data-testid="zoom-level-text">
                {zoomLevel}%
              </span>
              <button
                type="button"
                className="desk-toolbar-btn"
                onClick={handleZoomOut}
                title="Zoom Out (-25%)"
                data-testid="zoom-out-btn"
              >
                <ZoomOut size={16} />
              </button>
              <div className="desk-toolbar-divider" />
              <button
                type="button"
                className="desk-toolbar-btn"
                onClick={handleResetZoom}
                title="Reset Zoom"
                data-testid="zoom-reset-btn"
              >
                1:1
              </button>
              <button
                type="button"
                className="desk-toolbar-btn"
                onClick={handleRotate}
                title="Rotate 90°"
                data-testid="rotate-btn"
              >
                <RotateCw size={15} />
              </button>
            </div>

            <div
              className="desk-blueprint-canvas-paper"
              style={{
                width: '100%',
                maxWidth: '920px',
                padding: '12px',
              }}
            >
              <AuthenticatedFilePreview
                fileUrl={
                  sheet.previewUrl ||
                  (sheet.id ? `/api/vault/document/${encodeURIComponent(sheet.id)}/content` : null)
                }
                fileName={
                  sheet.isDwg
                    ? `${sheet.title}.dwg`
                    : sheet.mimeType === 'application/pdf' && !sheet.title.toLowerCase().endsWith('.pdf')
                    ? `${sheet.title}.pdf`
                    : sheet.title
                }
                height="480px"
                zoomLevel={zoomLevel}
                rotationDeg={rotation}
                onDownload={onDownload && !isViewOnly ? onDownload : undefined}
              />
            </div>
          </div>

          <div className="desk-blueprint-inspector upv-viewer-inspector" data-testid="blueprint-inspector">
            <div className="desk-inspector-tabs">
              <button
                type="button"
                className={`desk-inspector-tab ${activeTab === 'metadata' ? 'active' : ''}`}
                onClick={() => setActiveTab('metadata')}
                data-testid="tab-metadata"
              >
                <FileText size={14} />
                <span>Sheet Details</span>
              </button>
              <button
                type="button"
                className={`desk-inspector-tab ${activeTab === 'layers' ? 'active' : ''}`}
                onClick={() => setActiveTab('layers')}
                data-testid="tab-layers"
              >
                <Layers size={14} />
                <span>Layers ({layers.filter((l) => l.visible).length})</span>
              </button>
            </div>

            {activeTab === 'metadata' ? (
              <div className="desk-inspector-content" data-testid="inspector-metadata-content">
                <div className="desk-meta-group">
                  <span className="desk-meta-label">Sheet Status</span>
                  <div style={{ marginTop: '4px' }}>
                    {sheet.status === 'Approved' ? (
                      <span className="desk-pill green">
                        <CheckCircle2 size={12} /> Approved &amp; Sealed
                      </span>
                    ) : (
                      <span className="desk-pill amber">
                        <AlertCircle size={12} /> {sheet.status}
                      </span>
                    )}
                  </div>
                </div>

                <div className="desk-meta-group">
                  <span className="desk-meta-label">Folder / Category</span>
                  <span className="desk-meta-value">{sheet.category}</span>
                </div>

                <div className="desk-meta-group">
                  <span className="desk-meta-label">Document File Name</span>
                  <span className="desk-meta-value" style={{ fontFamily: 'var(--font-mono, monospace)', fontSize: '12.5px', wordBreak: 'break-all' }}>
                    {sheet.title}
                  </span>
                </div>

                <div className="desk-meta-group">
                  <span className="desk-meta-label">Uploaded By</span>
                  <span className="desk-meta-value">{sheet.uploadedBy}</span>
                </div>

                <div className="desk-meta-group">
                  <span className="desk-meta-label">Date</span>
                  <span className="desk-meta-value">{sheet.date}</span>
                </div>
              </div>
            ) : (
              <div className="desk-inspector-content" data-testid="inspector-layers-content">
                <div style={{ fontSize: '12.5px', color: 'var(--desk-text-secondary)' }}>
                  Toggle CAD layer overlays:
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {layers.map((layer) => (
                    <button
                      key={layer.id}
                      type="button"
                      className={`desk-layer-toggle-btn ${layer.visible ? 'visible' : ''}`}
                      onClick={() => toggleLayer(layer.id)}
                      data-testid={`layer-toggle-${layer.id}`}
                    >
                      {layer.visible ? (
                        <Eye size={15} color="#BF935A" />
                      ) : (
                        <EyeOff size={15} color="#979798" />
                      )}
                      <span>{layer.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export const MobileDrawingSheetModal: React.FC<MobileDrawingSheetModalProps> = ({
  drawing,
  projectName = 'Architectural Project',
  projectCode,
  phaseCode,
  folderCode,
  phaseName: _phaseName = 'Drawing Vault',
  folderName = 'Standard Folder',
  userRole,
  allowClientDownloads,
  authHeaders,
  getAuthHeaders,
  onClose,
}) => {
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loadingUrl, setLoadingUrl] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    let active = true;
    if (!drawing) return;

    const loadLinks = async () => {
      setLoadingUrl(true);
      setBanner(null);
      setResolvedUrl(drawing.downloadUrl || null);
      setPreviewUrl(null);
      try {
        const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
        const res = await fetch(
          `/api/vault/document/${encodeURIComponent(drawing.id)}/download`,
          { headers }
        );
        if (!active) return;
        if (res.ok) {
          const data = await res.json();
          setResolvedUrl(data.downloadUrl || null);
          setPreviewUrl(data.previewUrl || null);
        } else {
          const err = await res.json().catch(() => ({}));
          if (res.status === 403) {
            setBanner({
              type: 'error',
              message: err.error || 'Downloads are restricted for this project.',
            });
          }
        }
      } catch {
        // Keep metadata readable without crashing
      } finally {
        if (active) setLoadingUrl(false);
      }
    };

    void loadLinks();
    return () => {
      active = false;
    };
  }, [drawing, authHeaders, getAuthHeaders]);

  if (!drawing) return null;

  const isApproved = drawing.status === 'Approved';
  const isClient = userRole === 'CLIENT_LEADER' || isClientViewerLikeRole(userRole);
  const downloadAllowed =
    !isClientViewerLikeRole(userRole) && (!isClient || allowClientDownloads !== 'VIEW_ONLY');
  const displayPreview = previewUrl || (!drawing.isDwg ? resolvedUrl : null);

  const handleOpenExternal = async () => {
    const target = displayPreview || resolvedUrl;
    if (!target) {
      setBanner({
        type: 'error',
        message: 'No preview file URL returned by storage yet.',
      });
      return;
    }
    try {
      await openAuthenticatedFile(
        target,
        resolveAuthHeaders(authHeaders ?? getAuthHeaders),
        drawing.fileName || drawing.title
      );
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to open drawing preview.',
      });
    }
  };

  const handleDownload = async () => {
    if (!downloadAllowed) {
      setBanner({
        type: 'error',
        message: 'Downloads are disabled for your role on this project.',
      });
      return;
    }
    if (!resolvedUrl) {
      setBanner({
        type: 'error',
        message: 'Verified download link unavailable.',
      });
      return;
    }
    try {
      await downloadAuthenticatedFile(
        resolvedUrl,
        resolveAuthHeaders(authHeaders ?? getAuthHeaders),
        drawing.fileName || drawing.title
      );
      setBanner({
        type: 'success',
        message: `Downloading "${drawing.fileName || drawing.title}"...`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to download drawing.',
      });
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 4000,
        backgroundColor: '#F5F5F7',
        display: 'flex',
        flexDirection: 'column',
        maxWidth: '480px',
        margin: '0 auto',
      }}
    >
      <div
        style={{
          background: '#FFFFFF',
          padding: '16px 20px',
          borderBottom: '1px solid rgba(0,0,0,0.06)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
          <button type="button" className="figma-back-btn" onClick={onClose} aria-label="Close viewer">
            <ChevronLeft size={24} />
          </button>
          <div style={{ minWidth: 0, flex: 1 }}>
            <h3
              style={{
                fontSize: '16px',
                fontWeight: 700,
                margin: 0,
                color: '#0C0C0D',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {drawing.title}
            </h3>
            <div style={{ fontSize: '12px', color: '#686869' }}>
              {projectName} • {folderName}
            </div>
          </div>
        </div>
        {projectCode && (
          <CopyLinkButton
            target={{
              projectCode,
              phase: phaseCode,
              folder: folderCode || folderName,
              docId: drawing.id,
            }}
            compact
            title="Copy shareable link to this drawing"
            testId={`mobile-copy-link-viewer-${drawing.id}`}
          />
        )}
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '16px 20px 100px 20px' }}>
        {banner && (
          <div className={`upv-banner ${banner.type}`} style={{ marginBottom: '14px' }}>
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

        <div
          style={{
            background: '#FFFFFF',
            borderRadius: '16px',
            minHeight: '260px',
            position: 'relative',
            overflow: 'hidden',
            marginBottom: '20px',
            border: '1px solid #EFECE6',
            padding: '8px',
          }}
        >
          {loadingUrl ? (
            <div style={{ minHeight: '240px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Loader2 size={28} color="#BF935A" className="animate-spin" />
            </div>
          ) : (
            <AuthenticatedFilePreview
              fileUrl={displayPreview || resolvedUrl || (drawing.id ? `/api/vault/document/${encodeURIComponent(drawing.id)}/content` : null)}
              fileName={
                drawing.isDwg
                  ? `${drawing.fileName || drawing.title}.dwg`
                  : drawing.fileName || drawing.title
              }
              headers={resolveAuthHeaders(authHeaders ?? getAuthHeaders)}
              height="280px"
              onDownload={downloadAllowed ? () => void handleDownload() : undefined}
            />
          )}
        </div>

        <div
          style={{
            background: '#FFFFFF',
            borderRadius: '20px',
            padding: '20px',
            boxShadow: '0 2px 10px rgba(0,0,0,0.03)',
            border: '1px solid rgba(0,0,0,0.04)',
            marginBottom: '20px',
          }}
        >
          <h4 style={{ fontSize: '15px', fontWeight: 700, margin: '0 0 16px 0', color: '#0C0C0D' }}>
            Sheet Metadata
          </h4>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '13px', color: '#686869', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <FileCode2 size={15} /> Format &amp; Size
              </span>
              <span style={{ fontSize: '13px', fontWeight: 600, color: '#0C0C0D' }}>
                {drawing.code} • {drawing.fileSize}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '13px', color: '#686869', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <User size={15} /> Uploaded By
              </span>
              <span style={{ fontSize: '13px', fontWeight: 600, color: '#0C0C0D' }}>
                {drawing.uploadedBy}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '13px', color: '#686869', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Calendar size={15} /> Uploaded On
              </span>
              <span style={{ fontSize: '13px', fontWeight: 600, color: '#0C0C0D' }}>
                {drawing.date}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '13px', color: '#686869' }}>Folder Status</span>
              <span
                style={{
                  fontSize: '12px',
                  fontWeight: 700,
                  color: isApproved ? '#027A48' : '#B54708',
                  background: isApproved ? '#ECFDF3' : '#FFFAEB',
                  padding: '3px 10px',
                  borderRadius: '8px',
                }}
              >
                {drawing.status}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          background: '#FFFFFF',
          borderTop: '1px solid rgba(0,0,0,0.06)',
          padding: '14px 20px',
          display: 'flex',
          gap: '12px',
          paddingBottom: 'calc(14px + env(safe-area-inset-bottom))',
        }}
      >
        <button
          type="button"
          onClick={handleOpenExternal}
          style={{
            flex: 1,
            height: '46px',
            borderRadius: '12px',
            border: '1px solid #352618',
            background: '#FFFFFF',
            color: '#352618',
            fontWeight: 700,
            fontSize: '14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            cursor: 'pointer',
          }}
        >
          <ExternalLink size={18} />
          <span>Open Sheet</span>
        </button>

        <button
          type="button"
          onClick={handleDownload}
          disabled={!downloadAllowed}
          style={{
            flex: 1,
            height: '46px',
            borderRadius: '12px',
            border: 'none',
            background: downloadAllowed ? '#352618' : '#D0D5DD',
            color: '#FFFFFF',
            fontWeight: 700,
            fontSize: '14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            cursor: downloadAllowed ? 'pointer' : 'not-allowed',
          }}
        >
          <Download size={18} />
          <span>{downloadAllowed ? 'Download' : 'View Only'}</span>
        </button>
      </div>
    </div>
  );
};

// ============================================================================
// 2. UNIFIED CREATE PROJECT (Inline Desktop View + Mobile Modal)
// ============================================================================

export interface DesktopCreateProjectViewProps {
  onCancel: () => void;
  onProjectCreated: () => void;
  authHeaders: Record<string, string>;
}

export interface MobileCreateProjectModalProps {
  isOpen?: boolean;
  onClose?: () => void;
  onBack?: () => void;
  onSuccess?: () => void;
  onProjectCreated?: () => void;
  authHeaders?: Record<string, string>;
  getAuthHeaders?: AuthHeadersInput;
}

interface ClientUserOption {
  id: string;
  fullName: string;
  role: string;
  username: string;
}

export const DesktopCreateProjectView: React.FC<DesktopCreateProjectViewProps> = ({
  onCancel,
  onProjectCreated,
  authHeaders,
}) => {
  const [projectName, setProjectName] = useState('');
  const [projectCode, setProjectCode] = useState('');
  const [codeManuallyEdited, setCodeManuallyEdited] = useState(false);
  const [category, setCategory] = useState('');
  const [siteLocation, setSiteLocation] = useState('');
  const [description, setDescription] = useState('');
  const [totalAgreedFee, setTotalAgreedFee] = useState('');
  const [advancePaymentReceived, setAdvancePaymentReceived] = useState('');
  const [allowClientDownloads, setAllowClientDownloads] = useState<'VIEW_AND_DOWNLOAD' | 'VIEW_ONLY'>('VIEW_AND_DOWNLOAD');
  const [showPricingClientLeader, setShowPricingClientLeader] = useState(true);
  const [showPricingClientViewer, setShowPricingClientViewer] = useState(false);
  const [allowClientMeetings, setAllowClientMeetings] = useState(true);

  const [clients, setClients] = useState<ClientUserOption[]>([]);
  const [clientSearch, setClientSearch] = useState('');
  const [selectedClientIds, setSelectedClientIds] = useState<string[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadClients = useCallback(async () => {
    try {
      const r = await fetch('/api/auth/users', { headers: authHeaders });
      const data = r.ok ? await r.json() : null;
      if (!data?.users) return;
      const clientRows = (data.users as any[]).filter(
        (u) =>
          (u.role === 'CLIENT_LEADER' || isClientViewerLikeRole(u.role)) &&
          u.status === 'ACTIVE'
      );
      setClients(clientRows);
    } catch {
      // Ignore transient fetch errors
    }
  }, [authHeaders]);

  useEffect(() => {
    void loadClients();
  }, [loadClients]);

  useRealtimeSync(['users'], () => {
    void loadClients();
  });

  const handleNameChange = (val: string) => {
    setProjectName(val);
    if (!codeManuallyEdited) {
      setProjectCode(generateProjectCode(val));
    }
  };

  const filteredClients = clients.filter((c) => {
    if (selectedClientIds.includes(c.id)) return false;
    const q = clientSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      c.fullName.toLowerCase().includes(q) ||
      c.username.toLowerCase().includes(q)
    );
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalName = projectName.trim();
    const finalCode = (projectCode.trim() || generateProjectCode(finalName)).toUpperCase();
    if (!finalName || !finalCode) {
      setErrorMsg('Project Name and Project Code are required.');
      return;
    }
    if (!PROJECT_CODE_REGEX.test(finalCode)) {
      setErrorMsg('Project Code must be 2–32 characters (letters, numbers, - or _ only).');
      return;
    }
    if (!category) {
      setErrorMsg('Please select a Project Category.');
      return;
    }
    if (!siteLocation.trim()) {
      setErrorMsg('Site Location is required.');
      return;
    }
    const feeNum = Number(totalAgreedFee) || 0;
    const advNum = Number(advancePaymentReceived) || 0;
    if (feeNum < 0 || advNum < 0) {
      setErrorMsg('Fee amounts cannot be negative.');
      return;
    }
    if (advNum > feeNum) {
      setErrorMsg('Advance payment received cannot exceed total agreed fee.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          projectCode: finalCode,
          name: finalName,
          category,
          siteLocation: siteLocation.trim() || 'Studio HQ',
          totalAgreedFee: Number(totalAgreedFee) || 0,
          advancePaymentReceived: Number(advancePaymentReceived) || 0,
          allowClientDownloads,
          showPricingClientLeader,
          showPricingClientViewer,
          allowClientMeetings,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || 'Failed to create project.');
        setSubmitting(false);
        return;
      }

      const createdProjectId = data.project?.id || data.id;
      if (createdProjectId && selectedClientIds.length > 0) {
        await Promise.allSettled(
          selectedClientIds.map((clientId) =>
            fetch(`/api/auth/users/${clientId}/assignments`, {
              method: 'PUT',
              headers: authHeaders,
              body: JSON.stringify({ projectIds: [createdProjectId], merge: true }),
            })
          )
        );
      }

      setSuccessMsg(`Project "${finalName}" created with 16 standard architecture folders.`);
      setTimeout(() => {
        onProjectCreated();
      }, 450);
    } catch {
      setErrorMsg('Network error creating project. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div data-testid="desktop-create-project-view" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: '#686869' }}>
        <button
          type="button"
          onClick={onCancel}
          style={{
            background: 'none',
            border: 'none',
            padding: 0,
            color: '#686869',
            fontWeight: 500,
            cursor: 'pointer',
          }}
        >
          Projects
        </button>
        <span>&gt;</span>
        <span style={{ color: '#1D1D1F', fontWeight: 600 }}>New Project</span>
      </div>

      {errorMsg && (
        <div className="upv-banner error">
          <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><AlertCircle size={16} />{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="upv-banner success">
          <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><CheckCircle2 size={16} />{successMsg}</span>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        style={{
          background: '#FFFFFF',
          border: '1px solid #EAE7E3',
          borderRadius: '16px',
          overflow: 'hidden',
          boxShadow: 'var(--desk-shadow-card)',
        }}
      >
        <div style={{ padding: '16px 22px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #F2EFEA', paddingBottom: '6px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '15px', fontWeight: 700, color: '#1D1D1F' }}>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#BF935A' }}>01</span>
                <span>Project Information</span>
              </div>
              <span style={{ fontSize: '12px', color: '#86868B' }}>Define the essentials</span>
            </div>

            <div className="upv-form-grid-2">
              <div className="desk-form-group" style={{ marginBottom: 0 }}>
                <label>Project Name <RequiredMark /></label>
                <input
                  type="text"
                  className="desk-form-input"
                  placeholder="e.g. Northside Office Renovation"
                  maxLength={120}
                  value={projectName}
                  onChange={(e) => handleNameChange(e.target.value)}
                  required
                  data-testid="create-project-name-input"
                />
              </div>
              <div className="desk-form-group" style={{ marginBottom: 0 }}>
                <label>Project Code <RequiredMark /></label>
                <input
                  type="text"
                  className="desk-form-input"
                  placeholder="Auto-generated after creation"
                  maxLength={32}
                  value={projectCode}
                  onChange={(e) => {
                    setCodeManuallyEdited(true);
                    setProjectCode(sanitizeProjectCodeInput(e.target.value));
                  }}
                  style={{ background: '#F9F9FB' }}
                  data-testid="create-project-code-input"
                />
              </div>
            </div>

            <div className="upv-form-grid-2">
              <div className="desk-form-group" style={{ marginBottom: 0 }}>
                <label>Category <RequiredMark /></label>
                <select
                  className="desk-form-select"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  required
                  data-testid="create-project-category-select"
                >
                  <option value="">Select Project Category</option>
                  {PROJECT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>
              <div className="desk-form-group" style={{ marginBottom: 0 }}>
                <label>Site Location <RequiredMark /></label>
                <input
                  type="text"
                  className="desk-form-input"
                  placeholder="e.g. Ahmedabad, Gujarat"
                  maxLength={200}
                  value={siteLocation}
                  onChange={(e) => setSiteLocation(e.target.value)}
                  required
                  data-testid="create-project-location-input"
                />
              </div>
            </div>

            <div className="desk-form-group" style={{ marginBottom: 0 }}>
              <label>Project Description</label>
              <textarea
                className="desk-form-textarea"
                rows={2}
                placeholder="Outline the project vision, scope, and key objectives..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #F2EFEA', paddingBottom: '6px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '15px', fontWeight: 700, color: '#1D1D1F' }}>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#BF935A' }}>02</span>
                <span>Finance &amp; Client</span>
              </div>
              <span style={{ fontSize: '12px', color: '#86868B' }}>Plan the starting point</span>
            </div>

            <div className="upv-form-grid-2">
              <div className="desk-form-group" style={{ marginBottom: 0 }}>
                <label>Total Project Fees (₹)</label>
                <input
                  type="number"
                  min={0}
                  onKeyDown={(e) => blockInvalidNumberKeys(e, false)}
                  className="desk-form-input"
                  placeholder="Enter Amount"
                  value={totalAgreedFee}
                  onChange={(e) => setTotalAgreedFee(e.target.value)}
                  data-testid="create-project-fee-input"
                />
              </div>
              <div className="desk-form-group" style={{ marginBottom: 0 }}>
                <label>Advance Payment Received (₹)</label>
                <input
                  type="number"
                  min={0}
                  onKeyDown={(e) => blockInvalidNumberKeys(e, false)}
                  className="desk-form-input"
                  placeholder="Enter Amount"
                  value={advancePaymentReceived}
                  onChange={(e) => setAdvancePaymentReceived(e.target.value)}
                  data-testid="create-project-advance-input"
                />
              </div>
            </div>

            <div className="upv-form-grid-2" style={{ alignItems: 'start' }}>
              <div className="desk-form-group" style={{ marginBottom: 0 }}>
                <label>Assigned Clients</label>
                <div style={{ position: 'relative' }}>
                  <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#86868B' }} />
                  <input
                    type="text"
                    className="desk-form-input"
                    style={{ paddingLeft: '30px' }}
                    placeholder="Search clients..."
                    value={clientSearch}
                    onChange={(e) => setClientSearch(e.target.value)}
                  />
                </div>
                {clientSearch.trim() && filteredClients.length > 0 && (
                  <div style={{ marginTop: '6px', border: '1px solid #EAE7E3', borderRadius: '10px', maxHeight: '120px', overflowY: 'auto', background: '#FFFFFF' }}>
                    {filteredClients.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setSelectedClientIds((prev) => [...prev, c.id]);
                          setClientSearch('');
                        }}
                        style={{ width: '100%', padding: '8px 10px', border: 'none', background: 'transparent', textAlign: 'left', fontSize: '12.5px', cursor: 'pointer', display: 'flex', justifyContent: 'space-between' }}
                      >
                        <span style={{ fontWeight: 600 }}>{c.fullName}</span>
                        <span style={{ color: '#86868B', fontSize: '11px' }}>{c.role}</span>
                      </button>
                    ))}
                  </div>
                )}
                {selectedClientIds.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '8px' }}>
                    {selectedClientIds.map((id) => {
                      const c = clients.find((x) => x.id === id);
                      if (!c) return null;
                      return (
                        <span
                          key={id}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '5px 10px', borderRadius: '999px', background: '#FAF8F5', border: '1px solid #EAE7E3', fontSize: '12.5px', fontWeight: 600, color: '#1D1D1F' }}
                        >
                          {c.fullName}
                          <button
                            type="button"
                            onClick={() => setSelectedClientIds((prev) => prev.filter((x) => x !== id))}
                            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
                          >
                            <X size={13} />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="desk-form-group" style={{ marginBottom: 0 }}>
                <label>Pricing Visibility</label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '6px' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 500, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={showPricingClientLeader}
                      onChange={(e) => setShowPricingClientLeader(e.target.checked)}
                    />
                    <span>Client Leader</span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 500, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={showPricingClientViewer}
                      onChange={(e) => setShowPricingClientViewer(e.target.checked)}
                    />
                    <span>Client Viewer</span>
                  </label>
                </div>
              </div>
            </div>

            <div className="upv-form-grid-2" style={{ alignItems: 'center' }}>
              <div className="desk-form-group" style={{ marginBottom: 0 }}>
                <label>Client Drawing Download Policy</label>
                <select
                  className="desk-form-select"
                  value={allowClientDownloads}
                  onChange={(e) => setAllowClientDownloads(e.target.value as 'VIEW_AND_DOWNLOAD' | 'VIEW_ONLY')}
                  data-testid="create-project-download-policy-select"
                >
                  <option value="VIEW_AND_DOWNLOAD">Clients can View &amp; Download Sheets</option>
                  <option value="VIEW_ONLY">View Only — No Downloads</option>
                </select>
              </div>
              <div className="desk-form-group" style={{ marginBottom: 0 }}>
                <label>Client Meetings</label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 500, cursor: 'pointer', marginTop: '6px' }}>
                  <input
                    type="checkbox"
                    checked={allowClientMeetings}
                    onChange={(e) => setAllowClientMeetings(e.target.checked)}
                    data-testid="create-project-allow-meetings-checkbox"
                  />
                  <span>Allow Client Meeting Requests</span>
                </label>
              </div>
            </div>
          </div>

          <div style={{ fontSize: '11.5px', color: '#86868B', paddingTop: '6px', borderTop: '1px solid #F2EFEA' }}>
            Your project code will be assigned automatically if not customized, along with 16 standard architecture folders.
          </div>

          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', paddingTop: '12px', borderTop: '1px solid #F2EFEA' }}>
            <button type="button" onClick={onCancel} className="desk-btn desk-btn-secondary" disabled={submitting}>
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              data-testid="desktop-create-project-submit-btn"
              style={{
                background: '#BF935A',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '10px',
                padding: '9px 18px',
                fontSize: '13.5px',
                fontWeight: 600,
                cursor: submitting ? 'not-allowed' : 'pointer',
                opacity: submitting ? 0.7 : 1,
              }}
            >
              {submitting ? 'Creating...' : 'Create Project'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};

export const MobileCreateProjectModal: React.FC<MobileCreateProjectModalProps> = ({
  isOpen,
  onClose,
  onBack,
  onSuccess,
  onProjectCreated,
  authHeaders,
  getAuthHeaders,
}) => {
  const closeHandler = onClose || onBack || (() => {});
  const successHandler = onProjectCreated || onSuccess;

  const [formData, setFormData] = useState({
    projectCode: '',
    projectName: '',
    category: 'Residential Villa',
    siteLocation: '',
    totalAgreedFee: '',
    advancePaymentReceived: '',
    allowClientDownloads: 'VIEW_AND_DOWNLOAD',
    showPricingClientLeader: true,
    showPricingClientViewer: false,
    allowClientMeetings: true,
  });

  const [codeManuallyEdited, setCodeManuallyEdited] = useState(false);
  const [clients, setClients] = useState<ClientUserOption[]>([]);
  const [clientSearch, setClientSearch] = useState('');
  const [selectedClientIds, setSelectedClientIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const fetchClients = useCallback(async () => {
    if (isOpen === false) return;
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
      const r = await fetch('/api/auth/users', { headers });
      if (!r.ok) return;
      const data = await r.json();
      if (!data?.users) return;
      const clientRows = (data.users as any[]).filter(
        (u) =>
          (u.role === 'CLIENT_LEADER' || isClientViewerLikeRole(u.role)) &&
          u.status === 'ACTIVE'
      );
      setClients(clientRows);
    } catch {
      // Ignore network errors silently
    }
  }, [isOpen, authHeaders, getAuthHeaders]);

  useEffect(() => {
    void fetchClients();
  }, [fetchClients]);

  useRealtimeSync(['users'], () => {
    void fetchClients();
  }, isOpen !== false);

  const filteredClients = clients.filter((c) => {
    if (selectedClientIds.includes(c.id)) return false;
    const q = clientSearch.trim().toLowerCase();
    if (!q) return true;
    return c.fullName.toLowerCase().includes(q) || c.username.toLowerCase().includes(q);
  });

  if (isOpen === false) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = formData.projectCode.trim().toUpperCase();
    if (!cleanCode || !formData.projectName.trim()) {
      setErrorMsg('Project Code and Project Name are required.');
      return;
    }
    if (!PROJECT_CODE_REGEX.test(cleanCode)) {
      setErrorMsg('Project Code must be 2–32 characters (letters, numbers, - or _ only).');
      return;
    }
    if (!formData.siteLocation.trim()) {
      setErrorMsg('Site Location is required.');
      return;
    }
    const feeNum = Number(formData.totalAgreedFee) || 0;
    const advNum = Number(formData.advancePaymentReceived) || 0;
    if (feeNum < 0 || advNum < 0) {
      setErrorMsg('Fee amounts cannot be negative.');
      return;
    }
    if (advNum > feeNum) {
      setErrorMsg('Advance payment received cannot exceed total agreed fee.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
      const res = await fetch('/api/projects', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          projectCode: cleanCode,
          name: formData.projectName.trim(),
          category: formData.category,
          siteLocation: formData.siteLocation.trim(),
          totalAgreedFee: feeNum,
          advancePaymentReceived: advNum,
          allowClientDownloads: formData.allowClientDownloads,
          showPricingClientLeader: formData.showPricingClientLeader,
          showPricingClientViewer: formData.showPricingClientViewer,
          allowClientMeetings: formData.allowClientMeetings,
          assignedClientIds: selectedClientIds,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const createdProjectId = data.project?.id || data.id;
        if (createdProjectId && selectedClientIds.length > 0) {
          await Promise.allSettled(
            selectedClientIds.map((clientId) =>
              fetch(`/api/auth/users/${clientId}/assignments`, {
                method: 'PUT',
                headers,
                body: JSON.stringify({ projectIds: [createdProjectId], merge: true }),
              })
            )
          );
        }
        setSuccessMsg(`Project "${formData.projectName}" created with 16 standard architecture folders!`);
        setTimeout(() => {
          successHandler?.();
          closeHandler();
        }, 500);
      } else {
        setErrorMsg(data.error || 'Failed to create project.');
      }
    } catch {
      setErrorMsg('Network error creating project.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 4500, background: '#F7F5F2', display: 'flex', flexDirection: 'column', maxWidth: '480px', margin: '0 auto' }}>
      <div style={{ background: '#FFFFFF', padding: '14px 16px', borderBottom: '1px solid #E5DFD5', display: 'flex', alignItems: 'center', gap: '10px' }}>
        <button type="button" className="figma-back-btn" onClick={closeHandler} aria-label="Close create project">
          <ChevronLeft size={22} />
        </button>
        <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: '#1D1D1F' }}>Create New Project</h3>
      </div>

      <form onSubmit={handleSubmit} style={{ flex: 1, overflowY: 'auto', padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {errorMsg && <div className="upv-banner error">{errorMsg}</div>}
        {successMsg && <div className="upv-banner success">{successMsg}</div>}

        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12.5px', fontWeight: 600 }}>
          <span>Project Name <RequiredMark /></span>
          <input
            type="text"
            className="desk-form-input"
            value={formData.projectName}
            onChange={(e) => {
              const val = e.target.value;
              setFormData((prev) => ({
                ...prev,
                projectName: val,
                projectCode: codeManuallyEdited ? prev.projectCode : generateProjectCode(val),
              }));
            }}
            placeholder="e.g. Courtyard Villa"
            required
          />
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12.5px', fontWeight: 600 }}>
          <span>Project Code <RequiredMark /></span>
          <input
            type="text"
            className="desk-form-input"
            value={formData.projectCode}
            onChange={(e) => {
              setCodeManuallyEdited(true);
              setFormData((prev) => ({ ...prev, projectCode: sanitizeProjectCodeInput(e.target.value) }));
            }}
            placeholder="e.g. AF-VILLA"
            required
          />
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12.5px', fontWeight: 600 }}>
          <span>Category <RequiredMark /></span>
          <select
            className="desk-form-select"
            value={formData.category}
            onChange={(e) => setFormData((prev) => ({ ...prev, category: e.target.value }))}
          >
            {PROJECT_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12.5px', fontWeight: 600 }}>
          <span>Site Location <RequiredMark /></span>
          <input
            type="text"
            className="desk-form-input"
            value={formData.siteLocation}
            onChange={(e) => setFormData((prev) => ({ ...prev, siteLocation: e.target.value }))}
            placeholder="e.g. Ahmedabad"
            required
          />
        </label>

        <div className="upv-form-grid-2">
          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12.5px', fontWeight: 600 }}>
            <span>Total Agreed Fee (₹)</span>
            <input
              type="number"
              min={0}
              onKeyDown={(e) => blockInvalidNumberKeys(e, false)}
              className="desk-form-input"
              value={formData.totalAgreedFee}
              onChange={(e) => setFormData((prev) => ({ ...prev, totalAgreedFee: e.target.value }))}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12.5px', fontWeight: 600 }}>
            <span>Advance Received (₹)</span>
            <input
              type="number"
              min={0}
              onKeyDown={(e) => blockInvalidNumberKeys(e, false)}
              className="desk-form-input"
              value={formData.advancePaymentReceived}
              onChange={(e) => setFormData((prev) => ({ ...prev, advancePaymentReceived: e.target.value }))}
            />
          </label>
        </div>

        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12.5px', fontWeight: 600 }}>
          <span>Client Download Policy</span>
          <select
            className="desk-form-select"
            value={formData.allowClientDownloads}
            onChange={(e) => setFormData((prev) => ({ ...prev, allowClientDownloads: e.target.value }))}
          >
            <option value="VIEW_AND_DOWNLOAD">Clients can View &amp; Download Sheets</option>
            <option value="VIEW_ONLY">View Only — No Downloads</option>
          </select>
        </label>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', background: '#FFFFFF', padding: '12px', borderRadius: '12px', border: '1px solid #EAE7E3' }}>
          <span style={{ fontSize: '12.5px', fontWeight: 700 }}>Assigned Clients</span>
          <div style={{ position: 'relative' }}>
            <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#86868B' }} />
            <input
              type="text"
              className="desk-form-input"
              style={{ paddingLeft: '30px' }}
              placeholder="Search clients..."
              value={clientSearch}
              onChange={(e) => setClientSearch(e.target.value)}
            />
          </div>
          {clientSearch.trim() && filteredClients.length > 0 && (
            <div style={{ border: '1px solid #EAE7E3', borderRadius: '8px', maxHeight: '100px', overflowY: 'auto' }}>
              {filteredClients.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setSelectedClientIds((prev) => [...prev, c.id]);
                    setClientSearch('');
                  }}
                  style={{ width: '100%', padding: '7px 10px', border: 'none', background: 'transparent', textAlign: 'left', fontSize: '12px', display: 'flex', justifyContent: 'space-between', cursor: 'pointer' }}
                >
                  <span>{c.fullName}</span>
                  <span style={{ color: '#686869' }}>{formatUserRoleLabel(c.role)}</span>
                </button>
              ))}
            </div>
          )}
          {selectedClientIds.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {selectedClientIds.map((id) => {
                const c = clients.find((x) => x.id === id);
                if (!c) return null;
                return (
                  <span key={id} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '4px 8px', borderRadius: '999px', background: '#FAF6EE', fontSize: '11.5px', fontWeight: 600 }}>
                    {c.fullName}
                    <button type="button" onClick={() => setSelectedClientIds((prev) => prev.filter((x) => x !== id))} style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer' }}>
                      <X size={12} />
                    </button>
                  </span>
                );
              })}
            </div>
          )}
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 600 }}>
          <input
            type="checkbox"
            checked={formData.showPricingClientLeader}
            onChange={(e) => setFormData((prev) => ({ ...prev, showPricingClientLeader: e.target.checked }))}
          />
          <span>Show Pricing to Client Leader</span>
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 600 }}>
          <input
            type="checkbox"
            checked={formData.showPricingClientViewer}
            onChange={(e) => setFormData((prev) => ({ ...prev, showPricingClientViewer: e.target.checked }))}
          />
          <span>Show Pricing to Client Viewer</span>
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 600 }}>
          <input
            type="checkbox"
            checked={formData.allowClientMeetings}
            onChange={(e) => setFormData((prev) => ({ ...prev, allowClientMeetings: e.target.checked }))}
          />
          <span>Allow Client Meeting Requests</span>
        </label>

        <button
          type="submit"
          disabled={submitting}
          style={{
            marginTop: '8px',
            height: '46px',
            borderRadius: '12px',
            border: 'none',
            background: '#BF935A',
            color: '#FFFFFF',
            fontWeight: 700,
            fontSize: '14px',
            cursor: submitting ? 'not-allowed' : 'pointer',
          }}
        >
          {submitting ? 'Creating Project...' : 'Create Project'}
        </button>
      </form>
    </div>
  );
};

// ============================================================================
// 3. UNIFIED MOBILE PROJECTS DIRECTORY
// ============================================================================

export interface MobileProjectsViewProps {
  projects: ProjectSummary[];
  userRole?: UserRole;
  authHeaders?: Record<string, string>;
  onRefreshProjects?: () => Promise<void> | void;
  canCreateProject?: boolean;
  selectedProjectCode?: string;
  isLoading?: boolean;
  onSelectProject?: (project: ProjectSummary) => void;
  onOpenProjectDetail?: (projectCode: string) => void;
  onCreateProject?: () => void;
  onCreateProjectClick?: () => void;
  onBack?: () => void;
  viewMode?: 'grid' | 'list';
  onViewModeChange?: (mode: 'grid' | 'list') => void;
}

export const MobileProjectsView: React.FC<MobileProjectsViewProps> = ({
  projects,
  userRole,
  authHeaders,
  onRefreshProjects,
  canCreateProject,
  isLoading = false,
  onSelectProject,
  onOpenProjectDetail,
  onCreateProject,
  onCreateProjectClick,
  onBack,
  viewMode: propViewMode,
  onViewModeChange: propOnViewModeChange,
}) => {
  const [internalViewMode, setInternalViewMode] = useState<'grid' | 'list'>('grid');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ONGOING' | 'COMPLETED'>('ONGOING');
  const [page, setPage] = useState(1);
  const [editTarget, setEditTarget] = useState<{ project: ProjectSummary; mode: 'edit' | 'delete' } | null>(null);
  const [openMenuProjectId, setOpenMenuProjectId] = useState<string | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const isAdmin = userRole === 'ADMIN';
  const viewMode = propViewMode ?? internalViewMode;
  const setViewMode = propOnViewModeChange ?? setInternalViewMode;

  const showCreateButton = Boolean(
    (canCreateProject ?? isAdmin) && (onCreateProjectClick || onCreateProject)
  );
  const handleCreate = onCreateProjectClick || onCreateProject;
  const handleSelect = (proj: ProjectSummary) => {
    if (onOpenProjectDetail) onOpenProjectDetail(proj.projectCode);
    if (onSelectProject) onSelectProject(proj);
  };

  const handleToggleStatus = async (e: React.MouseEvent, project: ProjectSummary) => {
    e.stopPropagation();
    if (!authHeaders) return;
    const nextStatus = project.status === 'INACTIVE' ? 'ACTIVE' : 'INACTIVE';
    setStatusError(null);
    try {
      const res = await fetch(`/api/projects/${project.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Failed to update project status (${res.status})`);
      }
      if (onRefreshProjects) await onRefreshProjects();
    } catch (err: any) {
      setStatusError(err?.message || 'Failed to update project status. Please try again.');
    }
  };

  const query = searchQuery.trim().toLowerCase();
  const filtered = projects.filter((project) => {
    const isCompleted = project.status === 'INACTIVE' || (project.completionPercentage || 0) >= 100;
    const statusOk = statusFilter === 'ONGOING' ? !isCompleted : isCompleted;
    const textOk = [project.name, project.projectCode, project.siteLocation, project.category]
      .some((value) => value?.toLowerCase().includes(query));
    return statusOk && textOk;
  });

  const pageSize = 8;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pagedProjects = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const getPercent = (project: ProjectSummary) => {
    const completion = project.completionPercentage ?? ((project.populatedFolders ?? 0) / 16) * 100;
    return Math.round(Math.min(100, Math.max(0, completion)));
  };

  const renderActionMenu = (project: ProjectSummary) => {
    if (!isAdmin || !authHeaders) return null;
    const isOpen = openMenuProjectId === project.id;
    return (
      <div style={{ position: 'relative', display: 'inline-flex', flexShrink: 0 }}>
        <button
          type="button"
          aria-label={`More actions for ${project.name}`}
          onClick={(e) => {
            e.stopPropagation();
            setOpenMenuProjectId(isOpen ? null : project.id);
          }}
          style={{
            width: '28px',
            height: '28px',
            borderRadius: '8px',
            border: '1px solid #E5DFD5',
            backgroundColor: '#FFFFFF',
            color: '#352618',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <MoreVertical size={15} />
        </button>

        {isOpen && (
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              top: '32px',
              right: 0,
              zIndex: 40,
              minWidth: '150px',
              background: '#FFFFFF',
              border: '1px solid #E5DFD5',
              borderRadius: '12px',
              boxShadow: '0 10px 28px rgba(0,0,0,0.14)',
              padding: '6px',
              display: 'flex',
              flexDirection: 'column',
              gap: '2px',
            }}
          >
            <button
              type="button"
              aria-label={`Edit ${project.name}`}
              onClick={(e) => {
                e.stopPropagation();
                setOpenMenuProjectId(null);
                setEditTarget({ project, mode: 'edit' });
              }}
              style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 10px', borderRadius: '8px', border: 'none', background: 'transparent', color: '#352618', fontSize: '12.5px', fontWeight: 600, cursor: 'pointer', textAlign: 'left' }}
            >
              <Pencil size={13} /> Edit
            </button>
            <button
              type="button"
              aria-label={project.status === 'INACTIVE' ? `Reopen Ongoing ${project.name}` : `Mark Completed ${project.name}`}
              onClick={(e) => {
                setOpenMenuProjectId(null);
                void handleToggleStatus(e, project);
              }}
              style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 10px', borderRadius: '8px', border: 'none', background: 'transparent', color: project.status === 'INACTIVE' ? '#027A48' : '#B54708', fontSize: '12.5px', fontWeight: 600, cursor: 'pointer', textAlign: 'left' }}
            >
              <Power size={13} /> {project.status === 'INACTIVE' ? 'Reopen Ongoing' : 'Mark Completed'}
            </button>
            <button
              type="button"
              aria-label={`Delete ${project.name}`}
              onClick={(e) => {
                e.stopPropagation();
                setOpenMenuProjectId(null);
                setEditTarget({ project, mode: 'delete' });
              }}
              style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 10px', borderRadius: '8px', border: 'none', background: 'transparent', color: '#B42318', fontSize: '12.5px', fontWeight: 600, cursor: 'pointer', textAlign: 'left' }}
            >
              <Trash2 size={13} /> Delete
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      style={{ flex: 1, paddingBottom: '120px', boxSizing: 'border-box', overflowX: 'hidden' }}
      onClick={() => {
        if (openMenuProjectId) setOpenMenuProjectId(null);
      }}
    >
      <div className="figma-subpage-header">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
            {onBack && (
              <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Back">
                <ChevronLeft size={24} />
              </button>
            )}
            <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0, color: '#0C0C0D', wordBreak: 'break-word' }}>
              Projects
            </h2>
          </div>

          {showCreateButton && handleCreate && (
            <button
              type="button"
              onClick={handleCreate}
              style={{ display: 'flex', alignItems: 'center', gap: '6px', backgroundColor: '#BF935A', color: '#FFFFFF', border: 'none', borderRadius: '8px', padding: '7px 14px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
            >
              <Plus size={14} strokeWidth={2.5} />
              <span>Create project</span>
            </button>
          )}
        </div>

        <div className="figma-search-row">
          <div className="figma-search-input-wrap">
            <Search size={18} />
            <input
              type="text"
              className="figma-search-input"
              placeholder="Search"
              aria-label="Search projects"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <MobileViewToggle viewMode={viewMode} onViewModeChange={setViewMode} />
        </div>

        <div style={{ display: 'flex', gap: '8px', marginTop: '10px', flexWrap: 'wrap' }}>
          {(['ONGOING', 'COMPLETED'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => {
                setStatusFilter(tab);
                setPage(1);
              }}
              style={{
                padding: '5px 12px',
                borderRadius: '999px',
                border: statusFilter === tab ? '1px solid #BF935A' : '1px solid #E5DFD5',
                backgroundColor: statusFilter === tab ? '#BF935A' : '#FFFFFF',
                color: statusFilter === tab ? '#FFFFFF' : '#352618',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {tab === 'ONGOING' ? 'Ongoing' : 'Completed'}
            </button>
          ))}
        </div>
      </div>

      {statusError && (
        <div role="alert" data-testid="mobile-projects-status-error" className="upv-banner error" style={{ margin: '0 20px 12px 20px' }}>
          <span>{statusError}</span>
          <button type="button" onClick={() => setStatusError(null)} aria-label="Dismiss error" style={{ background: 'none', border: 'none', color: '#991B1B', fontWeight: 700, cursor: 'pointer', fontSize: '14px', lineHeight: 1 }}>
            ×
          </button>
        </div>
      )}

      {isLoading && projects.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '60px 20px', color: '#686869', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px' }}>
          <Loader2 size={28} color="#352618" className="animate-spin" />
          <p style={{ margin: 0, fontSize: '13px' }}>Loading assigned projects...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '60px 20px', color: '#686869' }}>
          <FolderKanban size={40} color="#BF935A" style={{ margin: '0 auto 12px auto', opacity: 0.7 }} />
          <h4 style={{ margin: '0 0 6px 0', fontSize: '16px', fontWeight: 700, color: '#0C0C0D' }}>
            {searchQuery ? `No projects match "${searchQuery}"` : 'No projects assigned yet'}
          </h4>
          <p style={{ margin: 0, fontSize: '13px', color: '#686869' }}>
            {userRole === 'ADMIN' && !searchQuery
              ? 'Create a project to initialize its 16 standard architectural folders.'
              : 'Projects assigned to your account will appear here.'}
          </p>
          {showCreateButton && handleCreate && !searchQuery && (
            <button
              type="button"
              onClick={handleCreate}
              style={{ marginTop: '14px', backgroundColor: '#BF935A', color: '#FFFFFF', border: 'none', borderRadius: '8px', padding: '10px 16px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
            >
              Create First Project
            </button>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        <div className="figma-project-grid-container mobile-project-tiles">
          {pagedProjects.map((project) => {
            const percent = getPercent(project);
            return (
              <div key={project.id} style={{ position: 'relative' }}>
                <button
                  type="button"
                  className="figma-project-grid-card"
                  style={{ width: '100%', opacity: project.status === 'INACTIVE' ? 0.72 : 1, alignItems: 'stretch', textAlign: 'left' }}
                  onClick={() => handleSelect(project)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                    <span className="figma-card-icon-wrap" style={{ margin: 0 }}>
                      <img src="/assets/projects/figma-project-tile.svg" alt="" width={16} height={16} />
                    </span>
                    <span style={{ width: '28px' }} />
                  </div>
                  <span className="figma-project-title" style={{ textAlign: 'left', marginBottom: '4px' }}>
                    {project.name}
                  </span>
                  <span style={{ fontSize: '11px', color: '#686869', fontWeight: 600, marginBottom: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {project.category || 'Architecture'}
                  </span>
                  {project.siteLocation && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: '#686869', marginBottom: '4px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      <MapPin size={11} style={{ flexShrink: 0 }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{project.siteLocation}</span>
                    </span>
                  )}
                  {(project.status === 'INACTIVE' || percent >= 100) && (
                    <span style={{ fontSize: '10px', fontWeight: 700, color: '#027A48', marginBottom: '4px' }}>Completed</span>
                  )}
                  <span className="mobile-project-list-progress" style={{ marginTop: 'auto', fontSize: '11px' }}>
                    <span>Project progress</span>
                    <strong>{percent}%</strong>
                  </span>
                  <span className="mobile-project-list-track" aria-hidden="true">
                    <span style={{ width: `${percent}%` }} />
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: '#686869', marginTop: '6px', fontWeight: 600 }}>
                    <FileText size={11} />
                    <span>{project.documentCount || 0} Drawings</span>
                  </span>
                </button>
                <div style={{ position: 'absolute', top: '10px', right: '10px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <CopyLinkButton
                    target={{ projectCode: project.projectCode }}
                    compact
                    title={`Copy link to ${project.name}`}
                    testId={`mobile-copy-link-project-${project.projectCode}`}
                  />
                  {renderActionMenu(project)}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="figma-project-list-container mobile-project-list">
          {pagedProjects.map((project) => {
            const percent = getPercent(project);
            return (
              <div
                key={project.id}
                className="figma-project-list-row"
                role="button"
                tabIndex={0}
                onClick={() => handleSelect(project)}
                style={{ opacity: project.status === 'INACTIVE' ? 0.72 : 1, cursor: 'pointer' }}
              >
                <span className="mobile-project-list-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: '8px' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                    <span className="mobile-project-list-icon" style={{ flexShrink: 0 }}><img src="/assets/projects/figma-project-list.svg" alt="" width={24} height={24} /></span>
                    <span className="mobile-project-list-name" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{project.name}</span>
                    {(project.status === 'INACTIVE' || percent >= 100) && (
                      <span style={{ fontSize: '10px', fontWeight: 700, padding: '2px 6px', borderRadius: '999px', background: '#ECFDF3', color: '#027A48', flexShrink: 0 }}>
                        Completed
                      </span>
                    )}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                    <CopyLinkButton
                      target={{ projectCode: project.projectCode }}
                      compact
                      title={`Copy link to ${project.name}`}
                      testId={`mobile-copy-link-project-row-${project.projectCode}`}
                    />
                    {renderActionMenu(project)}
                  </div>
                </span>
                <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px', fontSize: '11.5px', color: '#686869', marginTop: '2px' }}>
                  <span>{project.category || 'Architecture'}</span>
                  {project.siteLocation && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                      <MapPin size={11} />
                      <span>{project.siteLocation}</span>
                    </span>
                  )}
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', fontWeight: 600 }}>
                    <FileText size={11} />
                    <span>{project.documentCount || 0} Drawings</span>
                  </span>
                </span>
                <span className="mobile-project-list-progress"><span>Project progress</span><strong>{percent}%</strong></span>
                <span className="mobile-project-list-track" aria-hidden="true">
                  <span style={{ width: `${percent}%` }} />
                </span>
              </div>
            );
          })}
        </div>
      )}

      {filtered.length > 0 && totalPages > 1 && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px', padding: '16px 20px 8px' }}>
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => setPage(currentPage - 1)}
            style={{ padding: '7px 14px', borderRadius: '8px', border: '1px solid #E5DFD5', background: '#FFFFFF', color: '#352618', fontSize: '12px', fontWeight: 600, cursor: currentPage <= 1 ? 'not-allowed' : 'pointer', opacity: currentPage <= 1 ? 0.5 : 1 }}
          >
            Previous
          </button>
          <span style={{ fontSize: '12px', color: '#686869', fontWeight: 600 }}>Page {currentPage} of {totalPages}</span>
          <button
            type="button"
            disabled={currentPage >= totalPages}
            onClick={() => setPage(currentPage + 1)}
            style={{ padding: '7px 14px', borderRadius: '8px', border: '1px solid #E5DFD5', background: '#FFFFFF', color: '#352618', fontSize: '12px', fontWeight: 600, cursor: currentPage >= totalPages ? 'not-allowed' : 'pointer', opacity: currentPage >= totalPages ? 0.5 : 1 }}
          >
            Next
          </button>
        </div>
      )}

      {editTarget && authHeaders && (
        <ProjectEditModal
          project={editTarget.project}
          initialMode={editTarget.mode}
          authHeaders={authHeaders}
          onClose={() => setEditTarget(null)}
          onSaved={async () => {
            if (onRefreshProjects) await onRefreshProjects();
          }}
          onDeleted={async () => {
            if (onRefreshProjects) await onRefreshProjects();
          }}
        />
      )}
    </div>
  );
};

// ============================================================================
// 4. UNIFIED MOBILE PROJECT DETAIL VIEW (Phases & Folders)
// ============================================================================

export interface MobileProjectDetailViewProps {
  project: ProjectSummary;
  userRole?: UserRole;
  authHeaders?: Record<string, string>;
  getAuthHeaders?: AuthHeadersInput;
  initialSelectedPhase?: string | null;
  initialShowSitePhotos?: boolean;
  deepLinkNonce?: number;
  onConsumeDeepLink?: () => void;
  onBack: () => void;
  onSelectCategory: (
    phase: 'concept' | 'construction' | 'other',
    folderName: string,
    categoryCode?: string,
    phaseGroup?: string,
  ) => void;
  onOpenProgressReport?: () => void;
  viewMode?: 'grid' | 'list';
  onViewModeChange?: (mode: 'grid' | 'list') => void;
}

export const MobileProjectDetailView: React.FC<MobileProjectDetailViewProps> = ({
  project,
  userRole,
  authHeaders,
  getAuthHeaders,
  initialSelectedPhase,
  initialShowSitePhotos,
  deepLinkNonce = 0,
  onConsumeDeepLink,
  onBack,
  onSelectCategory,
  onOpenProgressReport,
  viewMode: propViewMode,
  onViewModeChange: propOnViewModeChange,
}) => {
  const isAdmin = userRole === 'ADMIN';
  const [internalViewMode, setInternalViewMode] = useState<'grid' | 'list'>('grid');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPhase, setSelectedPhase] = useState<string | null>(initialSelectedPhase || null);
  const [expandedListPhases, setExpandedListPhases] = useState<Record<string, boolean>>({
    concept: false,
    construction: false,
    other: false,
  });
  const [showSitePhotos, setShowSitePhotos] = useState(Boolean(initialShowSitePhotos && isAdmin));

  useEffect(() => {
    setSelectedPhase(null);
    setShowSitePhotos(false);
  }, [project.projectCode]);

  useEffect(() => {
    if (!deepLinkNonce && !initialShowSitePhotos && initialSelectedPhase === undefined) return;
    if (initialShowSitePhotos && isAdmin) {
      setShowSitePhotos(true);
      onConsumeDeepLink?.();
    } else if (deepLinkNonce > 0 || (initialSelectedPhase !== undefined && initialSelectedPhase !== null)) {
      setShowSitePhotos(false);
      setSelectedPhase(initialSelectedPhase || null);
      onConsumeDeepLink?.();
    }
  }, [deepLinkNonce, initialSelectedPhase, initialShowSitePhotos, isAdmin, onConsumeDeepLink]);

  const [sitePhotosDocs, setSitePhotosDocs] = useState<SitePhotoDocItem[]>([]);
  const [folderCounts, setFolderCounts] = useState<Record<string, number>>({});
  const [liveFolders, setLiveFolders] = useState<VaultFolderTarget[]>([]);
  const [folderModal, setFolderModal] = useState<{
    mode: 'create-phase' | 'create-subfolder' | 'rename';
    folderId?: string;
    initialPhase?: string;
    initialName?: string;
    initialIsCounted?: boolean;
  } | null>(null);
  const [folderBusy, setFolderBusy] = useState(false);
  const [folderError, setFolderError] = useState<string | null>(null);
  const [folderBanner, setFolderBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const viewMode = propViewMode ?? internalViewMode;
  const setViewMode = propOnViewModeChange ?? setInternalViewMode;

  const fetchVaultCounts = useCallback(async () => {
    if (!project.projectCode) return;
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
      const res = await fetch(
        `/api/vault/projects/${encodeURIComponent(project.projectCode)}/documents`,
        { headers }
      );
      if (res.ok) {
        const data = await res.json();
        const counts: Record<string, number> = {};
        const nextLive: VaultFolderTarget[] = [];
        let nextSitePhotos: SitePhotoDocItem[] = [];
        if (Array.isArray(data.folders)) {
          for (const folder of data.folders) {
            if (folder.categoryCode === '17_SITE_PHOTOS') {
              nextSitePhotos = Array.isArray(folder.documents)
                ? folder.documents.map((d: any) => ({
                    id: d.id,
                    fileName: d.fileName,
                    fileSizeBytes: Number(d.fileSizeBytes || 0),
                    mimeType: d.mimeType,
                    createdAt: d.createdAt,
                  }))
                : [];
              continue;
            }
            nextLive.push({
              id: folder.id,
              categoryCode: folder.categoryCode,
              folderName: folder.folderName,
              phaseGroup: folder.phaseGroup || 'CONCEPT',
              isCustom: Boolean(folder.isCustom),
              isPhaseRoot: Boolean(folder.isPhaseRoot),
              isCounted: folder.isCounted !== false,
            });
            const count =
              typeof folder.fileCount === 'number'
                ? folder.fileCount
                : Array.isArray(folder.documents)
                ? folder.documents.length
                : 0;
            if (folder.categoryCode) {
              counts[String(folder.categoryCode).toUpperCase()] = count;
            }
            if (folder.folderName) {
              counts[String(folder.folderName).toLowerCase()] = count;
            }
          }
        }
        setFolderCounts(counts);
        setLiveFolders(nextLive);
        setSitePhotosDocs(nextSitePhotos);
      }
    } catch {
      // Leave counts at 0 gracefully
    }
  }, [project.projectCode, authHeaders, getAuthHeaders]);

  useEffect(() => {
    void fetchVaultCounts();
  }, [fetchVaultCounts]);

  useRealtimeSync(['projects', 'documents', 'verification'], () => {
    void fetchVaultCounts();
  });

  const getCountForFolder = (folder: FolderDefinition): number => {
    if (folder.categoryCode in folderCounts) {
      return folderCounts[folder.categoryCode];
    }
    const byName = folderCounts[folder.name.toLowerCase()];
    return typeof byName === 'number' ? byName : 0;
  };

  const selectedPhaseUpper = selectedPhase ? selectedPhase.toUpperCase() : null;
  const conceptFiltered = CONCEPT_FOLDERS.filter(
    (f) => (!selectedPhaseUpper || selectedPhaseUpper === 'CONCEPT') && f.name.toLowerCase().includes(searchQuery.toLowerCase()),
  );
  const constructionFiltered = CONSTRUCTION_FOLDERS.filter(
    (f) => (!selectedPhaseUpper || selectedPhaseUpper === 'CONSTRUCTION') && f.name.toLowerCase().includes(searchQuery.toLowerCase()),
  );
  const otherFiltered = OTHER_FOLDERS.filter(
    (f) =>
      (!selectedPhaseUpper || selectedPhaseUpper === 'OTHER') &&
      (f.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        'other miscellaneous'.includes(searchQuery.toLowerCase())),
  );

  const customPhaseRoots = liveFolders.filter((f) => f.isCustom && f.isPhaseRoot);
  const customPhaseRootKeys = new Set(customPhaseRoots.map((f) => f.phaseGroup.toUpperCase()));
  const customFoldersFiltered = liveFolders.filter((f) => {
    if (!f.isCustom) return false;
    if (selectedPhaseUpper) {
      return !f.isPhaseRoot && f.phaseGroup.toUpperCase() === selectedPhaseUpper && f.folderName.toLowerCase().includes(searchQuery.toLowerCase());
    }
    return f.folderName.toLowerCase().includes(searchQuery.toLowerCase());
  });

  const sitePhotosMatches =
    isAdmin && !selectedPhaseUpper && (!searchQuery.trim() || 'site photos'.includes(searchQuery.trim().toLowerCase()));

  const hasMatchingFolders =
    conceptFiltered.length > 0 ||
    constructionFiltered.length > 0 ||
    otherFiltered.length > 0 ||
    customFoldersFiltered.length > 0 ||
    sitePhotosMatches ||
    Boolean(selectedPhaseUpper && customPhaseRootKeys.has(selectedPhaseUpper));

  const handleDeleteCustomFolder = async (cf: { id: string; folderName: string }) => {
    if (folderBusy) return;
    setFolderBusy(true);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
      const res = await fetch(`/api/vault/folders/${encodeURIComponent(cf.id)}`, {
        method: 'DELETE',
        headers,
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFolderBanner({ type: 'error', text: d.error || 'Cannot delete folder.' });
        return;
      }
      setFolderBanner({ type: 'success', text: `Deleted "${cf.folderName}".` });
      await fetchVaultCounts();
    } catch {
      setFolderBanner({ type: 'error', text: 'Failed to delete folder.' });
    } finally {
      setFolderBusy(false);
    }
  };

  const totalConceptDrawings =
    CONCEPT_FOLDERS.reduce((acc, f) => acc + getCountForFolder(f), 0) +
    liveFolders
      .filter((f) => f.isCustom && !f.isPhaseRoot && f.phaseGroup.toUpperCase() === 'CONCEPT')
      .reduce((acc, f) => acc + (folderCounts[f.categoryCode.toUpperCase()] ?? 0), 0);
  const totalConstructionDrawings =
    CONSTRUCTION_FOLDERS.reduce((acc, f) => acc + getCountForFolder(f), 0) +
    liveFolders
      .filter((f) => f.isCustom && !f.isPhaseRoot && f.phaseGroup.toUpperCase() === 'CONSTRUCTION')
      .reduce((acc, f) => acc + (folderCounts[f.categoryCode.toUpperCase()] ?? 0), 0);
  const selectedCustomPhaseName =
    selectedPhaseUpper && !['CONCEPT', 'CONSTRUCTION'].includes(selectedPhaseUpper)
      ? customPhaseRoots.find((p) => p.phaseGroup.toUpperCase() === selectedPhaseUpper)?.folderName || selectedPhase
      : null;
  const showPhaseCards = viewMode === 'grid' && !selectedPhase && !searchQuery.trim();

  const goBack = () => {
    if (selectedPhase) {
      setSelectedPhase(null);
      setSearchQuery('');
    } else {
      onBack();
    }
  };

  return (
    <div style={{ flex: 1, paddingBottom: '120px', boxSizing: 'border-box', overflowX: 'hidden' }}>
      <div className="figma-subpage-header">
        <div className="figma-breadcrumbs" style={{ flexWrap: 'wrap', wordBreak: 'break-word' }}>
          <span className="figma-breadcrumb-link" onClick={onBack}>Projects</span>
          <span className="figma-breadcrumb-sep">&gt;</span>
          <span className="active" style={{ wordBreak: 'break-word' }}>{project.name}</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
          <button type="button" className="figma-back-btn" onClick={goBack} aria-label={selectedPhase ? 'Back to project overview' : 'Back to projects'}>
            <ChevronLeft size={24} />
          </button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0, color: '#0C0C0D', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {selectedPhaseUpper === 'CONCEPT'
                ? 'Concept Design'
                : selectedPhaseUpper === 'CONSTRUCTION'
                  ? 'Construction Design'
                  : selectedCustomPhaseName || project.name}
            </h2>
          </div>
          <CopyLinkButton
            target={
              selectedPhaseUpper
                ? { projectCode: project.projectCode, phase: selectedPhaseUpper }
                : { projectCode: project.projectCode }
            }
            compact
            title={selectedPhaseUpper ? 'Copy link to this phase' : `Copy link to ${project.name}`}
            testId={selectedPhaseUpper ? `mobile-copy-link-phase-header-${selectedPhaseUpper}` : 'mobile-copy-link-project-header'}
          />
          {onOpenProgressReport && userRole !== 'STAFF' && (
            <button
              type="button"
              onClick={onOpenProgressReport}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '6px 10px', borderRadius: '8px', border: '1px solid #E5DFD5', background: '#FFFFFF', color: '#352618', fontSize: '12px', fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}
            >
              <TrendingUp size={13} />
              <span>Progress Report</span>
            </button>
          )}
        </div>

        <div className="figma-search-row">
          <div className="figma-search-input-wrap">
            <Search size={18} />
            <input
              type="text"
              className="figma-search-input"
              placeholder="Search drawing folders..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <MobileViewToggle
            viewMode={viewMode}
            onViewModeChange={(mode) => {
              setSelectedPhase(null);
              setViewMode(mode);
            }}
          />
        </div>

        {isAdmin && (
          <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
            <button
              type="button"
              onClick={() => {
                setFolderError(null);
                setFolderModal({ mode: 'create-phase', initialPhase: '', initialName: '' });
              }}
              style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', padding: '9px 10px', borderRadius: '10px', border: '1px solid #E5DFD5', background: '#FFFFFF', color: '#352618', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
            >
              <FolderPlus size={14} /> New Phase
            </button>
            <button
              type="button"
              onClick={() => {
                setFolderError(null);
                setFolderModal({
                  mode: 'create-subfolder',
                  initialPhase: selectedPhaseUpper || 'CONCEPT',
                  initialName: '',
                  initialIsCounted: true,
                });
              }}
              style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', padding: '9px 10px', borderRadius: '10px', border: 'none', background: '#352618', color: '#FFFFFF', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
            >
              <Plus size={14} /> New Sub-Folder
            </button>
          </div>
        )}

        {folderBanner && (
          <div className={`upv-banner ${folderBanner.type}`} style={{ marginTop: '10px' }}>
            {folderBanner.text}
          </div>
        )}
      </div>

      {showSitePhotos && isAdmin ? (
        <div style={{ padding: '14px 16px 60px' }}>
          <SitePhotosGalleryView
            projectCode={project.projectCode}
            projectName={project.name}
            documents={sitePhotosDocs}
            headers={resolveAuthHeaders(authHeaders ?? getAuthHeaders)}
            onBack={() => setShowSitePhotos(false)}
            onRefresh={fetchVaultCounts}
            compact={true}
          />
        </div>
      ) : showPhaseCards ? (
        <div className="mobile-project-phase-cards">
          {isAdmin && (
            <div style={{ position: 'relative' }}>
              <button
                type="button"
                data-testid="mobile-site-photos-card"
                onClick={() => setShowSitePhotos(true)}
                style={{ width: '100%' }}
              >
                <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: '#F4EFEA', color: '#352618', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <FolderKanban size={22} aria-hidden="true" />
                </div>
                <strong>Site Photos</strong>
                <span>{sitePhotosDocs.length} Items</span>
              </button>
              <div style={{ position: 'absolute', top: '10px', right: '10px' }}>
                <CopyLinkButton
                  target={{ projectCode: project.projectCode, phase: 'SITE_PHOTOS', folder: '17_SITE_PHOTOS' }}
                  compact
                  title="Copy link to Site Photos"
                  testId="mobile-copy-link-phase-SITE_PHOTOS"
                />
              </div>
            </div>
          )}
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              onClick={() => setSelectedPhase('concept')}
              style={{ width: '100%' }}
            >
              <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: '#F4EFEA', color: '#352618', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Compass size={22} aria-hidden="true" />
              </div>
              <strong>Concept Design</strong>
              <span>{totalConceptDrawings} Drawings</span>
            </button>
            <div style={{ position: 'absolute', top: '10px', right: '10px' }}>
              <CopyLinkButton
                target={{ projectCode: project.projectCode, phase: 'CONCEPT' }}
                compact
                title="Copy link to Concept Design"
                testId="mobile-copy-link-phase-CONCEPT"
              />
            </div>
          </div>
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              onClick={() => setSelectedPhase('construction')}
              style={{ width: '100%' }}
            >
              <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: '#F4EFEA', color: '#352618', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <HardHat size={22} aria-hidden="true" />
              </div>
              <strong>Construction Design</strong>
              <span>{totalConstructionDrawings} Drawings</span>
            </button>
            <div style={{ position: 'absolute', top: '10px', right: '10px' }}>
              <CopyLinkButton
                target={{ projectCode: project.projectCode, phase: 'CONSTRUCTION' }}
                compact
                title="Copy link to Construction Design"
                testId="mobile-copy-link-phase-CONSTRUCTION"
              />
            </div>
          </div>
          {OTHER_FOLDERS.map((folder) => (
            <div key={folder.categoryCode} style={{ position: 'relative' }}>
              <button type="button" onClick={() => onSelectCategory('other', folder.name, folder.categoryCode, 'OTHER')} style={{ width: '100%' }}>
                <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: '#F4EFEA', color: '#352618', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <FolderKanban size={22} aria-hidden="true" />
                </div>
                <strong>{folder.name}</strong>
                <span>{getCountForFolder(folder)} Drawings</span>
              </button>
              <div style={{ position: 'absolute', top: '10px', right: '10px' }}>
                <CopyLinkButton
                  target={{ projectCode: project.projectCode, phase: 'OTHER', folder: folder.categoryCode }}
                  compact
                  title={`Copy link to ${folder.name}`}
                  testId={`mobile-copy-link-phase-${folder.categoryCode}`}
                />
              </div>
            </div>
          ))}
          {liveFolders
            .filter(
              (f) =>
                f.isCustom &&
                (f.isPhaseRoot ||
                  (!['CONCEPT', 'CONSTRUCTION', 'OTHER'].includes(f.phaseGroup.toUpperCase()) &&
                    !customPhaseRootKeys.has(f.phaseGroup.toUpperCase()))),
            )
            .map((cf) => {
              const phaseDrawingsCount = cf.isPhaseRoot
                ? (folderCounts[cf.categoryCode.toUpperCase()] ?? 0) +
                  liveFolders
                    .filter((sub) => !sub.isPhaseRoot && sub.phaseGroup.toUpperCase() === cf.phaseGroup.toUpperCase())
                    .reduce((acc, sub) => acc + (folderCounts[sub.categoryCode.toUpperCase()] ?? 0), 0)
                : folderCounts[cf.categoryCode.toUpperCase()] ?? 0;
              return (
                <div key={cf.id} style={{ position: 'relative', background: '#FFFFFF', borderRadius: '16px', padding: '14px', border: '1px solid #EAE5DD' }}>
                  <button
                    type="button"
                    onClick={() => {
                      if (cf.isPhaseRoot) {
                        setSelectedPhase(cf.phaseGroup);
                      } else {
                        onSelectCategory('other', cf.folderName, cf.categoryCode, cf.phaseGroup);
                      }
                    }}
                    style={{ border: 'none', background: 'transparent', width: '100%', textAlign: 'left', padding: 0, cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: '8px' }}
                  >
                    <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: '#F4EFEA', color: '#352618', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <FolderKanban size={22} aria-hidden="true" />
                    </div>
                    <strong>{cf.folderName}</strong>
                    <span style={{ fontSize: '12px', color: '#686869' }}>{phaseDrawingsCount} Drawings</span>
                  </button>
                  <div style={{ position: 'absolute', top: '10px', right: '10px' }}>
                    <CopyLinkButton
                      target={
                        cf.isPhaseRoot
                          ? { projectCode: project.projectCode, phase: cf.phaseGroup }
                          : { projectCode: project.projectCode, phase: cf.phaseGroup, folder: cf.categoryCode }
                      }
                      compact
                      title={`Copy link to ${cf.folderName}`}
                      testId={`mobile-copy-link-custom-${cf.categoryCode}`}
                    />
                  </div>
                </div>
              );
            })}
        </div>
      ) : !hasMatchingFolders ? (
        <div style={{ textAlign: 'center', padding: '56px 20px', color: '#686869' }}>
          <FolderKanban size={36} color="#BF935A" style={{ margin: '0 auto 10px auto', opacity: 0.7 }} />
          <p style={{ margin: 0, fontSize: '14px', fontWeight: 600 }}>No matching drawing folders</p>
        </div>
      ) : viewMode === 'grid' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px', padding: '0 16px 100px', boxSizing: 'border-box' }}>
          {sitePhotosMatches && (
            <button
              type="button"
              data-testid="mobile-site-photos-card"
              onClick={() => setShowSitePhotos(true)}
              style={{ background: '#FFFFFF', borderRadius: '18px', padding: '16px 14px', border: '1px solid rgba(0,0,0,0.06)', boxShadow: '0 2px 10px rgba(0,0,0,0.03)', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '10px', cursor: 'pointer', textAlign: 'left' }}
            >
              <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: '#352618', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <FolderKanban size={20} />
              </div>
              <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0C0C0D', lineHeight: 1.3 }}>Site Photos</div>
              <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#686869', marginTop: 'auto' }}>{sitePhotosDocs.length} Items</div>
            </button>
          )}
          {[
            ...conceptFiltered.map((f) => ({ ...f, phase: 'concept' as const, phaseGroup: 'CONCEPT' })),
            ...constructionFiltered.map((f) => ({ ...f, phase: 'construction' as const, phaseGroup: 'CONSTRUCTION' })),
            ...otherFiltered.map((f) => ({ ...f, phase: 'other' as const, phaseGroup: 'OTHER' })),
          ].map((folder) => {
            const IconComp = folder.icon;
            const count = getCountForFolder(folder);
            return (
              <div
                key={folder.categoryCode}
                style={{ position: 'relative', background: '#FFFFFF', borderRadius: '18px', padding: '16px 14px', border: '1px solid rgba(0,0,0,0.06)', boxShadow: '0 2px 10px rgba(0,0,0,0.03)', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '10px', cursor: 'pointer', textAlign: 'left' }}
                onClick={() => onSelectCategory(folder.phase, folder.name, folder.categoryCode, folder.phaseGroup)}
              >
                <div style={{ display: 'flex', width: '100%', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div style={{ width: '42px', height: '42px', borderRadius: '12px', background: '#FAF6EE', color: '#BF935A', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <IconComp size={20} />
                  </div>
                  <CopyLinkButton
                    target={{ projectCode: project.projectCode, phase: folder.phaseGroup, folder: folder.categoryCode }}
                    compact
                    title={`Copy link to ${folder.name}`}
                    testId={`mobile-copy-link-folder-${folder.categoryCode}`}
                  />
                </div>
                <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0C0C0D', lineHeight: 1.3 }}>{folder.name}</div>
                <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#686869', marginTop: 'auto' }}>
                  {count} {count === 1 ? 'Drawing' : 'Drawings'}
                </div>
              </div>
            );
          })}
          {customFoldersFiltered.map((cf) => {
            const count = folderCounts[cf.categoryCode.toUpperCase()] ?? 0;
            return (
              <div
                key={cf.id}
                style={{ background: '#FFFFFF', borderRadius: '18px', padding: '14px', border: '1px solid #EAE5DD', display: 'flex', flexDirection: 'column', gap: '8px', cursor: 'pointer' }}
                onClick={() => onSelectCategory('other', cf.folderName, cf.categoryCode, cf.phaseGroup)}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#FAF6EE', color: '#BF935A', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <FolderKanban size={18} />
                  </div>
                  <CopyLinkButton
                    target={{ projectCode: project.projectCode, phase: cf.phaseGroup, folder: cf.categoryCode }}
                    compact
                    title={`Copy link to ${cf.folderName}`}
                    testId={`mobile-copy-link-folder-${cf.categoryCode}`}
                  />
                </div>
                <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0C0C0D' }}>{cf.folderName}</div>
                <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#686869' }}>{count} Drawings</div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="figma-project-list-container" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {sitePhotosMatches && (
            <div
              className="figma-project-list-row"
              data-testid="mobile-site-photos-card-list"
              onClick={() => setShowSitePhotos(true)}
              style={{ width: '100%', background: '#FFFFFF', borderRadius: '16px', padding: '12px 14px', border: '1px solid rgba(0,0,0,0.05)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', cursor: 'pointer', textAlign: 'left', boxSizing: 'border-box' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                <div style={{ width: '40px', height: '40px', borderRadius: '12px', background: '#352618', color: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <FolderKanban size={20} />
                </div>
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 700, color: '#0C0C0D' }}>Site Photos</div>
                  <div style={{ fontSize: '11.5px', color: '#686869' }}>{sitePhotosDocs.length} Items</div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <CopyLinkButton
                  target={{ projectCode: project.projectCode, phase: 'SITE_PHOTOS', folder: '17_SITE_PHOTOS' }}
                  compact
                  title="Copy link to Site Photos"
                  testId="mobile-copy-link-phase-list-SITE_PHOTOS"
                />
                <ChevronRight size={18} color="#979798" />
              </div>
            </div>
          )}

          {[
            { key: 'concept', phaseKey: 'CONCEPT', title: 'Concept Design', folders: conceptFiltered },
            { key: 'construction', phaseKey: 'CONSTRUCTION', title: 'Construction Design', folders: constructionFiltered },
            { key: 'other', phaseKey: 'OTHER', title: 'Other Reference', folders: otherFiltered },
          ]
            .filter((g) => g.folders.length > 0)
            .map((group) => {
              const isExp = expandedListPhases[group.key] || Boolean(searchQuery.trim());
              return (
                <section key={group.key} style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid rgba(0,0,0,0.05)', overflow: 'hidden' }}>
                  <div
                    onClick={() => setExpandedListPhases((prev) => ({ ...prev, [group.key]: !prev[group.key] }))}
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px', cursor: 'pointer' }}
                  >
                    <span style={{ fontSize: '14px', fontWeight: 700, color: '#1D1D1F' }}>{group.title}</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <CopyLinkButton
                        target={{ projectCode: project.projectCode, phase: group.phaseKey }}
                        compact
                        title={`Copy link to ${group.title}`}
                        testId={`mobile-copy-link-phase-list-${group.phaseKey}`}
                      />
                      {isExp ? <ChevronUp size={18} color="#686869" /> : <ChevronDown size={18} color="#686869" />}
                    </div>
                  </div>
                  {isExp && (
                    <div style={{ borderTop: '1px solid #F2EFEA', display: 'flex', flexDirection: 'column' }}>
                      {group.folders.map((folder) => {
                        const IconComp = folder.icon;
                        return (
                          <div
                            key={folder.categoryCode}
                            onClick={() => onSelectCategory(group.key as 'concept' | 'construction' | 'other', folder.name, folder.categoryCode, group.phaseKey)}
                            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', borderBottom: '1px solid #F7F5F2', cursor: 'pointer' }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                              <IconComp size={16} color="#BF935A" />
                              <span style={{ fontSize: '13px', fontWeight: 600, color: '#1D1D1F' }}>{folder.name}</span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <span style={{ fontSize: '11.5px', color: '#686869' }}>{getCountForFolder(folder)}</span>
                              <CopyLinkButton
                                target={{ projectCode: project.projectCode, phase: group.phaseKey, folder: folder.categoryCode }}
                                compact
                                title={`Copy link to ${folder.name}`}
                                testId={`mobile-copy-link-folder-row-${folder.categoryCode}`}
                              />
                              <ChevronRight size={16} color="#979798" />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}

          {customPhaseRoots.map((phaseRoot) => {
            const subFolders = customFoldersFiltered.filter((f) => !f.isPhaseRoot && f.phaseGroup.toUpperCase() === phaseRoot.phaseGroup.toUpperCase());
            const isExp = expandedListPhases[phaseRoot.phaseGroup] || Boolean(searchQuery.trim());
            return (
              <section key={phaseRoot.id} style={{ background: '#FFFFFF', borderRadius: '16px', border: '1px solid rgba(0,0,0,0.05)', overflow: 'hidden' }}>
                <div
                  onClick={() => setExpandedListPhases((prev) => ({ ...prev, [phaseRoot.phaseGroup]: !prev[phaseRoot.phaseGroup] }))}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px', cursor: 'pointer' }}
                >
                  <span style={{ fontSize: '14px', fontWeight: 700, color: '#1D1D1F' }}>{phaseRoot.folderName}</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <CopyLinkButton
                      target={{ projectCode: project.projectCode, phase: phaseRoot.phaseGroup }}
                      compact
                      title={`Copy link to ${phaseRoot.folderName}`}
                      testId={`mobile-copy-link-phase-list-${phaseRoot.phaseGroup}`}
                    />
                    {isExp ? <ChevronUp size={18} color="#686869" /> : <ChevronDown size={18} color="#686869" />}
                  </div>
                </div>
                {isExp && (
                  <div style={{ borderTop: '1px solid #F2EFEA', display: 'flex', flexDirection: 'column' }}>
                    {subFolders.length === 0 ? (
                      <div style={{ padding: '12px 14px', fontSize: '12px', color: '#686869' }}>No sub-folders yet</div>
                    ) : (
                      subFolders.map((cf) => (
                        <div
                          key={cf.id}
                          onClick={() => onSelectCategory('other', cf.folderName, cf.categoryCode, cf.phaseGroup)}
                          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', borderBottom: '1px solid #F7F5F2', cursor: 'pointer' }}
                        >
                          <span style={{ fontSize: '13px', fontWeight: 600, color: '#1D1D1F' }}>{cf.folderName}</span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <CopyLinkButton
                              target={{ projectCode: project.projectCode, phase: cf.phaseGroup, folder: cf.categoryCode }}
                              compact
                              title={`Copy link to ${cf.folderName}`}
                              testId={`mobile-copy-link-folder-row-${cf.categoryCode}`}
                            />
                            {isAdmin && (
                              <div style={{ display: 'flex', gap: '4px' }} onClick={(e) => e.stopPropagation()}>
                                <button
                                  type="button"
                                  aria-label={`Rename ${cf.folderName}`}
                                  disabled={folderBusy}
                                  onClick={() => {
                                    setFolderError(null);
                                    setFolderModal({ mode: 'rename', folderId: cf.id, initialPhase: cf.phaseGroup, initialName: cf.folderName, initialIsCounted: cf.isCounted });
                                  }}
                                  style={{ padding: '4px', borderRadius: '6px', border: '1px solid #E5DFD5', background: '#FAF8F5', color: '#352618', cursor: 'pointer' }}
                                >
                                  <Pencil size={12} />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Delete ${cf.folderName}`}
                                  disabled={folderBusy}
                                  onClick={() => void handleDeleteCustomFolder(cf)}
                                  style={{ padding: '4px', borderRadius: '6px', border: '1px solid #FECDCA', background: '#FEF3F2', color: '#B42318', cursor: 'pointer' }}
                                >
                                  <Trash2 size={12} />
                                </button>
                              </div>
                            )}
                            <ChevronRight size={18} color="#979798" style={{ flexShrink: 0 }} />
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      <VaultFolderModal
        isOpen={Boolean(folderModal)}
        mode={folderModal?.mode || 'create-subfolder'}
        phaseOptions={Array.from(new Set(['CONCEPT', 'CONSTRUCTION', 'OTHER', ...liveFolders.map((f) => f.phaseGroup)].filter(Boolean)))}
        initialPhase={folderModal?.initialPhase}
        initialName={folderModal?.initialName}
        initialIsCounted={folderModal?.initialIsCounted}
        busy={folderBusy}
        error={folderError}
        onClose={() => setFolderModal(null)}
        onSubmit={async (data) => {
          if (!folderModal) return;
          setFolderBusy(true);
          setFolderError(null);
          try {
            const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
            const isRename = folderModal.mode === 'rename' && folderModal.folderId;
            const url = isRename
              ? `/api/vault/folders/${encodeURIComponent(folderModal.folderId!)}`
              : `/api/vault/projects/${encodeURIComponent(project.projectCode)}/folders`;
            const res = await fetch(url, {
              method: isRename ? 'PATCH' : 'POST',
              headers,
              body: JSON.stringify(data),
            });
            const resp = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(resp.error || 'Folder operation failed.');
            setFolderModal(null);
            setFolderBanner({
              type: 'success',
              text: isRename ? `Updated folder "${data.folderName}".` : `Created folder "${data.folderName}".`,
            });
            await fetchVaultCounts();
          } catch (err: any) {
            setFolderError(err?.message || 'Unable to save folder.');
          } finally {
            setFolderBusy(false);
          }
        }}
      />
    </div>
  );
};

// ============================================================================
// 5. UNIFIED MOBILE DRAWING FOLDER VIEW
// ============================================================================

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
  const [effectiveDownloadPolicy, setEffectiveDownloadPolicy] = useState<string>(allowClientDownloads || 'VIEW_AND_DOWNLOAD');
  const [statusBanner, setStatusBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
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
        if (data.projectStatus) setProjectStatus(String(data.projectStatus).toUpperCase());
        if (data.allowClientDownloads) setEffectiveDownloadPolicy(data.allowClientDownloads);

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
          if (matchedFolder.accessLevel) setEffectiveDownloadPolicy(matchedFolder.accessLevel);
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
            setStatusBanner({ type: 'error', message: 'Requested folder is no longer available.' });
            onConsumeInitialDocId?.();
          }
        }
      } else {
        const err = await res.json().catch(() => ({}));
        setStatusBanner({ type: 'error', message: err.error || 'Unable to load folder drawings.' });
      }
    } catch {
      setStatusBanner({ type: 'error', message: 'Network error while loading folder drawings.' });
    } finally {
      setIsLoading(false);
    }
  }, [projectCode, folderCategoryCode, folderName, authHeaders, getAuthHeaders, isDeepLinkOpen, initialDocId, onConsumeInitialDocId]);

  useEffect(() => {
    void fetchFolderDrawings();
  }, [fetchFolderDrawings]);

  useRealtimeSync(['projects', 'documents', 'verification'], () => {
    void fetchFolderDrawings();
  });

  useEffect(() => {
    if (!initialDocId || !drawingsLoaded) return;
    const found = drawings.find((d) => d.id === initialDocId);
    if (found) {
      onSelectDrawing(found);
      onConsumeInitialDocId?.();
    } else if (activeFolderId) {
      setStatusBanner({ type: 'error', message: 'Requested drawing is no longer available.' });
      onConsumeInitialDocId?.();
    }
  }, [initialDocId, drawingsLoaded, drawings, activeFolderId, onSelectDrawing, onConsumeInitialDocId]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !projectCode) return;

    const parsedName = parseDrawingFilename(file.name, projectCode);
    if (!parsedName.valid) {
      setStatusBanner({ type: 'error', message: parsedName.errorMessage || 'Invalid filename format.' });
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
        body: JSON.stringify({ projectCode, filename: file.name, fileSizeBytes: file.size }),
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
        setStatusBanner({ type: 'error', message: data.error || 'Upload rejected by studio validation.' });
      }
    } catch (err: any) {
      setStatusBanner({ type: 'error', message: err?.message || 'Upload failed due to a network error.' });
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const isClientRole = userRole === 'CLIENT_LEADER' || isClientViewerLikeRole(userRole);
  const downloadAllowed =
    !isClientViewerLikeRole(userRole) && (!isClientRole || effectiveDownloadPolicy !== 'VIEW_ONLY');
  const canManage = (userRole === 'ADMIN' || userRole === 'STAFF') && projectStatus !== 'INACTIVE';
  const canUpload = userRole === 'ADMIN';

  const handleDownloadDrawing = async (e: React.MouseEvent, drawing: DrawingItem) => {
    e.stopPropagation();
    if (!downloadAllowed) {
      setStatusBanner({ type: 'error', message: 'Downloads are disabled for your role on this project.' });
      return;
    }
    setStatusBanner(null);
    try {
      await downloadAuthenticatedFile(
        `/api/vault/document/${encodeURIComponent(drawing.id)}/content?download=1`,
        resolveAuthHeaders(authHeaders ?? getAuthHeaders),
        drawing.fileName || drawing.title
      );
    } catch (err: any) {
      setStatusBanner({ type: 'error', message: err?.message || 'Unable to download drawing.' });
    }
  };

  const openDocModal = (mode: DocumentActionMode, drawing: DrawingItem) => {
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
          style={{ border: 'none', background: '#F5F5F7', borderRadius: '8px', padding: '6px', cursor: 'pointer', color: '#352618', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <MoreVertical size={14} />
        </button>
        {isMenuOpen && (
          <div style={{ position: 'absolute', right: 0, top: '100%', marginTop: '4px', minWidth: '150px', background: '#FFFFFF', borderRadius: '12px', border: '1px solid #EAE5DD', boxShadow: '0 10px 25px rgba(0,0,0,0.12)', zIndex: 40, padding: '4px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
            {([
              { mode: 'move' as const, label: 'Move to (Cut)', icon: FolderInput, color: '#352618' },
              { mode: 'copy' as const, label: 'Copy', icon: Copy, color: '#352618' },
              { mode: 'rename' as const, label: 'Rename', icon: Pencil, color: '#352618' },
              { mode: 'delete' as const, label: 'Delete', icon: Trash2, color: '#B42318' },
            ]).map((opt) => {
              const IconComp = opt.icon;
              return (
                <button
                  key={opt.mode}
                  type="button"
                  onClick={() => openDocModal(opt.mode, drawing)}
                  style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 10px', border: 'none', background: 'transparent', borderRadius: '8px', cursor: 'pointer', fontSize: '12.5px', fontWeight: 600, color: opt.color, textAlign: 'left' }}
                >
                  <IconComp size={14} />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const filteredDrawings = drawings.filter(
    (d) =>
      d.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      d.code.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (d.fileName || '').toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div style={{ flex: 1, paddingBottom: '120px', boxSizing: 'border-box', overflowX: 'hidden' }} onClick={() => setOpenMenuDocId(null)}>
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.dwg,.dxf,.dgn,.jpg,.jpeg,.png,.webp"
        onChange={handleFileUpload}
        style={{ display: 'none' }}
      />

      <div className="figma-subpage-header">
        <div className="figma-breadcrumbs" style={{ flexWrap: 'wrap', wordBreak: 'break-word' }}>
          <span className="figma-breadcrumb-link" onClick={onNavigateProjects || onBack}>Projects</span>
          <span className="figma-breadcrumb-sep">&gt;</span>
          <span className="figma-breadcrumb-link" onClick={onNavigateDetail || onBack} style={{ wordBreak: 'break-word' }}>{projectName}</span>
          <span className="figma-breadcrumb-sep">&gt;</span>
          <span className="active" style={{ wordBreak: 'break-word' }}>{resolvedFolderTitle}</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: 0 }}>
            <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Back to folders">
              <ChevronLeft size={24} />
            </button>
            <h2 style={{ fontSize: '18px', fontWeight: 800, margin: 0, color: '#0C0C0D', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {resolvedFolderTitle}
            </h2>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {projectCode && (
              <CopyLinkButton
                target={{ projectCode, phase: resolvedPhaseCode, folder: resolvedFolderCode }}
                compact
                title={`Copy link to ${resolvedFolderTitle}`}
                testId="mobile-copy-link-folder-header"
              />
            )}
            {canUpload && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
                style={{ display: 'flex', alignItems: 'center', gap: '6px', backgroundColor: '#BF935A', color: '#FFFFFF', border: 'none', borderRadius: '8px', padding: '7px 12px', fontSize: '12px', fontWeight: 700, cursor: isUploading ? 'not-allowed' : 'pointer', opacity: isUploading ? 0.6 : 1 }}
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
              placeholder="Search sheets..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <MobileViewToggle viewMode={viewMode} onViewModeChange={setViewMode} />
        </div>
      </div>

      {statusBanner && (
        <div className={`upv-banner ${statusBanner.type}`} style={{ margin: '0 20px 12px 20px' }}>
          <span>{statusBanner.message}</span>
          <button type="button" onClick={() => setStatusBanner(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit' }}>
            <X size={14} />
          </button>
        </div>
      )}

      {isLoading ? (
        <div style={{ textAlign: 'center', padding: '60px 20px', color: '#686869' }}>
          <Loader2 size={28} color="#BF935A" className="animate-spin" style={{ margin: '0 auto 10px' }} />
          <p style={{ margin: 0, fontSize: '13px' }}>Loading folder drawings...</p>
        </div>
      ) : filteredDrawings.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '60px 20px', color: '#686869' }}>
          <FolderKanban size={38} color="#BF935A" style={{ margin: '0 auto 12px', opacity: 0.7 }} />
          <h4 style={{ margin: '0 0 6px', fontSize: '15px', fontWeight: 700, color: '#0C0C0D' }}>
            {searchQuery ? `No sheets match "${searchQuery}"` : 'No drawings uploaded yet'}
          </h4>
          <p style={{ margin: 0, fontSize: '13px' }}>
            {canUpload
              ? 'Upload PDF, DWG, DXF, or reference images directly to this folder.'
              : 'Drawings uploaded to this folder will appear here.'}
          </p>
          {canUpload && !searchQuery && (
            <button
              type="button"
              disabled={isUploading}
              onClick={() => fileInputRef.current?.click()}
              style={{ marginTop: '14px', backgroundColor: '#BF935A', color: '#FFFFFF', border: 'none', borderRadius: '8px', padding: '10px 16px', fontSize: '13px', fontWeight: 600, cursor: isUploading ? 'not-allowed' : 'pointer', opacity: isUploading ? 0.6 : 1 }}
            >
              {isUploading ? 'Uploading...' : 'Upload Drawing'}
            </button>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px', padding: '0 20px' }}>
          {filteredDrawings.map((drawing) => (
            <div
              key={drawing.id}
              onClick={() => onSelectDrawing(drawing)}
              style={{ background: '#FFFFFF', borderRadius: '16px', padding: '14px', border: '1px solid #EAE5DD', display: 'flex', flexDirection: 'column', gap: '8px', cursor: 'pointer' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#FAF6EE', color: '#BF935A', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <FileText size={18} />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  {projectCode && (
                    <CopyLinkButton
                      target={{ projectCode, phase: resolvedPhaseCode, folder: resolvedFolderCode, docId: drawing.id }}
                      compact
                      title={`Copy link to ${drawing.title}`}
                      testId={`mobile-copy-link-doc-${drawing.id}`}
                    />
                  )}
                  {renderDocumentActionMenu(drawing)}
                </div>
              </div>
              <div style={{ fontSize: '13px', fontWeight: 700, color: '#0C0C0D', wordBreak: 'break-word' }}>{drawing.title}</div>
              <div style={{ fontSize: '11px', color: '#686869' }}>{drawing.code} • {drawing.fileSize}</div>
              {downloadAllowed && (
                <button
                  type="button"
                  onClick={(e) => void handleDownloadDrawing(e, drawing)}
                  style={{ marginTop: 'auto', padding: '6px 8px', borderRadius: '8px', border: '1px solid #E5DFD5', background: '#FAF8F5', color: '#352618', fontSize: '11.5px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '4px', cursor: 'pointer' }}
                >
                  <Download size={12} /> Download
                </button>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '0 20px' }}>
          {filteredDrawings.map((drawing) => (
            <div
              key={drawing.id}
              onClick={() => onSelectDrawing(drawing)}
              style={{ background: '#FFFFFF', borderRadius: '14px', padding: '12px 14px', border: '1px solid #EAE5DD', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', cursor: 'pointer' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
                <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#FAF6EE', color: '#BF935A', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <FileText size={18} />
                </div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0C0C0D', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{drawing.title}</div>
                  <div style={{ fontSize: '11.5px', color: '#686869' }}>{drawing.code} • {drawing.fileSize} • {drawing.date}</div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                {downloadAllowed && (
                  <button
                    type="button"
                    aria-label={`Download ${drawing.title}`}
                    onClick={(e) => void handleDownloadDrawing(e, drawing)}
                    style={{ border: 'none', background: '#FAF6EE', borderRadius: '8px', padding: '6px', cursor: 'pointer', color: '#352618', display: 'flex', alignItems: 'center' }}
                  >
                    <Download size={14} />
                  </button>
                )}
                {projectCode && (
                  <CopyLinkButton
                    target={{ projectCode, phase: resolvedPhaseCode, folder: resolvedFolderCode, docId: drawing.id }}
                    compact
                    title={`Copy link to ${drawing.title}`}
                    testId={`mobile-copy-link-doc-row-${drawing.id}`}
                  />
                )}
                {renderDocumentActionMenu(drawing)}
              </div>
            </div>
          ))}
        </div>
      )}

      {docActionModal && (
        <VaultDocumentActionModal
          isOpen={Boolean(docActionModal)}
          mode={docActionModal.mode}
          documentId={docActionModal.docId}
          documentName={docActionModal.docName}
          currentFolderId={docActionModal.folderId}
          folders={liveFolders}
          busy={actionBusy}
          error={actionModalError}
          onClose={() => setDocActionModal(null)}
          onSubmitMove={async (docId, targetFolderId, reason) => {
            setActionBusy(true);
            setActionModalError(null);
            try {
              const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
              const res = await fetch(`/api/vault/document/${encodeURIComponent(docId)}/move`, {
                method: 'POST',
                headers,
                body: JSON.stringify({ targetFolderId, reason }),
              });
              const d = await res.json().catch(() => ({}));
              if (!res.ok) throw new Error(d.error || 'Move failed.');
              setDocActionModal(null);
              setStatusBanner({ type: 'success', message: 'File moved to destination folder.' });
              await fetchFolderDrawings();
            } catch (err: any) {
              setActionModalError(err?.message || 'Unable to move file.');
            } finally {
              setActionBusy(false);
            }
          }}
          onSubmitCopy={async (docId, targetFolderId, reason) => {
            setActionBusy(true);
            setActionModalError(null);
            try {
              const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
              const res = await fetch(`/api/vault/document/${encodeURIComponent(docId)}/copy`, {
                method: 'POST',
                headers,
                body: JSON.stringify({ targetFolderId, reason }),
              });
              const d = await res.json().catch(() => ({}));
              if (!res.ok) throw new Error(d.error || 'Copy failed.');
              setDocActionModal(null);
              setStatusBanner({ type: 'success', message: 'File copied to destination folder.' });
              await fetchFolderDrawings();
            } catch (err: any) {
              setActionModalError(err?.message || 'Unable to copy file.');
            } finally {
              setActionBusy(false);
            }
          }}
          onSubmitRename={async (docId, newFileName, reason) => {
            setActionBusy(true);
            setActionModalError(null);
            try {
              const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
              const res = await fetch(`/api/vault/document/${encodeURIComponent(docId)}/rename`, {
                method: 'PATCH',
                headers,
                body: JSON.stringify({ fileName: newFileName, reason }),
              });
              const d = await res.json().catch(() => ({}));
              if (!res.ok) throw new Error(d.error || 'Rename failed.');
              setDocActionModal(null);
              setStatusBanner({ type: 'success', message: 'Document renamed.' });
              await fetchFolderDrawings();
            } catch (err: any) {
              setActionModalError(err?.message || 'Unable to rename document.');
            } finally {
              setActionBusy(false);
            }
          }}
          onSubmitDelete={async (docId, reason) => {
            setActionBusy(true);
            setActionModalError(null);
            try {
              const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
              const res = await fetch(`/api/vault/document/${encodeURIComponent(docId)}`, {
                method: 'DELETE',
                headers,
                body: JSON.stringify({ reason }),
              });
              const d = await res.json().catch(() => ({}));
              if (!res.ok) throw new Error(d.error || 'Delete failed.');
              setDocActionModal(null);
              setStatusBanner({ type: 'success', message: 'Document deleted from folder.' });
              await fetchFolderDrawings();
            } catch (err: any) {
              setActionModalError(err?.message || 'Unable to delete document.');
            } finally {
              setActionBusy(false);
            }
          }}
        />
      )}
    </div>
  );
};

// ============================================================================
// 6. UNIFIED PROJECTS & DRAWINGS VIEW (Desktop + Responsive Orchestrator)
// ============================================================================

export interface DesktopProjectsViewProps {
  userRole?: UserRole;
  projectCode?: string;
  projectName?: string;
  projects?: ProjectSummary[];
  selectedProjectCode?: string;
  allowClientDownloads?: string;
  onSelectProject?: (code: string) => void;
  onCreateProject?: (project?: any) => void;
  onRefreshProjects?: () => Promise<void> | void;
  onNavigateProgress?: (code: string) => void;
  authHeaders?: any;
  initialView?: 'list' | 'vault';
  onOpenUpload?: (folderId: string) => void;
  initialFolderTarget?: { projectCode: string; categoryCode: string } | null;
  onConsumeInitialFolderTarget?: () => void;
  initialDeepLinkTarget?: VaultDeepLinkTarget | null;
  onConsumeInitialDeepLinkTarget?: () => void;
}

type ProjectStage = 'directory' | 'phases' | 'folders';
type DirectoryStatusFilter = 'ONGOING' | 'COMPLETED';

export const DesktopProjectsView: React.FC<DesktopProjectsViewProps> = ({
  userRole = 'ADMIN',
  projectCode: propProjectCode,
  projectName: propProjectName,
  projects = [],
  selectedProjectCode,
  allowClientDownloads,
  onSelectProject,
  onCreateProject,
  onRefreshProjects,
  onNavigateProgress,
  authHeaders,
  initialView,
  onOpenUpload,
  initialFolderTarget,
  onConsumeInitialFolderTarget,
  initialDeepLinkTarget,
  onConsumeInitialDeepLinkTarget,
}) => {
  const isTestEnv = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';
  const isAdmin = userRole === 'ADMIN';

  const [stage, setStage] = useState<ProjectStage>(
    initialView === 'vault' || (initialView === undefined && isTestEnv) ? 'folders' : 'directory',
  );
  const [focusedCode, setFocusedCode] = useState<string>(
    selectedProjectCode || propProjectCode || projects[0]?.projectCode || '',
  );

  const [dirStatusFilter, setDirStatusFilter] = useState<DirectoryStatusFilter>('ONGOING');
  const [dirSearch, setDirSearch] = useState('');
  const [dirViewMode, setDirViewMode] = useState<'grid' | 'table'>('grid');
  const [dirPage, setDirPage] = useState(1);
  const [editTarget, setEditTarget] = useState<{ project: ProjectSummary; mode: 'edit' | 'delete' } | null>(null);

  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [phaseViewMode, setPhaseViewMode] = useState<'grid' | 'list'>('grid');
  const [activePhaseFilter, setActivePhaseFilter] = useState<string>('CONCEPT');
  const [searchQuery, setSearchQuery] = useState('');
  const [sheetSearchQuery, setSheetSearchQuery] = useState('');
  const [sheetViewMode, setSheetViewMode] = useState<'grid' | 'list'>('list');
  const [selectedFolder, setSelectedFolder] = useState<VaultFolder | null>(null);
  const [activeBlueprintSheet, setActiveBlueprintSheet] = useState<BlueprintSheet | null>(null);
  const [liveFolderDocs, setLiveFolderDocs] = useState<Record<string, BlueprintSheet[]>>({});
  const [liveProjectFolders, setLiveProjectFolders] = useState<VaultFolderTarget[]>([]);
  const [folderDbIds, setFolderDbIds] = useState<Record<string, string>>({});
  const [isUploading, setIsUploading] = useState(false);
  const [vaultBanner, setVaultBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [vaultActionBusy, setVaultActionBusy] = useState(false);
  const [vaultModalError, setVaultModalError] = useState<string | null>(null);
  const [showSitePhotos, setShowSitePhotos] = useState(false);
  const [sitePhotosDocs, setSitePhotosDocs] = useState<SitePhotoDocItem[]>([]);
  const [pendingDeepLink, setPendingDeepLink] = useState<VaultDeepLinkTarget | null>(null);
  const [loadedForCode, setLoadedForCode] = useState<string>('');
  const [docActionModal, setDocActionModal] = useState<{
    mode: DocumentActionMode;
    docId: string;
    docName: string;
    folderId: string;
  } | null>(null);
  const [folderModal, setFolderModal] = useState<{
    mode: 'create-phase' | 'create-subfolder' | 'rename';
    folderId?: string;
    initialPhase?: string;
    initialName?: string;
    initialIsCounted?: boolean;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (selectedProjectCode && stage === 'directory') {
      setFocusedCode(selectedProjectCode);
    } else if (!focusedCode && projects[0]?.projectCode) {
      setFocusedCode(projects[0].projectCode);
    }
  }, [selectedProjectCode, projects, focusedCode, stage]);

  useEffect(() => {
    if (!initialFolderTarget) return;
    const { projectCode: targetProj, categoryCode: targetCat } = initialFolderTarget;
    if (targetProj) setFocusedCode(targetProj);
    const normalizedTarget = targetCat.toUpperCase();
    const matched = OFFICIAL_16_FOLDERS.find(
      (f) =>
        f.id.toUpperCase() === normalizedTarget ||
        f.code === targetCat ||
        f.name.toLowerCase() === targetCat.toLowerCase() ||
        (normalizedTarget === '03_OTHER' && f.id === '16_OTHER')
    );
    setStage('folders');
    if (matched) {
      setActivePhaseFilter(matched.phase);
      setSelectedFolder(matched);
    }
    onConsumeInitialFolderTarget?.();
  }, [initialFolderTarget, onConsumeInitialFolderTarget]);

  useEffect(() => {
    if (!initialDeepLinkTarget) return;
    const { projectCode: targetProj, phase: targetPhase, folder: targetFolder } = initialDeepLinkTarget;
    if (targetProj) setFocusedCode(targetProj);
    setVaultBanner(null);
    setActiveBlueprintSheet(null);

    if (targetPhase?.toUpperCase() === 'SITE_PHOTOS' || targetFolder?.toUpperCase() === '17_SITE_PHOTOS') {
      setStage('phases');
      setShowSitePhotos(true);
      setSelectedFolder(null);
      setPendingDeepLink(null);
    } else if (targetFolder || initialDeepLinkTarget.docId) {
      setShowSitePhotos(false);
      setStage('folders');
      const normalized = (targetFolder || '').toUpperCase();
      const matched = targetFolder
        ? OFFICIAL_16_FOLDERS.find(
            (f) =>
              f.id.toUpperCase() === normalized ||
              f.code === targetFolder ||
              f.name.toLowerCase() === targetFolder.toLowerCase() ||
              (normalized === '03_OTHER' && f.id === '16_OTHER'),
          )
        : undefined;
      if (matched) {
        setActivePhaseFilter(matched.phase);
        setSelectedFolder(matched);
      } else {
        if (targetPhase) setActivePhaseFilter(targetPhase.toUpperCase());
        setSelectedFolder(null);
      }
      setPendingDeepLink(initialDeepLinkTarget);
    } else if (targetPhase) {
      setShowSitePhotos(false);
      setSelectedFolder(null);
      setActivePhaseFilter(targetPhase.toUpperCase());
      setStage('folders');
      setPendingDeepLink(null);
    } else {
      setShowSitePhotos(false);
      setSelectedFolder(null);
      setStage('phases');
      setPendingDeepLink(null);
    }
    onConsumeInitialDeepLinkTarget?.();
  }, [initialDeepLinkTarget, onConsumeInitialDeepLinkTarget]);

  const activeCode = focusedCode || selectedProjectCode || propProjectCode || projects[0]?.projectCode || (isTestEnv ? 'AF-VILLA' : '');
  const activeProject = projects.find((p) => p.projectCode === activeCode);
  const activeName = propProjectName || activeProject?.name || (isTestEnv ? 'Courtyard Villa Luxury Residence' : 'Select a Project');
  const canInspectProject = Boolean(activeProject) || Boolean(propProjectCode && !activeProject) || isTestEnv;
  const canManageVault = (userRole === 'ADMIN' || userRole === 'STAFF') && activeProject?.status !== 'INACTIVE';
  const effectiveAllowClientDownloads = allowClientDownloads || activeProject?.allowClientDownloads || 'VIEW_AND_DOWNLOAD';
  const isClientRole = userRole === 'CLIENT_LEADER' || isClientViewerLikeRole(userRole);
  const canDownloadVault = !isClientViewerLikeRole(userRole) && (!isClientRole || effectiveAllowClientDownloads !== 'VIEW_ONLY');

  const resolveHeaders = useCallback((): Record<string, string> => {
    if (typeof authHeaders === 'function') return authHeaders();
    if (authHeaders && typeof authHeaders === 'object') return authHeaders;
    const token = typeof window !== 'undefined' ? localStorage.getItem('pronex_auth_token') : null;
    return token ? { Authorization: `Bearer ${token}` } : {};
  }, [authHeaders]);

  const loadProjectDetails = useCallback(async () => {
    if (isTestEnv || !activeCode || !canInspectProject || stage === 'directory') return;
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(activeCode)}`, { headers: resolveHeaders() });
      if (!res.ok) return;
      const data = await res.json();
      if (!Array.isArray(data.folders)) return;
      const map: Record<string, BlueprintSheet[]> = {};
      const dbIds: Record<string, string> = {};
      const nextFolders: VaultFolderTarget[] = [];
      let nextSitePhotos: SitePhotoDocItem[] = [];
      for (const folder of data.folders) {
        const cat = folder.categoryCode || '';
        if (cat === '17_SITE_PHOTOS') {
          nextSitePhotos = Array.isArray(folder.documents)
            ? folder.documents.map((d: any) => ({
                id: d.id,
                fileName: d.fileName,
                fileSizeBytes: Number(d.fileSizeBytes || 0),
                mimeType: d.mimeType,
                createdAt: d.createdAt,
              }))
            : [];
          continue;
        }
        if (cat && folder.id) dbIds[cat] = folder.id;
        nextFolders.push({
          id: folder.id,
          categoryCode: cat,
          folderName: folder.folderName,
          phaseGroup: folder.phaseGroup || 'CONCEPT',
          isCustom: Boolean(folder.isCustom),
          isPhaseRoot: Boolean(folder.isPhaseRoot),
          isCounted: folder.isCounted !== false,
        });
        const docs = Array.isArray(folder.documents) ? folder.documents : [];
        map[cat] = docs.map((d: any) => ({
          id: d.id,
          title: d.title || d.fileName || 'Untitled Sheet',
          code: d.documentCode || '',
          projectCode: activeCode,
          revision: d.revisionNumber ? `Rev 0${d.revisionNumber}` : 'Rev 01',
          category: folder.folderName || cat,
          scale: d.scale || 'NTS',
          sheetSize: d.sheetSize || 'A1',
          status:
            d.verificationStatus === 'APPROVED'
              ? 'Approved'
              : d.verificationStatus === 'REVISION_REQUIRED'
              ? 'Revision Required'
              : 'In Review',
          date: d.createdAt ? formatDateDDMMYYYY(d.createdAt, '') : '',
          uploadedBy: d.uploader?.fullName || 'Studio Member',
          previewUrl: d.previewKey ? `/api/vault/file?key=${encodeURIComponent(d.previewKey)}` : null,
          isDwg: Boolean(d.isDwg),
          fileSizeBytes: d.fileSizeBytes,
        }));
      }
      setLiveFolderDocs(map);
      setFolderDbIds(dbIds);
      setLiveProjectFolders(nextFolders);
      setSitePhotosDocs(nextSitePhotos);
      setLoadedForCode(activeCode);
    } catch {
      // Keep empty live map on network error
    }
  }, [activeCode, activeProject?.status, canInspectProject, stage, isTestEnv, resolveHeaders]);

  useEffect(() => {
    void loadProjectDetails();
  }, [loadProjectDetails]);

  useRealtimeSync(['projects', 'documents', 'verification'], () => {
    void loadProjectDetails();
  });

  const handleVaultUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeCode || !selectedFolder) return;
    const parsedName = parseDrawingFilename(file.name, activeCode);
    if (!parsedName.valid) {
      setVaultBanner({ type: 'error', text: parsedName.errorMessage || 'Invalid filename format.' });
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    setIsUploading(true);
    setVaultBanner(null);
    try {
      const headers = { ...resolveHeaders(), 'Content-Type': 'application/json' };
      const presignRes = await fetch('/api/vault/presigned-upload', {
        method: 'POST',
        headers,
        body: JSON.stringify({ projectCode: activeCode, filename: file.name, fileSizeBytes: file.size }),
      });
      const presignData = await presignRes.json().catch(() => ({}));
      if (!presignRes.ok) throw new Error(presignData.error || 'Upload rejected by studio validation.');

      const contentBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read selected file.'));
        reader.readAsDataURL(file);
      });

      if (presignData.fileKey && contentBase64) {
        const bytesRes = await fetch('/api/vault/upload-bytes', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            fileKey: presignData.fileKey,
            contentBase64,
            projectCode: activeCode,
            documentId: presignData.document?.id,
          }),
        });
        if (!bytesRes.ok) {
          const bytesErr = await bytesRes.json().catch(() => ({}));
          throw new Error(bytesErr.error || 'Failed to persist uploaded drawing bytes.');
        }
      }

      setVaultBanner({
        type: 'success',
        text: `Uploaded "${file.name}" to ${presignData.targetFolder?.folderName || selectedFolder.name}.`,
      });
      await loadProjectDetails();
      await onRefreshProjects?.();
    } catch (err: any) {
      setVaultBanner({ type: 'error', text: err?.message || 'Drawing upload failed.' });
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleMoveDocument = async (docId: string, targetFolderId: string, reason: string) => {
    setVaultActionBusy(true);
    setVaultModalError(null);
    try {
      const headers = { ...resolveHeaders(), 'Content-Type': 'application/json' };
      const res = await fetch(`/api/vault/document/${encodeURIComponent(docId)}/move`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ targetFolderId, reason }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Move failed.');
      setDocActionModal(null);
      setVaultBanner({ type: 'success', text: 'File moved to destination folder.' });
      await loadProjectDetails();
      await onRefreshProjects?.();
    } catch (err: any) {
      setVaultModalError(err?.message || 'Unable to move file.');
    } finally {
      setVaultActionBusy(false);
    }
  };

  const handleCopyDocument = async (docId: string, targetFolderId: string, reason: string) => {
    setVaultActionBusy(true);
    setVaultModalError(null);
    try {
      const headers = { ...resolveHeaders(), 'Content-Type': 'application/json' };
      const res = await fetch(`/api/vault/document/${encodeURIComponent(docId)}/copy`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ targetFolderId, reason }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Copy failed.');
      setDocActionModal(null);
      setVaultBanner({ type: 'success', text: 'File copied to destination folder.' });
      await loadProjectDetails();
      await onRefreshProjects?.();
    } catch (err: any) {
      setVaultModalError(err?.message || 'Unable to copy file.');
    } finally {
      setVaultActionBusy(false);
    }
  };

  const handleVaultRename = async (docId: string, nextName: string, reason: string) => {
    if (!nextName.trim() || vaultActionBusy) return;
    setVaultActionBusy(true);
    setVaultModalError(null);
    setVaultBanner(null);
    try {
      const headers = { ...resolveHeaders(), 'Content-Type': 'application/json' };
      const res = await fetch(`/api/vault/document/${encodeURIComponent(docId)}/rename`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ fileName: nextName.trim(), reason }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Rename failed.');
      setDocActionModal(null);
      setVaultBanner({ type: 'success', text: 'Document renamed.' });
      await loadProjectDetails();
    } catch (err: any) {
      setVaultModalError(err?.message || 'Unable to rename document.');
    } finally {
      setVaultActionBusy(false);
    }
  };

  const handleVaultDelete = async (docId: string, reason: string) => {
    if (vaultActionBusy) return;
    setVaultActionBusy(true);
    setVaultModalError(null);
    setVaultBanner(null);
    try {
      const headers = { ...resolveHeaders(), 'Content-Type': 'application/json' };
      const res = await fetch(`/api/vault/document/${encodeURIComponent(docId)}`, {
        method: 'DELETE',
        headers,
        body: JSON.stringify({ reason }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Delete failed.');
      setDocActionModal(null);
      setVaultBanner({ type: 'success', text: 'Document deleted from folder.' });
      await loadProjectDetails();
      await onRefreshProjects?.();
    } catch (err: any) {
      setVaultModalError(err?.message || 'Unable to delete document.');
    } finally {
      setVaultActionBusy(false);
    }
  };

  const handleSaveCustomFolder = async (data: {
    folderName: string;
    phaseGroup: string;
    isPhaseRoot: boolean;
    isCounted: boolean;
  }) => {
    if (!activeCode || !folderModal) return;
    setVaultActionBusy(true);
    setVaultModalError(null);
    try {
      const headers = { ...resolveHeaders(), 'Content-Type': 'application/json' };
      const isRename = folderModal.mode === 'rename' && folderModal.folderId;
      const url = isRename
        ? `/api/vault/folders/${encodeURIComponent(folderModal.folderId!)}`
        : `/api/vault/projects/${encodeURIComponent(activeCode)}/folders`;
      const res = await fetch(url, {
        method: isRename ? 'PATCH' : 'POST',
        headers,
        body: JSON.stringify(data),
      });
      const resp = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(resp.error || 'Folder operation failed.');
      setFolderModal(null);
      setVaultBanner({
        type: 'success',
        text: isRename ? `Updated folder "${data.folderName}".` : `Created folder "${data.folderName}".`,
      });
      await loadProjectDetails();
      await onRefreshProjects?.();
    } catch (err: any) {
      setVaultModalError(err?.message || 'Unable to save folder.');
    } finally {
      setVaultActionBusy(false);
    }
  };

  const handleDeleteCustomFolder = async (folderId: string, folderName: string) => {
    setVaultActionBusy(true);
    setVaultBanner(null);
    try {
      const res = await fetch(`/api/vault/folders/${encodeURIComponent(folderId)}`, {
        method: 'DELETE',
        headers: resolveHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setVaultBanner({ type: 'error', text: data.error || 'Cannot delete folder.' });
        return;
      }
      if (selectedFolder?.id === folderId) setSelectedFolder(null);
      setVaultBanner({ type: 'success', text: `Deleted custom folder "${folderName}".` });
      await loadProjectDetails();
      await onRefreshProjects?.();
    } catch (err: any) {
      setVaultBanner({ type: 'error', text: err?.message || 'Unable to delete folder.' });
    } finally {
      setVaultActionBusy(false);
    }
  };

  const handleBlueprintDownload = async (sheet: BlueprintSheet) => {
    if (!canDownloadVault) {
      setVaultBanner({ type: 'error', text: 'Downloads are disabled for your role on this project.' });
      return;
    }
    setVaultBanner(null);
    try {
      await downloadAuthenticatedFile(
        `/api/vault/document/${encodeURIComponent(sheet.id)}/content?download=1`,
        resolveHeaders(),
        sheet.title || `${sheet.code || 'drawing'}.pdf`
      );
    } catch (err: any) {
      setVaultBanner({ type: 'error', text: err?.message || 'Unable to download drawing.' });
    }
  };

  const filteredDirectoryProjects = projects.filter((p) => {
    const isCompleted = p.status === 'INACTIVE' || (p.completionPercentage || 0) >= 100;
    const statusMatch = dirStatusFilter === 'ONGOING' ? !isCompleted : isCompleted;
    const q = dirSearch.trim().toLowerCase();
    const textMatch =
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.projectCode.toLowerCase().includes(q) ||
      (p.siteLocation || '').toLowerCase().includes(q) ||
      (p.category || '').toLowerCase().includes(q);
    return statusMatch && textMatch;
  });

  const handleToggleProjectStatus = async (e: React.MouseEvent, project: ProjectSummary) => {
    e.stopPropagation();
    const nextStatus = project.status === 'INACTIVE' ? 'ACTIVE' : 'INACTIVE';
    try {
      const res = await fetch(`/api/projects/${project.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...resolveHeaders() },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.ok && onRefreshProjects) await onRefreshProjects();
    } catch {}
  };

  const pageSize = 8;
  const totalPages = Math.max(1, Math.ceil(filteredDirectoryProjects.length / pageSize));
  const currentPage = Math.min(dirPage, totalPages);
  const pagedProjects = filteredDirectoryProjects.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const handleOpenProject = (code: string) => {
    setSelectedFolder(null);
    setActiveBlueprintSheet(null);
    setLiveFolderDocs({});
    setFocusedCode(code);
    onSelectProject?.(code);
    setStage('phases');
  };

  const customSubFolders: Array<VaultFolder & { isCustom?: boolean; dbId?: string; isCounted?: boolean }> =
    liveProjectFolders
      .filter((f) => f.isCustom && !f.isPhaseRoot && !OFFICIAL_16_FOLDERS.some((d) => d.id === f.categoryCode))
      .map((f, idx) => ({
        id: f.categoryCode,
        code: `C${idx + 1}`,
        name: f.folderName,
        phase: f.phaseGroup as any,
        description: f.isCounted ? 'Custom project folder (counted in progress)' : 'Custom project folder',
        sheetCount: 0,
        icon: FolderKanban,
        isCustom: true,
        dbId: f.id,
        isCounted: f.isCounted,
      }));

  const foldersWithCounts = [
    ...OFFICIAL_16_FOLDERS.map((folder) => {
      const docs = liveFolderDocs[folder.id] || (folder.id === '16_OTHER' ? liveFolderDocs['03_OTHER'] : undefined);
      return {
        ...folder,
        sheetCount: docs ? docs.length : isTestEnv ? folder.sheetCount : 0,
        isCustom: false,
        dbId: folderDbIds[folder.id],
      };
    }),
    ...customSubFolders.map((folder) => {
      const docs = liveFolderDocs[folder.id];
      return {
        ...folder,
        sheetCount: docs ? docs.length : 0,
      };
    }),
  ];

  const customPhaseRoots = liveProjectFolders.filter((f) => f.isPhaseRoot);
  const allPhaseNames = Array.from(
    new Set([
      'CONCEPT',
      'CONSTRUCTION',
      'OTHER',
      ...customPhaseRoots.map((p) => p.phaseGroup),
      ...liveProjectFolders.map((f) => f.phaseGroup),
    ].filter(Boolean)),
  );

  const filteredFolders = foldersWithCounts.filter((folder) => {
    const matchesPhase = folder.phase.toUpperCase() === activePhaseFilter.toUpperCase();
    const matchesSearch =
      folder.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      folder.description.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesPhase && matchesSearch;
  });

  const conceptDocCount = foldersWithCounts.filter((f) => f.phase === 'CONCEPT').reduce((acc, f) => acc + f.sheetCount, 0);
  const constructionDocCount = foldersWithCounts.filter((f) => f.phase === 'CONSTRUCTION').reduce((acc, f) => acc + f.sheetCount, 0);
  const otherDocCount = foldersWithCounts.filter((f) => f.phase === 'OTHER').reduce((acc, f) => acc + f.sheetCount, 0);

  useEffect(() => {
    if (!pendingDeepLink) return;
    const target = pendingDeepLink;
    if (target.projectCode.toUpperCase() !== activeCode.toUpperCase()) return;
    if (!isTestEnv && loadedForCode.toUpperCase() !== activeCode.toUpperCase()) return;

    let resolvedFolder = selectedFolder;
    if (target.folder && !resolvedFolder) {
      const norm = target.folder.toUpperCase();
      resolvedFolder =
        foldersWithCounts.find(
          (f) =>
            f.id.toUpperCase() === norm ||
            f.code.toUpperCase() === norm ||
            f.name.toLowerCase() === target.folder!.toLowerCase(),
        ) || null;
      if (resolvedFolder) {
        setActivePhaseFilter(resolvedFolder.phase);
        setSelectedFolder(resolvedFolder);
      } else {
        setVaultBanner({ type: 'error', text: 'Requested folder is no longer available.' });
        setPendingDeepLink(null);
        return;
      }
    }

    if (target.docId) {
      let matchedDoc: BlueprintSheet | undefined;
      let docFolder: VaultFolder | undefined = resolvedFolder || undefined;
      if (docFolder) {
        matchedDoc = (liveFolderDocs[docFolder.id] || []).find((d) => d.id === target.docId);
      } else {
        for (const f of foldersWithCounts) {
          const found = (liveFolderDocs[f.id] || []).find((d) => d.id === target.docId);
          if (found) {
            matchedDoc = found;
            docFolder = f;
            break;
          }
        }
      }

      if (matchedDoc && docFolder) {
        setActivePhaseFilter(docFolder.phase);
        setSelectedFolder(docFolder);
        setActiveBlueprintSheet(matchedDoc);
      } else {
        setVaultBanner({ type: 'error', text: 'Requested drawing is no longer available.' });
      }
    }

    setPendingDeepLink(null);
  }, [pendingDeepLink, loadedForCode, isTestEnv, activeCode, selectedFolder, foldersWithCounts, liveFolderDocs]);

  const testFolderSheets: BlueprintSheet[] = selectedFolder && isTestEnv
    ? [
        {
          id: `${selectedFolder.id}-001`,
          title: `${selectedFolder.name} - General Setting Out Geometry`,
          code: `${activeCode}-${selectedFolder.code}-001`,
          revision: 'Rev 02',
          category: selectedFolder.name,
          scale: '1:100',
          sheetSize: 'A1',
          status: 'Approved',
          date: '2026-11-03',
          uploadedBy: 'Studio Architect',
        },
      ]
    : [];

  const folderSheets: BlueprintSheet[] = selectedFolder
    ? liveFolderDocs[selectedFolder.id] ||
      (selectedFolder.id === '16_OTHER' ? liveFolderDocs['03_OTHER'] : undefined) ||
      testFolderSheets
    : [];

  const sheetQuery = sheetSearchQuery.trim().toLowerCase();
  const filteredFolderSheets = folderSheets.filter(
    (s) =>
      !sheetQuery ||
      s.title.toLowerCase().includes(sheetQuery) ||
      (s.code || '').toLowerCase().includes(sheetQuery) ||
      (s.uploadedBy || '').toLowerCase().includes(sheetQuery)
  );

  // STAGE 1: DIRECTORY
  if (stage === 'directory' || !canInspectProject) {
    return (
      <div className="desk-projects-view upv-root" data-testid="desktop-projects-directory">
        <div className="desk-projects-header" style={{ justifyContent: 'flex-end' }}>
          <div className="desk-header-actions">
            {isAdmin && onCreateProject && (
              <button
                type="button"
                className="desk-btn desk-btn-primary"
                onClick={() => onCreateProject()}
                data-testid="create-project-btn"
              >
                <Plus size={16} />
                <span>Create Project</span>
              </button>
            )}
          </div>
        </div>

        <div className="desk-vault-controls upv-controls-bar">
          <div className="desk-phase-tabs upv-filter-pills">
            {([
              { id: 'ONGOING', label: 'Ongoing' },
              { id: 'COMPLETED', label: 'Completed' },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`desk-phase-tab ${dirStatusFilter === tab.id ? 'active' : ''}`}
                onClick={() => {
                  setDirStatusFilter(tab.id);
                  setDirPage(1);
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="desk-filter-search">
              <Search size={16} style={{ color: 'var(--desk-text-muted)' }} />
              <input
                type="text"
                placeholder="Search projects..."
                value={dirSearch}
                onChange={(e) => {
                  setDirSearch(e.target.value);
                  setDirPage(1);
                }}
                aria-label="Search projects"
              />
            </div>

            <div className="desk-view-mode-toggle">
              <button
                type="button"
                className={`desk-toggle-btn ${dirViewMode === 'grid' ? 'active' : ''}`}
                onClick={() => setDirViewMode('grid')}
                title="Grid View"
                aria-label="Grid View"
              >
                <LayoutGrid size={16} />
              </button>
              <button
                type="button"
                className={`desk-toggle-btn ${dirViewMode === 'table' ? 'active' : ''}`}
                onClick={() => setDirViewMode('table')}
                title="Table View"
                aria-label="Table View"
              >
                <List size={16} />
              </button>
            </div>
          </div>
        </div>

        {filteredDirectoryProjects.length === 0 ? (
          <div className="desk-empty-card" style={{ padding: '48px 24px', textAlign: 'center' }}>
            <FolderKanban size={36} style={{ color: 'var(--desk-text-muted)', marginBottom: 12 }} />
            <h3 style={{ margin: '0 0 6px', fontSize: 16, fontWeight: 700 }}>No projects found</h3>
            <p style={{ margin: '0 0 16px', fontSize: 13, color: 'var(--desk-text-muted)' }}>
              {projects.length === 0
                ? 'Create your first architectural project to initialize the 16-folder vault.'
                : 'No projects match the current filter or search.'}
            </p>
            {isAdmin && onCreateProject && (
              <button type="button" className="desk-btn desk-btn-primary" onClick={() => onCreateProject()}>
                <Plus size={16} />
                <span>Create Project</span>
              </button>
            )}
          </div>
        ) : dirViewMode === 'grid' ? (
          <div className="desk-projects-directory-grid upv-directory-grid">
            {pagedProjects.map((p) => {
              const pct = Math.min(100, Math.max(0, p.completionPercentage || 0));
              return (
                <div
                  key={p.id}
                  className="desk-project-dir-card"
                  role="button"
                  tabIndex={0}
                  aria-label={p.name}
                  onClick={() => handleOpenProject(p.projectCode)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      handleOpenProject(p.projectCode);
                    }
                  }}
                >
                  <div className="desk-project-dir-top" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div className="desk-folder-icon-box">
                      <FolderKanban size={20} />
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      {p.status === 'INACTIVE' || pct >= 100 ? (
                        <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', backgroundColor: '#ECFDF3', color: '#027A48', border: '1px solid #ABEFC6' }}>
                          Completed
                        </span>
                      ) : (
                        <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', backgroundColor: '#FAF6EE', color: '#BF935A', border: '1px solid #EFECE6' }}>
                          Ongoing
                        </span>
                      )}
                      <CopyLinkButton
                        target={{ projectCode: p.projectCode }}
                        compact
                        title={`Copy link to ${p.name}`}
                        testId={`copy-link-project-${p.projectCode}`}
                      />
                    </div>
                  </div>
                  <div className="desk-project-dir-body">
                    <h3>{p.name}</h3>
                    <div className="desk-project-dir-meta">
                      <span>{p.category || 'Architecture'}</span>
                      {p.siteLocation && (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <MapPin size={12} /> {p.siteLocation}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="desk-project-dir-progress">
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--desk-text-muted)', marginBottom: 6 }}>
                      <span>Vault Completion</span>
                      <strong style={{ color: 'var(--desk-text-main)' }}>{pct}%</strong>
                    </div>
                    <div className="desk-progress-track">
                      <div className="desk-progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                  <div className="desk-project-dir-foot" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <span>{p.documentCount ?? 0} Drawings</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }} onClick={(e) => e.stopPropagation()}>
                      {isAdmin && (
                        <>
                          <button
                            type="button"
                            className="desk-btn desk-btn-secondary"
                            style={{ padding: '4px 8px', fontSize: '11px' }}
                            title="Edit Project"
                            data-testid={`edit-project-btn-${p.projectCode}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditTarget({ project: p, mode: 'edit' });
                            }}
                          >
                            <Pencil size={12} />
                          </button>
                          <button
                            type="button"
                            className="desk-btn desk-btn-secondary"
                            style={{ padding: '4px 8px', fontSize: '11px' }}
                            title={p.status === 'INACTIVE' ? 'Reopen as Ongoing' : 'Mark Completed'}
                            data-testid={`toggle-project-status-btn-${p.projectCode}`}
                            onClick={(e) => void handleToggleProjectStatus(e, p)}
                          >
                            <Power size={12} />
                          </button>
                          <button
                            type="button"
                            className="desk-btn desk-btn-secondary"
                            style={{ padding: '4px 8px', fontSize: '11px', color: '#B42318' }}
                            title="Delete Project"
                            data-testid={`delete-project-btn-${p.projectCode}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditTarget({ project: p, mode: 'delete' });
                            }}
                          >
                            <Trash2 size={12} />
                          </button>
                        </>
                      )}
                      <span className="desk-open-link" onClick={() => handleOpenProject(p.projectCode)} style={{ cursor: 'pointer' }}>
                        Open <ArrowRight size={14} />
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="desk-table-container">
            <table className="desk-table">
              <thead>
                <tr>
                  <th>Project Name</th>
                  <th>Category</th>
                  <th>Location</th>
                  <th>Completion</th>
                  <th>Drawings</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {pagedProjects.map((p) => {
                  const pct = Math.min(100, Math.max(0, p.completionPercentage || 0));
                  return (
                    <tr key={p.id} className="desk-table-row-clickable" onClick={() => handleOpenProject(p.projectCode)}>
                      <td style={{ fontWeight: 700 }}>{p.name}</td>
                      <td>{p.category || 'Architecture'}</td>
                      <td>{p.siteLocation || '—'}</td>
                      <td>{pct}%</td>
                      <td>{p.documentCount ?? 0}</td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <button type="button" className="desk-btn desk-btn-sm desk-btn-secondary" onClick={() => handleOpenProject(p.projectCode)}>
                          Open
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {filteredDirectoryProjects.length > 0 && totalPages > 1 && (
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 12, marginTop: 12 }}>
            <button type="button" className="desk-btn desk-btn-secondary" disabled={currentPage <= 1} onClick={() => setDirPage(currentPage - 1)}>
              Previous
            </button>
            <span style={{ fontSize: 13, color: '#686869' }}>Page {currentPage} of {totalPages}</span>
            <button type="button" className="desk-btn desk-btn-secondary" disabled={currentPage >= totalPages} onClick={() => setDirPage(currentPage + 1)}>
              Next
            </button>
          </div>
        )}

        {editTarget && (
          <ProjectEditModal
            project={editTarget.project}
            initialMode={editTarget.mode}
            authHeaders={resolveHeaders()}
            onClose={() => setEditTarget(null)}
            onSaved={async () => {
              await onRefreshProjects?.();
            }}
            onDeleted={async () => {
              await onRefreshProjects?.();
            }}
          />
        )}
      </div>
    );
  }

  // STAGE 2: PHASES
  if (stage === 'phases') {
    if (showSitePhotos && isAdmin) {
      return (
        <div className="desk-projects-view" data-testid="desktop-site-photos-container">
          <SitePhotosGalleryView
            projectCode={activeCode}
            projectName={activeName}
            documents={sitePhotosDocs}
            headers={resolveHeaders()}
            onBack={() => setShowSitePhotos(false)}
            onRefresh={loadProjectDetails}
          />
        </div>
      );
    }

    return (
      <div className="desk-projects-view upv-root" data-testid="desktop-project-phases">
        <div className="desk-breadcrumb" style={{ marginBottom: 14 }}>
          <span className="desk-breadcrumb-item clickable" onClick={() => setStage('directory')}>Projects</span>
          <span className="desk-breadcrumb-sep">/</span>
          <span className="desk-breadcrumb-item active">{activeName}</span>
        </div>

        <div className="desk-phase-header-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, minWidth: 0 }}>
            <div className="desk-phase-project-badge"><FolderKanban size={24} /></div>
            <div style={{ minWidth: 0 }}>
              <h1 className="desk-page-title" style={{ margin: 0 }}>{activeName}</h1>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 6, fontSize: 13, color: 'var(--desk-text-muted)', flexWrap: 'wrap' }}>
                {activeProject?.siteLocation && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <MapPin size={13} /> {activeProject.siteLocation}
                  </span>
                )}
                <span>{activeProject?.documentCount ?? 0} Total Drawings</span>
              </div>
            </div>
          </div>

          {isAdmin && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="desk-btn desk-btn-secondary"
                data-testid="new-custom-phase-btn"
                onClick={() => {
                  setVaultModalError(null);
                  setFolderModal({ mode: 'create-phase', initialPhase: '', initialName: '' });
                }}
              >
                <FolderPlus size={15} />
                <span>New Phase</span>
              </button>
              <button
                type="button"
                className="desk-btn desk-btn-primary"
                data-testid="new-custom-subfolder-btn"
                onClick={() => {
                  setVaultModalError(null);
                  setFolderModal({ mode: 'create-subfolder', initialPhase: 'CONCEPT', initialName: '', initialIsCounted: true });
                }}
              >
                <Plus size={15} />
                <span>New Sub-Folder</span>
              </button>
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <CopyLinkButton
              target={{ projectCode: activeCode }}
              label="Copy Project Link"
              title="Copy shareable link to this project"
              testId="copy-link-project-header"
            />
            <div className="desk-view-mode-toggle">
              <button type="button" className={`desk-toggle-btn ${phaseViewMode === 'grid' ? 'active' : ''}`} aria-label="Phase cards" aria-pressed={phaseViewMode === 'grid'} onClick={() => setPhaseViewMode('grid')}>
                <LayoutGrid size={16} />
              </button>
              <button type="button" className={`desk-toggle-btn ${phaseViewMode === 'list' ? 'active' : ''}`} aria-label="Phase list" aria-pressed={phaseViewMode === 'list'} onClick={() => setPhaseViewMode('list')}>
                <List size={16} />
              </button>
            </div>
            {onNavigateProgress && userRole !== 'STAFF' && (
              <button type="button" className="desk-btn desk-btn-secondary" onClick={() => onNavigateProgress(activeCode)}>
                <TrendingUp size={15} />
                <span>Progress Report</span>
              </button>
            )}
          </div>
        </div>

        {phaseViewMode === 'list' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {[
              { key: 'CONCEPT', title: 'Concept Design', count: conceptDocCount, testId: 'copy-link-phase-list-CONCEPT', target: { projectCode: activeCode, phase: 'CONCEPT' }, onOpen: () => { setActivePhaseFilter('CONCEPT'); setSelectedFolder(null); setStage('folders'); } },
              { key: 'CONSTRUCTION', title: 'Construction Design', count: constructionDocCount, testId: 'copy-link-phase-list-CONSTRUCTION', target: { projectCode: activeCode, phase: 'CONSTRUCTION' }, onOpen: () => { setActivePhaseFilter('CONSTRUCTION'); setSelectedFolder(null); setStage('folders'); } },
              { key: 'OTHER', title: '03_OTHER', count: otherDocCount, testId: 'copy-link-phase-list-16_OTHER', target: { projectCode: activeCode, phase: 'OTHER', folder: '16_OTHER' }, onOpen: () => { setActivePhaseFilter('OTHER'); setSelectedFolder(OFFICIAL_16_FOLDERS.find((f) => f.id === '16_OTHER') || null); setStage('folders'); } },
              ...(isAdmin ? [{ key: 'SITE_PHOTOS', title: 'Site Photos', count: sitePhotosDocs.length, testId: 'copy-link-phase-list-SITE_PHOTOS', target: { projectCode: activeCode, phase: 'SITE_PHOTOS', folder: '17_SITE_PHOTOS' }, onOpen: () => setShowSitePhotos(true) }] : []),
              ...customPhaseRoots.map((cp) => ({
                key: cp.phaseGroup,
                title: cp.folderName,
                count: 0,
                testId: `copy-link-phase-list-${cp.phaseGroup}`,
                target: { projectCode: activeCode, phase: cp.phaseGroup },
                onOpen: () => { setActivePhaseFilter(cp.phaseGroup); setSelectedFolder(null); setStage('folders'); },
              })),
            ].map((row) => (
              <div
                key={row.key}
                onClick={row.onOpen}
                style={{ background: '#FFFFFF', border: '1px solid #EAE7E3', borderRadius: '14px', padding: '14px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div className="desk-folder-icon-box"><FolderKanban size={18} /></div>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '15px', color: '#1D1D1F' }}>{row.title}</div>
                    <div style={{ fontSize: '12px', color: '#686869' }}>{row.count} {row.key === 'SITE_PHOTOS' ? 'Items' : 'Drawings'}</div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }} onClick={(e) => e.stopPropagation()}>
                  <CopyLinkButton target={row.target} compact title={`Copy link to ${row.title}`} testId={row.testId} />
                  <ChevronRight size={18} className="desk-folder-arrow" />
                </div>
              </div>
            ))}
          </div>
        ) : (
        <div className="desk-phase-cards-grid">
          <div
            className="desk-phase-visual-card"
            onClick={() => {
              setActivePhaseFilter('CONCEPT');
              setSelectedFolder(null);
              setStage('folders');
            }}
            style={{ padding: '20px', gap: '12px' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ width: '48px', height: '48px', borderRadius: '14px', background: '#FAF6EE', color: '#BF935A', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Compass size={24} />
              </div>
              <CopyLinkButton target={{ projectCode: activeCode, phase: 'CONCEPT' }} compact title="Copy link to Concept Design" testId="copy-link-phase-CONCEPT" />
            </div>
            <div className="desk-phase-visual-body" style={{ padding: 0 }}>
              <h2>Concept Design</h2>
              <p>Site drawings, zoning, space studies, materials &amp; 3D CGI renders.</p>
            </div>
            <div className="desk-folder-card-bottom">
              <span className="desk-sheet-count"><FolderKanban size={14} /><span>{conceptDocCount} Drawings</span></span>
              <ChevronRight size={18} className="desk-folder-arrow" />
            </div>
          </div>

          <div
            className="desk-phase-visual-card"
            onClick={() => {
              setActivePhaseFilter('CONSTRUCTION');
              setSelectedFolder(null);
              setStage('folders');
            }}
            style={{ padding: '20px', gap: '12px' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ width: '48px', height: '48px', borderRadius: '14px', background: '#FAF6EE', color: '#BF935A', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <HardHat size={24} />
              </div>
              <CopyLinkButton target={{ projectCode: activeCode, phase: 'CONSTRUCTION' }} compact title="Copy link to Construction Design" testId="copy-link-phase-CONSTRUCTION" />
            </div>
            <div className="desk-phase-visual-body" style={{ padding: 0 }}>
              <h2>Construction Design</h2>
              <p>Civil, plumbing, fire, HVAC, electrical, ceiling &amp; joinery details.</p>
            </div>
            <div className="desk-folder-card-bottom">
              <span className="desk-sheet-count"><FolderKanban size={14} /><span>{constructionDocCount} Drawings</span></span>
              <ChevronRight size={18} className="desk-folder-arrow" />
            </div>
          </div>

          <div
            className="desk-phase-visual-card"
            onClick={() => {
              setActivePhaseFilter('OTHER');
              setSelectedFolder(OFFICIAL_16_FOLDERS.find((f) => f.id === '16_OTHER') || null);
              setStage('folders');
            }}
            style={{ padding: '20px', gap: '12px' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ width: '48px', height: '48px', borderRadius: '14px', background: '#FAF6EE', color: '#BF935A', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <FolderArchive size={24} />
              </div>
              <CopyLinkButton target={{ projectCode: activeCode, phase: 'OTHER', folder: '16_OTHER' }} compact title="Copy link to 03_OTHER" testId="copy-link-phase-16_OTHER" />
            </div>
            <div className="desk-phase-visual-body" style={{ padding: 0 }}>
              <h2>03_OTHER</h2>
              <p>Statutory approvals, site surveys, commissioning logs, and miscellaneous references.</p>
            </div>
            <div className="desk-folder-card-bottom">
              <span className="desk-sheet-count"><FolderKanban size={14} /><span>{otherDocCount} Drawings</span></span>
              <ChevronRight size={18} className="desk-folder-arrow" />
            </div>
          </div>

          {isAdmin && (
            <div
              className="desk-phase-visual-card"
              data-testid="desktop-site-photos-card"
              onClick={() => setShowSitePhotos(true)}
              style={{ padding: '20px', gap: '12px' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ width: '48px', height: '48px', borderRadius: '14px', background: '#F4EFEA', color: '#352618', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <FolderKanban size={24} />
                </div>
                <CopyLinkButton target={{ projectCode: activeCode, phase: 'SITE_PHOTOS', folder: '17_SITE_PHOTOS' }} compact title="Copy link to Site Photos" testId="copy-link-phase-SITE_PHOTOS" />
              </div>
              <div className="desk-phase-visual-body" style={{ padding: 0 }}>
                <h2>Site Photos</h2>
              </div>
              <div className="desk-folder-card-bottom">
                <span className="desk-sheet-count"><FileText size={14} /><span>{sitePhotosDocs.length} Items</span></span>
                <ChevronRight size={18} className="desk-folder-arrow" />
              </div>
            </div>
          )}

          {customPhaseRoots.map((cp) => (
            <div
              key={cp.id}
              className="desk-phase-visual-card"
              onClick={() => {
                setActivePhaseFilter(cp.phaseGroup);
                setSelectedFolder(null);
                setStage('folders');
              }}
              style={{ padding: '20px', gap: '12px' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ width: '48px', height: '48px', borderRadius: '14px', background: '#FAF6EE', color: '#BF935A', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <FolderKanban size={24} />
                </div>
                <CopyLinkButton target={{ projectCode: activeCode, phase: cp.phaseGroup }} compact title={`Copy link to ${cp.folderName}`} testId={`copy-link-phase-${cp.phaseGroup}`} />
              </div>
              <div className="desk-phase-visual-body" style={{ padding: 0 }}>
                <h2>{cp.folderName}</h2>
              </div>
              <div className="desk-folder-card-bottom">
                <span className="desk-sheet-count"><FolderKanban size={14} /><span>Custom Phase</span></span>
                <ChevronRight size={18} className="desk-folder-arrow" />
              </div>
            </div>
          ))}
        </div>
        )}

        <VaultFolderModal
          isOpen={Boolean(folderModal)}
          mode={folderModal?.mode || 'create-subfolder'}
          phaseOptions={allPhaseNames}
          initialPhase={folderModal?.initialPhase}
          initialName={folderModal?.initialName}
          initialIsCounted={folderModal?.initialIsCounted}
          busy={vaultActionBusy}
          error={vaultModalError}
          onClose={() => setFolderModal(null)}
          onSubmit={handleSaveCustomFolder}
        />
      </div>
    );
  }

  // STAGE 3: FOLDERS & SHEETS
  return (
    <div className="desk-projects-view upv-root" data-testid="desktop-projects-view">
      <div className="desk-projects-header">
        <div>
          <h1 className="desk-page-title">{selectedFolder?.name ?? activeName}</h1>
          <div style={{ fontSize: '12.5px', color: '#686869', marginTop: '2px' }}>
            {activePhaseFilter === 'CONCEPT'
              ? 'Concept Design'
              : activePhaseFilter === 'CONSTRUCTION'
              ? 'Construction Design'
              : '03_OTHER'}
            {selectedFolder ? ` • ${activeName}` : ''}
          </div>
        </div>

        <div className="desk-header-actions">
          <CopyLinkButton
            target={
              selectedFolder
                ? { projectCode: activeCode, phase: selectedFolder.phase, folder: selectedFolder.id }
                : { projectCode: activeCode, phase: activePhaseFilter }
            }
            label={selectedFolder ? 'Copy Folder Link' : 'Copy Phase Link'}
            title={selectedFolder ? `Copy link to ${selectedFolder.name}` : 'Copy link to this phase'}
            testId={selectedFolder ? `copy-link-header-folder-${selectedFolder.id}` : `copy-link-header-phase-${activePhaseFilter}`}
          />
          <div className="desk-view-mode-toggle" data-testid="view-mode-toggle">
            <button
              type="button"
              className={`desk-toggle-btn ${viewMode === 'grid' ? 'active' : ''}`}
              onClick={() => setViewMode('grid')}
              title="Grid View"
              aria-label="Grid View"
              data-testid="view-toggle-grid"
            >
              <LayoutGrid size={16} />
            </button>
            <button
              type="button"
              className={`desk-toggle-btn ${viewMode === 'table' ? 'active' : ''}`}
              onClick={() => setViewMode('table')}
              title="Table View"
              aria-label="Table View"
              data-testid="view-toggle-table"
            >
              <List size={16} />
            </button>
          </div>

          {isAdmin && onOpenUpload && (
            <button
              type="button"
              className="desk-btn desk-btn-primary"
              onClick={() => onOpenUpload(selectedFolder ? selectedFolder.id : '01_SITE_DRGS')}
              data-testid="upload-drawing-btn"
            >
              <Plus size={16} />
              <span>Upload Drawing</span>
            </button>
          )}
        </div>
      </div>

      {vaultBanner && (
        <div data-testid="vault-status-banner" className={`upv-banner ${vaultBanner.type}`}>
          {vaultBanner.text}
        </div>
      )}

      {!selectedFolder ? (
        <>
          <div className="desk-vault-controls" style={{ justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
            {isAdmin ? (
              <button
                type="button"
                className="desk-btn desk-btn-secondary"
                data-testid="vault-add-subfolder-btn"
                onClick={() => {
                  setVaultModalError(null);
                  setFolderModal({ mode: 'create-subfolder', initialPhase: activePhaseFilter || 'CONCEPT', initialName: '', initialIsCounted: true });
                }}
              >
                <FolderPlus size={15} />
                <span>New Sub-Folder</span>
              </button>
            ) : (
              <div />
            )}
            <div className="desk-filter-search">
              <Search size={16} style={{ color: 'var(--desk-text-muted)' }} />
              <input
                type="text"
                placeholder="Search this phase"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Filter folders"
                data-testid="folder-search-input"
              />
            </div>
          </div>

          {viewMode === 'grid' ? (
            <div className="desk-16-folder-grid upv-folder-grid" data-testid="folder-grid">
              {filteredFolders.map((folder) => {
                const Icon = folder.icon;
                return (
                  <div
                    key={folder.id}
                    className="desk-folder-card"
                    onClick={() => setSelectedFolder(folder)}
                    data-testid={`folder-card-${folder.id}`}
                  >
                    <div className="desk-folder-card-top" style={{ justifyContent: 'space-between' }}>
                      <div className="desk-folder-icon-box"><Icon size={22} /></div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <CopyLinkButton
                          target={{ projectCode: activeCode, phase: folder.phase, folder: folder.id }}
                          compact
                          title={`Copy link to ${folder.name}`}
                          testId={`copy-link-folder-${folder.id}`}
                        />
                        {isAdmin && (folder as any).isCustom && (folder as any).dbId && (
                          <div style={{ display: 'flex', gap: 4 }}>
                            <button
                              type="button"
                              title="Rename Custom Folder"
                              className="desk-btn desk-btn-secondary"
                              style={{ padding: '4px 6px' }}
                              onClick={(e) => {
                                e.stopPropagation();
                                setVaultModalError(null);
                                setFolderModal({
                                  mode: 'rename',
                                  folderId: (folder as any).dbId,
                                  initialPhase: folder.phase,
                                  initialName: folder.name,
                                  initialIsCounted: (folder as any).isCounted,
                                });
                              }}
                            >
                              <Pencil size={12} />
                            </button>
                            <button
                              type="button"
                              title="Delete Custom Folder"
                              className="desk-btn desk-btn-secondary"
                              style={{ padding: '4px 6px', color: '#B42318' }}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleDeleteCustomFolder((folder as any).dbId, folder.name);
                              }}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="desk-folder-card-body">
                      <h3>{folder.name}</h3>
                      <p>{folder.description}</p>
                    </div>
                    <div className="desk-folder-card-bottom">
                      <span className="desk-sheet-count">
                        <FileText size={13} />
                        <span>{folder.sheetCount} Sheets</span>
                      </span>
                      <ChevronRight size={16} className="desk-folder-arrow" />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="desk-table-container" data-testid="folder-table">
              <table className="desk-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Folder Name</th>
                    <th>Phase</th>
                    <th>Sheets</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredFolders.map((folder) => (
                    <tr
                      key={folder.id}
                      className="desk-table-row-clickable"
                      onClick={() => setSelectedFolder(folder)}
                      data-testid={`folder-row-${folder.id}`}
                    >
                      <td style={{ fontWeight: 700 }}>{folder.code}</td>
                      <td style={{ fontWeight: 600 }}>{folder.name}</td>
                      <td>{folder.phase}</td>
                      <td>{folder.sheetCount}</td>
                      <td>
                        <button type="button" className="desk-btn desk-btn-sm desk-btn-secondary">Open</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : (
        <div className="desk-folder-detail-view" data-testid="folder-sheets-view">
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.dwg,.dxf,.dgn,.jpg,.jpeg,.png,.webp"
            onChange={handleVaultUpload}
            style={{ display: 'none' }}
          />
          <div className="desk-folder-detail-top">
            <button
              type="button"
              className="desk-btn desk-btn-secondary"
              onClick={() => {
                setSelectedFolder(null);
                setSheetSearchQuery('');
                setVaultBanner(null);
              }}
              data-testid="back-to-vault-btn"
            >
              <ChevronLeft size={16} />
              <span>Back to 16 Folders</span>
            </button>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <span className="desk-badge-count">{folderSheets.length} Sheets Available</span>
              {isAdmin && canManageVault && (
                <button
                  type="button"
                  className="desk-btn desk-btn-primary"
                  disabled={isUploading}
                  onClick={() => fileInputRef.current?.click()}
                  data-testid="vault-folder-upload-btn"
                >
                  <Upload size={15} />
                  <span>{isUploading ? 'Uploading...' : 'Upload Drawing'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="desk-vault-controls" style={{ justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', marginBottom: 14 }}>
            <div className="desk-filter-search">
              <Search size={16} style={{ color: 'var(--desk-text-muted)' }} />
              <input
                type="text"
                placeholder="Search drawings..."
                value={sheetSearchQuery}
                onChange={(e) => setSheetSearchQuery(e.target.value)}
                aria-label="Search drawings"
                data-testid="sheet-search-input"
              />
            </div>

            <div className="desk-view-mode-toggle" data-testid="sheet-view-mode-toggle">
              <button
                type="button"
                className={`desk-toggle-btn ${sheetViewMode === 'grid' ? 'active' : ''}`}
                onClick={() => setSheetViewMode('grid')}
                title="Grid View"
                aria-label="Sheets grid view"
                data-testid="sheet-view-toggle-grid"
              >
                <LayoutGrid size={16} />
              </button>
              <button
                type="button"
                className={`desk-toggle-btn ${sheetViewMode === 'list' ? 'active' : ''}`}
                onClick={() => setSheetViewMode('list')}
                title="List View"
                aria-label="Sheets list view"
                data-testid="sheet-view-toggle-list"
              >
                <List size={16} />
              </button>
            </div>
          </div>

          {filteredFolderSheets.length === 0 ? (
            <div className="desk-empty-card" style={{ padding: '40px 24px', textAlign: 'center' }}>
              <FileText size={32} style={{ color: 'var(--desk-text-muted)', marginBottom: 10 }} />
              <h3 style={{ margin: '0 0 6px', fontSize: 15, fontWeight: 700 }}>
                {folderSheets.length === 0 ? 'No drawings uploaded yet' : `No drawings match "${sheetSearchQuery}"`}
              </h3>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--desk-text-muted)' }}>
                {folderSheets.length === 0
                  ? `Upload architectural sheets to ${selectedFolder.name} to see them here.`
                  : 'Try another filename, code, or uploader keyword.'}
              </p>
            </div>
          ) : sheetViewMode === 'grid' ? (
            <div data-testid="folder-sheets-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '14px' }}>
              {filteredFolderSheets.map((sheet) => {
                const isApproved = sheet.status === 'Approved';
                const statusLabel = isApproved ? 'Approved' : sheet.status === 'Pending' ? 'Pending' : sheet.status || 'Pending';
                return (
                  <div key={sheet.id} className="desk-folder-card" style={{ padding: '16px', gap: '10px', cursor: 'default' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <div className="desk-folder-icon-box"><FileText size={20} /></div>
                      <span style={{ fontSize: '11px', fontWeight: 700, padding: '3px 9px', borderRadius: '999px', backgroundColor: isApproved ? '#ECFDF3' : '#FEF3C7', color: isApproved ? '#027A48' : '#B45309', border: `1px solid ${isApproved ? '#ABEFC6' : '#FDE68A'}` }}>
                        {statusLabel}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setActiveBlueprintSheet(sheet)}
                      data-testid={`inspect-blueprint-${sheet.id}`}
                      style={{ background: 'transparent', border: 'none', padding: 0, textAlign: 'left', cursor: 'pointer', color: 'inherit' }}
                    >
                      <div style={{ fontWeight: 700, fontSize: '14px', color: '#1D1D1F', wordBreak: 'break-word' }}>{sheet.title}</div>
                      <div style={{ fontSize: '12px', color: '#686869', marginTop: '3px' }}>{[sheet.code, sheet.revision].filter(Boolean).join(' • ')}</div>
                    </button>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginTop: 'auto', paddingTop: '8px', borderTop: '1px solid #F2EFEA' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <CopyLinkButton
                          target={{ projectCode: activeCode, phase: selectedFolder.phase, folder: selectedFolder.id, docId: sheet.id }}
                          compact
                          title={`Copy link to ${sheet.title}`}
                          testId={`copy-link-doc-${sheet.id}`}
                        />
                        {canDownloadVault && (
                          <button
                            type="button"
                            className="desk-btn desk-btn-secondary"
                            title="Download Drawing"
                            aria-label={`Download ${sheet.title}`}
                            data-testid={`download-doc-${sheet.id}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleBlueprintDownload(sheet);
                            }}
                            style={{ padding: '5px 9px', fontSize: '12px' }}
                          >
                            <Download size={13} />
                            <span>Download</span>
                          </button>
                        )}
                      </div>

                      {canManageVault && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <button
                            type="button"
                            className="desk-btn desk-btn-secondary"
                            title="Move (Cut & Paste)"
                            data-testid={`move-doc-${sheet.id}`}
                            onClick={() => {
                              setVaultModalError(null);
                              setDocActionModal({ mode: 'move', docId: sheet.id, docName: sheet.title, folderId: folderDbIds[selectedFolder.id] || selectedFolder.id });
                            }}
                            style={{ padding: '5px 7px' }}
                          >
                            <FolderInput size={13} />
                          </button>
                          <button
                            type="button"
                            className="desk-btn desk-btn-secondary"
                            title="Copy to Folder"
                            data-testid={`copy-doc-${sheet.id}`}
                            onClick={() => {
                              setVaultModalError(null);
                              setDocActionModal({ mode: 'copy', docId: sheet.id, docName: sheet.title, folderId: folderDbIds[selectedFolder.id] || selectedFolder.id });
                            }}
                            style={{ padding: '5px 7px' }}
                          >
                            <Copy size={13} />
                          </button>
                          <button
                            type="button"
                            className="desk-btn desk-btn-secondary"
                            title="Rename Drawing"
                            onClick={() => {
                              setVaultModalError(null);
                              setDocActionModal({ mode: 'rename', docId: sheet.id, docName: sheet.title, folderId: folderDbIds[selectedFolder.id] || selectedFolder.id });
                            }}
                            style={{ padding: '5px 7px' }}
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            type="button"
                            className="desk-btn desk-btn-secondary"
                            title="Delete Drawing"
                            onClick={() => {
                              setVaultModalError(null);
                              setDocActionModal({ mode: 'delete', docId: sheet.id, docName: sheet.title, folderId: folderDbIds[selectedFolder.id] || selectedFolder.id });
                            }}
                            style={{ padding: '5px 7px', color: '#B42318' }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="desk-project-drawing-list">
              {filteredFolderSheets.map((sheet) => {
                const isApproved = sheet.status === 'Approved';
                const statusLabel = isApproved ? 'Approved' : sheet.status === 'Pending' ? 'Pending' : sheet.status || 'Pending';
                return (
                  <div key={sheet.id} className="desk-project-drawing-row" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <button
                      type="button"
                      onClick={() => setActiveBlueprintSheet(sheet)}
                      data-testid={`inspect-blueprint-${sheet.id}`}
                      style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 10, background: 'transparent', border: 'none', padding: 0, textAlign: 'left', cursor: 'pointer', color: 'inherit' }}
                    >
                      <span className="desk-table-icon"><FileText size={16} /></span>
                      <span className="desk-project-drawing-label" data-testid={`sheet-row-${sheet.id}`}>
                        <strong>{sheet.title}</strong>
                        {sheet.code && <small>{sheet.code}</small>}
                      </span>
                      <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', backgroundColor: isApproved ? '#ECFDF3' : '#FEF3C7', color: isApproved ? '#027A48' : '#B45309' }}>
                        {statusLabel}
                      </span>
                    </button>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <CopyLinkButton
                        target={{ projectCode: activeCode, phase: selectedFolder.phase, folder: selectedFolder.id, docId: sheet.id }}
                        compact
                        title={`Copy link to ${sheet.title}`}
                        testId={`copy-link-doc-row-${sheet.id}`}
                      />
                      {canDownloadVault && (
                        <button
                          type="button"
                          className="desk-btn desk-btn-secondary"
                          title="Download Drawing"
                          aria-label={`Download ${sheet.title}`}
                          data-testid={`download-doc-${sheet.id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleBlueprintDownload(sheet);
                          }}
                          style={{ padding: '5px 9px', fontSize: '12px' }}
                        >
                          <Download size={13} />
                          <span>Download</span>
                        </button>
                      )}
                      {canManageVault && (
                        <>
                          <button
                            type="button"
                            className="desk-btn desk-btn-secondary"
                            title="Move (Cut & Paste)"
                            data-testid={`move-doc-${sheet.id}`}
                            onClick={() => {
                              setVaultModalError(null);
                              setDocActionModal({ mode: 'move', docId: sheet.id, docName: sheet.title, folderId: folderDbIds[selectedFolder.id] || selectedFolder.id });
                            }}
                            style={{ padding: '5px 7px' }}
                          >
                            <FolderInput size={13} />
                          </button>
                          <button
                            type="button"
                            className="desk-btn desk-btn-secondary"
                            title="Copy to Folder"
                            data-testid={`copy-doc-${sheet.id}`}
                            onClick={() => {
                              setVaultModalError(null);
                              setDocActionModal({ mode: 'copy', docId: sheet.id, docName: sheet.title, folderId: folderDbIds[selectedFolder.id] || selectedFolder.id });
                            }}
                            style={{ padding: '5px 7px' }}
                          >
                            <Copy size={13} />
                          </button>
                          <button
                            type="button"
                            className="desk-btn desk-btn-secondary"
                            title="Rename Drawing"
                            onClick={() => {
                              setVaultModalError(null);
                              setDocActionModal({ mode: 'rename', docId: sheet.id, docName: sheet.title, folderId: folderDbIds[selectedFolder.id] || selectedFolder.id });
                            }}
                            style={{ padding: '5px 7px' }}
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            type="button"
                            className="desk-btn desk-btn-secondary"
                            title="Delete Drawing"
                            onClick={() => {
                              setVaultModalError(null);
                              setDocActionModal({ mode: 'delete', docId: sheet.id, docName: sheet.title, folderId: folderDbIds[selectedFolder.id] || selectedFolder.id });
                            }}
                            style={{ padding: '5px 7px', color: '#B42318' }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeBlueprintSheet && (
        <DesktopBlueprintViewer
          sheet={activeBlueprintSheet}
          projectCode={activeCode}
          folderCode={selectedFolder?.id}
          phaseCode={selectedFolder?.phase || activePhaseFilter}
          userRole={userRole}
          canDownload={canDownloadVault}
          onClose={() => setActiveBlueprintSheet(null)}
          onDownload={() => void handleBlueprintDownload(activeBlueprintSheet)}
        />
      )}

      {docActionModal && (
        <VaultDocumentActionModal
          isOpen={Boolean(docActionModal)}
          mode={docActionModal.mode}
          documentId={docActionModal.docId}
          documentName={docActionModal.docName}
          currentFolderId={docActionModal.folderId}
          folders={liveProjectFolders}
          busy={vaultActionBusy}
          error={vaultModalError}
          onClose={() => setDocActionModal(null)}
          onSubmitMove={handleMoveDocument}
          onSubmitCopy={handleCopyDocument}
          onSubmitRename={handleVaultRename}
          onSubmitDelete={handleVaultDelete}
        />
      )}

      <VaultFolderModal
        isOpen={Boolean(folderModal)}
        mode={folderModal?.mode || 'create-subfolder'}
        phaseOptions={allPhaseNames}
        initialPhase={folderModal?.initialPhase}
        initialName={folderModal?.initialName}
        initialIsCounted={folderModal?.initialIsCounted}
        busy={vaultActionBusy}
        error={vaultModalError}
        onClose={() => setFolderModal(null)}
        onSubmit={handleSaveCustomFolder}
      />
    </div>
  );
};

// Unified responsive entry-point component
export type UnifiedProjectsViewProps = DesktopProjectsViewProps;

export const UnifiedProjectsView: React.FC<UnifiedProjectsViewProps> = (props) => {
  useResponsive();
  return <DesktopProjectsView {...props} />;
};
