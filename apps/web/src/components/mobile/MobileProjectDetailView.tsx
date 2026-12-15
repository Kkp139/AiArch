import React, { useState, useEffect, useCallback } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Search,
  Layers,
  HardHat,
  FileText,
  Compass,
  Box,
  Palette,
  Eye,
  Flame,
  Wind,
  Grid,
  Zap,
  FolderKanban,
  FolderArchive,
  FolderPlus,
  Plus,
  Pencil,
  Trash2,
  TrendingUp,
  LucideIcon,
} from 'lucide-react';
import { ProjectSummary } from '../../App';
import { UserRole } from '../../context/AuthContext';
import { MobileViewToggle } from './MobileViewToggle';
import { AuthHeadersInput, resolveAuthHeaders } from './mobileAuth';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import { VaultFolderModal, type VaultFolderTarget } from '../shared/VaultActionModals';
import { SitePhotosGalleryView, type SitePhotoDocItem } from '../shared/SitePhotosGalleryView';
import { CopyLinkButton } from '../shared/CopyLinkButton';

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

interface FolderDefinition {
  categoryCode: string;
  name: string;
  icon: LucideIcon;
}

// 6 Official Concept Folders
const CONCEPT_FOLDERS: FolderDefinition[] = [
  { categoryCode: '01_SITE_DRGS', name: 'Site Drawings', icon: Compass },
  { categoryCode: '02_ZONING_PLANNING', name: 'Zoning / Planning', icon: Layers },
  { categoryCode: '03_SPACE_OBJECT_DESIGN', name: 'Space / Object Design', icon: Box },
  { categoryCode: '04_COMPLETE_SET_DRGS', name: 'Complete Set of Drawings', icon: FolderKanban },
  { categoryCode: '05_MATERIAL_SELECTION', name: 'Material Selection', icon: Palette },
  { categoryCode: '06_3D_IMAGES', name: '3D Images', icon: Eye },
];

// 9 Official Construction Folders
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

// 16th Canonical Folder: 03_OTHER (16_OTHER in Prisma)
const OTHER_FOLDERS: FolderDefinition[] = [
  { categoryCode: '16_OTHER', name: '03_OTHER', icon: FolderArchive },
];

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
  const [conceptExpanded, setConceptExpanded] = useState(true);
  const [constructionExpanded, setConstructionExpanded] = useState(true);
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
    fetchVaultCounts();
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
      {/* Subpage Header & Breadcrumb */}
      <div className="figma-subpage-header">
        <div className="figma-breadcrumbs" style={{ flexWrap: 'wrap', wordBreak: 'break-word' }}>
          <span className="figma-breadcrumb-link" onClick={onBack}>
            Projects
          </span>
          <span className="figma-breadcrumb-sep">&gt;</span>
          <span className="active" style={{ wordBreak: 'break-word' }}>{project.name}</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
          <button type="button" className="figma-back-btn" onClick={goBack} aria-label={selectedPhase ? 'Back to project overview' : 'Back to projects'}>
            <ChevronLeft size={24} />
          </button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2
              style={{
                fontSize: '20px',
                fontWeight: 800,
                margin: 0,
                color: '#0C0C0D',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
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
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '6px 10px',
                borderRadius: '8px',
                border: '1px solid #E5DFD5',
                background: '#FFFFFF',
                color: '#352618',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <TrendingUp size={13} />
              <span>Progress Report</span>
            </button>
          )}
        </div>

        {/* Search & Toggle Bar */}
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

          <MobileViewToggle viewMode={viewMode} onViewModeChange={(mode) => {
            setSelectedPhase(null);
            setViewMode(mode);
          }} />
        </div>

        {isAdmin && (
          <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
            <button
              type="button"
              onClick={() => {
                setFolderError(null);
                setFolderModal({ mode: 'create-phase', initialPhase: '', initialName: '' });
              }}
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                padding: '9px 10px',
                borderRadius: '10px',
                border: '1px solid #E5DFD5',
                background: '#FFFFFF',
                color: '#352618',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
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
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                padding: '9px 10px',
                borderRadius: '10px',
                border: 'none',
                background: '#352618',
                color: '#FFFFFF',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <Plus size={14} /> New Sub-Folder
            </button>
          </div>
        )}

        {folderBanner && (
          <div
            style={{
              marginTop: '10px',
              padding: '9px 12px',
              borderRadius: '10px',
              fontSize: '12px',
              fontWeight: 600,
              background: folderBanner.type === 'success' ? '#ECFDF3' : '#FEF3F2',
              color: folderBanner.type === 'success' ? '#027A48' : '#B42318',
              border: `1px solid ${folderBanner.type === 'success' ? '#ABEFC6' : '#FECDCA'}`,
            }}
          >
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
              onClick={() => {
                setConceptExpanded(true);
                setSelectedPhase('concept');
              }}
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
              onClick={() => {
                setConstructionExpanded(true);
                setSelectedPhase('construction');
              }}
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
              const subFoldersCount = cf.isPhaseRoot
                ? liveFolders.filter((sub) => !sub.isPhaseRoot && sub.phaseGroup.toUpperCase() === cf.phaseGroup.toUpperCase()).length
                : 0;
              const phaseDrawingsCount = cf.isPhaseRoot
                ? (folderCounts[cf.categoryCode.toUpperCase()] ?? 0) +
                  liveFolders
                    .filter((sub) => !sub.isPhaseRoot && sub.phaseGroup.toUpperCase() === cf.phaseGroup.toUpperCase())
                    .reduce((acc, sub) => acc + (folderCounts[sub.categoryCode.toUpperCase()] ?? 0), 0)
                : folderCounts[cf.categoryCode.toUpperCase()] ?? 0;
              return (
              <div
                key={cf.id}
                style={{
                  position: 'relative',
                  background: '#FFFFFF',
                  borderRadius: '16px',
                  padding: '14px',
                  border: '1px solid #EAE5DD',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ width: '40px', height: '40px', borderRadius: '12px', background: '#F4EFEA', color: '#352618', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <FolderKanban size={20} aria-hidden="true" />
                  </div>
                  <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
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
                  {isAdmin && (
                    <div style={{ display: 'flex', gap: '4px' }}>
                      <button
                        type="button"
                        aria-label={`Rename ${cf.folderName}`}
                        disabled={folderBusy}
                        onClick={() => {
                          setFolderError(null);
                          setFolderModal({
                            mode: 'rename',
                            folderId: cf.id,
                            initialName: cf.folderName,
                            initialPhase: cf.phaseGroup,
                            initialIsCounted: cf.isCounted !== false,
                          });
                        }}
                        style={{ padding: '4px', borderRadius: '6px', border: '1px solid #E5DFD5', background: '#FAF8F5', color: '#352618', cursor: 'pointer', opacity: folderBusy ? 0.5 : 1 }}
                      >
                        <Pencil size={12} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${cf.folderName}`}
                        disabled={folderBusy}
                        onClick={() => void handleDeleteCustomFolder(cf)}
                        style={{ padding: '4px', borderRadius: '6px', border: '1px solid #FECDCA', background: '#FEF3F2', color: '#B42318', cursor: 'pointer', opacity: folderBusy ? 0.5 : 1 }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (cf.isPhaseRoot) {
                      setSelectedPhase(cf.phaseGroup);
                    } else {
                      onSelectCategory('other', cf.folderName, cf.categoryCode, cf.phaseGroup);
                    }
                  }}
                  style={{ border: 'none', background: 'transparent', padding: 0, textAlign: 'left', cursor: 'pointer' }}
                >
                  <strong style={{ display: 'block', fontSize: '13.5px', color: '#1D1D1F' }}>{cf.folderName}</strong>
                  <span style={{ fontSize: '11.5px', color: '#686869' }}>
                    {cf.isPhaseRoot
                      ? `${phaseDrawingsCount} Drawings • ${subFoldersCount} Folders`
                      : `${phaseDrawingsCount} Drawings`}
                  </span>
                </button>
              </div>
              );
            })}
        </div>
      ) : !hasMatchingFolders ? (
        <div style={{ textAlign: 'center', padding: '56px 20px', color: '#686869' }}>
          <FolderKanban size={40} color="#BF935A" style={{ margin: '0 auto 12px auto', opacity: 0.7 }} />
          <h4 style={{ margin: '0 0 6px 0', fontSize: '16px', fontWeight: 700, color: '#0C0C0D' }}>
            No folders match "{searchQuery}"
          </h4>
          <p style={{ margin: 0, fontSize: '13px', color: '#686869' }}>
            Try another keyword across Concept, Construction, or 03_OTHER folders.
          </p>
        </div>
      ) : viewMode === 'grid' ? (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: '12px',
            padding: '0 16px 100px',
            boxSizing: 'border-box',
          }}
        >
          {sitePhotosMatches && (
            <button
              type="button"
              data-testid="mobile-site-photos-card"
              onClick={() => setShowSitePhotos(true)}
              style={{
                background: '#FFFFFF',
                borderRadius: '18px',
                padding: '16px 14px',
                border: '1px solid rgba(0, 0, 0, 0.06)',
                boxShadow: '0 2px 10px rgba(0,0,0,0.03)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                gap: '10px',
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <div
                style={{
                  width: '42px',
                  height: '42px',
                  borderRadius: '12px',
                  background: '#352618',
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <FolderKanban size={20} />
              </div>
              <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0C0C0D', lineHeight: 1.3 }}>
                Site Photos
              </div>
              <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#686869', marginTop: 'auto' }}>
                {sitePhotosDocs.length} Items
              </div>
            </button>
          )}
          {[
            ...conceptFiltered.map((folder) => ({ folder, phase: 'concept' as const })),
            ...constructionFiltered.map((folder) => ({ folder, phase: 'construction' as const })),
            ...otherFiltered.map((folder) => ({ folder, phase: 'other' as const })),
          ].map(({ folder, phase }) => {
            const Icon = folder.icon;
            const count = getCountForFolder(folder);
            return (
              <div key={folder.categoryCode} style={{ position: 'relative' }}>
                <button
                  type="button"
                  onClick={() => onSelectCategory(phase, folder.name, folder.categoryCode, phase.toUpperCase())}
                  style={{
                    width: '100%',
                    height: '100%',
                    background: '#FFFFFF',
                    borderRadius: '18px',
                    padding: '16px 14px',
                    border: '1px solid rgba(0, 0, 0, 0.06)',
                    boxShadow: '0 2px 10px rgba(0,0,0,0.03)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: '10px',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <div
                    style={{
                      width: '42px',
                      height: '42px',
                      borderRadius: '12px',
                      background: '#352618',
                      color: '#FFFFFF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Icon size={20} />
                  </div>
                  <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0C0C0D', lineHeight: 1.3, wordBreak: 'break-word' }}>
                    {folder.name}
                  </div>
                  <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#686869', marginTop: 'auto' }}>
                    {count} {count === 1 ? 'file' : 'files'}
                  </div>
                </button>
                <div style={{ position: 'absolute', top: '12px', right: '12px' }}>
                  <CopyLinkButton
                    target={{
                      projectCode: project.projectCode,
                      phase: phase.toUpperCase(),
                      folder: folder.categoryCode,
                    }}
                    compact
                    title={`Copy link to ${folder.name}`}
                    testId={`mobile-copy-link-folder-${folder.categoryCode}`}
                  />
                </div>
              </div>
            );
          })}
          {customFoldersFiltered.map((cf) => {
            const count = folderCounts[cf.categoryCode.toUpperCase()] ?? 0;
            const phaseArg =
              cf.phaseGroup.toUpperCase() === 'CONCEPT'
                ? 'concept'
                : cf.phaseGroup.toUpperCase() === 'CONSTRUCTION'
                  ? 'construction'
                  : 'other';
            return (
              <div
                key={cf.id}
                style={{
                  background: '#FFFFFF',
                  borderRadius: '18px',
                  padding: '16px 14px',
                  border: '1px solid rgba(0, 0, 0, 0.06)',
                  boxShadow: '0 2px 10px rgba(0,0,0,0.03)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div
                    style={{
                      width: '42px',
                      height: '42px',
                      borderRadius: '12px',
                      background: '#352618',
                      color: '#FFFFFF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <FolderKanban size={20} />
                  </div>
                  <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                    <CopyLinkButton
                      target={{
                        projectCode: project.projectCode,
                        phase: cf.phaseGroup,
                        folder: cf.categoryCode,
                      }}
                      compact
                      title={`Copy link to ${cf.folderName}`}
                      testId={`mobile-copy-link-folder-${cf.categoryCode}`}
                    />
                  {isAdmin && (
                    <div style={{ display: 'flex', gap: '4px' }}>
                      <button
                        type="button"
                        aria-label={`Rename ${cf.folderName}`}
                        disabled={folderBusy}
                        onClick={() => {
                          setFolderError(null);
                          setFolderModal({
                            mode: 'rename',
                            folderId: cf.id,
                            initialName: cf.folderName,
                            initialPhase: cf.phaseGroup,
                            initialIsCounted: cf.isCounted !== false,
                          });
                        }}
                        style={{ padding: '4px', borderRadius: '6px', border: '1px solid #E5DFD5', background: '#FAF8F5', color: '#352618', cursor: 'pointer', opacity: folderBusy ? 0.5 : 1 }}
                      >
                        <Pencil size={12} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${cf.folderName}`}
                        disabled={folderBusy}
                        onClick={() => void handleDeleteCustomFolder(cf)}
                        style={{ padding: '4px', borderRadius: '6px', border: '1px solid #FECDCA', background: '#FEF3F2', color: '#B42318', cursor: 'pointer', opacity: folderBusy ? 0.5 : 1 }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (cf.isPhaseRoot) {
                      setSelectedPhase(cf.phaseGroup);
                    } else {
                      onSelectCategory(phaseArg, cf.folderName, cf.categoryCode, cf.phaseGroup);
                    }
                  }}
                  style={{ border: 'none', background: 'transparent', padding: 0, textAlign: 'left', cursor: 'pointer' }}
                >
                  <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0C0C0D', lineHeight: 1.3, wordBreak: 'break-word' }}>
                    {cf.folderName}
                  </div>
                  <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#686869', marginTop: '4px' }}>
                    {count} {count === 1 ? 'file' : 'files'}
                  </div>
                </button>
              </div>
            );
          })}
          {selectedPhaseUpper &&
            customPhaseRootKeys.has(selectedPhaseUpper) &&
            customFoldersFiltered.length === 0 && (
              <div
                style={{
                  gridColumn: '1 / -1',
                  textAlign: 'center',
                  padding: '40px 16px',
                  background: '#FFFFFF',
                  borderRadius: '16px',
                  border: '1px solid #EAE5DD',
                }}
              >
                <FolderKanban size={32} color="#BF935A" style={{ margin: '0 auto 10px' }} />
                <div style={{ fontSize: '14px', fontWeight: 700, color: '#1D1D1F' }}>
                  No sub-folders in {selectedCustomPhaseName} yet
                </div>
                <div style={{ fontSize: '12px', color: '#686869', marginTop: '4px' }}>
                  {isAdmin ? 'Tap "+ New Sub-Folder" above to add folders inside this phase.' : 'Sub-folders added by Admin will appear here.'}
                </div>
              </div>
            )}
        </div>
      ) : (
        <div className="figma-project-list-container" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {sitePhotosMatches && (
            <div
              className="figma-project-list-row"
              data-testid="mobile-site-photos-card-list"
              onClick={() => setShowSitePhotos(true)}
              style={{
                width: '100%',
                background: '#FFFFFF',
                borderRadius: '16px',
                padding: '12px 14px',
                border: '1px solid rgba(0,0,0,0.05)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                cursor: 'pointer',
                textAlign: 'left',
                boxSizing: 'border-box',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                <div
                  style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '12px',
                    background: '#352618',
                    color: '#FFFFFF',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <FolderKanban size={19} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '15px', fontWeight: 700, color: '#0C0C0D' }}>Site Photos</div>
                  <div style={{ fontSize: '12px', color: '#686869', marginTop: '1px' }}>
                    {sitePhotosDocs.length} Items
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                <CopyLinkButton
                  target={{ projectCode: project.projectCode, phase: 'SITE_PHOTOS', folder: '17_SITE_PHOTOS' }}
                  compact
                  title="Copy link to Site Photos"
                  testId="mobile-copy-link-phase-list-SITE_PHOTOS"
                />
                <ChevronRight size={18} color="#979798" style={{ flexShrink: 0 }} />
              </div>
            </div>
          )}
          {([
            { phase: 'concept' as const, phaseKey: 'CONCEPT', label: 'Concept Design', folders: conceptFiltered, Icon: Layers },
            { phase: 'construction' as const, phaseKey: 'CONSTRUCTION', label: 'Construction Design', folders: constructionFiltered, Icon: HardHat },
            { phase: 'other' as const, phaseKey: 'OTHER', label: '03_OTHER', folders: otherFiltered, Icon: FolderArchive },
          ]).map((group) => {
            const groupCustom = customFoldersFiltered.filter(
              (cf) => cf.phaseGroup.toUpperCase() === group.phaseKey && !cf.isPhaseRoot,
            );
            const totalItemsInGroup = group.folders.length + groupCustom.length;
            if (totalItemsInGroup === 0) return null;
            const isExpanded = Boolean(searchQuery.trim()) || expandedListPhases[group.phase];
            const totalFiles =
              group.folders.reduce((sum, f) => sum + getCountForFolder(f), 0) +
              groupCustom.reduce((sum, cf) => sum + (folderCounts[cf.categoryCode.toUpperCase()] ?? 0), 0);
            const GroupIcon = group.Icon;
            const goBack = () => {
    if (selectedPhase) {
      setSelectedPhase(null);
      setSearchQuery('');
    } else {
      onBack();
    }
  };

  return (
              <section
                key={group.phase}
                className="mobile-project-folder-group"
                style={{
                  background: '#FFFFFF',
                  borderRadius: '16px',
                  padding: '12px 14px',
                  border: '1px solid rgba(0,0,0,0.05)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedListPhases((prev) => ({
                        ...prev,
                        [group.phase]: !prev[group.phase],
                      }))
                    }
                    style={{
                      flex: 1,
                      minWidth: 0,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '12px',
                      background: 'transparent',
                      border: 'none',
                      padding: '4px 0',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                      <div
                        style={{
                          width: '40px',
                          height: '40px',
                          borderRadius: '12px',
                          background: '#352618',
                          color: '#FFFFFF',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        <GroupIcon size={19} />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '15px', fontWeight: 700, color: '#0C0C0D' }}>{group.label}</div>
                        <div style={{ fontSize: '12px', color: '#686869', marginTop: '1px' }}>
                          {totalFiles} Drawings • {totalItemsInGroup} {totalItemsInGroup === 1 ? 'Folder' : 'Folders'}
                        </div>
                      </div>
                    </div>
                    {isExpanded ? <ChevronUp size={18} color="#352618" /> : <ChevronDown size={18} color="#686869" />}
                  </button>
                  <CopyLinkButton
                    target={{ projectCode: project.projectCode, phase: group.phaseKey }}
                    compact
                    title={`Copy link to ${group.label}`}
                    testId={`mobile-copy-link-phase-list-${group.phaseKey}`}
                  />
                </div>

                {isExpanded && (
                  <div style={{ marginTop: '10px', paddingTop: '8px', borderTop: '1px solid #F0F0F2', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {group.folders.map((folder) => {
                      const Icon = folder.icon;
                      const count = getCountForFolder(folder);
                      const goBack = () => {
    if (selectedPhase) {
      setSelectedPhase(null);
      setSearchQuery('');
    } else {
      onBack();
    }
  };

  return (
                        <div
                          key={folder.categoryCode}
                          className="figma-project-list-row"
                          onClick={() => onSelectCategory(group.phase, folder.name, folder.categoryCode, group.phaseKey)}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: 1 }}>
                            <div
                              style={{
                                width: '36px',
                                height: '36px',
                                borderRadius: '10px',
                                background: '#F4EFEA',
                                color: '#352618',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                              }}
                            >
                              <Icon size={17} />
                            </div>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0C0C0D', wordBreak: 'break-word' }}>
                                {folder.name}
                              </div>
                              <div style={{ fontSize: '11.5px', color: '#686869' }}>
                                {count} {count === 1 ? 'file' : 'files'}
                              </div>
                            </div>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                            <CopyLinkButton
                              target={{
                                projectCode: project.projectCode,
                                phase: group.phaseKey,
                                folder: folder.categoryCode,
                              }}
                              compact
                              title={`Copy link to ${folder.name}`}
                              testId={`mobile-copy-link-folder-row-${folder.categoryCode}`}
                            />
                            <ChevronRight size={18} color="#979798" style={{ flexShrink: 0 }} />
                          </div>
                        </div>
                      );
                    })}
                    {groupCustom.map((cf) => {
                      const count = folderCounts[cf.categoryCode.toUpperCase()] ?? 0;
                      const goBack = () => {
    if (selectedPhase) {
      setSelectedPhase(null);
      setSearchQuery('');
    } else {
      onBack();
    }
  };

  return (
                        <div
                          key={cf.id}
                          className="figma-project-list-row"
                          onClick={() => onSelectCategory(group.phase, cf.folderName, cf.categoryCode, cf.phaseGroup)}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: 1 }}>
                            <div
                              style={{
                                width: '36px',
                                height: '36px',
                                borderRadius: '10px',
                                background: '#F4EFEA',
                                color: '#352618',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                              }}
                            >
                              <FolderKanban size={17} />
                            </div>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0C0C0D', wordBreak: 'break-word' }}>
                                {cf.folderName}
                              </div>
                              <div style={{ fontSize: '11.5px', color: '#686869' }}>
                                {count} {count === 1 ? 'file' : 'files'}
                              </div>
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: '4px', alignItems: 'center', flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
                            <CopyLinkButton
                              target={{
                                projectCode: project.projectCode,
                                phase: group.phaseKey,
                                folder: cf.categoryCode,
                              }}
                              compact
                              title={`Copy link to ${cf.folderName}`}
                              testId={`mobile-copy-link-folder-row-${cf.categoryCode}`}
                            />
                          {isAdmin && (
                            <div style={{ display: 'flex', gap: '4px', marginRight: '4px' }}>
                              <button
                                type="button"
                                aria-label={`Rename ${cf.folderName}`}
                                onClick={() => {
                                  setFolderError(null);
                                  setFolderModal({
                                    mode: 'rename',
                                    folderId: cf.id,
                                    initialName: cf.folderName,
                                    initialPhase: cf.phaseGroup,
                                    initialIsCounted: cf.isCounted !== false,
                                  });
                                }}
                                style={{ padding: '4px', borderRadius: '6px', border: '1px solid #E5DFD5', background: '#FAF8F5', color: '#352618', cursor: 'pointer' }}
                              >
                                <Pencil size={12} />
                              </button>
                              <button
                                type="button"
                                aria-label={`Delete ${cf.folderName}`}
                                onClick={() => void handleDeleteCustomFolder(cf)}
                                style={{ padding: '4px', borderRadius: '6px', border: '1px solid #FECDCA', background: '#FEF3F2', color: '#B42318', cursor: 'pointer' }}
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          )}
                          </div>
                          <ChevronRight size={18} color="#979798" style={{ flexShrink: 0 }} />
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
          {customPhaseRoots
            .filter((phaseRoot) => {
              const subs = customFoldersFiltered.filter(
                (s) => !s.isPhaseRoot && s.phaseGroup.toUpperCase() === phaseRoot.phaseGroup.toUpperCase(),
              );
              return !searchQuery.trim() || phaseRoot.folderName.toLowerCase().includes(searchQuery.toLowerCase()) || subs.length > 0;
            })
            .map((phaseRoot) => {
              const phaseKey = `custom:${phaseRoot.phaseGroup.toUpperCase()}`;
              const subs = customFoldersFiltered.filter(
                (s) => !s.isPhaseRoot && s.phaseGroup.toUpperCase() === phaseRoot.phaseGroup.toUpperCase(),
              );
              const isExpanded = Boolean(searchQuery.trim()) || Boolean(expandedListPhases[phaseKey]);
              const totalFiles =
                (folderCounts[phaseRoot.categoryCode.toUpperCase()] ?? 0) +
                subs.reduce((sum, s) => sum + (folderCounts[s.categoryCode.toUpperCase()] ?? 0), 0);
              return (
                <section
                  key={phaseRoot.id}
                  className="mobile-project-folder-group"
                  style={{
                    background: '#FFFFFF',
                    borderRadius: '16px',
                    padding: '12px 14px',
                    border: '1px solid rgba(0,0,0,0.05)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedListPhases((prev) => ({
                          ...prev,
                          [phaseKey]: !prev[phaseKey],
                        }))
                      }
                      style={{
                        flex: 1,
                        minWidth: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        background: 'transparent',
                        border: 'none',
                        padding: '4px 0',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                        <div
                          style={{
                            width: '40px',
                            height: '40px',
                            borderRadius: '12px',
                            background: '#352618',
                            color: '#FFFFFF',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          <FolderKanban size={19} />
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: '15px', fontWeight: 700, color: '#0C0C0D', wordBreak: 'break-word' }}>
                            {phaseRoot.folderName}
                          </div>
                          <div style={{ fontSize: '12px', color: '#686869', marginTop: '1px' }}>
                            {totalFiles} Drawings • {subs.length} {subs.length === 1 ? 'Folder' : 'Folders'}
                          </div>
                        </div>
                      </div>
                      {isExpanded ? <ChevronUp size={18} color="#352618" /> : <ChevronDown size={18} color="#686869" />}
                    </button>
                    <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                      <CopyLinkButton
                        target={{ projectCode: project.projectCode, phase: phaseRoot.phaseGroup }}
                        compact
                        title={`Copy link to ${phaseRoot.folderName}`}
                        testId={`mobile-copy-link-phase-list-${phaseRoot.phaseGroup}`}
                      />
                    {isAdmin && (
                      <div style={{ display: 'flex', gap: '4px' }}>
                        <button
                          type="button"
                          aria-label={`Rename ${phaseRoot.folderName}`}
                          disabled={folderBusy}
                          onClick={() => {
                            setFolderError(null);
                            setFolderModal({
                              mode: 'rename',
                              folderId: phaseRoot.id,
                              initialName: phaseRoot.folderName,
                              initialPhase: phaseRoot.phaseGroup,
                              initialIsCounted: phaseRoot.isCounted !== false,
                            });
                          }}
                          style={{ padding: '6px', borderRadius: '8px', border: '1px solid #E5DFD5', background: '#FAF8F5', color: '#352618', cursor: 'pointer', opacity: folderBusy ? 0.5 : 1 }}
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${phaseRoot.folderName}`}
                          disabled={folderBusy}
                          onClick={() => void handleDeleteCustomFolder(phaseRoot)}
                          style={{ padding: '6px', borderRadius: '8px', border: '1px solid #FECDCA', background: '#FEF3F2', color: '#B42318', cursor: 'pointer', opacity: folderBusy ? 0.5 : 1 }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    )}
                    </div>
                  </div>
                  {isExpanded && (
                    <div style={{ marginTop: '10px', paddingTop: '8px', borderTop: '1px solid #F0F0F2', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {subs.length === 0 ? (
                        <div style={{ fontSize: '12px', color: '#686869', padding: '6px 4px' }}>
                          No sub-folders yet.{isAdmin ? ' Tap "+ New Sub-Folder" above to add one.' : ''}
                        </div>
                      ) : (
                        subs.map((cf) => {
                          const count = folderCounts[cf.categoryCode.toUpperCase()] ?? 0;
                          return (
                            <div
                              key={cf.id}
                              className="figma-project-list-row"
                              onClick={() => onSelectCategory('other', cf.folderName, cf.categoryCode, cf.phaseGroup)}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0, flex: 1 }}>
                                <div
                                  style={{
                                    width: '36px',
                                    height: '36px',
                                    borderRadius: '10px',
                                    background: '#F4EFEA',
                                    color: '#352618',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    flexShrink: 0,
                                  }}
                                >
                                  <FolderKanban size={17} />
                                </div>
                                <div style={{ minWidth: 0 }}>
                                  <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#0C0C0D', wordBreak: 'break-word' }}>
                                    {cf.folderName}
                                  </div>
                                  <div style={{ fontSize: '11.5px', color: '#686869' }}>
                                    {count} {count === 1 ? 'file' : 'files'}
                                  </div>
                                </div>
                              </div>
                              <div style={{ display: 'flex', gap: '4px', alignItems: 'center', flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
                                <CopyLinkButton
                                  target={{ projectCode: project.projectCode, phase: cf.phaseGroup, folder: cf.categoryCode }}
                                  compact
                                  title={`Copy link to ${cf.folderName}`}
                                  testId={`mobile-copy-link-folder-row-${cf.categoryCode}`}
                                />
                              {isAdmin && (
                                <div style={{ display: 'flex', gap: '4px', marginRight: '4px' }}>
                                  <button
                                    type="button"
                                    aria-label={`Rename ${cf.folderName}`}
                                    disabled={folderBusy}
                                    onClick={() => {
                                      setFolderError(null);
                                      setFolderModal({
                                        mode: 'rename',
                                        folderId: cf.id,
                                        initialName: cf.folderName,
                                        initialPhase: cf.phaseGroup,
                                        initialIsCounted: cf.isCounted !== false,
                                      });
                                    }}
                                    style={{ padding: '4px', borderRadius: '6px', border: '1px solid #E5DFD5', background: '#FAF8F5', color: '#352618', cursor: 'pointer', opacity: folderBusy ? 0.5 : 1 }}
                                  >
                                    <Pencil size={12} />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`Delete ${cf.folderName}`}
                                    disabled={folderBusy}
                                    onClick={() => void handleDeleteCustomFolder(cf)}
                                    style={{ padding: '4px', borderRadius: '6px', border: '1px solid #FECDCA', background: '#FEF3F2', color: '#B42318', cursor: 'pointer', opacity: folderBusy ? 0.5 : 1 }}
                                  >
                                    <Trash2 size={12} />
                                  </button>
                                </div>
                              )}
                              </div>
                              <ChevronRight size={18} color="#979798" style={{ flexShrink: 0 }} />
                            </div>
                          );
                        })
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
        phaseOptions={Array.from(
          new Set(['CONCEPT', 'CONSTRUCTION', 'OTHER', ...liveFolders.map((f) => f.phaseGroup)].filter(Boolean)),
        )}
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
