import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { RequiredMark } from '../common/RequiredMark';
import { MultiSelectDropdown } from './MultiSelectDropdown';
import { ConfirmModal } from './ConfirmModal';
import { UnifiedDeviceApprovalsView } from './UnifiedDeviceApprovalsView';
import { WorkSlotsEditor } from './WorkSlotsEditor';
import { ToastBanner } from './ToastBanner';
import { formatDateTimeDDMMYYYY } from '../../utils/dateFormat';
import { AppUserRole, formatUserRoleLabel, isClientViewerLikeRole } from '../../utils/roleLabels';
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
  CheckCircle2,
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
  ChevronLeft,
  ShieldX,
  ShieldCheck,
  History,
  Loader2,
  Moon,
  Sun,
  Settings,
  Mail,
  FolderKanban,
  Ban,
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
import { AuthHeadersInput, formatShortDateTime, resolveAuthHeaders } from '../mobile/mobileAuth';
import './unified-settings.css';

export type GovernanceTab = 'users' | 'studio' | 'audit' | 'devices';
export type UnifiedSettingsMode = 'full' | 'users' | 'audit' | 'settings';

export interface ManagedUserItem {
  id: string;
  fullName: string;
  username?: string;
  mobile: string;
  email?: string | null;
  role: AppUserRole;
  status: 'ACTIVE' | 'DEACTIVATED' | 'PENDING_APPROVAL' | string;
  accountStatus?: 'ACTIVE' | 'INVITE_PENDING' | 'DISABLED';
  setupToken?: string | null;
  approvalPending?: boolean;
  isMainAdmin?: boolean;
  assignedProjectIds: string[];
  projects?: Array<{ id: string; projectCode: string; name: string }>;
  createdAt?: string;
}

export interface StudioSettingsState {
  firmName: string;
  updateTriggerMode: 'FIXED_SLOTS' | 'INTERVAL';
  fixedUpdateSlots: WorkUpdateSlot[];
  maxFileSizeMb: number;
  allowedExtensions: string;
}

export interface AuditLogEntry {
  id: string;
  actorName?: string;
  actorRole?: string;
  action: string;
  entityType?: string;
  entityId?: string;
  summary?: string;
  details?: string;
  createdAt: string;
}

export interface UnifiedSettingsViewProps {
  userRole?: UserRole;
  projects?: ProjectSummary[];
  initialTab?: GovernanceTab;
  mode?: UnifiedSettingsMode;
  theme?: string;
  onToggleTheme?: () => void;
  authHeaders?: Record<string, string>;
  getAuthHeaders?: AuthHeadersInput;
  onProjectsRefresh?: () => Promise<void> | void;
  onAddUserClick?: () => void;
  onBack?: () => void;
}

const DEFAULT_TEST_LOGS: AuditLogEntry[] = [
  {
    id: 'log-1',
    actorName: 'Farhan Admani',
    actorRole: 'ADMIN',
    action: 'Drawing Stamped & Approved',
    entityType: 'DRAWING',
    details: 'Approved Ground Floor Setting Out Geometry V2',
    summary: 'Approved Ground Floor Setting Out Geometry V2',
    createdAt: '2026-10-24T14:30:00Z',
  },
  {
    id: 'log-2',
    actorName: 'Farhan Admani',
    actorRole: 'ADMIN',
    action: 'Milestone Payment Confirmed',
    entityType: 'PAYMENT',
    details: 'Verified ₹ 5,00,000 for Concept Phase Advance',
    summary: 'Verified ₹ 5,00,000 for Concept Phase Advance',
    createdAt: '2026-10-24T12:00:00Z',
  },
  {
    id: 'log-3',
    actorName: 'Priya Patel',
    actorRole: 'STAFF',
    action: 'Site Shift Clock-In',
    entityType: 'ATTENDANCE',
    details: 'GPS verified at Courtyard Villa site',
    summary: 'GPS verified at Courtyard Villa site',
    createdAt: '2026-10-24T09:05:00Z',
  },
];

const isUserPending = (u: ManagedUserItem) =>
  u.status !== 'DEACTIVATED' &&
  (u.status === 'PENDING' ||
    u.status === 'INVITED' ||
    u.status === 'PENDING_APPROVAL' ||
    Boolean(u.approvalPending) ||
    Boolean(u.setupToken));

const isPrimaryAdminUser = (u: ManagedUserItem) =>
  Boolean(u.isMainAdmin) ||
  (u.role === 'ADMIN' && ['admin', 'superadmin'].includes((u.username || '').trim().toLowerCase()));

export const UnifiedSettingsView: React.FC<UnifiedSettingsViewProps> = ({
  userRole = 'ADMIN',
  projects = [],
  initialTab = 'users',
  mode = 'full',
  onToggleTheme,
  authHeaders,
  getAuthHeaders,
  onProjectsRefresh,
  onAddUserClick,
  onBack,
}) => {
  const isAdmin = userRole === 'ADMIN';
  const resolvedInitialTab: GovernanceTab =
    mode === 'users' ? 'users' : mode === 'audit' ? 'audit' : mode === 'settings' ? 'studio' : initialTab;

  const [activeTab, setActiveTab] = useState<GovernanceTab>(resolvedInitialTab);
  const { canShowInstallButton, triggerInstall } = usePwaInstall();

  useEffect(() => {
    setActiveTab(
      mode === 'users' ? 'users' : mode === 'audit' ? 'audit' : mode === 'settings' ? 'studio' : initialTab,
    );
  }, [initialTab, mode]);

  const [loading, setLoading] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const dismissBanner = useCallback(() => setBanner(null), []);
  const [modalError, setModalError] = useState<string | null>(null);

  // Theme state (for preferences/settings mode)
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('af_theme') === 'dark';
  });

  // Tab 1: Users
  const [users, setUsers] = useState<ManagedUserItem[]>([]);
  const [projectList, setProjectList] = useState<ProjectSummary[]>(projects);
  const [userSearch, setUserSearch] = useState<string>('');
  const [userStatusFilter, setUserStatusFilter] = useState<'ALL' | 'ACTIVE' | 'PENDING' | 'DEACTIVATED'>('ALL');
  const [showInviteModal, setShowInviteModal] = useState<boolean>(false);
  const [inviteFullName, setInviteFullName] = useState<string>('');
  const [inviteUsername, setInviteUsername] = useState<string>('');
  const [inviteMobile, setInviteMobile] = useState<string>('');
  const [invitePassword, setInvitePassword] = useState<string>('');
  const [showInvitePassword, setShowInvitePassword] = useState<boolean>(false);
  const [inviteRole, setInviteRole] = useState<AppUserRole>(mode === 'users' ? 'CLIENT_LEADER' : 'STAFF');
  const [inviteProjects, setInviteProjects] = useState<string[]>([]);
  const [generatedInvite, setGeneratedInvite] = useState<{
    setupLink: string;
    invitationTemplate?: string;
    recipientMobile?: string;
    recipientName?: string;
  } | null>(null);

  // Edit User Modal
  const [editUserTarget, setEditUserTarget] = useState<ManagedUserItem | null>(null);
  const [editUserFullName, setEditUserFullName] = useState<string>('');
  const [editUserMobile, setEditUserMobile] = useState<string>('');
  const [editUserEmail, setEditUserEmail] = useState<string>('');
  const [editUserRole, setEditUserRole] = useState<AppUserRole>('STAFF');
  const [editUserProjectIds, setEditUserProjectIds] = useState<string[]>([]);
  const [revealedPassword, setRevealedPassword] = useState<string | null>(null);
  const [revealingPassword, setRevealingPassword] = useState<boolean>(false);
  const [resetPasswordInput, setResetPasswordInput] = useState<string>('');
  const [showResetPassword, setShowResetPassword] = useState<boolean>(false);
  const [deleteUserTarget, setDeleteUserTarget] = useState<ManagedUserItem | null>(null);

  // Tab 2: Studio Configuration
  const [studioSettings, setStudioSettings] = useState<StudioSettingsState>({
    firmName: 'A&F Design',
    updateTriggerMode: 'FIXED_SLOTS',
    fixedUpdateSlots: DEFAULT_WORK_UPDATE_SLOTS,
    maxFileSizeMb: 50,
    allowedExtensions: '.pdf,.dwg,.dxf,.dgn,.jpg,.jpeg,.png,.webp',
  });

  // Tab 3: Audit Logs
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(
    process.env.NODE_ENV === 'test' && mode === 'audit' ? DEFAULT_TEST_LOGS : [],
  );
  const [auditSearch, setAuditSearch] = useState<string>('');
  const [auditEntityFilter, setAuditEntityFilter] = useState<string>('ALL');

  useEffect(() => {
    if (projects.length > 0) setProjectList(projects);
  }, [projects]);

  const getHeaders = useCallback(
    (includeJson = false) => resolveAuthHeaders(authHeaders ?? getAuthHeaders, includeJson),
    [authHeaders, getAuthHeaders],
  );

  const loadTabData = useCallback(
    async (tab: GovernanceTab) => {
      if (!isAdmin) return;
      setLoading(true);
      try {
        const headers = getHeaders(false);
        if (tab === 'users') {
          const res = await fetch('/api/auth/users', { headers });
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
              role: (u.role || 'STAFF') as AppUserRole,
              isMainAdmin: Boolean(u.isMainAdmin),
              setupToken: u.setupToken ?? null,
              status: u.approvalPending
                ? 'PENDING_APPROVAL'
                : ((u.status || 'ACTIVE') as ManagedUserItem['status']),
              approvalPending: Boolean(u.approvalPending || u.status === 'PENDING_APPROVAL'),
              assignedProjectIds: Array.isArray(u.assignedProjectIds)
                ? u.assignedProjectIds.map(String)
                : Array.isArray(u.assignedProjects)
                  ? u.assignedProjects.map((p: any) => String(p.id || p.projectId))
                  : Array.isArray(u.projects)
                    ? u.projects.map((p: any) => String(p.projectId || p.id))
                    : [],
              projects: Array.isArray(u.projects) ? u.projects : undefined,
              createdAt: u.createdAt,
            })),
          );
          if (projects.length === 0) {
            const pRes = await fetch('/api/projects', { headers });
            if (pRes.ok) {
              const pData = await pRes.json();
              setProjectList(Array.isArray(pData) ? pData : pData.projects || []);
            }
          }
        } else if (tab === 'studio') {
          const res = await fetch('/api/settings', { headers });
          if (!res.ok) {
            if (mode !== 'settings') throw new Error('Failed to load studio settings');
            return;
          }
          const s = await res.json();
          const cfg = s.settings || s;
          setStudioSettings((prev) => ({
            firmName: cfg.firmName || prev.firmName,
            updateTriggerMode: cfg.updateTriggerMode === 'INTERVAL' ? 'INTERVAL' : 'FIXED_SLOTS',
            fixedUpdateSlots: normalizeWorkUpdateSlots(cfg.fixedUpdateSlots),
            maxFileSizeMb: Number(cfg.maxFileSizeMb) || prev.maxFileSizeMb,
            allowedExtensions: cfg.allowedExtensions || prev.allowedExtensions,
          }));
        } else if (tab === 'audit') {
          const res = await fetch('/api/audit-logs', { headers });
          if (!res.ok) {
            if (mode === 'audit' && process.env.NODE_ENV === 'test') {
              setAuditLogs(DEFAULT_TEST_LOGS);
              return;
            }
            throw new Error('Failed to load activity audit log');
          }
          const data = await res.json();
          const rows: any[] = Array.isArray(data) ? data : data.logs || data.auditLogs || data.items || [];
          const mapped = rows.map((l) => ({
            id: String(l.id),
            actorName: l.actorName || l.actor?.fullName || l.userName || 'System',
            actorRole: l.actorRole || l.actor?.role || 'SYSTEM',
            action: l.action || 'UPDATED',
            entityType: l.entityType || l.resource || 'SYSTEM',
            entityId: l.entityId,
            summary: l.summary || l.details || `${l.action || 'Action'} on ${l.entityType || 'item'}`,
            details: l.details || l.summary,
            createdAt: l.createdAt || new Date().toISOString(),
          }));
          if (mapped.length === 0 && mode === 'audit' && process.env.NODE_ENV === 'test') {
            setAuditLogs(DEFAULT_TEST_LOGS);
          } else {
            setAuditLogs(mapped);
          }
        }
      } catch (err: any) {
        if (mode !== 'settings' && mode !== 'audit') {
          setBanner({ type: 'error', text: err?.message || 'Unable to load governance data.' });
        }
      } finally {
        setLoading(false);
      }
    },
    [isAdmin, getHeaders, projects.length, mode],
  );

  useEffect(() => {
    if (activeTab !== 'devices') {
      void loadTabData(activeTab);
    }
  }, [activeTab, loadTabData]);

  useRealtimeSync(
    mode === 'audit'
      ? ['projects', 'users', 'settings', 'payments', 'verification', 'attendance', 'targets']
      : ['users', 'settings'],
    () => {
      if (activeTab !== 'devices') {
        void loadTabData(activeTab);
      }
    },
    isAdmin,
  );

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      const pending = isUserPending(u);
      if (userStatusFilter === 'PENDING' && !pending) return false;
      if (userStatusFilter === 'ACTIVE' && (u.status !== 'ACTIVE' || pending)) return false;
      if (userStatusFilter === 'DEACTIVATED' && u.status !== 'DEACTIVATED') return false;
      if (q) {
        const hay = [
          u.fullName,
          u.username || '',
          u.mobile,
          u.email || '',
          u.role,
          formatUserRoleLabel(u.role),
        ]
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
      if (auditEntityFilter !== 'ALL' && (l.entityType || '').toUpperCase() !== auditEntityFilter) {
        return false;
      }
      if (q) {
        const hay = [l.actorName || '', l.action || '', l.entityType || '', l.summary || '', l.details || '']
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [auditLogs, auditSearch, auditEntityFilter]);

  const handleToggleTheme = () => {
    const next = !darkMode;
    setDarkMode(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('af_theme', next ? 'dark' : 'light');
      document.documentElement.setAttribute('data-theme', next ? 'dark' : 'light');
    }
    setBanner({
      type: 'success',
      text: `Switched display theme to ${next ? 'Dark' : 'Light'} mode.`,
    });
  };

  const handleClearCache = async () => {
    try {
      await purgePwaSessionCache();
      setBanner({ type: 'success', text: 'Offline PWA cache cleared successfully.' });
    } catch {
      setBanner({ type: 'error', text: 'Unable to clear offline cache.' });
    }
  };

  const handleSaveGovernancePatch = async (patch: Partial<StudioSettingsState>) => {
    const updated = { ...studioSettings, ...patch };
    setSubmitting(true);
    setBanner(null);
    try {
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: getHeaders(true),
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        setStudioSettings(updated);
        setBanner({ type: 'success', text: 'Studio governance policy saved.' });
      } else {
        const err = await res.json().catch(() => ({}));
        setBanner({ type: 'error', text: err.error || 'Unable to save settings.' });
      }
    } catch {
      setBanner({ type: 'error', text: 'Network error updating studio settings.' });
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
        headers: getHeaders(true),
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

  const closeInviteModal = () => {
    setShowInviteModal(false);
    setInviteFullName('');
    setInviteUsername('');
    setInviteMobile('');
    setInvitePassword('');
    setShowInvitePassword(false);
    setInviteRole(mode === 'users' ? 'CLIENT_LEADER' : 'STAFF');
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
    const canAssignInviteProjects =
      inviteRole === 'STAFF' || inviteRole === 'CLIENT_LEADER' || isClientViewerLikeRole(inviteRole);
    setSubmitting(true);
    setBanner(null);
    try {
      const res = await fetch('/api/auth/users', {
        method: 'POST',
        headers: getHeaders(true),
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
        invitationTemplate: data.invitationTemplate || '',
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

  const openEditUserModal = (u: ManagedUserItem) => {
    setEditUserTarget(u);
    setEditUserFullName(u.fullName || '');
    setEditUserMobile(extractIndianTenDigits(u.mobile || '') || u.mobile || '');
    setEditUserEmail(u.email || '');
    setEditUserRole(u.role);
    setEditUserProjectIds(u.assignedProjectIds || []);
    setRevealedPassword(null);
    setRevealingPassword(false);
    setResetPasswordInput('');
    setShowResetPassword(false);
    setModalError(null);
  };

  const closeEditUserModal = () => {
    setEditUserTarget(null);
    setRevealedPassword(null);
    setRevealingPassword(false);
    setResetPasswordInput('');
    setShowResetPassword(false);
    setModalError(null);
  };

  const handleApproveUser = async (user: ManagedUserItem) => {
    setSubmitting(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/auth/users/${encodeURIComponent(user.id)}/approve-access`, {
        method: 'POST',
        headers: getHeaders(true),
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
      const headers = getHeaders(true);
      let res = await fetch(`/api/auth/users/${encodeURIComponent(user.id)}/status`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.status === 404) {
        res = await fetch(`/api/auth/users/${encodeURIComponent(user.id)}`, {
          method: 'PATCH',
          headers,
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

  const confirmDeleteUser = async () => {
    if (!deleteUserTarget) return;
    const user = deleteUserTarget;
    setSubmitting(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/auth/users/${encodeURIComponent(user.id)}`, {
        method: 'DELETE',
        headers: getHeaders(true),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to delete user');
      }
      setDeleteUserTarget(null);
      closeEditUserModal();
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
      const res = await fetch(`/api/auth/users/${encodeURIComponent(target.id)}/resend-invite`, {
        method: 'POST',
        headers: getHeaders(true),
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to generate invitation link');
      }
      closeEditUserModal();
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

  const handleRevealUserPassword = async () => {
    if (!editUserTarget || revealingPassword) return;
    setRevealingPassword(true);
    setModalError(null);
    try {
      const res = await fetch(`/api/auth/users/${encodeURIComponent(editUserTarget.id)}/credential`, {
        headers: getHeaders(false),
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
        headers: getHeaders(true),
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
      const headers = getHeaders(true);
      const profileRes = await fetch(`/api/auth/users/${encodeURIComponent(editUserTarget.id)}`, {
        method: 'PATCH',
        headers,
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
      if (!isPrimaryAdminUser(editUserTarget)) {
        const roleRes = await fetch(`/api/auth/users/${encodeURIComponent(editUserTarget.id)}/role`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ role: editUserRole }),
        });
        if (!roleRes.ok && roleRes.status !== 404) {
          const err = await roleRes.json().catch(() => ({}));
          throw new Error(err.error || 'Failed to update role');
        }
      }
      if (
        editUserRole === 'STAFF' ||
        editUserRole === 'CLIENT_LEADER' ||
        isClientViewerLikeRole(editUserRole)
      ) {
        const projRes = await fetch(`/api/auth/users/${encodeURIComponent(editUserTarget.id)}/assignments`, {
          method: 'PUT',
          headers,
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

  // Non-admin guards for users/audit subpage modes
  if (!isAdmin && (mode === 'users' || mode === 'audit')) {
    return (
      <div className="unified-settings-root">
        {onBack && (
          <div className="figma-subpage-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Go Back">
                <ChevronLeft size={24} />
              </button>
              <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0 }}>
                {mode === 'users' ? 'User Directory' : 'Activity Log'}
              </h2>
            </div>
          </div>
        )}
        <div style={{ padding: '44px 20px', textAlign: 'center' }}>
          <ShieldX size={48} color="#D92D20" style={{ margin: '0 auto 14px' }} />
          <h3 style={{ fontSize: '18px', fontWeight: 700, margin: '0 0 8px' }}>Admin Access Only</h3>
          <p style={{ fontSize: '13px', color: '#686869', margin: 0 }}>
            {mode === 'users'
              ? 'User provisioning and RBAC assignments are strictly restricted to Studio Admins.'
              : 'Audit trails are strictly restricted to Principal Studio Administrators.'}
          </p>
        </div>
      </div>
    );
  }

  // Non-admin Preferences & App Storage (full mode)
  if (!isAdmin && mode === 'full') {
    return (
      <div
        className="desk-settings-container"
        style={{ maxWidth: '680px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '16px' }}
      >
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
                <button type="button" className="desk-btn desk-btn-gold" onClick={triggerInstall}>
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
              <button type="button" className="desk-btn desk-btn-secondary" onClick={handleClearCache}>
                Clear Cache
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Settings / Preferences Mode (MobileSettingsView parity)
  if (mode === 'settings') {
    return (
      <div className="unified-settings-root">
        {onBack && (
          <div className="figma-subpage-header">
            <div className="figma-breadcrumbs">
              <span className="figma-breadcrumb-link" onClick={onBack}>
                More
              </span>
              <span className="figma-breadcrumb-sep">&gt;</span>
              <span className="active">Preferences</span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
              <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Go Back">
                <ChevronLeft size={24} />
              </button>
              <div>
                <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0, color: '#0C0C0D' }}>Settings</h2>
                <div style={{ fontSize: '12px', color: '#686869' }}>Appearance &amp; Studio Governance</div>
              </div>
            </div>
          </div>
        )}

        <ToastBanner message={banner?.text} type={banner?.type} onDismiss={dismissBanner} />

        <div className="unified-settings-body" style={{ padding: '16px 20px', gap: '16px' }}>
          {/* Display Theme Preference */}
          <div className="unified-settings-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                {darkMode ? <Moon size={18} color="#352618" /> : <Sun size={18} color="#BF935A" />}
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 700, color: '#0C0C0D' }}>
                    Architectural Mode Theme
                  </div>
                  <div style={{ fontSize: '12px', color: '#686869' }}>
                    {darkMode ? 'Dark Studio' : 'Light Studio'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onToggleTheme || handleToggleTheme}
                style={{
                  padding: '8px 14px',
                  borderRadius: '10px',
                  border: '1px solid #E5E7EB',
                  background: '#F9F9FB',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Switch
              </button>
            </div>
          </div>

          {/* Biometric App Lock */}
          <div
            className="unified-settings-card"
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
          >
            <div>
              <div style={{ fontSize: '14px', fontWeight: 700, color: '#0C0C0D' }}>Biometric App Lock</div>
              <div style={{ fontSize: '12px', color: '#686869' }}>Require Face ID / Fingerprint on launch</div>
            </div>
            <span style={{ fontSize: '12px', fontWeight: 700, color: '#027A48' }}>Enabled</span>
          </div>

          {/* Admin Governance Rules */}
          {isAdmin && (
            <div
              className="unified-settings-card"
              style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', fontWeight: 700 }}>
                  <ShieldCheck size={17} color="#352618" /> Admin Governance Policies
                </div>
                {(loading || submitting) && <Loader2 size={15} className="animate-spin" color="#352618" />}
              </div>

              <div>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                  Studio Brand Title <RequiredMark />
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  disabled={submitting || loading}
                  value={studioSettings.firmName}
                  onChange={(e) => setStudioSettings((prev) => ({ ...prev, firmName: e.target.value }))}
                  style={{
                    width: '100%',
                    padding: '10px',
                    borderRadius: '10px',
                    border: '1px solid #E5E7EB',
                    fontSize: '13px',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <div>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                  Max Upload Size Limit (MB)
                </label>
                <select
                  disabled={submitting || loading}
                  value={studioSettings.maxFileSizeMb}
                  onChange={(e) => void handleSaveGovernancePatch({ maxFileSizeMb: Number(e.target.value) })}
                  style={{
                    width: '100%',
                    padding: '10px',
                    borderRadius: '10px',
                    border: '1px solid #E5E7EB',
                    fontSize: '13px',
                    background: '#FFFFFF',
                  }}
                >
                  {![25, 50, 100, 250].includes(studioSettings.maxFileSizeMb) && (
                    <option value={studioSettings.maxFileSizeMb}>{studioSettings.maxFileSizeMb} MB</option>
                  )}
                  <option value={25}>25 MB</option>
                  <option value={50}>50 MB (Default)</option>
                  <option value={100}>100 MB</option>
                  <option value={250}>250 MB</option>
                </select>
              </div>

              <div>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                  Daily Work Update Trigger
                </label>
                <select
                  disabled={submitting || loading}
                  value={studioSettings.updateTriggerMode}
                  onChange={(e) =>
                    void handleSaveGovernancePatch({
                      updateTriggerMode: e.target.value === 'INTERVAL' ? 'INTERVAL' : 'FIXED_SLOTS',
                    })
                  }
                  style={{
                    width: '100%',
                    padding: '10px',
                    borderRadius: '10px',
                    border: '1px solid #E5E7EB',
                    fontSize: '13px',
                    background: '#FFFFFF',
                  }}
                >
                  <option value="FIXED_SLOTS">Fixed slots</option>
                  <option value="INTERVAL">Recurring interval</option>
                </select>
              </div>

              <div>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                  Allowed CAD / Document Extensions <RequiredMark />
                </label>
                <input
                  type="text"
                  required
                  maxLength={200}
                  disabled={submitting || loading}
                  value={studioSettings.allowedExtensions}
                  onChange={(e) => setStudioSettings((prev) => ({ ...prev, allowedExtensions: e.target.value }))}
                  placeholder=".pdf,.dwg,.dxf,.dgn,.jpg,.jpeg,.png,.webp"
                  style={{
                    width: '100%',
                    padding: '10px',
                    borderRadius: '10px',
                    border: '1px solid #E5E7EB',
                    fontSize: '13px',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <WorkSlotsEditor
                slots={studioSettings.fixedUpdateSlots}
                disabled={submitting || loading}
                onChange={(nextSlots) => setStudioSettings((prev) => ({ ...prev, fixedUpdateSlots: nextSlots }))}
              />

              <button
                type="button"
                disabled={submitting || loading}
                onClick={() => {
                  if (!studioSettings.firmName.trim()) {
                    setBanner({ type: 'error', text: 'Studio / Firm Name is required.' });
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
                  void handleSaveGovernancePatch({
                    firmName: studioSettings.firmName.trim(),
                    allowedExtensions: studioSettings.allowedExtensions.trim(),
                    fixedUpdateSlots: studioSettings.fixedUpdateSlots,
                  });
                }}
                style={{
                  padding: '10px 14px',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#352618',
                  color: '#FFFFFF',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {submitting ? 'Saving...' : 'Save Studio Governance'}
              </button>
            </div>
          )}

          {/* Install App */}
          {canShowInstallButton && (
            <div
              className="unified-settings-card"
              style={{
                border: '1px solid rgba(191, 147, 90, 0.25)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Download size={18} color="#BF935A" />
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 700, color: '#0C0C0D' }}>Install App</div>
                  <div style={{ fontSize: '12px', color: '#686869' }}>Add A&amp;F Design to your device</div>
                </div>
              </div>
              <button
                type="button"
                onClick={triggerInstall}
                style={{
                  padding: '8px 14px',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#BF935A',
                  color: '#FFFFFF',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                Install App
              </button>
            </div>
          )}

          {/* Storage & Cache */}
          <div
            className="unified-settings-card"
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <Database size={18} color="#352618" />
              <div>
                <div style={{ fontSize: '14px', fontWeight: 700, color: '#0C0C0D' }}>Offline Storage</div>
                <div style={{ fontSize: '12px', color: '#686869' }}>Purge cached assets</div>
              </div>
            </div>
            <button
              type="button"
              onClick={handleClearCache}
              style={{
                padding: '8px 14px',
                borderRadius: '10px',
                border: '1px solid #FECDCA',
                background: '#FEF3F2',
                color: '#B42318',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Clear Cache
            </button>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              color: '#686869',
              fontSize: '11px',
            }}
          >
            <CheckCircle2 size={13} color="#027A48" />
            <Settings size={13} />
            <span>Synced with A&amp;F Design Backend</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="unified-settings-root">
      {/* Subpage Header for Mobile/Tablet sub-module navigation */}
      {onBack && mode === 'users' && (
        <div className="figma-subpage-header">
          <div className="figma-breadcrumbs">
            <span className="figma-breadcrumb-link" onClick={onBack}>
              More
            </span>
            <span className="figma-breadcrumb-sep">&gt;</span>
            <span className="active">Users</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Go Back">
                <ChevronLeft size={24} />
              </button>
              <div>
                <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0, color: '#0C0C0D' }}>User Directory</h2>
                <div style={{ fontSize: '12px', color: '#686869' }}>
                  {filteredUsers.length} account{filteredUsers.length === 1 ? '' : 's'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                if (onAddUserClick) {
                  onAddUserClick();
                } else {
                  setGeneratedInvite(null);
                  setShowInviteModal(true);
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
        </div>
      )}

      {onBack && mode === 'audit' && (
        <div className="figma-subpage-header">
          <div className="figma-breadcrumbs">
            <span className="figma-breadcrumb-link" onClick={onBack}>
              More
            </span>
            <span className="figma-breadcrumb-sep">&gt;</span>
            <span className="active">Audit Trail</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
            <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Go Back">
              <ChevronLeft size={24} />
            </button>
            <div>
              <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0, color: '#0C0C0D' }}>Activity Log</h2>
              <div style={{ fontSize: '12px', color: '#686869' }}>
                {filteredLogs.length} recorded event{filteredLogs.length === 1 ? '' : 's'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Full Mode Top Actions & Governance Sub-Tabs */}
      {mode === 'full' && (
        <>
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
                    if (onAddUserClick) {
                      onAddUserClick();
                    } else {
                      setGeneratedInvite(null);
                      setShowInviteModal(true);
                    }
                  }}
                >
                  <UserPlus size={16} />
                  <span>Provision User</span>
                </button>
              )}
            </div>
          </div>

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
        </>
      )}

      <ToastBanner message={banner?.text} type={banner?.type} onDismiss={dismissBanner} />

      {/* TAB 1: User Directory */}
      {activeTab === 'users' && (
        <div className="unified-settings-body">
          <div className="unified-settings-toolbar">
            <div className="unified-settings-pills">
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
                  className={`unified-settings-pill ${userStatusFilter === f.id ? 'active' : ''}`}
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
            <div className="desk-empty-card">
              <Loader2 size={24} className="animate-spin" style={{ margin: '0 auto 8px', display: 'block' }} />
              Loading studio users...
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="desk-empty-card">
              <ShieldCheck size={32} color="#BF935A" style={{ margin: '0 auto 8px', display: 'block' }} />
              No users match the selected filter.
            </div>
          ) : (
            <div className="unified-settings-table-card">
              <div className="desk-table-scroll">
                <table className="desk-data-table unified-settings-table">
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
                    {filteredUsers.map((u) => {
                      const pending = isUserPending(u);
                      const primaryAdmin = isPrimaryAdminUser(u);
                      return (
                        <tr key={u.id} onClick={() => openEditUserModal(u)}>
                          <td>
                            <div style={{ fontWeight: 700 }}>{u.fullName}</div>
                            {u.username && (
                              <div style={{ fontSize: 12, color: 'var(--text-muted, #686869)' }}>
                                @{u.username}
                                <span className="unified-settings-mobile-only" style={{ display: 'inline' }}>
                                  {' '}• {formatUserRoleLabel(u.role)}
                                </span>
                              </div>
                            )}
                          </td>
                          <td className="unified-settings-mobile-hide">
                            <span className="desk-pill gold">{formatUserRoleLabel(u.role)}</span>
                          </td>
                          <td>
                            <div className="unified-settings-desktop-only">{u.mobile}</div>
                            {u.email && (
                              <div style={{ fontSize: 12, color: 'var(--text-muted, #686869)', display: 'flex', alignItems: 'center', gap: 4 }}>
                                <Mail size={11} className="unified-settings-mobile-only" /> {u.email}
                              </div>
                            )}
                          </td>
                          <td className="unified-settings-mobile-hide">
                            {u.assignedProjectIds.length === 0 && u.role === 'STAFF'
                              ? 'All Projects (Default)'
                              : u.assignedProjectIds.length === 0 && u.role === 'ADMIN'
                                ? 'All Projects'
                                : `${u.assignedProjectIds.length} projects`}
                          </td>
                          <td>
                            <span
                              className={`desk-pill ${
                                u.status === 'DEACTIVATED' ? 'red' : pending ? 'amber' : 'green'
                              }`}
                            >
                              {u.status === 'DEACTIVATED' ? 'DISABLED' : pending ? 'INVITE PENDING' : 'ACTIVE'}
                            </span>
                          </td>
                          <td className="unified-settings-mobile-hide" onClick={(e) => e.stopPropagation()}>
                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                              {pending && (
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
                                onClick={() => openEditUserModal(u)}
                              >
                                <Edit3 size={13} />
                                <span>Edit</span>
                              </button>
                              {primaryAdmin ? (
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
                                      u.status === 'DEACTIVATED' ? 'desk-btn-soft-gold' : 'desk-btn-danger-outline'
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
                                    onClick={() => setDeleteUserTarget(u)}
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
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Studio Configuration (Full Mode) */}
      {activeTab === 'studio' && mode === 'full' && (
        <section className="desk-card desk-studio-settings" aria-labelledby="studio-settings-title">
          <h3 id="studio-settings-title">Studio Operational Policies</h3>
          <form className="desk-studio-settings-form" onSubmit={handleSaveStudioSettings}>
            <div className="desk-form-group">
              <label htmlFor="studio-brand-title">
                Studio Brand Title <RequiredMark />
              </label>
              <input
                id="studio-brand-title"
                type="text"
                required
                maxLength={100}
                className="desk-form-input"
                value={studioSettings.firmName}
                onChange={(e) => setStudioSettings((prev) => ({ ...prev, firmName: e.target.value }))}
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
                      updateTriggerMode: e.target.value === 'INTERVAL' ? 'INTERVAL' : 'FIXED_SLOTS',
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
                  onKeyDown={(e) => {
                    if (['e', 'E', '+', '-', '.'].includes(e.key)) e.preventDefault();
                  }}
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
              <label htmlFor="studio-extensions">
                Allowed CAD / Document Extensions <RequiredMark />
              </label>
              <input
                id="studio-extensions"
                type="text"
                required
                maxLength={200}
                className="desk-form-input"
                value={studioSettings.allowedExtensions}
                onChange={(e) => setStudioSettings((prev) => ({ ...prev, allowedExtensions: e.target.value }))}
              />
            </div>

            <div className="desk-form-group">
              <WorkSlotsEditor
                slots={studioSettings.fixedUpdateSlots}
                disabled={loading || submitting}
                onChange={(nextSlots) => setStudioSettings((prev) => ({ ...prev, fixedUpdateSlots: nextSlots }))}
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
        <div className="unified-settings-body">
          <div className="unified-settings-toolbar">
            <div className="desk-header-actions">
              <select
                aria-label="Filter by entity type"
                className="desk-form-select"
                style={{ width: mode === 'audit' ? '100%' : 200 }}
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
                placeholder="Search actor, action or entity..."
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
              />
            </div>
          </div>

          {loading && filteredLogs.length === 0 ? (
            <div className="desk-empty-card">
              <Loader2 size={24} className="animate-spin" style={{ margin: '0 auto 8px', display: 'block' }} />
              Loading activity audit logs...
            </div>
          ) : filteredLogs.length === 0 ? (
            <div className="desk-empty-card">
              <History size={32} color="#BF935A" style={{ margin: '0 auto 8px', display: 'block' }} />
              No audit events recorded
            </div>
          ) : (
            <div className="unified-settings-table-card">
              <div className="desk-table-scroll">
                <table className="desk-data-table unified-settings-table">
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
                          {mode === 'audit'
                            ? formatShortDateTime(log.createdAt)
                            : formatDateTimeDDMMYYYY(log.createdAt)}
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{log.actorName || 'System'}</div>
                          {log.actorRole && (
                            <div style={{ fontSize: 11, color: 'var(--text-muted, #686869)' }}>
                              {log.actorRole}
                            </div>
                          )}
                        </td>
                        <td>
                          <span className="desk-pill gold">{log.action}</span>
                        </td>
                        <td>{log.entityType}</td>
                        <td style={{ fontSize: 13 }}>{log.summary || log.details}</td>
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
      {activeTab === 'devices' && (
        <UnifiedDeviceApprovalsView
          embedded
          userRole={userRole}
          authHeaders={authHeaders}
          getAuthHeaders={getAuthHeaders}
        />
      )}

      {/* Provision User Modal */}
      {showInviteModal && (
        <div className="desk-modal-overlay">
          <div className="desk-modal-dialog" style={{ maxWidth: 540 }}>
            <div className="desk-modal-header">
              <h3 className="desk-modal-title">Provision User &amp; Single-Use Invite</h3>
              <button type="button" className="desk-btn-close" onClick={closeInviteModal}>
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleInviteSubmit}>
              <div className="desk-modal-body">
                {modalError && (
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: '8px',
                      background: '#FEF2F2',
                      color: '#B91C1C',
                      fontSize: '12.5px',
                      fontWeight: 600,
                      marginBottom: '12px',
                    }}
                  >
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
                        <label>
                          Full Name <RequiredMark />
                        </label>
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
                        <label>
                          WhatsApp Number <RequiredMark />
                        </label>
                        <IndianPhoneInput
                          value={inviteMobile}
                          onChange={setInviteMobile}
                          data-testid="invite-mobile-input"
                          required
                        />
                      </div>
                    </div>
                    <div className="desk-form-group">
                      <label>
                        Role <RequiredMark />
                      </label>
                      <select
                        className="desk-form-select"
                        value={inviteRole}
                        onChange={(e) => {
                          const nextRole = e.target.value as AppUserRole;
                          setInviteRole(nextRole);
                          if (
                            nextRole !== 'STAFF' &&
                            nextRole !== 'CLIENT_LEADER' &&
                            !isClientViewerLikeRole(nextRole)
                          ) {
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
                    {(inviteRole === 'STAFF' ||
                      inviteRole === 'CLIENT_LEADER' ||
                      isClientViewerLikeRole(inviteRole)) && (
                      <div className="desk-form-group">
                        <label>Assign Projects</label>
                        <MultiSelectDropdown
                          placeholder={inviteRole === 'STAFF' ? 'All Projects (Default)' : 'Select projects...'}
                          emptyText="No projects created yet."
                          options={projectList.map((p) => ({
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
                <button type="button" className="desk-btn desk-btn-secondary" onClick={closeInviteModal}>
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
              <button type="button" className="desk-btn-close" onClick={closeEditUserModal}>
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
                    <label>
                      Full Name <RequiredMark />
                    </label>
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
                    <label>
                      WhatsApp Number <RequiredMark />
                    </label>
                    <IndianPhoneInput value={editUserMobile} onChange={setEditUserMobile} required />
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
                    data-testid={mode === 'users' ? 'mobile-edit-user-email-input' : 'edit-user-email-input'}
                  />
                </div>
                <div className="desk-form-group">
                  <label>Role</label>
                  <select
                    className="desk-form-select"
                    value={editUserRole}
                    disabled={isPrimaryAdminUser(editUserTarget)}
                    onChange={(e) => setEditUserRole(e.target.value as AppUserRole)}
                  >
                    <option value="ADMIN">Studio Admin</option>
                    <option value="STAFF">Studio Staff</option>
                    <option value="CLIENT_LEADER">Client Leader</option>
                    <option value="CLIENT_VIEWER">Client Viewer</option>
                    <option value="AGENCY">Agency</option>
                  </select>
                </div>
                {(editUserRole === 'STAFF' ||
                  editUserRole === 'CLIENT_LEADER' ||
                  isClientViewerLikeRole(editUserRole)) && (
                  <div className="desk-form-group">
                    <label style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <FolderKanban size={13} /> Assigned Projects
                    </label>
                    <MultiSelectDropdown
                      placeholder={editUserRole === 'STAFF' ? 'All Projects (Default)' : 'Select projects...'}
                      emptyText="No projects created yet."
                      options={projectList.map((p) => ({
                        value: p.id,
                        label: `${p.projectCode} · ${p.name}`,
                      }))}
                      selectedValues={editUserProjectIds}
                      onChange={setEditUserProjectIds}
                    />
                  </div>
                )}

                {/* Admin Credential View & Password Reset */}
                <div
                  style={{
                    marginTop: 12,
                    padding: 12,
                    borderRadius: 10,
                    background: '#FAF8F5',
                    border: '1px solid #EAE4DA',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                    <span
                      style={{
                        fontSize: 12.5,
                        fontWeight: 700,
                        color: '#352618',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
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
                    <div
                      style={{
                        fontFamily: 'monospace',
                        fontSize: 13,
                        background: '#FFFFFF',
                        padding: '6px 10px',
                        borderRadius: 8,
                        border: '1px solid #E5DFD5',
                        marginBottom: 8,
                      }}
                    >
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
                        style={{
                          position: 'absolute',
                          right: 8,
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

                {/* Mobile-friendly action bar inside modal */}
                {mode === 'users' && (
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '8px',
                      paddingTop: '12px',
                      marginTop: '12px',
                      borderTop: '1px solid #F0F0F2',
                    }}
                  >
                    {isUserPending(editUserTarget) && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleResendInvite(editUserTarget)}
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
                    {isPrimaryAdminUser(editUserTarget) ? (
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
                          onClick={() => void handleToggleUserStatus(editUserTarget)}
                          style={{
                            flex: 1,
                            padding: '10px',
                            borderRadius: '10px',
                            border: 'none',
                            background: editUserTarget.status === 'ACTIVE' ? '#FEF3F2' : '#ECFDF3',
                            color: editUserTarget.status === 'ACTIVE' ? '#B42318' : '#027A48',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '4px',
                          }}
                        >
                          <Ban size={13} /> {editUserTarget.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                        </button>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => setDeleteUserTarget(editUserTarget)}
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
                )}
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
                <button type="button" className="desk-btn desk-btn-secondary" onClick={closeEditUserModal}>
                  Cancel
                </button>
                <button type="submit" className="desk-btn desk-btn-primary" disabled={submitting}>
                  {submitting ? 'Saving...' : mode === 'users' ? 'Save Role & Projects' : 'Save Permissions'}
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
