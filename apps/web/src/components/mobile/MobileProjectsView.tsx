import React, { useState } from 'react';
import { Search, FolderKanban, Plus, ChevronLeft, Loader2 } from 'lucide-react';
import { ProjectSummary } from '../../App';
import { UserRole } from '../../context/AuthContext';
import { MobileViewToggle } from './MobileViewToggle';

export interface MobileProjectsViewProps {
  projects: ProjectSummary[];
  userRole?: UserRole;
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

  const viewMode = propViewMode ?? internalViewMode;
  const setViewMode = propOnViewModeChange ?? setInternalViewMode;

  const showCreateButton = Boolean(
    (canCreateProject ?? userRole === 'ADMIN') && (onCreateProjectClick || onCreateProject)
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

  const query = searchQuery.trim().toLowerCase();
  const filtered = projects.filter((project) => project.status === 'ACTIVE' &&
    [project.name, project.projectCode, project.siteLocation, project.category]
      .some((value) => value?.toLowerCase().includes(query))
  );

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
            <button key={project.id} type="button" className="figma-project-grid-card" onClick={() => handleSelect(project)}>
              <span className="figma-card-icon-wrap"><img src="/assets/projects/figma-project-tile.svg" alt="" width={16} height={16} /></span>
              <span className="figma-project-title">{project.name}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="figma-project-list-container mobile-project-list">
          {filtered.map((project) => {
            const completion = project.completionPercentage ?? ((project.populatedFolders ?? 0) / 16) * 100;
            const percent = Math.round(Math.min(100, Math.max(0, completion)));
            return (
              <button key={project.id} type="button" className="figma-project-list-row" onClick={() => handleSelect(project)}>
                <span className="mobile-project-list-heading">
                  <span className="mobile-project-list-icon"><img src="/assets/projects/figma-project-list.svg" alt="" width={24} height={24} /></span>
                  <span className="mobile-project-list-name">{project.name}</span>
                </span>
                <span className="mobile-project-list-progress"><span>Project progress</span><strong>{percent}%</strong></span>
                <span className="mobile-project-list-track" aria-hidden="true">
                  <span style={{ width: `${percent}%` }} />
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
