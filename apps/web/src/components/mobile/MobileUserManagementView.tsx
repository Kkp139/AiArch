import React, { useState, useEffect, useCallback } from 'react';
import { RequiredMark } from '../common/RequiredMark';
import {
  ChevronLeft,
  UserPlus,
  Search,
  ShieldCheck,
  ShieldX,
  Mail,
  Send,
  X,
  Loader2,
  CheckCircle2,
  Ban,
  FolderKanban,
  Trash2,
  Eye,
  EyeOff,
  KeyRound,
} from 'lucide-react';
import { UserRole } from '../../context/AuthContext';
import { AppUserRole, formatUserRoleLabel, isClientViewerLikeRole } from '../../utils/roleLabels';
import { ProjectSummary } from '../../App';
import { AuthHeadersInput, resolveAuthHeaders } from './mobileAuth';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import { MultiSelectDropdown } from '../shared/MultiSelectDropdown';
import { ConfirmModal } from '../shared/ConfirmModal';
import { IndianPhoneInput } from '../common/IndianPhoneInput';
import { InvitationSharePanel } from '../common/InvitationSharePanel';
import { extractIndianTenDigits, formatIndianE164, INDIAN_MOBILE_ERROR, isValidIndianTenDigits } from '../../utils/phone';
import { sanitizeUsernameInput, USERNAME_REGEX } from '../../utils/validation';

export interface MobileUserDirectoryItem {
  id: string;
  username: string;
  fullName: string;
  email?: string | null;
  mobile?: string | null;
  role: AppUserRole;
  status: string;
  assignedProjectIds?: string[];
  projects?: Array<{ id: string; projectCode: string; name: string }>;
}

export interface MobileUserManagementViewProps {
  userRole?: UserRole;
  projects?: ProjectSummary[];
  authHeaders?: Record<string, string>;
  getAuthHeaders?: AuthHeadersInput;
  onAddUserClick?: () => void;
  onBack: () => void;
}

export const MobileUserManagementView: React.FC<MobileUserManagementViewProps> = ({
  userRole = 'ADMIN',
  projects = [],
  authHeaders,
  getAuthHeaders,
  onAddUserClick,
  onBack,
}) => {
  const [users, setUsers] = useState<MobileUserDirectoryItem[]>([]);
  const [projectList, setProjectList] = useState<ProjectSummary[]>(projects);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'PENDING' | 'DEACTIVATED'>('ALL');
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  // Create Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [mobile, setMobile] = useState('');
  const [role, setRole] = useState<AppUserRole>('CLIENT_LEADER');
  const [selectedProjIds, setSelectedProjIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [generatedInvite, setGeneratedInvite] = useState<{
    invitationTemplate: string;
    recipientMobile?: string;
    recipientName?: string;
  } | null>(null);

  // Manage User Modal
  const [selectedUser, setSelectedUser] = useState<MobileUserDirectoryItem | null>(null);
  const [revealedPassword, setRevealedPassword] = useState<string | null>(null);
  const [revealingPassword, setRevealingPassword] = useState(false);
  const [resetPasswordInput, setResetPasswordInput] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [editFullName, setEditFullName] = useState('');
  const [editMobile, setEditMobile] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState<AppUserRole>('STAFF');
  const [editProjectIds, setEditProjectIds] = useState<string[]>([]);

  useEffect(() => {
    if (projects.length > 0) setProjectList(projects);
  }, [projects]);

  const fetchUsersAndProjects = useCallback(async () => {
    if (userRole !== 'ADMIN') return;
    setLoading(true);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
      const res = await fetch('/api/auth/users', { headers });
      if (res.ok) {
        const data = await res.json();
        const rows = Array.isArray(data) ? data : data.users || [];
        setUsers(rows);
      }
      if (projects.length === 0) {
        const pRes = await fetch('/api/projects', { headers });
        if (pRes.ok) {
          const pData = await pRes.json();
          setProjectList(Array.isArray(pData) ? pData : pData.projects || []);
        }
      }
    } catch {
      setBanner({ type: 'error', message: 'Network error fetching directory.' });
    } finally {
      setLoading(false);
    }
  }, [userRole, authHeaders, getAuthHeaders, projects.length]);

  useEffect(() => {
    fetchUsersAndProjects();
  }, [fetchUsersAndProjects]);

  useRealtimeSync(
    ['users'],
    () => {
      void fetchUsersAndProjects();
    },
    userRole === 'ADMIN',
  );

  if (userRole !== 'ADMIN') {
    return (
      <div style={{ flex: 1, paddingBottom: '120px' }}>
        <div className="figma-subpage-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button type="button" className="figma-back-btn" onClick={onBack}>
              <ChevronLeft size={24} />
            </button>
            <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0 }}>User Directory</h2>
          </div>
        </div>
        <div style={{ padding: '44px 20px', textAlign: 'center' }}>
          <ShieldX size={48} color="#D92D20" style={{ margin: '0 auto 14px' }} />
          <h3 style={{ fontSize: '18px', fontWeight: 700, margin: '0 0 8px' }}>Admin Access Only</h3>
          <p style={{ fontSize: '13px', color: '#686869', margin: 0 }}>
            User provisioning and RBAC assignments are strictly restricted to Studio Admins.
          </p>
        </div>
      </div>
    );
  }

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    if (!fullName.trim() || fullName.trim().length < 2) {
      setModalError('Full Name must be at least 2 characters.');
      return;
    }
    if (!isValidIndianTenDigits(mobile)) {
      setModalError(INDIAN_MOBILE_ERROR);
      return;
    }
    const cleanUsername = username.trim().toLowerCase();
    if (cleanUsername && !USERNAME_REGEX.test(cleanUsername)) {
      setModalError('Username must be 2–40 characters (letters, numbers, ., _, - only).');
      return;
    }
    if (password && (password.length < 8 || /\s/.test(password))) {
      setModalError('Password must be at least 8 characters with no spaces.');
      return;
    }
    const formattedMobile = formatIndianE164(mobile);
    const isClientCreateRole = role === 'CLIENT_LEADER' || isClientViewerLikeRole(role);
    setSubmitting(true);
    setBanner(null);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
      const res = await fetch('/api/auth/users', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          fullName: fullName.trim(),
          mobile: formattedMobile,
          username: cleanUsername || undefined,
          password: password || undefined,
          role,
          assignedProjectIds: isClientCreateRole ? selectedProjIds : [],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setGeneratedInvite({
          invitationTemplate: data.invitationTemplate || '',
          recipientMobile: formattedMobile,
          recipientName: fullName.trim(),
        });
        setFullName('');
        setUsername('');
        setPassword('');
        setMobile('');
        setSelectedProjIds([]);
        setModalError(null);
        setBanner({ type: 'success', message: `User "${data.user?.fullName || fullName}" created.` });
        await fetchUsersAndProjects();
      } else {
        setModalError(data.error || 'Could not create user.');
      }
    } catch {
      setModalError('Network error provisioning user.');
    } finally {
      setSubmitting(false);
    }
  };

  const closeManageModal = () => {
    setSelectedUser(null);
    setModalError(null);
    setRevealedPassword(null);
    setRevealingPassword(false);
    setResetPasswordInput('');
    setShowResetPassword(false);
  };

  const openManageModal = (u: MobileUserDirectoryItem) => {
    setSelectedUser(u);
    setModalError(null);
    setEditFullName(u.fullName || '');
    setEditMobile(extractIndianTenDigits(u.mobile || '') || u.mobile || '');
    setEditEmail((u as any).email || '');
    setEditRole(u.role);
    const rawProjects = (u as any).assignedProjects || u.projects;
    const ids =
      u.assignedProjectIds ||
      (Array.isArray(rawProjects) ? rawProjects.map((p: any) => String(p.id || p.projectId)) : []);
    setEditProjectIds(ids);
    setRevealedPassword(null);
    setRevealingPassword(false);
    setResetPasswordInput('');
    setShowResetPassword(false);
  };

  const handleSaveUserEdits = async () => {
    if (!selectedUser) return;
    if (!editFullName.trim()) {
      setModalError('Full Name is required.');
      return;
    }
    if (!isValidIndianTenDigits(editMobile)) {
      setModalError(INDIAN_MOBILE_ERROR);
      return;
    }
    setSubmitting(true);
    setModalError(null);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
      const profileRes = await fetch(`/api/auth/users/${encodeURIComponent(selectedUser.id)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          fullName: editFullName.trim(),
          mobile: formatIndianE164(editMobile),
          email: editEmail.trim() || null,
        }),
      });
      if (!profileRes.ok) {
        const err = await profileRes.json().catch(() => ({}));
        setModalError(err.error || 'Failed to update user details.');
        return;
      }

      const isPrimary =
        Boolean((selectedUser as any).isMainAdmin) ||
        (selectedUser.role === 'ADMIN' &&
          ['admin', 'superadmin'].includes((selectedUser.username || '').trim().toLowerCase()));

      if (!isPrimary) {
        const roleRes = await fetch(`/api/auth/users/${encodeURIComponent(selectedUser.id)}/role`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ role: editRole }),
        });
        if (!roleRes.ok) {
          const err = await roleRes.json().catch(() => ({}));
          setModalError(err.error || 'Failed to update role.');
          return;
        }
      }

      if (editRole === 'CLIENT_LEADER' || isClientViewerLikeRole(editRole)) {
        const projRes = await fetch(`/api/auth/users/${encodeURIComponent(selectedUser.id)}/assignments`, {
          method: 'PUT',
          headers,
          body: JSON.stringify({ projectIds: editProjectIds }),
        });
        if (!projRes.ok) {
          const err = await projRes.json().catch(() => ({}));
          setModalError(err.error || 'Failed to update project assignments.');
          return;
        }
      }

      closeManageModal();
      setBanner({ type: 'success', message: 'User role and project assignments updated.' });
      await fetchUsersAndProjects();
    } catch {
      setBanner({ type: 'error', message: 'Network error updating user.' });
    } finally {
      setSubmitting(false);
    }
  };

  const [deleteUserId, setDeleteUserId] = useState<string | null>(null);
  const [deletingUser, setDeletingUser] = useState(false);

  const handleUserStatusAction = async (
    userId: string,
    action: 'toggle-status' | 'approve' | 'resend-invite' | 'delete',
    nextStatus?: string,
    confirmedDelete = false
  ) => {
    if (action === 'delete' && !confirmedDelete) {
      setDeleteUserId(userId);
      return;
    }
    if (action === 'delete') setDeletingUser(true);
    setBanner(null);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
      const endpoint =
        action === 'delete'
          ? `/api/auth/users/${encodeURIComponent(userId)}`
          : action === 'approve'
          ? `/api/auth/users/${encodeURIComponent(userId)}/approve-access`
          : action === 'resend-invite'
          ? `/api/auth/users/${encodeURIComponent(userId)}/resend-invite`
          : `/api/auth/users/${encodeURIComponent(userId)}/status`;
      const res = await fetch(endpoint, {
        method: action === 'delete' ? 'DELETE' : action === 'toggle-status' ? 'PATCH' : 'POST',
        headers,
        body: action === 'delete' ? undefined : JSON.stringify(nextStatus ? { status: nextStatus } : action === 'approve' ? { approved: true } : {}),
      });
      if (res.ok) {
        if (action === 'delete') setDeleteUserId(null);
        if (action === 'resend-invite') {
          const data = await res.json().catch(() => ({}));
          const targetUserObj = users.find((usr) => usr.id === userId) || selectedUser;
          closeManageModal();
          if (data.invitationTemplate) {
            setGeneratedInvite({
              invitationTemplate: data.invitationTemplate,
              recipientMobile: targetUserObj?.mobile || undefined,
              recipientName: targetUserObj?.fullName || undefined,
            });
            setShowCreateModal(true);
          }
          setBanner({ type: 'success', message: 'Studio invitation ready to share.' });
          await fetchUsersAndProjects();
          return;
        }
        closeManageModal();
        setBanner({
          type: 'success',
          message:
            action === 'delete'
              ? 'User account deleted.'
              : action === 'approve'
              ? 'Pending user access approved.'
              : `User status updated to ${nextStatus}.`,
        });
        await fetchUsersAndProjects();
      } else {
        const err = await res.json().catch(() => ({}));
        setBanner({ type: 'error', message: err.error || 'Operation failed.' });
      }
    } catch {
      setBanner({ type: 'error', message: 'Network error processing user action.' });
    } finally {
      if (action === 'delete') setDeletingUser(false);
    }
  };

  const isUserPending = (u: MobileUserDirectoryItem) =>
    u.status !== 'DEACTIVATED' &&
    (u.status === 'PENDING' ||
      u.status === 'INVITED' ||
      u.status === 'PENDING_APPROVAL' ||
      Boolean((u as any).approvalPending) ||
      Boolean((u as any).setupToken));

  const filtered = users.filter((u) => {
    const pending = isUserPending(u);
    if (statusFilter === 'PENDING' && !pending) return false;
    if (statusFilter === 'ACTIVE' && (u.status !== 'ACTIVE' || pending)) return false;
    if (statusFilter === 'DEACTIVATED' && u.status !== 'DEACTIVATED') return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      (u.fullName || '').toLowerCase().includes(q) ||
      (u.username || '').toLowerCase().includes(q) ||
      (u.role || '').toLowerCase().includes(q) ||
      formatUserRoleLabel(u.role).toLowerCase().includes(q) ||
      (u.mobile || '').toLowerCase().includes(q) ||
      (u.email || '').toLowerCase().includes(q)
    );
  });

  return (
    <div style={{ flex: 1, paddingBottom: '120px' }}>
      <div className="figma-subpage-header">
        <div className="figma-breadcrumbs">
          <span className="figma-breadcrumb-link" onClick={onBack}>
            More
          </span>
          <span className="figma-breadcrumb-sep">&gt;</span>
          <span className="active">Users</span>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button type="button" className="figma-back-btn" onClick={onBack}>
              <ChevronLeft size={24} />
            </button>
            <div>
              <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0, color: '#0C0C0D' }}>
                User Directory
              </h2>
              <div style={{ fontSize: '12px', color: '#686869' }}>
                {filtered.length} account{filtered.length === 1 ? '' : 's'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              if (onAddUserClick) {
                onAddUserClick();
              } else {
                setShowCreateModal(true);
              }
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              backgroundColor: '#352618',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: '10px',
              padding: '8px 12px',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <UserPlus size={14} /> Add User
          </button>
        </div>

        <div className="figma-search-input-wrap">
          <Search size={18} />
          <input
            type="text"
            className="figma-search-input"
            placeholder="Search name, username or role..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        <div style={{ display: 'flex', gap: '6px', marginTop: '10px', overflowX: 'auto', paddingBottom: '2px' }}>
          {(
            [
              { id: 'ALL', label: 'All' },
              { id: 'ACTIVE', label: 'Active' },
              { id: 'PENDING', label: 'Invite Pending' },
              { id: 'DEACTIVATED', label: 'Disabled' },
            ] as const
          ).map((pill) => {
            const active = statusFilter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => setStatusFilter(pill.id)}
                style={{
                  padding: '6px 12px',
                  borderRadius: '999px',
                  border: active ? 'none' : '1px solid #E5E7EB',
                  background: active ? '#352618' : '#FFFFFF',
                  color: active ? '#FFFFFF' : '#4A4A4C',
                  fontSize: '12px',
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
      </div>

      {banner && (
        <div
          style={{
            margin: '12px 16px 0 16px',
            padding: '10px 14px',
            borderRadius: '12px',
            fontSize: '12px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: banner.type === 'success' ? '#ECFDF3' : '#FEF3F2',
            color: banner.type === 'success' ? '#027A48' : '#B42318',
          }}
        >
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

      <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {loading && users.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '50px 20px', color: '#686869' }}>
            <Loader2 size={26} color="#352618" className="animate-spin" style={{ margin: '0 auto 8px' }} />
            <div style={{ fontSize: '13px' }}>Loading studio directory...</div>
          </div>
        ) : filtered.length === 0 ? (
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '18px',
              padding: '44px 20px',
              textAlign: 'center',
            }}
          >
            <ShieldCheck size={36} color="#BF935A" style={{ margin: '0 auto 10px' }} />
            <h4 style={{ margin: '0 0 6px', fontSize: '15px', fontWeight: 700 }}>No users found</h4>
            <p style={{ margin: 0, fontSize: '12px', color: '#686869' }}>
              Provision Staff or Client accounts using &quot;Add User&quot;.
            </p>
          </div>
        ) : (
          filtered.map((u) => {
            const isPending = isUserPending(u);
            const isActive = u.status === 'ACTIVE' && !isPending;

            return (
              <div
                key={u.id}
                onClick={() => openManageModal(u)}
                style={{
                  background: '#FFFFFF',
                  borderRadius: '16px',
                  padding: '14px 16px',
                  border: '1px solid rgba(0,0,0,0.04)',
                  cursor: 'pointer',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '4px' }}>
                  <div>
                    <div style={{ fontSize: '15px', fontWeight: 700, color: '#0C0C0D' }}>
                      {u.fullName}
                    </div>
                    <div style={{ fontSize: '12px', color: '#686869' }}>
                      @{u.username} • {formatUserRoleLabel(u.role)}
                    </div>
                  </div>
                  <span
                    style={{
                      fontSize: '10px',
                      fontWeight: 700,
                      padding: '3px 8px',
                      borderRadius: '6px',
                      background: isActive ? '#ECFDF3' : isPending ? '#FFFAEB' : '#FEF3F2',
                      color: isActive ? '#027A48' : isPending ? '#B54708' : '#B42318',
                    }}
                  >
                    {u.status}
                  </span>
                </div>

                {u.email && (
                  <div style={{ fontSize: '11px', color: '#686869', display: 'flex', alignItems: 'center', gap: '4px', marginTop: '4px' }}>
                    <Mail size={11} /> {u.email}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Create User Modal */}
      {showCreateModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 4500,
            backgroundColor: 'rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'center',
          }}
        >
          <form
            onSubmit={handleCreateUser}
            style={{
              width: '100%',
              maxWidth: '480px',
              maxHeight: '88vh',
              overflowY: 'auto',
              background: '#FFFFFF',
              borderTopLeftRadius: '24px',
              borderTopRightRadius: '24px',
              padding: '22px 20px 30px 20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>Provision New User</h3>
              <button
                type="button"
                onClick={() => {
                  setShowCreateModal(false);
                  setGeneratedInvite(null);
                  setFullName('');
                  setUsername('');
                  setPassword('');
                  setMobile('');
                  setSelectedProjIds([]);
                  setModalError(null);
                }}
                style={{ background: '#F5F5F7', border: 'none', borderRadius: '50%', width: '32px', height: '32px', cursor: 'pointer' }}
              >
                <X size={16} />
              </button>
            </div>

            {modalError && (
              <div style={{ padding: '10px 12px', borderRadius: '10px', background: '#FEF2F2', color: '#B91C1C', fontSize: '12.5px', fontWeight: 600 }}>
                {modalError}
              </div>
            )}

            {generatedInvite ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <InvitationSharePanel
                  setupLink=""
                  invitationTemplate={generatedInvite.invitationTemplate}
                  recipientMobile={generatedInvite.recipientMobile}
                  recipientName={generatedInvite.recipientName}
                />
                <button
                  type="button"
                  onClick={() => {
                    setGeneratedInvite(null);
                    setShowCreateModal(false);
                  }}
                  style={{
                    background: '#352618',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: '12px',
                    padding: '12px',
                    fontSize: '14px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Done
                </button>
              </div>
            ) : (
              <>
                <div>
                  <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                    Full Name <RequiredMark />
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    placeholder="Full Name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid #E5E7EB', fontSize: '14px', boxSizing: 'border-box' }}
                  />
                </div>

                <div>
                  <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                    WhatsApp Number <RequiredMark />
                  </label>
                  <IndianPhoneInput
                    value={mobile}
                    onChange={setMobile}
                    required
                  />
                </div>

                <div>
                  <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                    Role <RequiredMark />
                  </label>
                  <select
                    value={role}
                    onChange={(e) => {
                      const nextRole = e.target.value as AppUserRole;
                      setRole(nextRole);
                      if (nextRole !== 'CLIENT_LEADER' && !isClientViewerLikeRole(nextRole)) {
                        setSelectedProjIds([]);
                      }
                    }}
                    style={{ width: '100%', padding: '10px', borderRadius: '10px', border: '1px solid #E5E7EB', fontSize: '13px', background: '#FFFFFF', boxSizing: 'border-box' }}
                  >
                    <option value="ADMIN">Admin</option>
                    <option value="STAFF">Staff Architect</option>
                    <option value="CLIENT_LEADER">Client Leader</option>
                    <option value="CLIENT_VIEWER">Client Viewer</option>
                    <option value="AGENCY">Agency</option>
                  </select>
                </div>

                {(role === 'CLIENT_LEADER' || isClientViewerLikeRole(role)) && (
                  <div>
                    <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '6px' }}>
                      Assign Projects
                    </label>
                    <MultiSelectDropdown
                      placeholder="Select projects..."
                      emptyText="No projects created yet."
                      options={projectList.map((p) => ({
                        value: p.id,
                        label: `${p.projectCode} — ${p.name}`,
                      }))}
                      selectedValues={selectedProjIds}
                      onChange={setSelectedProjIds}
                    />
                  </div>
                )}

                <div>
                  <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                    Create Username
                  </label>
                  <input
                    type="text"
                    placeholder="Optional (auto-generated if blank)"
                    maxLength={40}
                    value={username}
                    onChange={(e) => setUsername(sanitizeUsernameInput(e.target.value))}
                    style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid #E5E7EB', fontSize: '14px', boxSizing: 'border-box' }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                    Create Password
                  </label>
                  <div style={{ position: 'relative' }}>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      placeholder="Optional (auto-generated if blank)"
                      maxLength={128}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      style={{ width: '100%', padding: '10px 38px 10px 12px', borderRadius: '10px', border: '1px solid #E5E7EB', fontSize: '14px', boxSizing: 'border-box' }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: '#686869', padding: 0, display: 'flex' }}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                  <div style={{ fontSize: '11px', color: '#686869', marginTop: '4px' }}>
                    Optional — leave blank to auto-generate. If entered: min 8 chars, no spaces.
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  style={{
                    background: '#352618',
                    color: '#FFFFFF',
                    border: 'none',
                    borderRadius: '12px',
                    padding: '14px',
                    fontSize: '14px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {submitting ? 'Creating User...' : 'Create Account'}
                </button>
              </>
            )}
          </form>
        </div>
      )}

      {/* Manage User Modal */}
      {selectedUser && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 4500,
            backgroundColor: 'rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'center',
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '480px',
              maxHeight: '88vh',
              overflowY: 'auto',
              background: '#FFFFFF',
              borderTopLeftRadius: '24px',
              borderTopRightRadius: '24px',
              padding: '22px 20px 30px 20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>
                  {selectedUser.fullName}
                </h3>
                <div style={{ fontSize: '12px', color: '#686869' }}>
                  @{selectedUser.username} • {selectedUser.status}
                </div>
              </div>
              <button
                type="button"
                onClick={closeManageModal}
                style={{ background: '#F5F5F7', border: 'none', borderRadius: '50%', width: '32px', height: '32px', cursor: 'pointer' }}
              >
                <X size={16} />
              </button>
            </div>

            {modalError && (
              <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', padding: '8px 10px', borderRadius: '10px', fontSize: '12px', fontWeight: 600 }}>
                {modalError}
              </div>
            )}

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                Full Name <RequiredMark />
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={editFullName}
                onChange={(e) => setEditFullName(e.target.value)}
                style={{ width: '100%', padding: '10px', borderRadius: '10px', border: '1px solid #E5E7EB', fontSize: '13px', boxSizing: 'border-box' }}
              />
            </div>

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                WhatsApp Number <RequiredMark />
              </label>
              <IndianPhoneInput
                value={editMobile}
                onChange={setEditMobile}
                required
              />
            </div>

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                Email Address
              </label>
              <input
                type="email"
                maxLength={150}
                placeholder="Optional email address"
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
                data-testid="mobile-edit-user-email-input"
                style={{ width: '100%', padding: '10px', borderRadius: '10px', border: '1px solid #E5E7EB', fontSize: '13px', boxSizing: 'border-box' }}
              />
            </div>

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                Role Assignment
              </label>
              <select
                value={editRole}
                disabled={
                  Boolean((selectedUser as any).isMainAdmin) ||
                  (selectedUser.role === 'ADMIN' &&
                    ['admin', 'superadmin'].includes((selectedUser.username || '').trim().toLowerCase()))
                }
                onChange={(e) => setEditRole(e.target.value as AppUserRole)}
                style={{ width: '100%', padding: '10px', borderRadius: '10px', border: '1px solid #E5E7EB', fontSize: '13px', background: '#FFFFFF' }}
              >
                <option value="ADMIN">Admin</option>
                <option value="STAFF">Staff Architect</option>
                <option value="CLIENT_LEADER">Client Leader</option>
                <option value="CLIENT_VIEWER">Client Viewer</option>
                <option value="AGENCY">Agency</option>
              </select>
            </div>

            {(editRole === 'CLIENT_LEADER' || isClientViewerLikeRole(editRole)) && (
              <div>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'flex', alignItems: 'center', gap: '5px', marginBottom: '6px' }}>
                  <FolderKanban size={13} /> Project Access
                </label>
                <MultiSelectDropdown
                  placeholder="Select projects..."
                  options={projectList.map((p) => ({
                    value: p.id,
                    label: `${p.projectCode} — ${p.name}`,
                  }))}
                  selectedValues={editProjectIds}
                  onChange={setEditProjectIds}
                />
              </div>
            )}

            <button
              type="button"
              disabled={submitting}
              onClick={handleSaveUserEdits}
              style={{
                background: '#352618',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '12px',
                padding: '12px',
                fontSize: '13px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Save Role &amp; Projects
            </button>

            <div style={{ padding: '10px 12px', borderRadius: '12px', background: '#FAF8F5', border: '1px solid #EAE4DA', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#352618', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <KeyRound size={13} color="#BF935A" /> Login Password
                </span>
                <button
                  type="button"
                  disabled={revealingPassword}
                  onClick={async () => {
                    if (revealedPassword) {
                      setRevealedPassword(null);
                      return;
                    }
                    setRevealingPassword(true);
                    try {
                      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
                      const res = await fetch(`/api/auth/users/${encodeURIComponent(selectedUser.id)}/credential`, { headers });
                      const data = await res.json().catch(() => ({}));
                      if (res.ok && data.password) {
                        setRevealedPassword(data.password);
                      } else {
                        setBanner({ type: 'error', message: data.error || 'Saved password unavailable.' });
                      }
                    } finally {
                      setRevealingPassword(false);
                    }
                  }}
                  style={{ border: '1px solid #E5DFD5', background: '#FFFFFF', borderRadius: '8px', padding: '4px 10px', fontSize: '11.5px', fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                >
                  {revealedPassword ? <EyeOff size={12} /> : <Eye size={12} />}
                  <span>{revealingPassword ? '...' : revealedPassword ? 'Hide' : 'View'}</span>
                </button>
              </div>
              {revealedPassword && (
                <div style={{ fontFamily: 'monospace', fontSize: '13px', background: '#FFFFFF', padding: '6px 10px', borderRadius: '8px', border: '1px solid #E5DFD5' }}>
                  {revealedPassword}
                </div>
              )}
              <div style={{ display: 'flex', gap: '6px' }}>
                <div style={{ position: 'relative', flex: 1 }}>
                  <input
                    type={showResetPassword ? 'text' : 'password'}
                    placeholder="New password (min 8 chars)"
                    maxLength={128}
                    value={resetPasswordInput}
                    onChange={(e) => setResetPasswordInput(e.target.value)}
                    style={{ width: '100%', padding: '8px 30px 8px 10px', borderRadius: '8px', border: '1px solid #E5E7EB', fontSize: '12.5px', boxSizing: 'border-box' }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowResetPassword((p) => !p)}
                    style={{ position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: '#686869', padding: 0, display: 'flex' }}
                  >
                    {showResetPassword ? <EyeOff size={13} /> : <Eye size={13} />}
                  </button>
                </div>
                <button
                  type="button"
                  disabled={submitting || !resetPasswordInput}
                  onClick={async () => {
                    if (!resetPasswordInput || resetPasswordInput.length < 8 || /\s/.test(resetPasswordInput)) {
                      setBanner({ type: 'error', message: 'Password must be min 8 characters, no spaces.' });
                      return;
                    }
                    setSubmitting(true);
                    try {
                      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
                      const res = await fetch('/api/auth/admin/change-user-password', {
                        method: 'POST',
                        headers,
                        body: JSON.stringify({ userId: selectedUser.id, newPassword: resetPasswordInput }),
                      });
                      const data = await res.json().catch(() => ({}));
                      if (res.ok) {
                        setRevealedPassword(resetPasswordInput);
                        setResetPasswordInput('');
                        setBanner({ type: 'success', message: 'Password updated.' });
                      } else {
                        setBanner({ type: 'error', message: data.error || 'Failed to update password.' });
                      }
                    } finally {
                      setSubmitting(false);
                    }
                  }}
                  style={{ background: '#FAF5ED', color: '#352618', border: '1px solid #E5DFD5', borderRadius: '8px', padding: '0 10px', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                >
                  Reset
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', paddingTop: '6px', borderTop: '1px solid #F0F0F2' }}>
              {selectedUser.status !== 'ACTIVE' && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleUserStatusAction(selectedUser.id, 'approve')}
                  style={{
                    flex: 1,
                    padding: '10px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#ECFDF3',
                    color: '#027A48',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '4px',
                  }}
                >
                  <CheckCircle2 size={13} /> Approve Access
                </button>
              )}

              {isUserPending(selectedUser) && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleUserStatusAction(selectedUser.id, 'resend-invite')}
                  style={{
                    flex: 1,
                    padding: '10px',
                    borderRadius: '10px',
                    border: '1px solid #E5E7EB',
                    background: '#F9F9FB',
                    color: '#352618',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '4px',
                  }}
                >
                  <Send size={13} /> Resend Invite
                </button>
              )}

              {(selectedUser as any).isMainAdmin ||
              (selectedUser.role === 'ADMIN' &&
                ['admin', 'superadmin'].includes((selectedUser.username || '').trim().toLowerCase())) ? (
                <span
                  style={{
                    flex: 2,
                    textAlign: 'center',
                    fontSize: '12px',
                    fontWeight: 700,
                    color: '#695132',
                    background: '#F9F4EF',
                    padding: '10px',
                    borderRadius: '10px',
                  }}
                >
                  Primary Admin
                </span>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() =>
                      handleUserStatusAction(
                        selectedUser.id,
                        'toggle-status',
                        selectedUser.status === 'ACTIVE' ? 'DEACTIVATED' : 'ACTIVE'
                      )
                    }
                    style={{
                      flex: 1,
                      padding: '10px',
                      borderRadius: '10px',
                      border: 'none',
                      background: selectedUser.status === 'ACTIVE' ? '#FEF3F2' : '#ECFDF3',
                      color: selectedUser.status === 'ACTIVE' ? '#B42318' : '#027A48',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '4px',
                    }}
                  >
                    <Ban size={13} /> {selectedUser.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                  </button>

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleUserStatusAction(selectedUser.id, 'delete')}
                    style={{
                      flex: 1,
                      padding: '10px',
                      borderRadius: '10px',
                      border: 'none',
                      background: '#FEF3F2',
                      color: '#D92D20',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '4px',
                    }}
                  >
                    <Trash2 size={13} /> Delete
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
      <ConfirmModal
        isOpen={Boolean(deleteUserId)}
        title="Delete User Account"
        message="Delete this user account? Their login will be disabled while preserving studio history."
        confirmLabel="Delete User"
        variant="danger"
        busy={deletingUser}
        onConfirm={() => {
          if (deleteUserId) void handleUserStatusAction(deleteUserId, 'delete', undefined, true);
        }}
        onCancel={() => setDeleteUserId(null)}
      />
    </div>
  );
};
