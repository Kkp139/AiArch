import React, { useState, useEffect } from 'react';
import { X, Save, Trash2, AlertTriangle, CheckCircle2, Search } from 'lucide-react';
import { ProjectSummary } from '../../App';

const PROJECT_CATEGORIES = [
  'Residential Villa',
  'Commercial Tower',
  'Interior Architecture',
  'Hospitality / Resort',
  'Institutional / Cultural',
  'Urban Masterplan',
];

interface AssignableUser {
  id: string;
  fullName: string;
  role: string;
  status?: string;
}

export interface ProjectEditModalProps {
  project: ProjectSummary;
  initialMode?: 'edit' | 'delete';
  authHeaders: Record<string, string>;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  onDeleted: () => Promise<void> | void;
}

export const ProjectEditModal: React.FC<ProjectEditModalProps> = ({
  project,
  initialMode = 'edit',
  authHeaders,
  onClose,
  onSaved,
  onDeleted,
}) => {
  const [mode, setMode] = useState<'edit' | 'delete'>(initialMode);
  const [name, setName] = useState(project.name || '');
  const [category, setCategory] = useState(project.category || PROJECT_CATEGORIES[0]);
  const [siteLocation, setSiteLocation] = useState(project.siteLocation || '');
  const [totalAgreedFee, setTotalAgreedFee] = useState(String(project.totalAgreedFee ?? 0));
  const [advancePaymentReceived, setAdvancePaymentReceived] = useState(
    String(project.advancePaymentReceived ?? 0)
  );
  const [status, setStatus] = useState<'ACTIVE' | 'INACTIVE'>(
    project.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE'
  );
  const [assignedUserIds, setAssignedUserIds] = useState<string[]>(project.assignedUserIds || []);
  const [directoryUsers, setDirectoryUsers] = useState<AssignableUser[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [deleteConfirmCode, setDeleteConfirmCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/users', { headers: authHeaders })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        const list: AssignableUser[] = Array.isArray(data) ? data : data.users || [];
        setDirectoryUsers(list.filter((u) => u.role !== 'ADMIN' && u.status !== 'DEACTIVATED'));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [authHeaders]);

  const toggleUser = (userId: string) => {
    setAssignedUserIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!name.trim()) {
      setErrorMsg('Project name is required.');
      return;
    }
    if (!category.trim()) {
      setErrorMsg('Project category is required.');
      return;
    }

    const feeNum = Number(totalAgreedFee || 0);
    const advNum = Number(advancePaymentReceived || 0);
    if (Number.isNaN(feeNum) || feeNum < 0 || Number.isNaN(advNum) || advNum < 0) {
      setErrorMsg('Fee and advance payment must be 0 or greater.');
      return;
    }
    if (advNum > feeNum) {
      setErrorMsg('Advance payment cannot exceed total agreed fee.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/projects/${project.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          name: name.trim(),
          category: category.trim(),
          siteLocation: siteLocation.trim(),
          totalAgreedFee: feeNum,
          advancePaymentReceived: advNum,
          status,
          assignedUserIds: directoryUsers.length > 0 || project.assignedUserIds ? assignedUserIds : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || 'Failed to update project.');
        return;
      }
      await onSaved();
      onClose();
    } catch {
      setErrorMsg('Network error updating project. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (deleteConfirmCode.trim().toUpperCase() !== project.projectCode.toUpperCase()) {
      setErrorMsg(`Please type "${project.projectCode}" to confirm deletion.`);
      return;
    }
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/projects/${project.id}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || 'Failed to delete project.');
        return;
      }
      await onDeleted();
      onClose();
    } catch {
      setErrorMsg('Network error deleting project. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const filteredUsers = directoryUsers.filter((u) =>
    u.fullName.toLowerCase().includes(userSearch.trim().toLowerCase()) ||
    u.role.toLowerCase().includes(userSearch.trim().toLowerCase())
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="project-edit-modal-title"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.55)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        zIndex: 10020,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: '#FFFFFF',
          border: '1px solid #EAE7E3',
          borderRadius: '18px',
          width: '100%',
          maxWidth: '560px',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 24px 60px rgba(15, 23, 42, 0.22)',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid #F0ECE6',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: '#FAF8F5',
          }}
        >
          <div>
            <h3 id="project-edit-modal-title" style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#1D1D1F' }}>
              {mode === 'delete' ? `Delete ${project.name}` : `Edit ${project.name}`}
            </h3>
            <div style={{ fontSize: '12px', color: '#686869', marginTop: '2px' }}>
              Code: <strong>{project.projectCode}</strong>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            style={{
              background: '#FFFFFF',
              border: '1px solid #E5DFD5',
              borderRadius: '8px',
              width: '32px',
              height: '32px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              color: '#352618',
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: '18px 20px', overflowY: 'auto', flex: 1 }}>
          {errorMsg && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: '10px',
                backgroundColor: '#FEF3F2',
                border: '1px solid #FECDCA',
                color: '#B42318',
                fontSize: '12.5px',
                fontWeight: 600,
                marginBottom: '14px',
              }}
            >
              {errorMsg}
            </div>
          )}

          {mode === 'delete' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div
                style={{
                  padding: '14px',
                  borderRadius: '12px',
                  backgroundColor: '#FEF3F2',
                  border: '1px solid #FECDCA',
                  display: 'flex',
                  gap: '10px',
                  alignItems: 'flex-start',
                  color: '#B42318',
                }}
              >
                <AlertTriangle size={20} style={{ flexShrink: 0, marginTop: '2px' }} />
                <div style={{ fontSize: '13px', lineHeight: 1.45 }}>
                  <strong>Permanent Project Deletion</strong>
                  <div>
                    Deleting <strong>{project.name}</strong> ({project.projectCode}) will permanently remove all
                    16 folders, drawings, verifications, meetings, payments, and chats.
                    <br />
                    If you only want to pause access temporarily, switch status to <strong>Inactive</strong> instead.
                  </div>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 600, color: '#352618', marginBottom: '6px' }}>
                  Type <strong>{project.projectCode}</strong> to confirm permanent deletion:
                </label>
                <input
                  type="text"
                  value={deleteConfirmCode}
                  onChange={(e) => setDeleteConfirmCode(e.target.value)}
                  placeholder={project.projectCode}
                  data-testid="delete-project-confirm-input"
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: '10px',
                    border: '1px solid #D1D5DB',
                    fontSize: '13.5px',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', paddingTop: '6px' }}>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setMode('edit');
                  }}
                  style={{
                    padding: '9px 14px',
                    borderRadius: '10px',
                    border: '1px solid #E5DFD5',
                    background: '#FAF8F5',
                    color: '#352618',
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Back to Edit
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleDelete}
                  data-testid="confirm-delete-project-btn"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '9px 16px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#D92D20',
                    color: '#FFFFFF',
                    fontSize: '13px',
                    fontWeight: 600,
                    cursor: submitting ? 'not-allowed' : 'pointer',
                  }}
                >
                  <Trash2 size={14} />
                  <span>{submitting ? 'Deleting...' : 'Delete Permanently'}</span>
                </button>
              </div>
            </div>
          ) : (
            <form id="project-edit-form" onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#352618', marginBottom: '4px' }}>
                    Project Name *
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    data-testid="edit-project-name-input"
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '9px',
                      border: '1px solid #D1D5DB',
                      fontSize: '13px',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#352618', marginBottom: '4px' }}>
                    Status
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as 'ACTIVE' | 'INACTIVE')}
                    data-testid="edit-project-status-select"
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '9px',
                      border: '1px solid #D1D5DB',
                      fontSize: '13px',
                      backgroundColor: '#FFFFFF',
                      boxSizing: 'border-box',
                    }}
                  >
                    <option value="ACTIVE">Ongoing (Visible to Staff &amp; Clients)</option>
                    <option value="INACTIVE">Completed (Archived / Hidden)</option>
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#352618', marginBottom: '4px' }}>
                    Category *
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '9px',
                      border: '1px solid #D1D5DB',
                      fontSize: '13px',
                      backgroundColor: '#FFFFFF',
                      boxSizing: 'border-box',
                    }}
                  >
                    {!PROJECT_CATEGORIES.includes(category) && (
                      <option value={category}>{category}</option>
                    )}
                    {PROJECT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#352618', marginBottom: '4px' }}>
                    Site Location
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={siteLocation}
                    onChange={(e) => setSiteLocation(e.target.value)}
                    placeholder="e.g. Ahmedabad, Gujarat"
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '9px',
                      border: '1px solid #D1D5DB',
                      fontSize: '13px',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#352618', marginBottom: '4px' }}>
                    Total Project Fees (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    onKeyDown={(e) => { if (['e', 'E', '+', '-'].includes(e.key)) e.preventDefault(); }}
                    value={totalAgreedFee}
                    onChange={(e) => setTotalAgreedFee(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '9px',
                      border: '1px solid #D1D5DB',
                      fontSize: '13px',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#352618', marginBottom: '4px' }}>
                    Advance Received (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    onKeyDown={(e) => { if (['e', 'E', '+', '-'].includes(e.key)) e.preventDefault(); }}
                    value={advancePaymentReceived}
                    onChange={(e) => setAdvancePaymentReceived(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '9px',
                      border: '1px solid #D1D5DB',
                      fontSize: '13px',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
              </div>

              {directoryUsers.length > 0 && (
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#352618', marginBottom: '4px' }}>
                    Assigned Staff &amp; Clients ({assignedUserIds.length} selected)
                  </label>
                  <div style={{ position: 'relative', marginBottom: '6px' }}>
                    <Search
                      size={13}
                      style={{ position: 'absolute', left: '9px', top: '50%', transform: 'translateY(-50%)', color: '#86868B' }}
                    />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Filter users..."
                      style={{
                        width: '100%',
                        padding: '6px 10px 6px 28px',
                        borderRadius: '8px',
                        border: '1px solid #E5E7EB',
                        fontSize: '12px',
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>
                  <div
                    style={{
                      maxHeight: '115px',
                      overflowY: 'auto',
                      border: '1px solid #EFECE6',
                      borderRadius: '10px',
                      padding: '6px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                    }}
                  >
                    {filteredUsers.map((u) => {
                      const checked = assignedUserIds.includes(u.id);
                      return (
                        <label
                          key={u.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '5px 8px',
                            borderRadius: '7px',
                            backgroundColor: checked ? '#FAF8F5' : 'transparent',
                            cursor: 'pointer',
                            fontSize: '12px',
                          }}
                        >
                          <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleUser(u.id)}
                            />
                            <span style={{ fontWeight: 600, color: '#1D1D1F' }}>{u.fullName}</span>
                          </span>
                          <span style={{ fontSize: '11px', color: '#86868B' }}>{u.role}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingTop: '10px',
                  borderTop: '1px solid #F0ECE6',
                  marginTop: '4px',
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setMode('delete');
                  }}
                  data-testid="switch-to-delete-project-btn"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 12px',
                    borderRadius: '9px',
                    border: '1px solid #FECDCA',
                    background: '#FEF3F2',
                    color: '#B42318',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <Trash2 size={14} />
                  <span>Delete Project</span>
                </button>

                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={onClose}
                    style={{
                      padding: '8px 14px',
                      borderRadius: '9px',
                      border: '1px solid #E5DFD5',
                      background: '#FFFFFF',
                      color: '#352618',
                      fontSize: '13px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    data-testid="save-project-edit-btn"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 16px',
                      borderRadius: '9px',
                      border: 'none',
                      background: '#BF935A',
                      color: '#FFFFFF',
                      fontSize: '13px',
                      fontWeight: 600,
                      cursor: submitting ? 'not-allowed' : 'pointer',
                    }}
                  >
                    <Save size={14} />
                    <span>{submitting ? 'Saving...' : 'Save Changes'}</span>
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
