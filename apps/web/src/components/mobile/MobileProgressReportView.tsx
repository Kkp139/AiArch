import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  TrendingUp,
  CheckCircle2,
  FolderKanban,
  ShieldX,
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
} from 'lucide-react';
import { UserRole } from '../../context/AuthContext';
import { ProjectSummary } from '../../App';
import { AuthHeadersInput, resolveAuthHeaders } from './mobileAuth';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import { formatDateDDMMYYYY } from '../../utils/dateFormat';
import { StaffReportsPanel } from '../shared/StaffReportsPanel';
import {
  derivePaymentProgressFromProject,
  PaymentProgressComparison,
  type PaymentProgressInfo,
} from '../shared/PaymentProgressComparison';

export interface MobileProgressReportViewProps {
  userRole: UserRole;
  projects: ProjectSummary[];
  selectedProjectCode?: string;
  onSelectProjectCode?: (code: string) => void;
  onOpenVault?: (projectCode: string, folderName?: string, phaseGroup?: 'CONCEPT' | 'CONSTRUCTION' | 'OTHER') => void;
  authHeaders?: Record<string, string>;
  getAuthHeaders?: AuthHeadersInput;
  onBack: () => void;
}

interface ProgressCategoryItem {
  categoryCode: string;
  folderName: string;
  phaseGroup: 'CONCEPT' | 'CONSTRUCTION' | 'OTHER';
  fileCount: number;
  approvedCount?: number;
  isPopulated: boolean;
}

interface ProgressReportData {
  projectCode: string;
  projectName: string;
  completionPercentage: number;
  populatedFolders: number;
  totalFolders: number;
  updatedAt?: string | null;
  phases: {
    concept: { populated: number; total: number; percentage: number };
    construction: { populated: number; total: number; percentage: number };
    other: { populated: number; total: number; percentage: number };
  };
  categories: ProgressCategoryItem[];
  paymentProgress?: PaymentProgressInfo | null;
}

function formatUpdatedTimestamp(iso: string | null | undefined): string {
  return formatDateDDMMYYYY(iso);
}

export const MobileProgressReportView: React.FC<MobileProgressReportViewProps> = ({
  userRole,
  projects,
  selectedProjectCode,
  onSelectProjectCode,
  onOpenVault,
  authHeaders,
  getAuthHeaders,
  onBack,
}) => {
  const [reportSection, setReportSection] = useState<'PROJECTS' | 'STAFF'>('PROJECTS');
  const [showProjectList, setShowProjectList] = useState<boolean>(
    projects.length > 0 && (!selectedProjectCode || selectedProjectCode === 'ALL')
  );
  const [projectSearch, setProjectSearch] = useState('');
  const [activeCode, setActiveCode] = useState(
    (selectedProjectCode !== 'ALL' && selectedProjectCode) || projects[0]?.projectCode || ''
  );
  const [report, setReport] = useState<ProgressReportData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showCategories, setShowCategories] = useState(false);
  const [phaseFilter, setPhaseFilter] = useState<'ALL' | 'CONCEPT' | 'CONSTRUCTION' | 'OTHER'>('ALL');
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

  const loadReport = useCallback(async (signal: AbortSignal) => {
    if (!activeCode || activeCode === 'ALL' || userRole === 'STAFF') {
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
        { headers, signal }
      );
      if (reportRes.ok) {
        const raw = await reportRes.json();
        if (signal.aborted) return;
        const projMeta = projects.find((p) => p.projectCode === activeCode);
        const categories: ProgressCategoryItem[] = Array.isArray(raw.categories)
          ? raw.categories.map((c: any) => {
              const rawGroup = String(c.phaseGroup || '').toUpperCase();
              const phaseGroup: 'CONCEPT' | 'CONSTRUCTION' | 'OTHER' =
                rawGroup === 'CONCEPT' ? 'CONCEPT' : rawGroup === 'CONSTRUCTION' ? 'CONSTRUCTION' : 'OTHER';
              return {
                categoryCode: c.categoryCode,
                folderName: c.folderName,
                phaseGroup,
                fileCount: Number(c.documentCount || 0),
                approvedCount: Number(c.approvedCount || 0),
                isPopulated: Boolean(c.isPopulated),
              };
            })
          : [];
        const conceptPhase = raw.phaseBreakdown?.concept;
        const constructionPhase = raw.phaseBreakdown?.construction;
        const otherPhase = raw.phaseBreakdown?.other;
        setReport({
          projectCode: raw.projectCode || activeCode,
          projectName: raw.projectName || projMeta?.name || activeCode,
          completionPercentage: Number(raw.completionPercentage ?? 0),
          populatedFolders: Number(raw.populatedCategories ?? 0),
          totalFolders: Number(raw.totalCategories ?? (categories.length || 16)),
          updatedAt: raw.lastUpdatedAt ?? raw.updatedAt ?? new Date().toISOString(),
          phases: {
            concept: {
              populated: Number(conceptPhase?.populated ?? 0),
              total: Number(conceptPhase?.total ?? 6),
              percentage: Number(conceptPhase?.percentage ?? 0),
            },
            construction: {
              populated: Number(constructionPhase?.populated ?? 0),
              total: Number(constructionPhase?.total ?? 9),
              percentage: Number(constructionPhase?.percentage ?? 0),
            },
            other: {
              populated: Number(otherPhase?.populated ?? 0),
              total: Number(otherPhase?.total ?? 1),
              percentage: Number(otherPhase?.percentage ?? 0),
            },
          },
          categories,
          paymentProgress:
            projMeta && userRole !== 'ADMIN' && derivePaymentProgressFromProject(projMeta, userRole) === null
              ? null
              : raw.paymentProgress ?? derivePaymentProgressFromProject(projMeta, userRole),
        });
        return;
      }

      const res = await fetch(
        `/api/vault/projects/${encodeURIComponent(activeCode)}/documents`,
        { headers, signal }
      );
      if (res.ok) {
        const vault = await res.json();
        if (signal.aborted) return;
        const folders: any[] = vault.folders || [];
        const categories: ProgressCategoryItem[] = folders.map((f: any) => {
          const fileCount =
            typeof f.fileCount === 'number'
              ? f.fileCount
              : Array.isArray(f.documents)
              ? f.documents.length
              : 0;
          const approvedCount = Array.isArray(f.documents)
            ? f.documents.filter((d: any) => d.isApprovedDrawing).length
            : 0;
          const rawGroup = String(f.phaseGroup || '').toUpperCase();
          const phaseGroup: 'CONCEPT' | 'CONSTRUCTION' | 'OTHER' =
            rawGroup === 'CONCEPT'
              ? 'CONCEPT'
              : rawGroup === 'CONSTRUCTION'
              ? 'CONSTRUCTION'
              : 'OTHER';

          return {
            categoryCode: f.categoryCode,
            folderName: f.folderName,
            phaseGroup,
            fileCount,
            approvedCount,
            isPopulated: fileCount > 0,
          };
        });

        const conceptCats = categories.filter((c) => c.phaseGroup === 'CONCEPT');
        const constructionCats = categories.filter((c) => c.phaseGroup === 'CONSTRUCTION');
        const otherCats = categories.filter((c) => c.phaseGroup === 'OTHER');

        const conceptPop = conceptCats.filter((c) => c.isPopulated).length;
        const constructionPop = constructionCats.filter((c) => c.isPopulated).length;
        const otherPop = otherCats.filter((c) => c.isPopulated).length;

        const totalFolders = categories.length || 16;
        const populatedFolders = conceptPop + constructionPop + otherPop;
        const projMeta = projects.find((p) => p.projectCode === activeCode);

        setReport({
          projectCode: activeCode,
          projectName: projMeta?.name || activeCode,
          completionPercentage: Math.round((populatedFolders / 16) * 100),
          populatedFolders,
          totalFolders,
          updatedAt: new Date().toISOString(),
          phases: {
            concept: {
              populated: conceptPop,
              total: conceptCats.length || 6,
              percentage: Math.round((conceptPop / (conceptCats.length || 6)) * 100),
            },
            construction: {
              populated: constructionPop,
              total: constructionCats.length || 9,
              percentage: Math.round((constructionPop / (constructionCats.length || 9)) * 100),
            },
            other: {
              populated: otherPop,
              total: otherCats.length || 1,
              percentage: Math.round((otherPop / (otherCats.length || 1)) * 100),
            },
          },
          categories,
          paymentProgress: derivePaymentProgressFromProject(projMeta, userRole),
        });
      } else {
        if (!signal.aborted) {
          setReport(null);
          setError('Unable to load project progress report.');
        }
      }
    } catch {
      if (!signal.aborted) {
        setReport(null);
        setError('Network error loading project progress report.');
      }
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [activeCode, userRole, authHeaders, getAuthHeaders, projects]);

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
    userRole === 'ADMIN' || userRole === 'CLIENT_LEADER',
  );

  useEffect(() => {
    setPhaseFilter('ALL');
  }, [activeCode]);

  // Strict RBAC: Only Admin and Client Leader can access Reports
  if (userRole !== 'ADMIN' && userRole !== 'CLIENT_LEADER') {
    return (
      <div style={{ flex: 1, paddingBottom: '120px' }}>
        <div className="figma-subpage-header">
      {error && (
        <div style={{ margin: '0 16px 12px', padding: '10px 14px', borderRadius: '10px', background: '#FEF3F2', border: '1px solid #FECDCA', color: '#B42318', fontSize: '12.5px', fontWeight: 600 }}>
          {error}
        </div>
      )}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button type="button" className="figma-back-btn" onClick={onBack}>
              <ChevronLeft size={24} />
            </button>
            <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0 }}>Progress Report</h2>
          </div>
        </div>
        <div style={{ padding: '44px 20px', textAlign: 'center' }}>
          <ShieldX size={48} color="#D92D20" style={{ margin: '0 auto 14px' }} />
          <h3 style={{ fontSize: '18px', fontWeight: 700, margin: '0 0 8px' }}>
            Progress Report Restricted
          </h3>
          <p style={{ fontSize: '13px', color: '#686869', margin: 0 }}>
            Executive milestone progress reports are restricted to Studio Admins and Client
            accounts.
          </p>
        </div>
      </div>
    );
  }

  const pct = report?.completionPercentage ?? 0;
  const ringRadius = 42;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference - (pct / 100) * ringCircumference;

  const currentReport = report?.projectCode === activeCode ? report : null;
  const phaseGroups = [
    { id: 'CONCEPT', label: 'Concept Design' },
    { id: 'CONSTRUCTION', label: 'Construction Design' },
    { id: 'OTHER', label: '03_OTHER' },
  ] as const;

  return (
    <div className={showCategories ? 'mobile-progress-report' : 'mobile-progress-report mobile-progress-overview'}>
      <div className="figma-subpage-header">
      {error && (
        <div style={{ margin: '0 16px 12px', padding: '10px 14px', borderRadius: '10px', background: '#FEF3F2', border: '1px solid #FECDCA', color: '#B42318', fontSize: '12.5px', fontWeight: 600 }}>
          {error}
        </div>
      )}
        <div className="figma-breadcrumbs">
          <span className="figma-breadcrumb-link" onClick={onBack}>
            Home
          </span>
          <span className="figma-breadcrumb-sep">&gt;</span>
          <span className="active">{showCategories ? 'Categories' : 'Progress Report'}</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '12px' }}>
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
                  onBack();
                }
              }}
            >
              <ChevronLeft size={24} />
            </button>
            <div style={{ minWidth: 0 }}>
              <h2 ref={headingRef} tabIndex={-1} style={{ fontSize: '20px', fontWeight: 800, margin: 0, color: '#0C0C0D' }}>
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

        {userRole === 'ADMIN' && !showCategories && (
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

        {reportSection === 'PROJECTS' && !showCategories && !showProjectList && projects.length > 0 && (
          <select
            aria-label="Project"
            value={activeCode}
            onChange={(e) => {
              setActiveCode(e.target.value);
              onSelectProjectCode?.(e.target.value);
            }}
            style={{
              width: '100%',
              maxWidth: '100%',
              boxSizing: 'border-box',
              padding: '10px 12px',
              borderRadius: '10px',
              border: '1px solid #E5E7EB',
              fontSize: '13px',
              fontWeight: 600,
              background: '#F9F9FB',
              color: '#0C0C0D',
            }}
          >
            {projects.map((p) => (
              <option key={p.id} value={p.projectCode}>
                {p.projectCode} — {p.name}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="mobile-progress-content">
        {reportSection === 'STAFF' && userRole === 'ADMIN' ? (
          <StaffReportsPanel authHeaders={authHeaders} getAuthHeaders={getAuthHeaders} />
        ) : showProjectList && projects.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div className="figma-search-input-wrap">
              <Search size={18} />
              <input
                type="text"
                className="figma-search-input"
                placeholder="Search project name or code..."
                value={projectSearch}
                onChange={(e) => setProjectSearch(e.target.value)}
              />
            </div>

            {projects
              .filter((p) => {
                const q = projectSearch.trim().toLowerCase();
                if (!q) return true;
                return p.name.toLowerCase().includes(q) || p.projectCode.toLowerCase().includes(q);
              })
              .map((p) => {
                const pPct = Math.round(p.completionPercentage ?? ((p.populatedFolders ?? 0) / 16) * 100);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setActiveCode(p.projectCode);
                      onSelectProjectCode?.(p.projectCode);
                      setShowProjectList(false);
                      setShowCategories(false);
                    }}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      background: '#FFFFFF',
                      border: '1px solid rgba(0,0,0,0.06)',
                      borderRadius: '16px',
                      padding: '14px 16px',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '15px', fontWeight: 700, color: '#0C0C0D' }}>{p.name}</div>
                        <div style={{ fontSize: '12px', color: '#686869' }}>{p.projectCode}</div>
                      </div>
                      <ChevronRight size={16} color="#686869" />
                    </div>
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', fontWeight: 600, marginBottom: '4px' }}>
                        <span style={{ color: '#686869' }}>Progress</span>
                        <span style={{ color: '#352618' }}>{pPct}%</span>
                      </div>
                      <div style={{ height: '6px', borderRadius: '99px', background: '#F2F2F5', overflow: 'hidden' }}>
                        <div style={{ width: `${pPct}%`, height: '100%', borderRadius: '99px', background: '#BF935A' }} />
                      </div>
                    </div>
                  </button>
                );
              })}
          </div>
        ) : loading ? (
          <div style={{ textAlign: 'center', padding: '56px 20px', color: '#686869' }}>
            <Loader2 size={28} color="#352618" className="animate-spin" style={{ margin: '0 auto 10px' }} />
            <div style={{ fontSize: '13px' }}>Calculating folder completion...</div>
          </div>
        ) : !currentReport ? (
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '18px',
              padding: '44px 20px',
              textAlign: 'center',
            }}
          >
            <TrendingUp size={36} color="#BF935A" style={{ margin: '0 auto 10px' }} />
            <h4 style={{ margin: '0 0 6px', fontSize: '15px', fontWeight: 700 }}>
              No progress data available
            </h4>
            <p style={{ margin: 0, fontSize: '12px', color: '#686869' }}>
              Select an active project to inspect its 16-folder progress report.
            </p>
          </div>
        ) : showCategories ? (
          <>
            <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', marginBottom: '10px', paddingBottom: '2px' }}>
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
            {phaseGroups
              .filter((phase) => phaseFilter === 'ALL' || phase.id === phaseFilter)
              .map((phase) => {
              const folders = currentReport.categories.filter((category) => category.phaseGroup === phase.id);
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
                        key={cat.categoryCode}
                        style={{
                          background: '#FFFFFF',
                          borderRadius: '14px',
                          padding: '12px 14px',
                          border: '1px solid rgba(0,0,0,0.04)',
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
                              background: cat.isPopulated ? '#ECFDF3' : '#F2F4F7',
                              color: cat.isPopulated ? '#027A48' : '#979798',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                          >
                            {cat.isPopulated ? <CheckCircle2 size={16} /> : <FolderKanban size={16} />}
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
                            <div style={{ fontSize: '11px', color: cat.isPopulated ? '#027A48' : '#8A622F' }}>{cat.isPopulated ? 'Completed' : 'Pending'}</div>
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                          <span
                            style={{
                              fontSize: '12px',
                              fontWeight: 700,
                              color: cat.isPopulated ? '#027A48' : '#686869',
                            }}
                          >
                            {cat.fileCount} {cat.fileCount === 1 ? 'file' : 'files'}
                          </span>
                          {onOpenVault && (
                            <button
                              type="button"
                              onClick={() => onOpenVault(currentReport.projectCode, cat.folderName, cat.phaseGroup)}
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
            {/* Figma 756:10763 Overview Ring & Payment Progress Comparison */}
            <div
              style={{
                background: '#FFFFFF',
                borderRadius: '20px',
                padding: '20px',
                border: '1px solid rgba(0,0,0,0.04)',
                boxShadow: '0 2px 10px rgba(0,0,0,0.03)',
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '18px' }}>
                <svg width="104" height="104" viewBox="0 0 104 104" style={{ flexShrink: 0 }}>
                  <circle
                    cx="52"
                    cy="52"
                    r={ringRadius}
                    fill="none"
                    stroke="#F2EDE6"
                    strokeWidth="10"
                  />
                  <circle
                    cx="52"
                    cy="52"
                    r={ringRadius}
                    fill="none"
                    stroke="#352618"
                    strokeWidth="10"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                    transform="rotate(-90 52 52)"
                  />
                  <text
                    x="52"
                    y="56"
                    textAnchor="middle"
                    fontSize="20"
                    fontWeight="800"
                    fill="#0C0C0D"
                  >
                    {pct}%
                  </text>
                </svg>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '11px', fontWeight: 700, color: '#BF935A', wordBreak: 'break-word' }}>
                    {currentReport.projectCode}
                  </div>
                  <h3 style={{ margin: '2px 0 6px', fontSize: '17px', fontWeight: 800, color: '#0C0C0D', wordBreak: 'break-word' }}>
                    {currentReport.projectName}
                  </h3>
                  <div style={{ fontSize: '13px', color: '#4A4A4C' }}>
                    <strong>{currentReport.populatedFolders}</strong> of <strong>16</strong> standard folders
                    populated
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

            {/* 4 KPI Summary Cards */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                gap: '10px',
              }}
            >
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
                  value: String(currentReport.populatedFolders),
                  sub: 'Categories populated',
                  icon: CheckCircle2,
                  color: '#027A48',
                },
                {
                  label: 'Pending',
                  value: String(Math.max(0, currentReport.totalFolders - currentReport.populatedFolders)),
                  sub: 'Awaiting files',
                  icon: Hourglass,
                  color: '#B54708',
                },
                {
                  label: 'Total',
                  value: String(currentReport.totalFolders),
                  sub: `${currentReport.categories.reduce((s, c) => s + (c.fileCount || 0), 0)} files`,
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
                      padding: '12px 14px',
                      border: '1px solid rgba(0,0,0,0.04)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: '11.5px', fontWeight: 600, color: '#686869' }}>{kpi.label}</span>
                      <KpiIcon size={14} color={kpi.color} />
                    </div>
                    <div style={{ fontSize: '20px', fontWeight: 800, color: '#0C0C0D' }}>{kpi.value}</div>
                    <div style={{ fontSize: '11px', color: '#686869' }}>{kpi.sub}</div>
                  </div>
                );
              })}
            </div>

            {/* 3-Phase Progress Bars (Clickable to filter category breakdown) */}
            <div
              style={{
                background: '#FFFFFF',
                borderRadius: '20px',
                padding: '18px',
                border: '1px solid rgba(0,0,0,0.04)',
                display: 'flex',
                flexDirection: 'column',
                gap: '14px',
              }}
            >
              {[
                {
                  key: 'CONCEPT' as const,
                  label: 'Concept Phase',
                  icon: Compass,
                  data: currentReport.phases.concept,
                  color: '#BF935A',
                },
                {
                  key: 'CONSTRUCTION' as const,
                  label: 'Construction Phase',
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
                    key={phase.label}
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
                          fontSize: '13px',
                          fontWeight: 700,
                          color: '#0C0C0D',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '7px',
                        }}
                      >
                        <Icon size={15} color={phase.color} /> {phase.label}
                      </span>
                      <span style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C' }}>
                        {phase.data.populated}/{phase.data.total} ({phase.data.percentage}%)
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

            <p className="mobile-progress-note">A folder with at least one file counts as complete.</p>
          </>
        )}
      </div>
      {reportSection === 'PROJECTS' && !showProjectList && !showCategories && !loading && currentReport && (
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
      )}
    </div>
  );
};
