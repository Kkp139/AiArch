import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { RequiredMark } from '../common/RequiredMark';
import { MultiSelectDropdown } from '../shared/MultiSelectDropdown';
import { ConfirmModal } from '../shared/ConfirmModal';
import { WorkSlotsEditor } from '../shared/WorkSlotsEditor';
import { ToastBanner } from '../shared/ToastBanner';
import { formatDateTimeDDMMYYYY } from '../../utils/dateFormat';
import { formatUserRoleLabel, isClientViewerLikeRole } from '../../utils/roleLabels';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import {
  DEFAULT_WORK_UPDATE_SLOTS,
  WorkUpdateSlot,
  normalizeWorkUpdateSlots,
  validateWorkUpdateSlots,
} from '../../utils/workSlots';
import {
  Users,
  Sliders,
  Activity,
  Laptop,
  UserPlus,
  Search,
  Copy,
  CheckCircle2,
  ShieldAlert,
  Lock,
  RefreshCw,
  Edit3,
  Power,
  Trash2,
  X,
  Download,
  Database,
  Send,
  Eye,
  EyeOff,
  KeyRound,
} from 'lucide-react';
import { UserRole } from '../../context/AuthContext';
import type { ProjectSummary } from '../../App';
import { purgePwaSessionCache } from '../../pwa/registerServiceWorker';
import { usePwaInstall } from '../../pwa/usePwaInstall';
import { IndianPhoneInput } from '../common/IndianPhoneInput';
import { InvitationSharePanel } from '../common/InvitationSharePanel';
import {
  extractIndianTenDigits,
  formatIndianE164,
  INDIAN_MOBILE_ERROR,
  isValidIndianTenDigits,
} from '../../utils/phone';
import { sanitizeUsernameInput, USERNAME_REGEX } from '../../utils/validation';

export type GovernanceTab = 'users' | 'studio' | 'audit' | 'devices';

export interface DesktopSettingsViewProps {
  userRole: UserRole;
  projects?: ProjectSummary[];
  initialTab?: GovernanceTab;
  getAuthHeaders?: () => Record<string, string>;
  onProjectsRefresh?: () => Promise<void> | void;
}

interface ManagedUserItem {
  id: string;
  fullName: string;
  username?: string;
  mobile: string;
  email?: string;
  role: UserRole;
  status: 'ACTIVE' | 'DEACTIVATED' | 'PENDING_APPROVAL';
  accountStatus?: 'ACTIVE' | 'INVITE_PENDING' | 'DISABLED';
  setupToken?: string | null;
  approvalPending?: boolean;
  assignedProjectIds: string[];
  createdAt?: string;
}

interface StudioSettingsState {
  firmName: string;
  updateTriggerMode: 'FIXED_SLOTS' | 'INTERVAL';
  fixedUpdateSlots: WorkUpdateSlot[];
  maxFileSizeMb: number;
  allowedExtensions: string;
}

interface AuditLogEntry {
  id: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId?: string;
  summary: string;
  createdAt: string;
}

interface DeviceSessionItem {
  id: string;
  userId?: string;
  userName: string;
  username?: string;
  userRole?: string;
  userMobile?: string | null;
  assignedProjects?: Array<{ id: string; projectCode: string; name: string }>;
  deviceLabel: string;
  ipAddress?: string;
  status: 'PENDING' | 'TRUSTED' | 'APPROVED' | 'REVOKED';
  lastSeenAt?: string;
  createdAt?: string;
}

export const DesktopSettingsView: React.FC<DesktopSettingsViewProps> = ({
  userRole,
  projects = [],
  initialTab = 'users',
  getAuthHeaders,
  onProjectsRefresh,
}) => {
  const isAdmin = userRole === 'ADMIN';

  const [activeTab, setActiveTab] = useState<GovernanceTab>(initialTab);
  const { canShowInstallButton, triggerInstall } = usePwaInstall();

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);
  const [loading, setLoading] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(
    null,
  );
  const dismissBanner = useCallback(() => setBanner(null), []);
  const [modalError, setModalError] = useState<string | null>(null);

  // Tab 1: Users
  const [users, setUsers] = useState<ManagedUserItem[]>([]);
  const [userSearch, setUserSearch] = useState<string>('');
  const [userStatusFilter, setUserStatusFilter] = useState<
    'ALL' | 'ACTIVE' | 'PENDING' | 'DEACTIVATED'
  >('ALL');
  const [showInviteModal, setShowInviteModal] = useState<boolean>(false);
  const [inviteFullName, setInviteFullName] = useState<string>('');
  const [inviteUsername, setInviteUsername] = useState<string>('');
  const [inviteMobile, setInviteMobile] = useState<string>('');
  const [invitePassword, setInvitePassword] = useState<string>('');
  const [showInvitePassword, setShowInvitePassword] = useState<boolean>(false);
  const [inviteRole, setInviteRole] = useState<UserRole>('STAFF');
  const [inviteProjects, setInviteProjects] = useState<string[]>([]);
  const [generatedInvite, setGeneratedInvite] = useState<{
    setupLink: string;
    invitationTemplate?: string;
    emailSent?: boolean;
    recipientMobile?: string;
    recipientName?: string;
  } | null>(null);

  // Edit User Modal (profile + role + assigned projects + credential view/reset)
  const [editUserTarget, setEditUserTarget] = useState<ManagedUserItem | null>(null);
  const [editUserFullName, setEditUserFullName] = useState<string>('');
  const [editUserMobile, setEditUserMobile] = useState<string>('');
  const [editUserEmail, setEditUserEmail] = useState<string>('');
  const [editUserRole, setEditUserRole] = useState<UserRole>('STAFF');
  const [editUserProjectIds, setEditUserProjectIds] = useState<string[]>([]);
  const [revealedPassword, setRevealedPassword] = useState<string | null>(null);
  const [revealingPassword, setRevealingPassword] = useState<boolean>(false);
  const [resetPasswordInput, setResetPasswordInput] = useState<string>('');
  const [showResetPassword, setShowResetPassword] = useState<boolean>(false);

  // Tab 2: Studio Configuration
  const [studioSettings, setStudioSettings] = useState<StudioSettingsState>({
    firmName: 'A&F Design',
    updateTriggerMode: 'FIXED_SLOTS',
    fixedUpdateSlots: DEFAULT_WORK_UPDATE_SLOTS,
    maxFileSizeMb: 50,
    allowedExtensions: '.pdf,.dwg,.dxf,.dgn,.jpg,.jpeg,.png,.webp',
  });

  // Tab 3: Audit Logs
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [auditSearch, setAuditSearch] = useState<string>('');
  const [auditEntityFilter, setAuditEntityFilter] = useState<string>('ALL');

  // Tab 4: Devices
  const [devices, setDevices] = useState<DeviceSessionItem[]>([]);
  const [deviceStatusFilter, setDeviceStatusFilter] = useState<'PENDING' | 'APPROVED' | 'REVOKED'>('PENDING');

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const authHeaders = useCallback(
    () => (getAuthHeaders ? getAuthHeaders() : { 'Content-Type': 'application/json' }),
    [getAuthHeaders],
  );

  const loadTabData = useCallback(
    async (tab: GovernanceTab) => {
      if (!isAdmin) return;
      setLoading(true);
      try {
        if (tab === 'users') {
          const res = await fetch('/api/auth/users', { headers: authHeaders() });
          if (!res.ok) throw new Error('Failed to load users directory');
          const data = await res.json();
          const list: any[] = Array.isArray(data) ? data : data.users || [];
          setUsers(
            list.map((u) => ({
              id: String(u.id),
              fullName: u.fullName || u.username || 'Studio User',
              username: u.username,
              mobile: u.mobile || '',
              email: u.email || '',
              role: (u.role || 'STAFF') as UserRole,
              isMainAdmin: Boolean(u.isMainAdmin),
              setupToken: u.setupToken ?? null,
              status: u.approvalPending
                ? 'PENDING_APPROVAL'
                : (u.status || 'ACTIVE') as ManagedUserItem['status'],
              approvalPending: Boolean(u.approvalPending || u.status === 'PENDING_APPROVAL'),
              assignedProjectIds: Array.isArray(u.assignedProjectIds)
                ? u.assignedProjectIds.map(String)
                : Array.isArray(u.assignedProjects)
                  ? u.assignedProjects.map((p: any) => String(p.id || p.projectId))
                  : Array.isArray(u.projects)
                    ? u.projects.map((p: any) => String(p.projectId || p.id))
                    : [],
              createdAt: u.createdAt,
            })),
          );
        } else if (tab === 'studio') {
          const res = await fetch('/api/settings', { headers: authHeaders() });
          if (!res.ok) throw new Error('Failed to load studio settings');
          if (res.ok) {
            const s = await res.json();
            const cfg = s.settings || s;
            setStudioSettings((prev) => ({
              firmName: cfg.firmName || prev.firmName,
              updateTriggerMode:
                cfg.updateTriggerMode || prev.updateTriggerMode,
              fixedUpdateSlots: normalizeWorkUpdateSlots(cfg.fixedUpdateSlots),
              maxFileSizeMb: Number(cfg.maxFileSizeMb) || prev.maxFileSizeMb,
              allowedExtensions:
                cfg.allowedExtensions || prev.allowedExtensions,
            }));
          }
        } else if (tab === 'audit') {
          const res = await fetch('/api/audit-logs', { headers: authHeaders() });
          if (!res.ok) throw new Error('Failed to load activity audit log');
          const data = await res.json();
          const rows: any[] = Array.isArray(data) ? data : data.logs || data.items || [];
          setAuditLogs(
            rows.map((l) => ({
              id: String(l.id),
              actorName: l.actorName || l.actor?.fullName || l.userName || 'System',
              actorRole: l.actorRole || l.actor?.role || 'SYSTEM',
              action: l.action || 'UPDATED',
              entityType: l.entityType || l.resource || 'SYSTEM',
              entityId: l.entityId,
              summary: l.summary || l.details || `${l.action || 'Action'} on ${l.entityType || 'item'}`,
              createdAt: l.createdAt || new Date().toISOString(),
            })),
          );
        } else if (tab === 'devices') {
          const res = await fetch('/api/auth/devices', { headers: authHeaders() });
          if (!res.ok) throw new Error('Failed to load active devices');
          const data = await res.json();
          const rows: any[] = Array.isArray(data) ? data : data.devices || data.sessions || [];
          setDevices(
            rows.map((d) => ({
              id: String(d.id),
              userId: d.userId,
              userName: d.userName || d.user?.fullName || 'Studio Account',
              username: d.username || d.user?.username,
              userRole: d.userRole || d.user?.role,
              userMobile: d.userMobile || null,
              assignedProjects: Array.isArray(d.assignedProjects) ? d.assignedProjects : [],
              deviceLabel: d.deviceLabel || d.userAgent || d.deviceName || 'Registered Browser',
              ipAddress: d.ipAddress || d.lastIp,
              status: (d.status || (d.isApproved === false ? 'PENDING' : 'TRUSTED')) as DeviceSessionItem['status'],
              lastSeenAt: d.lastSeenAt || d.updatedAt,
              createdAt: d.createdAt,
            })),
          );
        }
      } catch (err: any) {
        setBanner({ type: 'error', text: err?.message || 'Unable to load governance data.' });
      } finally {
        setLoading(false);
      }
    },
    [isAdmin, authHeaders],
  );

  useEffect(() => {
    void loadTabData(activeTab);
  }, [activeTab, loadTabData]);

  useRealtimeSync(['users', 'settings'], () => {
    void loadTabData(activeTab);
  });

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      const isPending = u.status !== 'DEACTIVATED' && (Boolean(u.approvalPending) || Boolean(u.setupToken));
      if (userStatusFilter === 'PENDING' && !isPending) return false;
      if (userStatusFilter === 'ACTIVE' && (u.status !== 'ACTIVE' || isPending)) {
        return false;
      }
      if (userStatusFilter === 'DEACTIVATED' && u.status !== 'DEACTIVATED') return false;
      if (q) {
        const hay = [u.fullName, u.username || '', u.mobile, u.email || '', u.role]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [users, userSearch, userStatusFilter]);

  const filteredLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((l) => {
      if (auditEntityFilter !== 'ALL' && l.entityType !== auditEntityFilter) return false;
      if (q) {
        const hay = [l.actorName, l.action, l.entityType, l.summary].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [auditLogs, auditSearch, auditEntityFilter]);

  if (!isAdmin) {
    return (
      <div className="desk-settings-container" style={{ maxWidth: '680px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div className="desk-card" style={{ padding: '24px' }}>
          <h2 style={{ fontSize: '18px', fontWeight: 700, color: '#0C0C0D', margin: '0 0 6px 0' }}>
            Preferences &amp; App Storage
          </h2>
          <p style={{ fontSize: '13px', color: '#686869', margin: '0 0 18px 0' }}>
            Manage your A&amp;F Design Portal app installation and offline storage cache.
          </p>

          <ToastBanner message={banner?.text} type={banner?.type} onDismiss={dismissBanner} />

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {canShowInstallButton && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '14px 16px',
                  borderRadius: '14px',
                  border: '1px solid rgba(191, 147, 90, 0.25)',
                  backgroundColor: '#FAF8F5',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <Download size={18} color="#BF935A" />
                  <div>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: '#0C0C0D' }}>Install App</div>
                    <div style={{ fontSize: '12px', color: '#686869' }}>
                      Install A&amp;F Design Portal on this device for direct app launch
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="desk-btn desk-btn-gold"
                  onClick={triggerInstall}
                >
                  Install App
                </button>
              </div>
            )}

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '14px 16px',
                borderRadius: '14px',
                border: '1px solid #EFECE6',
                backgroundColor: '#FFFFFF',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <Database size={18} color="#352618" />
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 700, color: '#0C0C0D' }}>Offline Storage</div>
                  <div style={{ fontSize: '12px', color: '#686869' }}>Purge cached static assets</div>
                </div>
              </div>
              <button
                type="button"
                className="desk-btn desk-btn-secondary"
                onClick={async () => {
                  try {
                    await purgePwaSessionCache();
                    setBanner({ type: 'success', text: 'Offline PWA cache cleared successfully.' });
                  } catch {
                    setBanner({ type: 'error', text: 'Unable to clear offline cache.' });
                  }
                }}
              >
                Clear Cache
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const closeInviteModal = () => {
    setShowInviteModal(false);
    setInviteFullName('');
    setInviteUsername('');
    setInviteMobile('');
    setInvitePassword('');
    setShowInvitePassword(false);
    setInviteRole('STAFF');
    setInviteProjects([]);
    setGeneratedInvite(null);
    setModalError(null);
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    if (!inviteFullName.trim() || inviteFullName.trim().length < 2) {
      setModalError('Full Name must be at least 2 characters.');
      return;
    }
    if (!isValidIndianTenDigits(inviteMobile)) {
      setModalError(INDIAN_MOBILE_ERROR);
      return;
    }
    const cleanUsername = inviteUsername.trim().toLowerCase();
    if (cleanUsername && !USERNAME_REGEX.test(cleanUsername)) {
      setModalError('Username must be 2–40 characters (letters, numbers, ., _, - only).');
      return;
    }
    if (invitePassword && (invitePassword.length < 8 || /\s/.test(invitePassword))) {
      setModalError('Password must be at least 8 characters with no spaces.');
      return;
    }
    const formattedMobile = formatIndianE164(inviteMobile);
    const canAssignInviteProjects = inviteRole === 'STAFF' || inviteRole === 'CLIENT_LEADER' || isClientViewerLikeRole(inviteRole);
    setSubmitting(true);
    setBanner(null);
    try {
      const res = await fetch('/api/auth/users', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          fullName: inviteFullName.trim(),
          username: cleanUsername || undefined,
          password: invitePassword || undefined,
          mobile: formattedMobile,
          role: inviteRole,
          assignedProjectIds: canAssignInviteProjects ? inviteProjects : [],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create user');
      }
      setGeneratedInvite({
        setupLink: '',
        invitationTemplate: data.invitationTemplate,
        recipientMobile: formattedMobile,
        recipientName: inviteFullName.trim(),
      });
      setInviteFullName('');
      setInviteUsername('');
      setInviteMobile('');
      setInvitePassword('');
      setInviteProjects([]);
      setBanner({
        type: 'success',
        text: 'User account created successfully.',
      });
      await loadTabData('users');
      await onProjectsRefresh?.();
    } catch (err: any) {
      setModalError(err?.message || 'Unable to provision user.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setBanner({ type: 'success', text: 'Copied invitation link to clipboard.' });
    } catch {
      setBanner({ type: 'info', text: 'Copy manually from the invitation box.' });
    }
  };

  const handleApproveUser = async (user: ManagedUserItem) => {
    setSubmitting(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/auth/users/${user.id}/approve-access`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ approved: true }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to approve user');
      }
      setBanner({ type: 'success', text: `Approved access for ${user.fullName}.` });
      await loadTabData('users');
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Approval failed.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleUserStatus = async (user: ManagedUserItem) => {
    const nextStatus = user.status === 'DEACTIVATED' ? 'ACTIVE' : 'DEACTIVATED';
    setSubmitting(true);
    setBanner(null);
    try {
      let res = await fetch(`/api/auth/users/${user.id}/status`, {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.status === 404) {
        res = await fetch(`/api/auth/users/${user.id}`, {
          method: 'PATCH',
          headers: authHeaders(),
          body: JSON.stringify({ status: nextStatus }),
        });
      }
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to update status');
      }
      setBanner({
        type: 'info',
        text: `${user.fullName} marked as ${nextStatus.toLowerCase()}.`,
      });
      await loadTabData('users');
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Status toggle failed.' });
    } finally {
      setSubmitting(false);
    }
  };

  const [deleteUserTarget, setDeleteUserTarget] = useState<ManagedUserItem | null>(null);

  const handleDeleteUser = (user: ManagedUserItem) => {
    setDeleteUserTarget(user);
  };

  const confirmDeleteUser = async () => {
    if (!deleteUserTarget) return;
    const user = deleteUserTarget;
    setSubmitting(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/auth/users/${user.id}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to delete user');
      }
      setDeleteUserTarget(null);
      setBanner({
        type: 'info',
        text: `${user.fullName} has been deleted.`,
      });
      await loadTabData('users');
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Delete user failed.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendInvite = async (target: ManagedUserItem) => {
    setSubmitting(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/auth/users/${target.id}/resend-invite`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to generate invitation link');
      }
      setGeneratedInvite({
        setupLink: '',
        invitationTemplate: data.invitationTemplate,
        recipientMobile: target.mobile,
        recipientName: target.fullName,
      });
      setShowInviteModal(true);
      await loadTabData('users');
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Unable to resend invitation.' });
    } finally {
      setSubmitting(false);
    }
  };

  const closeEditUserModal = () => {
    setEditUserTarget(null);
    setRevealedPassword(null);
    setRevealingPassword(false);
    setResetPasswordInput('');
    setShowResetPassword(false);
    setModalError(null);
  };

  const handleRevealUserPassword = async () => {
    if (!editUserTarget || revealingPassword) return;
    setRevealingPassword(true);
    setModalError(null);
    try {
      const res = await fetch(`/api/auth/users/${editUserTarget.id}/credential`, {
        headers: authHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Saved password not available for this account.');
      }
      setRevealedPassword(data.password);
    } catch (err: any) {
      setModalError(err?.message || 'Unable to reveal password.');
    } finally {
      setRevealingPassword(false);
    }
  };

  const handleAdminResetPassword = async () => {
    if (!editUserTarget) return;
    if (!resetPasswordInput || resetPasswordInput.length < 8 || /\s/.test(resetPasswordInput)) {
      setModalError('New password must be at least 8 characters with no spaces.');
      return;
    }
    setSubmitting(true);
    setModalError(null);
    try {
      const res = await fetch('/api/auth/admin/change-user-password', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          userId: editUserTarget.id,
          newPassword: resetPasswordInput,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update password.');
      }
      setRevealedPassword(resetPasswordInput);
      setResetPasswordInput('');
      setBanner({ type: 'success', text: `Password updated for ${editUserTarget.fullName}.` });
    } catch (err: any) {
      setModalError(err?.message || 'Unable to update password.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveUserEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUserTarget) return;
    setModalError(null);
    if (!editUserFullName.trim()) {
      setModalError('Full Name is required.');
      return;
    }
    if (!isValidIndianTenDigits(editUserMobile)) {
      setModalError(INDIAN_MOBILE_ERROR);
      return;
    }
    setSubmitting(true);
    setBanner(null);
    try {
      const profileRes = await fetch(`/api/auth/users/${editUserTarget.id}`, {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({
          fullName: editUserFullName.trim(),
          mobile: formatIndianE164(editUserMobile),
          email: editUserEmail.trim() || null,
        }),
      });
      if (!profileRes.ok && profileRes.status !== 404) {
        const err = await profileRes.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to update user profile');
      }
      const roleRes = await fetch(`/api/auth/users/${editUserTarget.id}/role`, {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({ role: editUserRole }),
      });
      if (!roleRes.ok && roleRes.status !== 404) {
        const err = await roleRes.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to update role');
      }
      if (editUserRole === 'STAFF' || editUserRole === 'CLIENT_LEADER' || isClientViewerLikeRole(editUserRole)) {
        const projRes = await fetch(`/api/auth/users/${editUserTarget.id}/assignments`, {
          method: 'PUT',
          headers: authHeaders(),
          body: JSON.stringify({ projectIds: editUserProjectIds }),
        });
        if (!projRes.ok) {
          const err = await projRes.json().catch(() => ({}));
          throw new Error(err.error || 'Failed to update assigned projects');
        }
      }
      const updatedName = editUserTarget.fullName;
      closeEditUserModal();
      setBanner({ type: 'success', text: `Updated permissions for ${updatedName}.` });
      await loadTabData('users');
    } catch (err: any) {
      setModalError(err?.message || 'Unable to update user assignments.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveStudioSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    if (!studioSettings.firmName.trim()) {
      setBanner({ type: 'error', text: 'Studio / Firm Name is required.' });
      return;
    }
    if (
      !Number.isFinite(studioSettings.maxFileSizeMb) ||
      studioSettings.maxFileSizeMb < 1 ||
      studioSettings.maxFileSizeMb > 500
    ) {
      setBanner({ type: 'error', text: 'Max file size must be between 1 MB and 500 MB.' });
      return;
    }
    if (!studioSettings.allowedExtensions.trim()) {
      setBanner({ type: 'error', text: 'Allowed file extensions cannot be empty.' });
      return;
    }
    const slotsError = validateWorkUpdateSlots(studioSettings.fixedUpdateSlots);
    if (slotsError) {
      setBanner({ type: 'error', text: slotsError });
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify(studioSettings),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to save studio settings');
      }
      setBanner({ type: 'success', text: 'Studio configuration updated.' });
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Unable to save studio settings.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeviceAction = async (device: DeviceSessionItem, action: 'approve' | 'revoke') => {
    setSubmitting(true);
    setBanner(null);
    try {
      let res = await fetch(`/api/auth/devices/${device.id}/${action}`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({}),
      });
      if (res.status === 404 || res.status === 405) {
        res = await fetch(`/api/auth/devices/${device.id}`, {
          method: 'PATCH',
          headers: authHeaders(),
          body: JSON.stringify({ status: action === 'approve' ? 'APPROVED' : 'REVOKED' }),
        });
      }
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Failed to ${action} device`);
      }
      setBanner({
        type: action === 'approve' ? 'success' : 'info',
        text: `Device ${action === 'approve' ? 'approved' : 'declined'} for ${device.userName}.`,
      });
      await loadTabData('devices');
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Device update failed.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <div className="desk-page-header" style={{ justifyContent: 'flex-end' }}>
        <div className="desk-header-actions">
          <button
            type="button"
            className="desk-btn desk-btn-secondary"
            onClick={() => void loadTabData(activeTab)}
            disabled={loading}
          >
            <RefreshCw size={15} />
            <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
          </button>
          {activeTab === 'users' && (
            <button
              type="button"
              className="desk-btn desk-btn-primary"
              onClick={() => {
                setGeneratedInvite(null);
                setShowInviteModal(true);
              }}
            >
              <UserPlus size={16} />
              <span>Provision User</span>
            </button>
          )}
        </div>
      </div>

      <ToastBanner message={banner?.text} type={banner?.type} onDismiss={dismissBanner} />

      {/* Governance Sub-Tabs */}
      <div className="desk-tabs-bar">
        <div className="desk-tabs-group">
          <button
            type="button"
            className={`desk-tab-btn ${activeTab === 'users' ? 'active' : ''}`}
            onClick={() => setActiveTab('users')}
          >
            <Users size={14} style={{ marginRight: 6, verticalAlign: 'middle' }} />
            User Directory ({users.length})
          </button>
          <button
            type="button"
            className={`desk-tab-btn ${activeTab === 'studio' ? 'active' : ''}`}
            onClick={() => setActiveTab('studio')}
          >
            <Sliders size={14} style={{ marginRight: 6, verticalAlign: 'middle' }} />
            Studio Configuration
          </button>
          <button
            type="button"
            className={`desk-tab-btn ${activeTab === 'audit' ? 'active' : ''}`}
            onClick={() => setActiveTab('audit')}
          >
            <Activity size={14} style={{ marginRight: 6, verticalAlign: 'middle' }} />
            Activity Audit Log
          </button>
          <button
            type="button"
            className={`desk-tab-btn ${activeTab === 'devices' ? 'active' : ''}`}
            onClick={() => setActiveTab('devices')}
          >
            <Laptop size={14} style={{ marginRight: 6, verticalAlign: 'middle' }} />
            Device Approvals
          </button>
        </div>
      </div>

      {/* TAB 1: User Directory */}
      {activeTab === 'users' && (
        <div>
          <div className="desk-tabs-bar" style={{ marginBottom: 14 }}>
            <div className="desk-pill-tabs">
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'ACTIVE', label: 'Active' },
                  { id: 'PENDING', label: 'Invite Pending' },
                  { id: 'DEACTIVATED', label: 'Disabled' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`desk-pill-tab ${userStatusFilter === f.id ? 'active' : ''}`}
                  onClick={() => setUserStatusFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div style={{ position: 'relative' }}>
              <Search
                size={14}
                style={{
                  position: 'absolute',
                  left: 12,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-muted)',
                }}
              />
              <input
                type="text"
                className="desk-inline-search"
                style={{ paddingLeft: 32 }}
                placeholder="Search name, mobile, role..."
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
              />
            </div>
          </div>

          {loading && filteredUsers.length === 0 ? (
            <div className="desk-empty-card">Loading studio users...</div>
          ) : filteredUsers.length === 0 ? (
            <div className="desk-empty-card">No users match the selected filter.</div>
          ) : (
            <div className="desk-table-card">
              <div className="desk-table-scroll">
                <table className="desk-data-table">
                  <thead>
                    <tr>
                      <th>Full Name</th>
                      <th>Role</th>
                      <th>Contact</th>
                      <th>Assigned Projects</th>
                      <th>Status</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredUsers.map((u) => (
                      <tr key={u.id}>
                        <td>
                          <div style={{ fontWeight: 700 }}>{u.fullName}</div>
                          {u.username && (
                            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                              @{u.username}
                            </div>
                          )}
                        </td>
                        <td>
                          <span className="desk-pill gold">{formatUserRoleLabel(u.role)}</span>
                        </td>
                        <td>
                          <div>{u.mobile}</div>
                          {u.email && (
                            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{u.email}</div>
                          )}
                        </td>
                        <td>
                          {u.assignedProjectIds.length === 0 && u.role === 'STAFF'
                            ? 'All Projects (Default)'
                            : u.assignedProjectIds.length === 0 && u.role === 'ADMIN'
                              ? 'All Projects'
                              : `${u.assignedProjectIds.length} projects`}
                        </td>
                        <td>
                          {(() => {
                            const isPending = u.status !== 'DEACTIVATED' && (Boolean(u.approvalPending) || Boolean(u.setupToken));
                            return (
                              <span
                                className={`desk-pill ${
                                  u.status === 'DEACTIVATED'
                                    ? 'red'
                                    : isPending
                                      ? 'amber'
                                      : 'green'
                                }`}
                              >
                                {u.status === 'DEACTIVATED'
                                  ? 'DISABLED'
                                  : isPending
                                    ? 'INVITE PENDING'
                                    : 'ACTIVE'}
                              </span>
                            );
                          })()}
                        </td>
                        <td>
                          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                            {u.status !== 'DEACTIVATED' && (Boolean(u.approvalPending) || Boolean(u.setupToken)) && (
                              <button
                                type="button"
                                className="desk-btn desk-btn-sm desk-btn-primary"
                                disabled={submitting}
                                onClick={() => void handleResendInvite(u)}
                                data-testid={`resend-invite-btn-${u.id}`}
                              >
                                <Send size={13} />
                                <span>Resend Invite</span>
                              </button>
                            )}
                            <button
                              type="button"
                              className="desk-btn desk-btn-sm desk-btn-secondary"
                              onClick={() => {
                                setEditUserTarget(u);
                                setEditUserFullName(u.fullName);
                                setEditUserMobile(extractIndianTenDigits(u.mobile));
                                setEditUserEmail((u as any).email || '');
                                setEditUserRole(u.role);
                                setEditUserProjectIds(u.assignedProjectIds);
                                setRevealedPassword(null);
                                setRevealingPassword(false);
                                setResetPasswordInput('');
                                setShowResetPassword(false);
                                setModalError(null);
                              }}
                            >
                              <Edit3 size={13} />
                              <span>Edit</span>
                            </button>
                            {((u as any).isMainAdmin ||
                              (u.role === 'ADMIN' &&
                                ['admin', 'superadmin'].includes((u.username || '').trim().toLowerCase()))) ? (
                              <span
                                style={{
                                  fontSize: '11.5px',
                                  fontWeight: 600,
                                  color: '#695132',
                                  background: '#F9F4EF',
                                  padding: '5px 10px',
                                  borderRadius: '8px',
                                }}
                              >
                                Primary Admin
                              </span>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  className={`desk-btn desk-btn-sm ${
                                    u.status === 'DEACTIVATED'
                                      ? 'desk-btn-soft-gold'
                                      : 'desk-btn-danger-outline'
                                  }`}
                                  disabled={submitting}
                                  onClick={() => void handleToggleUserStatus(u)}
                                >
                                  <Power size={13} />
                                  <span>{u.status === 'DEACTIVATED' ? 'Activate' : 'Disable'}</span>
                                </button>
                                <button
                                  type="button"
                                  className="desk-btn desk-btn-sm desk-btn-danger-outline"
                                  disabled={submitting}
                                  onClick={() => void handleDeleteUser(u)}
                                  data-testid={`delete-user-btn-${u.id}`}
                                >
                                  <Trash2 size={13} />
                                  <span>Delete</span>
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Studio Configuration */}
      {activeTab === 'studio' && (
        <section className="desk-card desk-studio-settings" aria-labelledby="studio-settings-title">
          <h3 id="studio-settings-title">
            Studio Operational Policies
          </h3>
          <form className="desk-studio-settings-form" onSubmit={handleSaveStudioSettings}>
            <div className="desk-form-group">
              <label htmlFor="studio-brand-title">Studio Brand Title <RequiredMark /></label>
              <input
                id="studio-brand-title"
                type="text"
                required
                maxLength={100}
                className="desk-form-input"
                value={studioSettings.firmName}
                onChange={(e) =>
                  setStudioSettings((prev) => ({ ...prev, firmName: e.target.value }))
                }
              />
            </div>

            <div className="desk-studio-settings-grid">
              <div className="desk-form-group">
                <label htmlFor="studio-update-trigger">Daily Work Update Trigger</label>
                <select
                  id="studio-update-trigger"
                  className="desk-form-select"
                  value={studioSettings.updateTriggerMode}
                  onChange={(e) =>
                    setStudioSettings((prev) => ({
                      ...prev,
                      updateTriggerMode:
                        e.target.value === 'INTERVAL' ? 'INTERVAL' : 'FIXED_SLOTS',
                    }))
                  }
                >
                  <option value="FIXED_SLOTS">Fixed slots</option>
                  <option value="INTERVAL">Recurring interval</option>
                </select>
              </div>
              <div className="desk-form-group">
                <label htmlFor="studio-max-upload">Max Vault Upload Size (MB)</label>
                <input
                  id="studio-max-upload"
                  type="number"
                  min={1}
                  max={500}
                  onKeyDown={(e) => { if (['e', 'E', '+', '-', '.'].includes(e.key)) e.preventDefault(); }}
                  className="desk-form-input"
                  value={studioSettings.maxFileSizeMb}
                  onChange={(e) =>
                    setStudioSettings((prev) => ({
                      ...prev,
                      maxFileSizeMb: Number(e.target.value) || 50,
                    }))
                  }
                />
              </div>
            </div>

            <div className="desk-form-group">
              <label htmlFor="studio-extensions">Allowed CAD / Document Extensions <RequiredMark /></label>
              <input
                id="studio-extensions"
                type="text"
                required
                maxLength={200}
                className="desk-form-input"
                value={studioSettings.allowedExtensions}
                onChange={(e) =>
                  setStudioSettings((prev) => ({ ...prev, allowedExtensions: e.target.value }))
                }
              />
            </div>

            <div className="desk-form-group">
              <WorkSlotsEditor
                slots={studioSettings.fixedUpdateSlots}
                disabled={loading || submitting}
                onChange={(nextSlots) =>
                  setStudioSettings((prev) => ({ ...prev, fixedUpdateSlots: nextSlots }))
                }
              />
            </div>

            <div className="desk-studio-settings-actions">
              <button type="submit" className="desk-btn desk-btn-primary" disabled={loading || submitting}>
                {submitting ? 'Saving...' : 'Save Studio Settings'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* TAB 3: Activity Audit Log */}
      {activeTab === 'audit' && (
        <div>
          <div className="desk-tabs-bar" style={{ marginBottom: 14 }}>
            <div className="desk-header-actions">
              <select
                className="desk-form-select"
                style={{ width: 200 }}
                value={auditEntityFilter}
                onChange={(e) => setAuditEntityFilter(e.target.value)}
              >
                <option value="ALL">All Entities</option>
                <option value="PROJECT">Projects</option>
                <option value="DOCUMENT">Documents</option>
                <option value="PAYMENT">Payments</option>
                <option value="MEETING">Meetings</option>
                <option value="USER">Users</option>
              </select>
            </div>
            <div style={{ position: 'relative' }}>
              <Search
                size={14}
                style={{
                  position: 'absolute',
                  left: 12,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-muted)',
                }}
              />
              <input
                type="text"
                className="desk-inline-search"
                style={{ paddingLeft: 32 }}
                placeholder="Search actor, action, details..."
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
              />
            </div>
          </div>

          {loading && filteredLogs.length === 0 ? (
            <div className="desk-empty-card">Loading activity audit logs...</div>
          ) : filteredLogs.length === 0 ? (
            <div className="desk-empty-card">No audit trail entries recorded yet.</div>
          ) : (
            <div className="desk-table-card">
              <div className="desk-table-scroll">
                <table className="desk-data-table">
                  <thead>
                    <tr>
                      <th>Timestamp</th>
                      <th>Actor</th>
                      <th>Action</th>
                      <th>Entity</th>
                      <th>Summary</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLogs.map((log) => (
                      <tr key={log.id}>
                        <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>
                          {formatDateTimeDDMMYYYY(log.createdAt)}
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{log.actorName}</div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                            {log.actorRole}
                          </div>
                        </td>
                        <td>
                          <span className="desk-pill gold">{log.action}</span>
                        </td>
                        <td>{log.entityType}</td>
                        <td style={{ fontSize: 13 }}>{log.summary}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: Device Approvals */}
      {activeTab === 'devices' && (() => {
        const pendingDevicesCount = devices.filter((d) => d.status === 'PENDING').length;
        const trustedDevicesCount = devices.filter((d) => d.status === 'TRUSTED' || d.status === 'APPROVED').length;
        const revokedDevicesCount = devices.filter((d) => d.status === 'REVOKED').length;
        const filteredDevices = devices.filter((d) =>
          deviceStatusFilter === 'APPROVED'
            ? d.status === 'TRUSTED' || d.status === 'APPROVED'
            : d.status === deviceStatusFilter
        );
        return (
        <div>
          <div className="desk-tabs-bar" style={{ marginBottom: 14 }}>
            <div className="desk-pill-tabs">
              {(
                [
                  { id: 'PENDING', label: `Pending (${pendingDevicesCount})` },
                  { id: 'APPROVED', label: `Approved (${trustedDevicesCount})` },
                  { id: 'REVOKED', label: `Declined (${revokedDevicesCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={`desk-pill-tab ${deviceStatusFilter === tab.id ? 'active' : ''}`}
                  onClick={() => setDeviceStatusFilter(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {loading && devices.length === 0 ? (
            <div className="desk-empty-card">Loading registered devices...</div>
          ) : filteredDevices.length === 0 ? (
            <div className="desk-empty-card">
              <Laptop size={26} style={{ color: 'var(--brand-gold)', marginBottom: 8 }} />
              <div style={{ fontWeight: 700, marginBottom: 4 }}>
                No {deviceStatusFilter === 'APPROVED' ? 'approved' : deviceStatusFilter === 'REVOKED' ? 'declined' : 'pending'} devices
              </div>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>
                Device fingerprinting requests from new staff or client browsers will appear here.
              </p>
            </div>
          ) : (
            <div className="desk-list-stack">
              {filteredDevices.map((d) => {
                const isTrusted = d.status === 'TRUSTED' || d.status === 'APPROVED';
                const isClientDevice = d.userRole === 'CLIENT_LEADER' || isClientViewerLikeRole(d.userRole);
                const projectsLabel = isClientDevice
                  ? (d.assignedProjects && d.assignedProjects.length > 0
                      ? d.assignedProjects.map((p) => `${p.projectCode} — ${p.name}`).join(', ')
                      : 'No projects assigned')
                  : d.userRole === 'STAFF'
                    ? 'All Active Projects'
                    : null;
                return (
                <div key={d.id} className="desk-list-row-card">
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                      <span
                        className={`desk-pill ${
                          isTrusted
                            ? 'green'
                            : d.status === 'REVOKED'
                              ? 'red'
                              : 'amber'
                        }`}
                      >
                        {isTrusted ? 'APPROVED' : d.status === 'REVOKED' ? 'DECLINED' : 'PENDING'}
                      </span>
                      {d.userRole && <span className="desk-pill gold">{formatUserRoleLabel(d.userRole)}</span>}
                    </div>
                    <div style={{ fontWeight: 700, fontSize: 15 }}>
                      {d.userName}{' '}
                      {d.username && <span style={{ fontWeight: 500, fontSize: 13, color: 'var(--text-secondary)' }}>@{d.username}</span>}
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--text-primary)', marginTop: 4, display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
                      {d.userMobile && <span><strong>WhatsApp:</strong> {d.userMobile}</span>}
                      {projectsLabel && <span><strong>Projects:</strong> {projectsLabel}</span>}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                      {d.deviceLabel} {d.ipAddress ? `· IP ${d.ipAddress}` : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    {!isTrusted && (
                      <button
                        type="button"
                        className="desk-btn desk-btn-sm desk-btn-primary"
                        disabled={submitting}
                        onClick={() => void handleDeviceAction(d, 'approve')}
                      >
                        <CheckCircle2 size={14} />
                        <span>Approve Device</span>
                      </button>
                    )}
                    {d.status !== 'REVOKED' && (
                      <button
                        type="button"
                        className="desk-btn desk-btn-sm desk-btn-danger-outline"
                        disabled={submitting}
                        onClick={() => void handleDeviceAction(d, 'revoke')}
                      >
                        <ShieldAlert size={14} />
                        <span>Decline</span>
                      </button>
                    )}
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </div>
        );
      })()}

      {/* Provision User Modal */}
      {showInviteModal && (
        <div className="desk-modal-overlay">
          <div className="desk-modal-dialog" style={{ maxWidth: 540 }}>
            <div className="desk-modal-header">
              <h3 className="desk-modal-title">Provision User &amp; Single-Use Invite</h3>
              <button
                type="button"
                className="desk-btn-close"
                onClick={closeInviteModal}
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleInviteSubmit}>
              <div className="desk-modal-body">
                {modalError && (
                  <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#FEF2F2', color: '#B91C1C', fontSize: '12.5px', fontWeight: 600, marginBottom: '12px' }}>
                    {modalError}
                  </div>
                )}
                {generatedInvite ? (
                  <InvitationSharePanel
                    setupLink={generatedInvite.setupLink}
                    invitationTemplate={generatedInvite.invitationTemplate || generatedInvite.setupLink}
                    recipientMobile={generatedInvite.recipientMobile}
                    recipientName={generatedInvite.recipientName}
                  />
                ) : (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                      <div className="desk-form-group">
                        <label>Full Name <RequiredMark /></label>
                        <input
                          type="text"
                          className="desk-form-input"
                          placeholder="Full Name"
                          maxLength={80}
                          value={inviteFullName}
                          onChange={(e) => setInviteFullName(e.target.value)}
                          required
                        />
                      </div>
                      <div className="desk-form-group">
                        <label>WhatsApp Number <RequiredMark /></label>
                        <IndianPhoneInput
                          value={inviteMobile}
                          onChange={setInviteMobile}
                          data-testid="invite-mobile-input"
                          required
                        />
                      </div>
                    </div>
                    <div className="desk-form-group">
                      <label>Role <RequiredMark /></label>
                      <select
                        className="desk-form-select"
                        value={inviteRole}
                        onChange={(e) => {
                          const nextRole = e.target.value as UserRole;
                          setInviteRole(nextRole);
                          if (nextRole !== 'STAFF' && nextRole !== 'CLIENT_LEADER' && !isClientViewerLikeRole(nextRole)) {
                            setInviteProjects([]);
                          }
                        }}
                      >
                        <option value="STAFF">Studio Staff</option>
                        <option value="CLIENT_LEADER">Client Leader</option>
                        <option value="CLIENT_VIEWER">Client Viewer</option>
                        <option value="AGENCY">Agency</option>
                        <option value="ADMIN">Studio Admin</option>
                      </select>
                    </div>
                    {(inviteRole === 'STAFF' || inviteRole === 'CLIENT_LEADER' || isClientViewerLikeRole(inviteRole)) && (
                      <div className="desk-form-group">
                        <label>Assign Projects</label>
                        <MultiSelectDropdown
                          placeholder={inviteRole === 'STAFF' ? 'All Projects (Default)' : 'Select projects...'}
                          emptyText="No projects created yet."
                          options={projects.map((p) => ({
                            value: p.id,
                            label: `${p.projectCode} — ${p.name}`,
                          }))}
                          selectedValues={inviteProjects}
                          onChange={setInviteProjects}
                        />
                      </div>
                    )}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                      <div className="desk-form-group">
                        <label>Create Username</label>
                        <input
                          type="text"
                          className="desk-form-input"
                          placeholder="Optional (auto-generated if blank)"
                          maxLength={40}
                          value={inviteUsername}
                          onChange={(e) => setInviteUsername(sanitizeUsernameInput(e.target.value))}
                        />
                      </div>
                      <div className="desk-form-group">
                        <label>Create Password</label>
                        <div style={{ position: 'relative' }}>
                          <input
                            type={showInvitePassword ? 'text' : 'password'}
                            className="desk-form-input"
                            placeholder="Optional (auto-generated if blank)"
                            maxLength={128}
                            style={{ paddingRight: 36 }}
                            value={invitePassword}
                            onChange={(e) => setInvitePassword(e.target.value)}
                          />
                          <button
                            type="button"
                            onClick={() => setShowInvitePassword((p) => !p)}
                            aria-label={showInvitePassword ? 'Hide password' : 'Show password'}
                            style={{
                              position: 'absolute',
                              right: 10,
                              top: '50%',
                              transform: 'translateY(-50%)',
                              background: 'none',
                              border: 'none',
                              cursor: 'pointer',
                              color: 'var(--text-secondary)',
                              padding: 0,
                              display: 'flex',
                            }}
                          >
                            {showInvitePassword ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                          Optional — leave blank to auto-generate. If entered: min 8 chars, no spaces.
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
              <div className="desk-modal-footer">
                <button
                  type="button"
                  className="desk-btn desk-btn-secondary"
                  onClick={closeInviteModal}
                >
                  Close
                </button>
                {!generatedInvite && (
                  <button type="submit" className="desk-btn desk-btn-primary" disabled={submitting}>
                    {submitting ? 'Provisioning...' : 'Create & Generate Invite'}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit User Modal */}
      {editUserTarget && (
        <div className="desk-modal-overlay">
          <div className="desk-modal-dialog" style={{ maxWidth: 500 }}>
            <div className="desk-modal-header">
              <h3 className="desk-modal-title">Edit Access · {editUserTarget.fullName}</h3>
              <button
                type="button"
                className="desk-btn-close"
                onClick={closeEditUserModal}
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleSaveUserEdit}>
              <div className="desk-modal-body">
                {modalError && (
                  <div className="desk-alert desk-alert-error" style={{ marginBottom: 12 }}>
                    {modalError}
                  </div>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div className="desk-form-group">
                    <label>Full Name <RequiredMark /></label>
                    <input
                      type="text"
                      maxLength={80}
                      className="desk-form-input"
                      value={editUserFullName}
                      onChange={(e) => setEditUserFullName(e.target.value)}
                      required
                    />
                  </div>
                  <div className="desk-form-group">
                    <label>WhatsApp Number <RequiredMark /></label>
                    <IndianPhoneInput
                      value={editUserMobile}
                      onChange={setEditUserMobile}
                      required
                    />
                  </div>
                </div>
                <div className="desk-form-group">
                  <label>Email Address</label>
                  <input
                    type="email"
                    maxLength={150}
                    className="desk-form-input"
                    placeholder="Optional email address"
                    value={editUserEmail}
                    onChange={(e) => setEditUserEmail(e.target.value)}
                    data-testid="edit-user-email-input"
                  />
                </div>
                <div className="desk-form-group">
                  <label>Role</label>
                  <select
                    className="desk-form-select"
                    value={editUserRole}
                    disabled={
                      Boolean((editUserTarget as any)?.isMainAdmin) ||
                      (editUserTarget?.role === 'ADMIN' &&
                        ['admin', 'superadmin'].includes((editUserTarget?.username || '').trim().toLowerCase()))
                    }
                    onChange={(e) => setEditUserRole(e.target.value as UserRole)}
                  >
                    <option value="ADMIN">Studio Admin</option>
                    <option value="STAFF">Studio Staff</option>
                    <option value="CLIENT_LEADER">Client Leader</option>
                    <option value="CLIENT_VIEWER">Client Viewer</option>
                    <option value="AGENCY">Agency</option>
                  </select>
                </div>
                {(editUserRole === 'STAFF' || editUserRole === 'CLIENT_LEADER' || isClientViewerLikeRole(editUserRole)) && (
                  <div className="desk-form-group">
                    <label>Assigned Projects</label>
                    <MultiSelectDropdown
                      placeholder={editUserRole === 'STAFF' ? 'All Projects (Default)' : 'Select projects...'}
                      emptyText="No projects created yet."
                      options={projects.map((p) => ({
                        value: p.id,
                        label: `${p.projectCode} · ${p.name}`,
                      }))}
                      selectedValues={editUserProjectIds}
                      onChange={setEditUserProjectIds}
                    />
                  </div>
                )}

                {/* Admin Credential View & Password Reset */}
                <div style={{ marginTop: 12, padding: 12, borderRadius: 10, background: '#FAF8F5', border: '1px solid #EAE4DA' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <span style={{ fontSize: 12.5, fontWeight: 700, color: '#352618', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <KeyRound size={14} color="#BF935A" /> Login Password
                    </span>
                    <button
                      type="button"
                      className="desk-btn desk-btn-sm desk-btn-secondary"
                      disabled={revealingPassword}
                      onClick={() => (revealedPassword ? setRevealedPassword(null) : void handleRevealUserPassword())}
                    >
                      {revealedPassword ? <EyeOff size={13} /> : <Eye size={13} />}
                      <span>{revealingPassword ? 'Loading...' : revealedPassword ? 'Hide' : 'View Password'}</span>
                    </button>
                  </div>
                  {revealedPassword && (
                    <div style={{ fontFamily: 'monospace', fontSize: 13, background: '#FFFFFF', padding: '6px 10px', borderRadius: 8, border: '1px solid #E5DFD5', marginBottom: 8 }}>
                      {revealedPassword}
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <div style={{ position: 'relative', flex: 1 }}>
                      <input
                        type={showResetPassword ? 'text' : 'password'}
                        className="desk-form-input"
                        placeholder="Set new password (min 8 chars, no spaces)"
                        maxLength={128}
                        style={{ paddingRight: 34 }}
                        value={resetPasswordInput}
                        onChange={(e) => setResetPasswordInput(e.target.value)}
                      />
                      <button
                        type="button"
                        onClick={() => setShowResetPassword((p) => !p)}
                        style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', padding: 0, display: 'flex' }}
                      >
                        {showResetPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                    <button
                      type="button"
                      className="desk-btn desk-btn-sm desk-btn-secondary"
                      disabled={submitting || !resetPasswordInput}
                      onClick={() => void handleAdminResetPassword()}
                    >
                      Update Password
                    </button>
                  </div>
                </div>
              </div>
              <div className="desk-modal-footer">
                {editUserTarget.status !== 'ACTIVE' && (
                  <button
                    type="button"
                    className="desk-btn desk-btn-soft-gold"
                    disabled={submitting}
                    onClick={async () => {
                      await handleApproveUser(editUserTarget);
                      closeEditUserModal();
                    }}
                    style={{ marginRight: 'auto' }}
                  >
                    <CheckCircle2 size={14} />
                    <span>Approve Access</span>
                  </button>
                )}
                <button
                  type="button"
                  className="desk-btn desk-btn-secondary"
                  onClick={closeEditUserModal}
                >
                  Cancel
                </button>
                <button type="submit" className="desk-btn desk-btn-primary" disabled={submitting}>
                  {submitting ? 'Saving...' : 'Save Permissions'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <ConfirmModal
        isOpen={Boolean(deleteUserTarget)}
        title="Delete User Account"
        message={
          deleteUserTarget
            ? `Delete ${deleteUserTarget.fullName}? Their login will be disabled while preserving studio history.`
            : ''
        }
        confirmLabel="Delete User"
        variant="danger"
        busy={submitting}
        onConfirm={() => void confirmDeleteUser()}
        onCancel={() => setDeleteUserTarget(null)}
      />
    </div>
  );
};
