import React, { useState } from 'react';
import { Search, FolderKanban, Plus, ChevronLeft, Loader2, Pencil, Power, Trash2, MoreVertical, MapPin, FileText } from 'lucide-react';
import { ProjectSummary } from '../../App';
import { UserRole } from '../../context/AuthContext';
import { MobileViewToggle } from './MobileViewToggle';
import { ProjectEditModal } from '../projects/ProjectEditModal';
import { CopyLinkButton } from '../shared/CopyLinkButton';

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
    if (onOpenProjectDetail) {
      onOpenProjectDetail(proj.projectCode);
    }
    if (onSelectProject) {
      onSelectProject(proj);
    }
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
      if (onRefreshProjects) {
        await onRefreshProjects();
      }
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
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 10px',
                borderRadius: '8px',
                border: 'none',
                background: 'transparent',
                color: '#352618',
                fontSize: '12.5px',
                fontWeight: 600,
                cursor: 'pointer',
                textAlign: 'left',
              }}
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
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 10px',
                borderRadius: '8px',
                border: 'none',
                background: 'transparent',
                color: project.status === 'INACTIVE' ? '#027A48' : '#B54708',
                fontSize: '12.5px',
                fontWeight: 600,
                cursor: 'pointer',
                textAlign: 'left',
              }}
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
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 10px',
                borderRadius: '8px',
                border: 'none',
                background: 'transparent',
                color: '#B42318',
                fontSize: '12.5px',
                fontWeight: 600,
                cursor: 'pointer',
                textAlign: 'left',
              }}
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
            {onBack && (
              <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Back">
                <ChevronLeft size={24} />
              </button>
            )}
            <h2
              style={{
                fontSize: '20px',
                fontWeight: 800,
                margin: 0,
                color: '#0C0C0D',
                wordBreak: 'break-word',
              }}
            >
              Projects
            </h2>
          </div>

          {showCreateButton && handleCreate && (
            <button
              type="button"
              onClick={handleCreate}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                backgroundColor: '#BF935A',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '8px',
                padding: '7px 14px',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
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
        <div
          role="alert"
          data-testid="mobile-projects-status-error"
          style={{
            margin: '0 20px 12px 20px',
            padding: '10px 14px',
            borderRadius: '10px',
            backgroundColor: '#FEF2F2',
            border: '1px solid #FCA5A5',
            color: '#991B1B',
            fontSize: '12.5px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
          }}
        >
          <span>{statusError}</span>
          <button
            type="button"
            onClick={() => setStatusError(null)}
            aria-label="Dismiss error"
            style={{
              background: 'none',
              border: 'none',
              color: '#991B1B',
              fontWeight: 700,
              cursor: 'pointer',
              fontSize: '14px',
              lineHeight: 1,
            }}
          >
            ×
          </button>
        </div>
      )}

      {/* Loading / Empty / Data states */}
      {isLoading && projects.length === 0 ? (
        <div
          style={{
            textAlign: 'center',
            padding: '60px 20px',
            color: '#686869',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '10px',
          }}
        >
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
              style={{
                marginTop: '14px',
                backgroundColor: '#BF935A',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '8px',
                padding: '10px 16px',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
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
                  style={{
                    width: '100%',
                    opacity: project.status === 'INACTIVE' ? 0.72 : 1,
                    alignItems: 'stretch',
                    textAlign: 'left',
                  }}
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
                    <span style={{ fontSize: '10px', fontWeight: 700, color: '#027A48', marginBottom: '4px' }}>
                      Completed
                    </span>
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
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '12px',
            padding: '16px 20px 8px',
          }}
        >
          <button
            type="button"
            disabled={currentPage <= 1}
            onClick={() => setPage(currentPage - 1)}
            style={{
              padding: '7px 14px',
              borderRadius: '8px',
              border: '1px solid #E5DFD5',
              background: '#FFFFFF',
              color: '#352618',
              fontSize: '12px',
              fontWeight: 600,
              cursor: currentPage <= 1 ? 'not-allowed' : 'pointer',
              opacity: currentPage <= 1 ? 0.5 : 1,
            }}
          >
            Previous
          </button>
          <span style={{ fontSize: '12px', color: '#686869', fontWeight: 600 }}>
            Page {currentPage} of {totalPages}
          </span>
          <button
            type="button"
            disabled={currentPage >= totalPages}
            onClick={() => setPage(currentPage + 1)}
            style={{
              padding: '7px 14px',
              borderRadius: '8px',
              border: '1px solid #E5DFD5',
              background: '#FFFFFF',
              color: '#352618',
              fontSize: '12px',
              fontWeight: 600,
              cursor: currentPage >= totalPages ? 'not-allowed' : 'pointer',
              opacity: currentPage >= totalPages ? 0.5 : 1,
            }}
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
