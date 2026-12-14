import React, { useCallback, useEffect, useState } from 'react';
import {
  Briefcase,
  ChevronLeft,
  FolderKanban,
  LayoutGrid,
  List as ListIcon,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { UserRole } from '../../context/AuthContext';
import { RequiredMark } from '../common/RequiredMark';
import { SitePhotosGalleryView, type SitePhotoDocItem } from './SitePhotosGalleryView';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';

export interface PortfolioProjectItem {
  id: string;
  name: string;
  location?: string | null;
  category?: string | null;
  description?: string | null;
  createdAt?: string;
  createdBy?: { id: string; fullName: string } | null;
  _count?: { items: number };
  items?: SitePhotoDocItem[];
}

interface PortfolioViewProps {
  userRole: UserRole;
  authHeaders: Record<string, string>;
  onBack: () => void;
  compact?: boolean;
}

export const PortfolioView: React.FC<PortfolioViewProps> = ({
  userRole,
  authHeaders,
  onBack,
  compact = false,
}) => {
  const isAdmin = userRole === 'ADMIN';
  const [projects, setProjects] = useState<PortfolioProjectItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [selectedProject, setSelectedProject] = useState<PortfolioProjectItem | null>(null);
  const [selectedItems, setSelectedItems] = useState<SitePhotoDocItem[]>([]);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [projectModal, setProjectModal] = useState<{
    mode: 'create' | 'edit';
    project?: PortfolioProjectItem;
  } | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [locationInput, setLocationInput] = useState('');
  const [categoryInput, setCategoryInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<PortfolioProjectItem | null>(null);

  const loadProjects = useCallback(async () => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/portfolio/projects', { headers: authHeaders });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({ type: 'error', text: data.error || 'Failed to load portfolio projects.' });
      } else {
        setProjects(Array.isArray(data.projects) ? data.projects : []);
      }
    } catch {
      setBanner({ type: 'error', text: 'Network error loading portfolio.' });
    } finally {
      setLoading(false);
    }
  }, [authHeaders, isAdmin]);

  const loadProjectDetail = useCallback(
    async (projectId: string) => {
      if (!isAdmin) return;
      try {
        const res = await fetch(`/api/portfolio/projects/${encodeURIComponent(projectId)}`, {
          headers: authHeaders,
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.project) {
          setSelectedProject(data.project);
          setSelectedItems(Array.isArray(data.project.items) ? data.project.items : []);
        }
      } catch {
        // Retain current view state on transient network error
      }
    },
    [authHeaders, isAdmin],
  );

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  useRealtimeSync(['portfolio'], () => {
    void loadProjects();
    if (selectedProject) {
      void loadProjectDetail(selectedProject.id);
    }
  });

  if (!isAdmin) {
    return (
      <div
        data-testid="portfolio-access-denied"
        style={{
          padding: compact ? '24px 16px' : '40px 24px',
          textAlign: 'center',
          color: '#686869',
        }}
      >
        <Briefcase size={36} color="#BF935A" style={{ margin: '0 auto 10px' }} />
        <h3 style={{ margin: '0 0 6px', color: '#1D1D1F' }}>Portfolio Access Restricted</h3>
        <p style={{ margin: '0 0 14px', fontSize: '13px' }}>
          Studio Portfolio is accessible to Administrators only.
        </p>
        <button
          type="button"
          onClick={onBack}
          style={{
            padding: '8px 16px',
            borderRadius: '10px',
            border: 'none',
            background: '#352618',
            color: '#FFFFFF',
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          Back to Dashboard
        </button>
      </div>
    );
  }

  const openCreateModal = () => {
    setNameInput('');
    setLocationInput('');
    setCategoryInput('');
    setDescInput('');
    setModalError(null);
    setProjectModal({ mode: 'create' });
  };

  const openEditModal = (proj: PortfolioProjectItem) => {
    setNameInput(proj.name);
    setLocationInput(proj.location || '');
    setCategoryInput(proj.category || '');
    setDescInput(proj.description || '');
    setModalError(null);
    setProjectModal({ mode: 'edit', project: proj });
  };

  const handleSaveProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const trimmedName = nameInput.trim();
    if (!trimmedName) {
      setModalError('Project name is required.');
      return;
    }

    setBusy(true);
    setModalError(null);
    try {
      const isEdit = projectModal?.mode === 'edit' && projectModal.project;
      const url = isEdit
        ? `/api/portfolio/projects/${encodeURIComponent(projectModal.project!.id)}`
        : '/api/portfolio/projects';
      const method = isEdit ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmedName,
          location: locationInput.trim() || null,
          category: categoryInput.trim() || null,
          description: descInput.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setModalError(data.error || 'Failed to save portfolio project.');
        return;
      }
      setProjectModal(null);
      setBanner({
        type: 'success',
        text: isEdit ? `Updated "${trimmedName}".` : `Created "${trimmedName}" in Portfolio.`,
      });
      await loadProjects();
      if (selectedProject && isEdit && projectModal.project?.id === selectedProject.id) {
        await loadProjectDetail(selectedProject.id);
      }
    } catch {
      setModalError('Network error saving portfolio project.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteProject = async () => {
    if (!deleteTarget || busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/portfolio/projects/${encodeURIComponent(deleteTarget.id)}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({ type: 'error', text: data.error || 'Failed to delete portfolio project.' });
      } else {
        setBanner({ type: 'success', text: `Deleted "${deleteTarget.name}" from Portfolio.` });
        if (selectedProject?.id === deleteTarget.id) {
          setSelectedProject(null);
          setSelectedItems([]);
        }
        await loadProjects();
      }
    } catch {
      setBanner({ type: 'error', text: 'Network error deleting portfolio project.' });
    } finally {
      setDeleteTarget(null);
      setBusy(false);
    }
  };

  if (selectedProject) {
    return (
      <div style={{ padding: compact ? '12px 16px 80px' : '24px 32px' }}>
        <SitePhotosGalleryView
          projectCode={selectedProject.id}
          projectName={
            [selectedProject.name, selectedProject.location].filter(Boolean).join(' • ') ||
            selectedProject.name
          }
          documents={selectedItems}
          headers={authHeaders}
          portfolioProjectId={selectedProject.id}
          title={selectedProject.name}
          onBack={() => {
            setSelectedProject(null);
            setSelectedItems([]);
            void loadProjects();
          }}
          onRefresh={() => loadProjectDetail(selectedProject.id)}
          compact={compact}
        />
      </div>
    );
  }

  const filtered = projects.filter((p) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      (p.location || '').toLowerCase().includes(q) ||
      (p.category || '').toLowerCase().includes(q)
    );
  });

  return (
    <div
      data-testid="portfolio-view"
      style={{
        padding: compact ? '14px 16px 96px' : '24px 32px',
        maxWidth: compact ? '100%' : '1280px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: compact ? 'flex-start' : 'center',
          justifyContent: 'space-between',
          flexDirection: compact ? 'column' : 'row',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Dashboard"
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '10px',
              border: '1px solid #E5DFD5',
              background: '#FFFFFF',
              color: '#352618',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <ChevronLeft size={18} />
          </button>
          <div>
            <h1 style={{ margin: 0, fontSize: compact ? '20px' : '24px', fontWeight: 800, color: '#1D1D1F' }}>
              Portfolio
            </h1>
            <div style={{ fontSize: '12.5px', color: '#686869' }}>
              Studio Showcase Projects • Admin Only ({projects.length})
            </div>
          </div>
        </div>

        <button
          type="button"
          data-testid="new-portfolio-project-btn"
          onClick={openCreateModal}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '10px 16px',
            borderRadius: '12px',
            border: 'none',
            background: '#352618',
            color: '#FFFFFF',
            fontSize: '13px',
            fontWeight: 700,
            cursor: 'pointer',
            width: compact ? '100%' : 'auto',
            justifyContent: 'center',
          }}
        >
          <Plus size={16} /> New Portfolio Project
        </button>
      </div>

      {/* Search & Grid/List Toggle */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
        <div
          style={{
            flex: 1,
            minWidth: '200px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            background: '#FFFFFF',
            border: '1px solid #E5DFD5',
            borderRadius: '12px',
            padding: '9px 12px',
          }}
        >
          <Search size={16} color="#979798" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search portfolio projects..."
            style={{
              border: 'none',
              outline: 'none',
              background: 'transparent',
              fontSize: '13.5px',
              width: '100%',
              color: '#1D1D1F',
            }}
          />
        </div>

        <div
          role="group"
          aria-label="Portfolio View Mode"
          style={{
            display: 'inline-flex',
            background: '#FFFFFF',
            border: '1px solid #E5DFD5',
            borderRadius: '12px',
            padding: '3px',
            gap: '2px',
          }}
        >
          <button
            type="button"
            aria-label="Grid View"
            aria-pressed={viewMode === 'grid'}
            onClick={() => setViewMode('grid')}
            style={{
              padding: '7px 10px',
              borderRadius: '9px',
              border: 'none',
              background: viewMode === 'grid' ? '#352618' : 'transparent',
              color: viewMode === 'grid' ? '#FFFFFF' : '#686869',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <LayoutGrid size={16} />
          </button>
          <button
            type="button"
            aria-label="List View"
            aria-pressed={viewMode === 'list'}
            onClick={() => setViewMode('list')}
            style={{
              padding: '7px 10px',
              borderRadius: '9px',
              border: 'none',
              background: viewMode === 'list' ? '#352618' : 'transparent',
              color: viewMode === 'list' ? '#FFFFFF' : '#686869',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <ListIcon size={16} />
          </button>
        </div>
      </div>

      {banner && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: '12px',
            fontSize: '13px',
            fontWeight: 600,
            background: banner.type === 'success' ? '#ECFDF3' : '#FEF3F2',
            color: banner.type === 'success' ? '#027A48' : '#B42318',
            border: `1px solid ${banner.type === 'success' ? '#ABEFC6' : '#FECDCA'}`,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'inherit' }}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {loading ? (
        <div style={{ textAlign: 'center', padding: '48px 16px', color: '#686869' }}>
          <Loader2 size={24} className="animate-spin" style={{ margin: '0 auto 8px' }} />
          <div>Loading Studio Portfolio...</div>
        </div>
      ) : filtered.length === 0 ? (
        <div
          data-testid="portfolio-empty-state"
          style={{
            background: '#FFFFFF',
            border: '1px dashed #D7CFC2',
            borderRadius: '18px',
            padding: '48px 20px',
            textAlign: 'center',
          }}
        >
          <FolderKanban size={38} color="#BF935A" style={{ margin: '0 auto 10px' }} />
          <h3 style={{ margin: '0 0 6px', fontSize: '16px', fontWeight: 700, color: '#1D1D1F' }}>
            {searchQuery.trim() ? `No portfolio projects match "${searchQuery}"` : 'No Portfolio Projects Yet'}
          </h3>
          <p style={{ margin: '0 0 14px', fontSize: '13px', color: '#686869' }}>
            Add your best studio projects (e.g. Ahmedabad Metro) and upload photos, PDFs, and videos to showcase anywhere.
          </p>
          {!searchQuery.trim() && (
            <button
              type="button"
              onClick={openCreateModal}
              style={{
                padding: '9px 16px',
                borderRadius: '10px',
                border: 'none',
                background: '#352618',
                color: '#FFFFFF',
                fontSize: '13px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              + Create Portfolio Project
            </button>
          )}
        </div>
      ) : (
        <div
          data-testid={viewMode === 'grid' ? 'portfolio-grid' : 'portfolio-list'}
          style={
            viewMode === 'grid'
              ? {
                  display: 'grid',
                  gridTemplateColumns: compact ? '1fr' : 'repeat(auto-fill, minmax(280px, 1fr))',
                  gap: '14px',
                }
              : {
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }
          }
        >
          {filtered.map((proj) => {
            const count = proj._count?.items ?? proj.items?.length ?? 0;
            return (
              <div
                key={proj.id}
                data-testid={`portfolio-card-${proj.id}`}
                style={{
                  background: '#FFFFFF',
                  borderRadius: '16px',
                  border: '1px solid #EAE5DD',
                  padding: viewMode === 'grid' ? '16px' : '12px 16px',
                  display: 'flex',
                  flexDirection: viewMode === 'grid' ? 'column' : 'row',
                  alignItems: viewMode === 'grid' ? 'stretch' : 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.03)',
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setSelectedProject(proj);
                    void loadProjectDetail(proj.id);
                  }}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    border: 'none',
                    background: 'transparent',
                    padding: 0,
                    textAlign: 'left',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: viewMode === 'grid' ? 'column' : 'row',
                    alignItems: viewMode === 'grid' ? 'flex-start' : 'center',
                    gap: viewMode === 'grid' ? '10px' : '12px',
                  }}
                >
                  <div
                    style={{
                      width: '42px',
                      height: '42px',
                      borderRadius: '12px',
                      background: '#F4EFEA',
                      color: '#352618',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Briefcase size={20} />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '15px', fontWeight: 800, color: '#1D1D1F', wordBreak: 'break-word' }}>
                      {proj.name}
                    </div>
                    <div style={{ fontSize: '12px', color: '#686869', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      {proj.location && (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                          <MapPin size={11} /> {proj.location}
                        </span>
                      )}
                      {proj.category && <span>• {proj.category}</span>}
                      <span>• {count} {count === 1 ? 'Item' : 'Items'}</span>
                    </div>
                  </div>
                </button>

                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    aria-label={`Edit ${proj.name}`}
                    onClick={() => openEditModal(proj)}
                    style={{
                      padding: '6px 9px',
                      borderRadius: '8px',
                      border: '1px solid #E5DFD5',
                      background: '#FAF8F5',
                      color: '#352618',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: '12px',
                      fontWeight: 600,
                    }}
                  >
                    <Pencil size={13} /> Edit
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${proj.name}`}
                    onClick={() => setDeleteTarget(proj)}
                    style={{
                      padding: '6px 9px',
                      borderRadius: '8px',
                      border: '1px solid #FECDCA',
                      background: '#FEF3F2',
                      color: '#B42318',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Portfolio Project Modal */}
      {projectModal && (
        <div
          data-testid="portfolio-project-modal"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 90,
            background: 'rgba(12, 12, 13, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <form
            onSubmit={handleSaveProject}
            style={{
              width: '100%',
              maxWidth: '440px',
              maxHeight: 'min(90vh, calc(100dvh - 32px))',
              overflowY: 'auto',
              boxSizing: 'border-box',
              background: '#FFFFFF',
              borderRadius: '18px',
              padding: '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
              boxShadow: '0 20px 50px rgba(0,0,0,0.2)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: '#1D1D1F' }}>
                {projectModal.mode === 'edit' ? 'Edit Portfolio Project' : 'New Portfolio Project'}
              </h3>
              <button
                type="button"
                onClick={() => setProjectModal(null)}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#686869' }}
              >
                <X size={18} />
              </button>
            </div>

            {modalError && (
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: '8px',
                  background: '#FEF3F2',
                  color: '#B42318',
                  fontSize: '12.5px',
                  fontWeight: 600,
                }}
              >
                {modalError}
              </div>
            )}

            <div>
              <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#1D1D1F', marginBottom: '4px' }}>
                Project Name <RequiredMark />
              </label>
              <input
                type="text"
                data-testid="portfolio-name-input"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="e.g. Ahmedabad Metro"
                maxLength={120}
                style={{
                  width: '100%',
                  padding: '9px 11px',
                  borderRadius: '10px',
                  border: '1px solid #D7CFC2',
                  fontSize: '13.5px',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#1D1D1F', marginBottom: '4px' }}>
                Location (Optional)
              </label>
              <input
                type="text"
                value={locationInput}
                onChange={(e) => setLocationInput(e.target.value)}
                placeholder="e.g. Ahmedabad, Gujarat"
                maxLength={120}
                style={{
                  width: '100%',
                  padding: '9px 11px',
                  borderRadius: '10px',
                  border: '1px solid #D7CFC2',
                  fontSize: '13.5px',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#1D1D1F', marginBottom: '4px' }}>
                Category (Optional)
              </label>
              <input
                type="text"
                value={categoryInput}
                onChange={(e) => setCategoryInput(e.target.value)}
                placeholder="e.g. Infrastructure / Commercial"
                maxLength={80}
                style={{
                  width: '100%',
                  padding: '9px 11px',
                  borderRadius: '10px',
                  border: '1px solid #D7CFC2',
                  fontSize: '13.5px',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#1D1D1F', marginBottom: '4px' }}>
                Description (Optional)
              </label>
              <textarea
                rows={2}
                value={descInput}
                onChange={(e) => setDescInput(e.target.value)}
                placeholder="Short showcase highlights..."
                maxLength={500}
                style={{
                  width: '100%',
                  padding: '9px 11px',
                  borderRadius: '10px',
                  border: '1px solid #D7CFC2',
                  fontSize: '13.5px',
                  boxSizing: 'border-box',
                  resize: 'vertical',
                }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
              <button
                type="button"
                disabled={busy}
                onClick={() => setProjectModal(null)}
                style={{
                  padding: '9px 14px',
                  borderRadius: '10px',
                  border: '1px solid #D7CFC2',
                  background: '#FFFFFF',
                  color: '#352618',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="portfolio-save-btn"
                disabled={busy}
                style={{
                  padding: '9px 16px',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#352618',
                  color: '#FFFFFF',
                  fontWeight: 700,
                  cursor: 'pointer',
                  opacity: busy ? 0.6 : 1,
                }}
              >
                {busy ? 'Saving...' : projectModal.mode === 'edit' ? 'Save Changes' : 'Create Project'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirm Modal */}
      {deleteTarget && (
        <div
          data-testid="portfolio-delete-modal"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 95,
            background: 'rgba(12, 12, 13, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '400px',
              maxHeight: 'min(90vh, calc(100dvh - 32px))',
              overflowY: 'auto',
              boxSizing: 'border-box',
              background: '#FFFFFF',
              borderRadius: '18px',
              padding: '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: '#1D1D1F' }}>
              Delete "{deleteTarget.name}"?
            </h3>
            <p style={{ margin: 0, fontSize: '13px', color: '#686869' }}>
              This will permanently remove this Portfolio project and all {deleteTarget._count?.items ?? 0} uploaded media file(s).
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                disabled={busy}
                onClick={() => setDeleteTarget(null)}
                style={{
                  padding: '8px 14px',
                  borderRadius: '10px',
                  border: '1px solid #D7CFC2',
                  background: '#FFFFFF',
                  color: '#352618',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="portfolio-confirm-delete-btn"
                disabled={busy}
                onClick={() => void handleConfirmDeleteProject()}
                style={{
                  padding: '8px 14px',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#D92D20',
                  color: '#FFFFFF',
                  fontWeight: 700,
                  cursor: 'pointer',
                  opacity: busy ? 0.6 : 1,
                }}
              >
                {busy ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
