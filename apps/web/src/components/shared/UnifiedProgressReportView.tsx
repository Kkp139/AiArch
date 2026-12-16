import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  TrendingUp,
  CheckCircle2,
  FolderKanban,
  ShieldAlert,
  Loader2,
  Compass,
  HardHat,
  FolderArchive,
  RefreshCw,
  Search,
  Calendar,
  Target,
  Hourglass,
  Layers,
  ArrowRight,
  Clock,
} from 'lucide-react';
import { UserRole } from '../../context/AuthContext';
import type { ProjectSummary } from '../../App';
import { AuthHeadersInput, resolveAuthHeaders } from '../mobile/mobileAuth';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import { formatDateDDMMYYYY } from '../../utils/dateFormat';
import { OFFICIAL_16_FOLDERS } from './UnifiedProjectsView';
import { StaffReportsPanel } from './StaffReportsPanel';
import {
  derivePaymentProgressFromProject,
  PaymentProgressComparison,
  type PaymentProgressInfo,
} from './PaymentProgressComparison';
import './unified.css';

export interface ProgressCategoryItem {
  id: string;
  categoryCode: string;
  folderName: string;
  phaseGroup: 'CONCEPT' | 'CONSTRUCTION' | 'OTHER';
  fileCount: number;
  approvedCount?: number;
  completed: boolean;
  lastUpdated?: string | null;
}

export interface ProgressReportData {
  projectCode: string;
  projectName: string;
  overallPercentage: number;
  completedCount: number;
  pendingCount: number;
  totalCategories: number;
  updatedAt?: string | null;
  phases: {
    concept: { completed: number; total: number; percentage: number };
    construction: { completed: number; total: number; percentage: number };
    other: { completed: number; total: number; percentage: number };
  };
  categories: ProgressCategoryItem[];
  paymentProgress?: PaymentProgressInfo | null;
}

export interface UnifiedProgressReportViewProps {
  userRole: UserRole;
  projects?: ProjectSummary[];
  selectedProjectCode?: string;
  onSelectProject?: (projectCode: string) => void;
  onSelectProjectCode?: (code: string) => void;
  onOpenVault?: (
    projectCode: string,
    folderOrCategoryCode?: string,
    phaseGroup?: 'CONCEPT' | 'CONSTRUCTION' | 'OTHER',
    folderName?: string,
  ) => void;
  authHeaders?: Record<string, string> | (() => Record<string, string>);
  getAuthHeaders?: AuthHeadersInput;
  onBack?: () => void;
}

type PhaseFilter = 'ALL' | 'CONCEPT' | 'CONSTRUCTION' | 'OTHER';
type StatusFilter = 'ALL' | 'COMPLETED' | 'PENDING';

function normalizePhaseGroup(phase: string | undefined): 'CONCEPT' | 'CONSTRUCTION' | 'OTHER' {
  const upper = (phase || '').toUpperCase();
  if (upper.startsWith('CONCEPT')) return 'CONCEPT';
  if (upper.startsWith('CONSTRUCTION')) return 'CONSTRUCTION';
  return 'OTHER';
}

function formatUpdatedTimestamp(iso: string | null | undefined): string {
  return formatDateDDMMYYYY(iso);
}

export const UnifiedProgressReportView: React.FC<UnifiedProgressReportViewProps> = ({
  userRole,
  projects = [],
  selectedProjectCode,
  onSelectProject,
  onSelectProjectCode,
  onOpenVault,
  authHeaders,
  getAuthHeaders,
  onBack,
}) => {
  const isAdmin = userRole === 'ADMIN';
  const isRestricted = userRole !== 'ADMIN' && userRole !== 'CLIENT_LEADER';

  const [reportSection, setReportSection] = useState<'PROJECTS' | 'STAFF'>('PROJECTS');
  const [showProjectList, setShowProjectList] = useState<boolean>(
    projects.length > 0 && (!selectedProjectCode || selectedProjectCode === 'ALL'),
  );
  const [projectSearch, setProjectSearch] = useState('');
  const [activeCode, setActiveCode] = useState<string>(
    (selectedProjectCode && selectedProjectCode !== 'ALL' ? selectedProjectCode : '') ||
      projects[0]?.projectCode ||
      '',
  );
  const [report, setReport] = useState<ProgressReportData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showCategories, setShowCategories] = useState(false);
  const [phaseFilter, setPhaseFilter] = useState<PhaseFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [categorySearch, setCategorySearch] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const categoriesButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (showCategories) headingRef.current?.focus();
  }, [showCategories]);

  useEffect(() => {
    if (selectedProjectCode && selectedProjectCode !== 'ALL') {
      setActiveCode(selectedProjectCode);
    } else if (!activeCode && projects[0]?.projectCode) {
      setActiveCode(projects[0].projectCode);
    }
  }, [selectedProjectCode, projects, activeCode]);

  useEffect(() => {
    setPhaseFilter('ALL');
    setStatusFilter('ALL');
    setCategorySearch('');
  }, [activeCode]);

  const notifyProjectSelect = useCallback(
    (code: string) => {
      setActiveCode(code);
      onSelectProject?.(code);
      onSelectProjectCode?.(code);
    },
    [onSelectProject, onSelectProjectCode],
  );

  const buildReportFromVaultFolders = useCallback(
    (code: string, folders: any[]): ProgressReportData => {
      const proj = projects.find((p) => p.projectCode === code);
      const sourceList = folders.length > 0 ? folders : OFFICIAL_16_FOLDERS;
      const mapped: ProgressCategoryItem[] =
        folders.length > 0
          ? folders.map((f: any) => {
              const fileCount =
                typeof f.fileCount === 'number'
                  ? f.fileCount
                  : typeof f.documentCount === 'number'
                    ? f.documentCount
                    : Array.isArray(f.documents)
                      ? f.documents.length
                      : 0;
              const approvedCount = Array.isArray(f.documents)
                ? f.documents.filter((d: any) => d.isApprovedDrawing).length
                : 0;
              const latestDoc = f.documents?.[0];
              return {
                id: f.id || f.folderId || f.categoryCode,
                categoryCode: f.categoryCode,
                folderName: f.folderName,
                phaseGroup: normalizePhaseGroup(f.phaseGroup),
                fileCount,
                approvedCount,
                completed: fileCount > 0,
                lastUpdated: f.lastUpdatedAt || latestDoc?.createdAt || null,
              };
            })
          : sourceList.map((def: any) => ({
              id: def.id,
              categoryCode: def.id,
              folderName: def.name,
              phaseGroup: normalizePhaseGroup(def.phase),
              fileCount: 0,
              approvedCount: 0,
              completed: false,
              lastUpdated: null,
            }));

      const totalCategories = mapped.length || 16;
      const completedCount = mapped.filter((c) => c.completed).length;
      const conceptItems = mapped.filter((c) => c.phaseGroup === 'CONCEPT');
      const constructionItems = mapped.filter((c) => c.phaseGroup === 'CONSTRUCTION');
      const otherItems = mapped.filter((c) => c.phaseGroup === 'OTHER');

      const cDone = conceptItems.filter((c) => c.completed).length;
      const conDone = constructionItems.filter((c) => c.completed).length;
      const oDone = otherItems.filter((c) => c.completed).length;

      const cTotal = conceptItems.length || 6;
      const conTotal = constructionItems.length || 9;
      const oTotal = otherItems.length || 1;

      return {
        projectCode: code,
        projectName: proj?.name || code,
        overallPercentage: Math.round((completedCount / 16) * 100),
        completedCount,
        pendingCount: Math.max(0, totalCategories - completedCount),
        totalCategories,
        phases: {
          concept: { completed: cDone, total: cTotal, percentage: Math.round((cDone / cTotal) * 100) },
          construction: {
            completed: conDone,
            total: conTotal,
            percentage: Math.round((conDone / conTotal) * 100),
          },
          other: { completed: oDone, total: oTotal, percentage: Math.round((oDone / oTotal) * 100) },
        },
        categories: mapped,
        updatedAt: new Date().toISOString(),
        paymentProgress: derivePaymentProgressFromProject(proj, userRole),
      };
    },
    [projects, userRole],
  );

  const normalizeApiReport = useCallback(
    (raw: any, code: string): ProgressReportData => {
      const proj = projects.find((p) => p.projectCode === code);
      const rawCategories: any[] = Array.isArray(raw.categories) ? raw.categories : [];
      const categories: ProgressCategoryItem[] = rawCategories.map((cat) => {
        const fileCount = Number(cat.documentCount ?? cat.fileCount ?? 0);
        const completed =
          typeof cat.isPopulated === 'boolean'
            ? cat.isPopulated
            : typeof cat.completed === 'boolean'
              ? cat.completed
              : fileCount > 0;
        return {
          id: cat.folderId || cat.id || cat.categoryCode,
          categoryCode: cat.categoryCode,
          folderName: cat.folderName,
          phaseGroup: normalizePhaseGroup(cat.phaseGroup),
          fileCount,
          approvedCount: Number(cat.approvedCount || 0),
          completed,
          lastUpdated: cat.lastUpdatedAt ?? cat.lastUpdated ?? null,
        };
      });

      const totalCategories = Number(raw.totalCategories ?? (categories.length || 16));
      const completedCount = Number(
        raw.populatedCategories ?? raw.completedCount ?? categories.filter((c) => c.completed).length,
      );
      const pendingCount = Number(
        raw.pendingCategories ?? raw.pendingCount ?? Math.max(0, totalCategories - completedCount),
      );
      const overallPercentage = Number(
        raw.completionPercentage ??
          raw.overallPercentage ??
          (totalCategories > 0 ? Math.round((completedCount / totalCategories) * 100) : 0),
      );

      const pb = raw.phaseBreakdown || raw.phases || {};
      const mapPhase = (
        p: any,
        groupKey: 'CONCEPT' | 'CONSTRUCTION' | 'OTHER',
        defaultTotal: number,
      ) => {
        if (p && typeof p === 'object') {
          const total = Number(p.total ?? defaultTotal);
          const completed = Number(p.populated ?? p.completed ?? 0);
          const percentage = Number(
            p.percentage ?? (total > 0 ? Math.round((completed / total) * 100) : 0),
          );
          return { completed, total, percentage };
        }
        const items = categories.filter((c) => c.phaseGroup === groupKey);
        const total = items.length || defaultTotal;
        const completed = items.filter((c) => c.completed).length;
        return {
          completed,
          total,
          percentage: total > 0 ? Math.round((completed / total) * 100) : 0,
        };
      };

      const derivedPayment = derivePaymentProgressFromProject(proj, userRole);

      return {
        projectCode: raw.projectCode || code,
        projectName: raw.projectName || proj?.name || code,
        overallPercentage,
        completedCount,
        pendingCount,
        totalCategories,
        phases: {
          concept: mapPhase(pb.concept, 'CONCEPT', 6),
          construction: mapPhase(pb.construction, 'CONSTRUCTION', 9),
          other: mapPhase(pb.other, 'OTHER', 1),
        },
        categories,
        updatedAt: raw.lastUpdatedAt ?? raw.updatedAt ?? new Date().toISOString(),
        paymentProgress:
          proj && userRole !== 'ADMIN' && derivedPayment === null
            ? null
            : raw.paymentProgress ?? derivedPayment,
      };
    },
    [projects, userRole],
  );

  const loadReport = useCallback(
    async (signal: AbortSignal) => {
      if (!activeCode || activeCode === 'ALL' || isRestricted) {
        setReport(null);
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
        const reportRes = await fetch(
          `/api/projects/${encodeURIComponent(activeCode)}/progress-report`,
          { headers, signal },
        );
        if (reportRes.ok) {
          const data = await reportRes.json();
          if (signal.aborted) return;
          if (data && Array.isArray(data.categories)) {
            setReport(normalizeApiReport(data, activeCode));
          } else if (data && Array.isArray(data.folders)) {
            setReport(buildReportFromVaultFolders(activeCode, data.folders));
          } else {
            setReport(null);
          }
          return;
        }

        const vaultRes = await fetch(
          `/api/vault/projects/${encodeURIComponent(activeCode)}/documents`,
          { headers, signal },
        );
        if (vaultRes.ok) {
          const vaultData = await vaultRes.json();
          if (signal.aborted) return;
          setReport(buildReportFromVaultFolders(activeCode, vaultData.folders || []));
        } else if (!signal.aborted) {
          setReport(null);
          setError('Unable to load project progress report.');
        }
      } catch {
        if (!signal.aborted) {
          setReport(null);
          setError('Network error loading project progress report.');
        }
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    },
    [activeCode, isRestricted, authHeaders, getAuthHeaders, normalizeApiReport, buildReportFromVaultFolders],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadReport(controller.signal);
    return () => controller.abort();
  }, [loadReport, refreshTick]);

  useRealtimeSync(
    ['documents', 'projects', 'verification', 'payments'],
    () => {
      setRefreshTick((t) => t + 1);
    },
    !isRestricted,
  );

  const totalFilesCount = useMemo(() => {
    return (report?.categories ?? []).reduce((sum, c) => sum + (c.fileCount || 0), 0);
  }, [report]);

  const filteredCategories = useMemo(() => {
    const cats = report?.categories ?? [];
    const q = categorySearch.trim().toLowerCase();
    return cats.filter((cat) => {
      if (phaseFilter !== 'ALL' && cat.phaseGroup !== phaseFilter) return false;
      if (statusFilter === 'COMPLETED' && !cat.completed) return false;
      if (statusFilter === 'PENDING' && cat.completed) return false;
      if (
        q &&
        !cat.folderName.toLowerCase().includes(q) &&
        !cat.categoryCode.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [report, phaseFilter, statusFilter, categorySearch]);

  // Strict RBAC: Only Admin & Client Leader can access Reports
  if (isRestricted) {
    return (
      <div className="unified-pr-wrap" data-testid="progress-staff-restricted">
        <div className="unified-only-mobile">
          <div className="figma-subpage-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {onBack && (
                <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Back to dashboard">
                  <ChevronLeft size={24} />
                </button>
              )}
              <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0 }}>Progress Report</h2>
            </div>
          </div>
        </div>
        <div className="desk-restricted-card" style={{ margin: '24px auto' }}>
          <div className="desk-restricted-icon-box">
            <ShieldAlert size={36} color="#D92D20" />
          </div>
          <h2 className="desk-restricted-title">Progress Report Restricted</h2>
          <p className="desk-restricted-desc">
            Executive milestone progress reports are reserved for Studio Administrators and Client Leaders.
          </p>
        </div>
      </div>
    );
  }

  const currentReport = report?.projectCode === activeCode ? report : null;
  const pct = currentReport?.overallPercentage ?? 0;
  const ringRadius = 46;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference - (pct / 100) * ringCircumference;

  const phaseGroups = [
    { id: 'CONCEPT', label: 'Concept Design' },
    { id: 'CONSTRUCTION', label: 'Construction Design' },
    { id: 'OTHER', label: '03_OTHER' },
  ] as const;

  const handleOpenCategoryVault = (cat: ProgressCategoryItem) => {
    if (!onOpenVault || !currentReport) return;
    // Preserve Desktop (categoryCode) & Mobile (folderName, phaseGroup) call signatures
    const target = onBack ? cat.folderName : cat.categoryCode;
    onOpenVault(currentReport.projectCode, target, cat.phaseGroup, cat.folderName);
  };

  return (
    <div className="unified-pr-wrap" data-testid="unified-progress-report-view">
      {/* Mobile Header (<1024px) */}
      <div className="unified-only-mobile">
        <div className="figma-subpage-header">
          <div className="figma-breadcrumbs">
            <span className="figma-breadcrumb-link" onClick={onBack}>
              Home
            </span>
            <span className="figma-breadcrumb-sep">&gt;</span>
            <span className="active">{showCategories ? 'Categories' : 'Progress Report'}</span>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              marginBottom: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
              <button
                type="button"
                className="figma-back-btn"
                aria-label={showCategories ? 'Back to progress report' : 'Back to dashboard'}
                onClick={() => {
                  if (showCategories) {
                    setShowCategories(false);
                    requestAnimationFrame(() => categoriesButtonRef.current?.focus());
                  } else {
                    onBack?.();
                  }
                }}
              >
                <ChevronLeft size={24} />
              </button>
              <div style={{ minWidth: 0 }}>
                <h2
                  ref={headingRef}
                  tabIndex={-1}
                  style={{ fontSize: '20px', fontWeight: 800, margin: 0, color: '#0C0C0D' }}
                >
                  {showCategories ? 'Category Wise Progress' : 'Progress Report'}
                </h2>
                <div style={{ fontSize: '12px', color: '#686869' }}>
                  {showCategories ? currentReport?.projectName : '16-Folder Deliverable Tracking'}
                </div>
              </div>
            </div>

            {reportSection === 'PROJECTS' && !showProjectList && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                {projects.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowProjectList(true);
                      setShowCategories(false);
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '6px 10px',
                      borderRadius: '8px',
                      border: '1px solid #E5E7EB',
                      background: '#FFFFFF',
                      color: '#352618',
                      fontSize: '11.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    All Projects
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Refresh progress report"
                  disabled={loading}
                  onClick={() => setRefreshTick((t) => t + 1)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '6px 10px',
                    borderRadius: '8px',
                    border: '1px solid #E5E7EB',
                    background: '#FFFFFF',
                    color: '#352618',
                    fontSize: '11.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  <RefreshCw size={13} className={loading ? 'animate-spin' : undefined} />
                  <span>Refresh</span>
                </button>
              </div>
            )}
          </div>

          {isAdmin && !showCategories && (
            <div style={{ display: 'flex', gap: '6px', marginBottom: '10px', flexWrap: 'wrap' }}>
              {([
                { id: 'PROJECTS', label: 'Projects Reports' },
                { id: 'STAFF', label: 'Staff Reports' },
              ] as const).map((tab) => {
                const active = reportSection === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setReportSection(tab.id)}
                    style={{
                      padding: '7px 12px',
                      borderRadius: '10px',
                      border: active ? 'none' : '1px solid #E5E7EB',
                      background: active ? '#352618' : '#FFFFFF',
                      color: active ? '#FFFFFF' : '#4A4A4C',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Desktop Header (>=1024px) */}
      <div className="unified-only-desktop">
        <div
          className="desk-page-header"
          style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}
        >
          <div className="desk-pill-tabs" data-testid="reports-section-tabs">
            <button
              type="button"
              className={`desk-pill-tab ${reportSection === 'PROJECTS' ? 'active' : ''}`}
              onClick={() => setReportSection('PROJECTS')}
            >
              Projects Reports
            </button>
            {isAdmin && (
              <button
                type="button"
                className={`desk-pill-tab ${reportSection === 'STAFF' ? 'active' : ''}`}
                onClick={() => setReportSection('STAFF')}
              >
                Staff Reports
              </button>
            )}
          </div>

          {reportSection === 'PROJECTS' && !showProjectList && (
            <div className="desk-header-actions">
              {showCategories && (
                <button
                  type="button"
                  className="desk-btn desk-btn-secondary"
                  onClick={() => setShowCategories(false)}
                >
                  <ChevronLeft size={15} />
                  <span>Overview</span>
                </button>
              )}
              {projects.length > 0 && (
                <button
                  type="button"
                  className="desk-btn desk-btn-secondary"
                  onClick={() => {
                    setShowProjectList(true);
                    setShowCategories(false);
                  }}
                >
                  <ChevronLeft size={15} />
                  <span>All Projects</span>
                </button>
              )}
              <button
                type="button"
                className="desk-btn desk-btn-secondary"
                onClick={() => setRefreshTick((t) => t + 1)}
                disabled={loading}
              >
                <RefreshCw size={15} className={loading ? 'animate-spin' : undefined} />
                <span>Refresh</span>
              </button>
              {onOpenVault && currentReport && (
                <button
                  type="button"
                  className="desk-btn desk-btn-soft-gold"
                  onClick={() => onOpenVault(currentReport.projectCode)}
                >
                  <span>Open Project Vault</span>
                  <ArrowRight size={14} />
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Main Content */}
      <div className="unified-pr-body">
        {error && (
          <div className="desk-banner error" role="alert">
            {error}
          </div>
        )}

        {reportSection === 'PROJECTS' && !showCategories && !showProjectList && projects.length > 0 && (
          <div>
            <select
              aria-label="Project"
              className="unified-pr-select"
              value={activeCode}
              onChange={(e) => notifyProjectSelect(e.target.value)}
            >
              {projects.map((p) => (
                <option key={p.id} value={p.projectCode}>
                  {p.projectCode} — {p.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {reportSection === 'STAFF' && isAdmin ? (
          <StaffReportsPanel
            authHeaders={typeof authHeaders === 'function' ? undefined : authHeaders}
            getAuthHeaders={getAuthHeaders ?? (typeof authHeaders === 'function' ? authHeaders : undefined)}
          />
        ) : showProjectList && projects.length > 0 ? (
          <div className="unified-pr-card">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '12px',
              }}
            >
              <div>
                <h3 className="desk-panel-title" style={{ margin: 0 }}>
                  Projects Reports
                </h3>
                <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--desk-text-muted)' }}>
                  Select a project to view its progress report and folder hierarchy.
                </p>
              </div>
              <div className="desk-filter-search" style={{ minWidth: '240px', padding: '7px 12px' }}>
                <Search size={15} color="#686869" />
                <input
                  type="text"
                  value={projectSearch}
                  onChange={(e) => setProjectSearch(e.target.value)}
                  placeholder="Search project name or code..."
                />
              </div>
            </div>

            <div className="unified-pr-projects-grid">
              {projects
                .filter((p) => {
                  const q = projectSearch.trim().toLowerCase();
                  if (!q) return true;
                  return p.name.toLowerCase().includes(q) || p.projectCode.toLowerCase().includes(q);
                })
                .map((p) => {
                  const pPct = Math.round(
                    p.completionPercentage ?? ((p.populatedFolders ?? 0) / 16) * 100,
                  );
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        notifyProjectSelect(p.projectCode);
                        setShowProjectList(false);
                        setShowCategories(false);
                      }}
                      style={{
                        textAlign: 'left',
                        background: '#FAFAFB',
                        border: '1px solid #EFEFF2',
                        borderRadius: '14px',
                        padding: '14px 16px',
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '10px',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '8px',
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: '15px', fontWeight: 700, color: '#1D1D1F' }}>
                            {p.name}
                          </div>
                          <div style={{ fontSize: '12px', color: '#686869' }}>{p.projectCode}</div>
                        </div>
                        <ChevronRight size={16} color="#686869" />
                      </div>
                      <div>
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            fontSize: '12px',
                            fontWeight: 600,
                            marginBottom: '4px',
                          }}
                        >
                          <span style={{ color: '#686869' }}>Progress</span>
                          <span style={{ color: '#695132' }}>{pPct}%</span>
                        </div>
                        <div className="desk-progress-track" style={{ height: '6px' }}>
                          <div className="desk-progress-fill" style={{ width: `${pPct}%` }} />
                        </div>
                      </div>
                    </button>
                  );
                })}
            </div>
          </div>
        ) : loading && !currentReport ? (
          <div style={{ textAlign: 'center', padding: '56px 20px', color: '#686869' }}>
            <Loader2 size={28} color="#352618" className="animate-spin" style={{ margin: '0 auto 10px' }} />
            <div style={{ fontSize: '13px' }}>Calculating folder completion...</div>
          </div>
        ) : !currentReport ? (
          <div className="unified-pr-card" style={{ textAlign: 'center', padding: '44px 20px' }}>
            <TrendingUp size={36} color="#BF935A" style={{ margin: '0 auto 6px' }} />
            <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 700 }}>
              No progress data available
            </h4>
            <p style={{ margin: 0, fontSize: '12.5px', color: '#686869' }}>
              Select an active project to inspect its 16-folder progress report.
            </p>
          </div>
        ) : showCategories ? (
          <>
            <div className="unified-pr-categories-toolbar">
              <div className="unified-pr-phase-pills">
                {(
                  [
                    { id: 'ALL', label: 'All Phases' },
                    { id: 'CONCEPT', label: 'Concept Design' },
                    { id: 'CONSTRUCTION', label: 'Construction Design' },
                    { id: 'OTHER', label: '03_OTHER' },
                  ] as const
                ).map((pill) => {
                  const active = phaseFilter === pill.id;
                  return (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setPhaseFilter(pill.id)}
                      style={{
                        padding: '6px 12px',
                        borderRadius: '999px',
                        border: active ? 'none' : '1px solid #E5E7EB',
                        background: active ? '#352618' : '#FFFFFF',
                        color: active ? '#FFFFFF' : '#4A4A4C',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                        flexShrink: 0,
                      }}
                    >
                      {pill.label}
                    </button>
                  );
                })}
              </div>

              <div className="unified-pr-filter-row">
                <div className="desk-filter-search" style={{ minWidth: '180px', padding: '6px 10px' }}>
                  <Search size={14} color="#686869" />
                  <input
                    type="text"
                    value={categorySearch}
                    onChange={(e) => setCategorySearch(e.target.value)}
                    placeholder="Filter folders..."
                  />
                </div>
                <select
                  aria-label="Filter by status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                  style={{
                    padding: '6px 10px',
                    borderRadius: '10px',
                    border: '1px solid #E5E7EB',
                    fontSize: '12px',
                    fontWeight: 600,
                    background: '#FFFFFF',
                    color: '#0C0C0D',
                  }}
                >
                  <option value="ALL">All Status</option>
                  <option value="COMPLETED">Completed Only</option>
                  <option value="PENDING">Pending Only</option>
                </select>
              </div>
            </div>

            {phaseGroups
              .filter((phase) => phaseFilter === 'ALL' || phase.id === phaseFilter)
              .map((phase) => {
                const folders = filteredCategories.filter(
                  (category) => category.phaseGroup === phase.id,
                );
                return (
                  <details key={phase.id} className="mobile-progress-group" open>
                    <summary>
                      {phase.label} ({folders.length})
                      <ChevronDown size={16} aria-hidden="true" />
                    </summary>
                    <div className="mobile-progress-folders">
                      {folders.length === 0 && <p>No categories in this phase.</p>}
                      {folders.map((cat) => (
                        <div
                          key={cat.id || cat.categoryCode}
                          style={{
                            background: '#FFFFFF',
                            borderRadius: '14px',
                            padding: '12px 14px',
                            border: '1px solid rgba(0,0,0,0.05)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '10px',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                            <div
                              style={{
                                width: '32px',
                                height: '32px',
                                borderRadius: '9px',
                                background: cat.completed ? '#ECFDF3' : '#F2F4F7',
                                color: cat.completed ? '#027A48' : '#979798',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                              }}
                            >
                              {cat.completed ? <CheckCircle2 size={16} /> : <FolderKanban size={16} />}
                            </div>
                            <div style={{ minWidth: 0 }}>
                              <div
                                style={{
                                  fontSize: '13px',
                                  fontWeight: 700,
                                  color: '#0C0C0D',
                                  wordBreak: 'break-word',
                                }}
                              >
                                {cat.folderName}
                              </div>
                              <div
                                style={{
                                  fontSize: '11px',
                                  color: cat.completed ? '#027A48' : '#8A622F',
                                }}
                              >
                                {cat.completed ? 'Completed' : 'Pending'}
                              </div>
                            </div>
                          </div>

                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              flexShrink: 0,
                            }}
                          >
                            <span
                              style={{
                                fontSize: '12px',
                                fontWeight: 700,
                                color: cat.completed ? '#027A48' : '#686869',
                              }}
                            >
                              {cat.fileCount} {cat.fileCount === 1 ? 'file' : 'files'}
                            </span>
                            {onOpenVault && (
                              <button
                                type="button"
                                onClick={() => handleOpenCategoryVault(cat)}
                                style={{
                                  padding: '5px 10px',
                                  borderRadius: '8px',
                                  border: '1px solid #E5DFD5',
                                  background: '#F9F4EF',
                                  color: '#352618',
                                  fontSize: '11.5px',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                }}
                              >
                                Open
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </details>
                );
              })}
            <p className="mobile-progress-note">Completion reflects document availability.</p>
          </>
        ) : (
          <>
            {/* 4 KPI Summary Cards */}
            <div className="unified-pr-metrics-grid" data-testid="progress-summary-cards">
              {[
                {
                  label: 'Overall Progress',
                  value: `${pct}%`,
                  sub: pct >= 50 ? 'On track' : 'In progress',
                  icon: Target,
                  color: '#BF935A',
                },
                {
                  label: 'Completed',
                  value: String(currentReport.completedCount),
                  sub: 'Categories populated',
                  icon: CheckCircle2,
                  color: '#027A48',
                },
                {
                  label: 'Pending',
                  value: String(currentReport.pendingCount),
                  sub: 'Awaiting files',
                  icon: Hourglass,
                  color: '#B54708',
                },
                {
                  label: 'Total',
                  value: String(currentReport.totalCategories),
                  sub: `${totalFilesCount} ${totalFilesCount === 1 ? 'file' : 'files'} across folders`,
                  icon: Layers,
                  color: '#352618',
                },
              ].map((kpi) => {
                const KpiIcon = kpi.icon;
                return (
                  <div
                    key={kpi.label}
                    style={{
                      background: '#FFFFFF',
                      borderRadius: '16px',
                      padding: '14px 16px',
                      border: '1px solid rgba(0,0,0,0.05)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <span style={{ fontSize: '12px', fontWeight: 600, color: '#686869' }}>
                        {kpi.label}
                      </span>
                      <KpiIcon size={16} color={kpi.color} />
                    </div>
                    <div style={{ fontSize: '22px', fontWeight: 800, color: '#0C0C0D' }}>
                      {kpi.value}
                    </div>
                    <div style={{ fontSize: '11.5px', color: '#686869' }}>{kpi.sub}</div>
                  </div>
                );
              })}
            </div>

            {/* Middle Split: Donut Chart + Payment Progress Comparison & Phase Breakdown */}
            <div className="unified-pr-split">
              <div className="unified-pr-card" data-testid="progress-donut-card">
                <div className="desk-panel-header">
                  <span className="desk-panel-title">Project Completion</span>
                  <span className={`desk-pill ${pct >= 50 ? 'green' : 'amber'}`}>
                    {pct >= 50 ? <CheckCircle2 size={12} /> : <Clock size={12} />}{' '}
                    {pct >= 50 ? 'On track' : 'In progress'}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '18px', flexWrap: 'wrap' }}>
                  <svg width="116" height="116" viewBox="0 0 116 116" style={{ flexShrink: 0 }}>
                    <circle
                      cx="58"
                      cy="58"
                      r={ringRadius}
                      fill="none"
                      stroke="#EFEAE4"
                      strokeWidth="11"
                    />
                    <circle
                      cx="58"
                      cy="58"
                      r={ringRadius}
                      fill="none"
                      stroke="#BF935A"
                      strokeWidth="11"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringOffset}
                      transform="rotate(-90 58 58)"
                    />
                    <text
                      x="58"
                      y="64"
                      textAnchor="middle"
                      fontSize="21"
                      fontWeight="800"
                      fill="#0C0C0D"
                    >
                      {pct}%
                    </text>
                  </svg>

                  <div style={{ flex: 1, minWidth: '170px' }}>
                    <div
                      style={{
                        fontSize: '11px',
                        fontWeight: 700,
                        color: '#BF935A',
                        wordBreak: 'break-word',
                      }}
                    >
                      {currentReport.projectCode}
                    </div>
                    <h3
                      style={{
                        margin: '2px 0 6px',
                        fontSize: '17px',
                        fontWeight: 800,
                        color: '#0C0C0D',
                        wordBreak: 'break-word',
                      }}
                    >
                      {currentReport.projectName}
                    </h3>
                    <div style={{ fontSize: '13px', color: '#4A4A4C' }}>
                      <strong>{currentReport.completedCount}</strong> of{' '}
                      <strong>{currentReport.totalCategories}</strong> folders populated
                    </div>
                    {currentReport.updatedAt && (
                      <div
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          fontSize: '11.5px',
                          color: '#686869',
                          marginTop: '6px',
                        }}
                      >
                        <Calendar size={12} />
                        <span>Updated {formatUpdatedTimestamp(currentReport.updatedAt)}</span>
                      </div>
                    )}
                  </div>
                </div>

                <PaymentProgressComparison
                  projectPercentage={pct}
                  paymentProgress={
                    currentReport.paymentProgress ??
                    derivePaymentProgressFromProject(
                      projects.find((p) => p.projectCode === activeCode),
                      userRole,
                    )
                  }
                  compact={true}
                />
              </div>

              <div className="unified-pr-card" data-testid="progress-phase-bars">
                <div className="desk-panel-header">
                  <span className="desk-panel-title">Progress by Category Phase</span>
                  <span style={{ fontSize: '12px', color: 'var(--desk-text-muted)' }}>
                    Completed / total
                  </span>
                </div>

                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '14px',
                    justifyContent: 'center',
                    flex: 1,
                  }}
                >
                  {[
                    {
                      key: 'CONCEPT' as const,
                      label: 'Concept Design',
                      icon: Compass,
                      data: currentReport.phases.concept,
                      color: '#BF935A',
                    },
                    {
                      key: 'CONSTRUCTION' as const,
                      label: 'Construction Design',
                      icon: HardHat,
                      data: currentReport.phases.construction,
                      color: '#352618',
                    },
                    {
                      key: 'OTHER' as const,
                      label: '03_OTHER',
                      icon: FolderArchive,
                      data: currentReport.phases.other,
                      color: '#027A48',
                    },
                  ].map((phase) => {
                    const Icon = phase.icon;
                    const isSelectedPhase = phaseFilter === phase.key;
                    return (
                      <div
                        key={phase.key}
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          setPhaseFilter(phase.key);
                          setShowCategories(true);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setPhaseFilter(phase.key);
                            setShowCategories(true);
                          }
                        }}
                        style={{
                          cursor: 'pointer',
                          padding: '6px 8px',
                          margin: '-6px -8px',
                          borderRadius: '12px',
                          background: isSelectedPhase ? 'rgba(191, 147, 90, 0.08)' : 'transparent',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: '6px',
                            marginBottom: '6px',
                          }}
                        >
                          <span
                            style={{
                              fontSize: '13.5px',
                              fontWeight: 700,
                              color: '#0C0C0D',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '7px',
                            }}
                          >
                            <Icon size={16} color={phase.color} /> {phase.label}
                          </span>
                          <span style={{ fontSize: '12.5px', fontWeight: 700, color: '#4A4A4C' }}>
                            {phase.data.completed}/{phase.data.total} ({phase.data.percentage}%)
                          </span>
                        </div>
                        <div
                          style={{
                            height: '8px',
                            borderRadius: '99px',
                            background: '#F2F2F5',
                            overflow: 'hidden',
                          }}
                        >
                          <div
                            style={{
                              width: `${phase.data.percentage}%`,
                              height: '100%',
                              borderRadius: '99px',
                              background: phase.color,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <p className="mobile-progress-note">A folder with at least one file counts as complete.</p>

            <div className="mobile-progress-action">
              <button
                ref={categoriesButtonRef}
                type="button"
                className="figma-btn-gold"
                onClick={() => {
                  setPhaseFilter('ALL');
                  setShowCategories(true);
                }}
              >
                View all categories
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
