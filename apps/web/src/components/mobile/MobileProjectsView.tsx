import React, { useState } from 'react';
import { Search, FolderKanban, Plus, ChevronLeft, Loader2, Pencil, Power, Trash2 } from 'lucide-react';
import { ProjectSummary } from '../../App';
import { UserRole } from '../../context/AuthContext';
import { MobileViewToggle } from './MobileViewToggle';
import { ProjectEditModal } from '../projects/ProjectEditModal';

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
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [editTarget, setEditTarget] = useState<{ project: ProjectSummary; mode: 'edit' | 'delete' } | null>(null);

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
    try {
      const res = await fetch(`/api/projects/${project.id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.ok && onRefreshProjects) {
        await onRefreshProjects();
      }
    } catch {}
  };

  const query = searchQuery.trim().toLowerCase();
  const filtered = projects.filter((project) => {
    const statusOk = isAdmin
      ? statusFilter === 'ALL'
        ? true
        : project.status === statusFilter
      : project.status === 'ACTIVE';
    const textOk = [project.name, project.projectCode, project.siteLocation, project.category]
      .some((value) => value?.toLowerCase().includes(query));
    return statusOk && textOk;
  });

  return (
    <div style={{ flex: 1, paddingBottom: '120px', boxSizing: 'border-box', overflowX: 'hidden' }}>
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
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <MobileViewToggle viewMode={viewMode} onViewModeChange={setViewMode} />
        </div>

        {isAdmin && (
          <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
            {(['ALL', 'ACTIVE', 'INACTIVE'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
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
                {tab === 'ALL' ? 'All' : tab === 'ACTIVE' ? 'Active' : 'Inactive'}
              </button>
            ))}
          </div>
        )}
      </div>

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
          {filtered.map((project) => (
            <div key={project.id} style={{ position: 'relative' }}>
              <button
                type="button"
                className="figma-project-grid-card"
                style={{ width: '100%', opacity: project.status === 'INACTIVE' ? 0.72 : 1 }}
                onClick={() => handleSelect(project)}
              >
                <span className="figma-card-icon-wrap"><img src="/assets/projects/figma-project-tile.svg" alt="" width={16} height={16} /></span>
                <span className="figma-project-title">{project.name}</span>
                {project.status === 'INACTIVE' && (
                  <span style={{ fontSize: '10px', fontWeight: 700, color: '#B42318', marginTop: '2px' }}>Inactive</span>
                )}
              </button>
              {isAdmin && authHeaders && (
                <div style={{ position: 'absolute', top: '8px', right: '8px', display: 'flex', gap: '4px' }}>
                  <button
                    type="button"
                    aria-label={`Edit ${project.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditTarget({ project, mode: 'edit' });
                    }}
                    style={{
                      width: '26px',
                      height: '26px',
                      borderRadius: '7px',
                      border: '1px solid #E5DFD5',
                      backgroundColor: '#FFFFFF',
                      color: '#352618',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <Pencil size={12} />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="figma-project-list-container mobile-project-list">
          {filtered.map((project) => {
            const completion = project.completionPercentage ?? ((project.populatedFolders ?? 0) / 16) * 100;
            const percent = Math.round(Math.min(100, Math.max(0, completion)));
            return (
              <div
                key={project.id}
                className="figma-project-list-row"
                role="button"
                tabIndex={0}
                onClick={() => handleSelect(project)}
                style={{ opacity: project.status === 'INACTIVE' ? 0.72 : 1, cursor: 'pointer' }}
              >
                <span className="mobile-project-list-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span className="mobile-project-list-icon"><img src="/assets/projects/figma-project-list.svg" alt="" width={24} height={24} /></span>
                    <span className="mobile-project-list-name">{project.name}</span>
                    {project.status === 'INACTIVE' && (
                      <span style={{ fontSize: '10px', fontWeight: 700, padding: '2px 6px', borderRadius: '999px', background: '#FEF3F2', color: '#B42318' }}>
                        Inactive
                      </span>
                    )}
                  </span>
                  {isAdmin && authHeaders && (
                    <span style={{ display: 'inline-flex', gap: '6px' }}>
                      <button
                        type="button"
                        aria-label={`Edit ${project.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditTarget({ project, mode: 'edit' });
                        }}
                        style={{ padding: '4px 6px', borderRadius: '6px', border: '1px solid #E5DFD5', background: '#FFFFFF', color: '#352618' }}
                      >
                        <Pencil size={13} />
                      </button>
                      <button
                        type="button"
                        aria-label={project.status === 'INACTIVE' ? `Activate ${project.name}` : `Deactivate ${project.name}`}
                        onClick={(e) => handleToggleStatus(e, project)}
                        style={{ padding: '4px 6px', borderRadius: '6px', border: '1px solid #E5DFD5', background: '#FFFFFF', color: project.status === 'INACTIVE' ? '#027A48' : '#B54708' }}
                      >
                        <Power size={13} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${project.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditTarget({ project, mode: 'delete' });
                        }}
                        style={{ padding: '4px 6px', borderRadius: '6px', border: '1px solid #FECDCA', background: '#FEF3F2', color: '#B42318' }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </span>
                  )}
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
