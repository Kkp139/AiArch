import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { UserRole } from '../../context/AuthContext';
import { isClientViewerLikeRole } from '../../utils/roleLabels';
import { RequiredMark } from '../common/RequiredMark';
import { StaffTargetItem, TargetNoteItem } from '../../pages/Targets/StaffTargets';
import type { ProjectSummary } from '../../App';
import { MultiSelectDropdown } from './MultiSelectDropdown';
import { CalendarDatePicker } from './CalendarDatePicker';
import { SearchableSelect } from './SearchableSelect';
import { WorkUpdateAttachmentPicker } from './WorkUpdateAttachmentPicker';
import { AttachmentGalleryLightbox } from './AttachmentGalleryLightbox';
import { ToastBanner } from './ToastBanner';
import { ConfirmModal } from './ConfirmModal';
import { AuthHeadersInput, resolveAuthHeaders } from '../mobile/mobileAuth';
import { addDaysYmd, formatDateDDMMYYYY, formatDateTimeDDMMYYYY, getTodayIstYmd } from '../../utils/dateFormat';
import {
  DEFAULT_TARGET_FILTERS,
  filterAndGroupTargets,
  type TargetFilterState,
} from '../../utils/targetFilters';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import {
  buildTargetFileUrl,
  normalizeTargetAttachments,
  uploadTargetAttachment,
  type WorkUpdateAttachment,
} from '../../utils/workUpdateAttachments';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Check,
  ChevronRight,
  Image as ImageIcon,
  Link2,
  MessageSquare,
  Paperclip,
  Play,
  Plus,
  Search,
  Send,
  ShieldX,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import './unified.css';
import '../desktop/desktop.css';
import './unified-targets.css';

export type { StaffTargetItem };

export interface UnifiedTargetsViewProps {
  userRole?: UserRole;
  user?: {
    fullName: string;
    role: UserRole;
    email?: string;
  };
  projects?: ProjectSummary[];
  targets?: StaffTargetItem[];
  authHeaders?: Record<string, string>;
  getAuthHeaders?: AuthHeadersInput;
  onRefresh?: () => Promise<void> | void;
  onBack?: () => void;
  onCreateTarget?: (data: {
    title: string;
    description: string;
    dueDate: string;
    assignedStaffId?: string;
    projectCode?: string;
  }) => void;
  onSubmitReview?: (targetId: string, notes: string) => void;
  onApproveTarget?: (targetId: string) => void;
}

interface TeamOption {
  id: string;
  fullName: string;
  username: string;
  role: string;
}

const TARGET_CATEGORIES = [
  'Drawings',
  'Site Visit',
  'MEP Coordination',
  'Interior',
  'Presentation',
  'Client Review',
  'Approvals',
  'Other',
];

const isTestEnv = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';

const DEFAULT_TARGETS: StaffTargetItem[] = [
  {
    id: 'tgt-1',
    title: 'Complete Ground Floor Working Drawing Package',
    description:
      'Prepare complete dimensioned floor plans, partition details, and door/window schedules for site execution.',
    category: 'Drawings',
    priority: 'MEDIUM',
    dueDate: '2026-11-04',
    status: 'IN_PROGRESS',
    createdBy: 'Farhan Admani',
    assignedStaff: [{ id: 'st-1', fullName: 'Rajesh Patel', username: 'rajesh', role: 'STAFF' }],
    assignedProjects: [{ id: 'p-1', projectCode: 'AF-VILLA', name: 'Courtyard Villa' }],
  },
  {
    id: 'tgt-2',
    title: 'Structural Footing & Column Load Verification',
    description: 'Review structural engineer calculation sheets against architectural column layouts.',
    category: 'MEP Coordination',
    priority: 'HIGH',
    dueDate: '2026-11-02',
    status: 'SUBMITTED',
    submissionNotes: 'All 24 column loads reconciled with structural drawings v1.2.',
    createdBy: 'Farhan Admani',
    assignedStaff: [{ id: 'st-2', fullName: 'Sonu Sharma', username: 'sonu', role: 'STAFF' }],
    assignedProjects: [{ id: 'p-2', projectCode: 'AF-INN', name: 'Artilla Inn' }],
  },
  {
    id: 'tgt-3',
    title: 'Client Interior Moodboard Final Presentation',
    description: 'Compile finishes palette, stone samples, and 3D perspectives into client book.',
    category: 'Interior',
    priority: 'MEDIUM',
    dueDate: '2026-10-28',
    status: 'COMPLETED',
    completedAt: '2026-10-28T16:00:00Z',
    createdBy: 'Farhan Admani',
    assignedStaff: [{ id: 'st-3', fullName: 'Ananya Roy', username: 'ananya', role: 'STAFF' }],
    assignedProjects: [{ id: 'p-1', projectCode: 'AF-VILLA', name: 'Courtyard Villa' }],
  },
];

function getDefaultDueDate(): string {
  return addDaysYmd(getTodayIstYmd(), 7);
}

function normalizeTargetItem(raw: any): StaffTargetItem {
  return {
    ...raw,
    attachments: normalizeTargetAttachments(raw?.attachments),
    notes: Array.isArray(raw?.notes) ? raw.notes : [],
  };
}

function formatRoleShort(role?: string): string {
  if (role === 'ADMIN') return 'Admin';
  if (role === 'STAFF') return 'Staff';
  return role || 'Staff';
}

function getStatusBadge(status: StaffTargetItem['status']): { cls: string; label: string } {
  switch (status) {
    case 'COMPLETED':
      return { cls: 'green', label: 'Completed' };
    case 'SUBMITTED':
      return { cls: 'sand', label: 'Submitted' };
    case 'OVERDUE':
      return { cls: 'red', label: 'Overdue' };
    case 'PENDING':
      return { cls: 'sand', label: 'Pending' };
    default:
      return { cls: 'sand', label: 'In progress' };
  }
}

export const UnifiedTargetsView: React.FC<UnifiedTargetsViewProps> = ({
  userRole,
  user,
  projects: propProjects = [],
  targets: propTargets,
  authHeaders,
  getAuthHeaders,
  onRefresh,
  onBack,
  onCreateTarget,
  onSubmitReview,
  onApproveTarget,
}) => {
  const effectiveRole: UserRole = user?.role || userRole || 'STAFF';
  const effectiveUser = user || {
    fullName: 'Studio Member',
    role: effectiveRole,
  };

  const isClient =
    effectiveRole === 'CLIENT_LEADER' || isClientViewerLikeRole(effectiveRole);
  const isAdmin = effectiveRole === 'ADMIN';
  const isStaff = effectiveRole === 'STAFF';
  const hasAuth = Boolean(authHeaders || getAuthHeaders);
  const authHeadersSource: AuthHeadersInput | undefined = authHeaders ?? getAuthHeaders;

  const initialTargets = useMemo(() => {
    if (propTargets && propTargets.length > 0) return propTargets.map(normalizeTargetItem);
    if (propTargets) return propTargets;
    return isTestEnv ? DEFAULT_TARGETS : [];
  }, [propTargets]);

  const [targetList, setTargetList] = useState<StaffTargetItem[]>(initialTargets);
  const [teamDirectory, setTeamDirectory] = useState<TeamOption[]>([]);
  const [projectDirectory, setProjectDirectory] = useState<ProjectSummary[]>(propProjects);
  const [activeFilter, setActiveFilter] = useState<
    'ALL' | 'IN_PROGRESS' | 'SUBMITTED' | 'COMPLETED'
  >('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [filters, setFilters] = useState<TargetFilterState>(DEFAULT_TARGET_FILTERS);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [rowDeleteTarget, setRowDeleteTarget] = useState<StaffTargetItem | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const dismissFeedback = useCallback(() => setFeedback(null), []);

  // Assign Target Modal state (Figma 07.09)
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createTitle, setCreateTitle] = useState('');
  const [createDesc, setCreateDesc] = useState('');
  const [createCategory, setCreateCategory] = useState('');
  const [createPriority, setCreatePriority] = useState<'LOW' | 'MEDIUM' | 'HIGH'>('MEDIUM');
  const [createStartDate, setCreateStartDate] = useState(getTodayIstYmd);
  const [createDueDate, setCreateDueDate] = useState(getDefaultDueDate);
  const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>([]);
  const [selectedStaffIds, setSelectedStaffIds] = useState<string[]>([]);
  const [createAttachments, setCreateAttachments] = useState<WorkUpdateAttachment[]>([]);
  const [createUploading, setCreateUploading] = useState(false);
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [linkDraft, setLinkDraft] = useState('');

  // Quick Note Modal state
  const [noteTarget, setNoteTarget] = useState<StaffTargetItem | null>(null);
  const [noteText, setNoteText] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);

  // Quick Reschedule Modal state (Admin)
  const [rescheduleTarget, setRescheduleTarget] = useState<StaffTargetItem | null>(null);
  const [rescheduleStartDate, setRescheduleStartDate] = useState('');
  const [rescheduleDueDate, setRescheduleDueDate] = useState('');
  const [rescheduleError, setRescheduleError] = useState<string | null>(null);

  // Submit Update Modal state (Staff)
  const [submitTargetId, setSubmitTargetId] = useState<string | null>(null);
  const [submitNotes, setSubmitNotes] = useState('');
  const [submitAttachments, setSubmitAttachments] = useState<WorkUpdateAttachment[]>([]);

  // Detail Modal state
  const [detailTarget, setDetailTarget] = useState<StaffTargetItem | null>(null);

  useEffect(() => {
    if (propTargets !== undefined) setTargetList(propTargets.map(normalizeTargetItem));
  }, [propTargets]);

  useEffect(() => {
    if (propProjects.length > 0) setProjectDirectory(propProjects);
  }, [propProjects]);

  useEffect(() => {
    const anyModal = Boolean(
      isCreateOpen || noteTarget || rescheduleTarget || submitTargetId || detailTarget,
    );
    if (!anyModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsCreateOpen(false);
        setNoteTarget(null);
        setRescheduleTarget(null);
        setSubmitTargetId(null);
        setDetailTarget(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isCreateOpen, noteTarget, rescheduleTarget, submitTargetId, detailTarget]);

  const buildHeaders = useCallback(
    (includeJson = true): Record<string, string> => resolveAuthHeaders(authHeadersSource, includeJson),
    [authHeadersSource],
  );

  const fetchTargetsFromApi = useCallback(async () => {
    if (isClient || !hasAuth) return;
    setIsLoading(true);
    try {
      const res = await fetch('/api/targets', { headers: buildHeaders(true) });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to load targets');
      }
      const data = await res.json();
      const rows = Array.isArray(data) ? data : data.targets || data.items || [];
      setTargetList(rows.map(normalizeTargetItem));
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Unable to load targets.' });
    } finally {
      setIsLoading(false);
    }
  }, [isClient, hasAuth, buildHeaders]);

  const fetchTeamDirectory = useCallback(async () => {
    if (!isAdmin || !hasAuth) return;
    try {
      const res = await fetch('/api/auth/users', { headers: buildHeaders(false) });
      if (!res.ok) return;
      const data = await res.json();
      const list: any[] = Array.isArray(data) ? data : data.users || [];
      setTeamDirectory(
        list
          .filter((u) => (u.role === 'STAFF' || u.role === 'ADMIN') && u.status !== 'DEACTIVATED')
          .map((u) => ({
            id: String(u.id),
            fullName: u.fullName || u.username || 'Studio Member',
            username: u.username || '',
            role: String(u.role || 'STAFF'),
          })),
      );
    } catch {
      // Best effort
    }
  }, [isAdmin, hasAuth, buildHeaders]);

  const fetchProjectsDirectory = useCallback(async () => {
    if (!isAdmin || !hasAuth || propProjects.length > 0) return;
    try {
      const res = await fetch('/api/projects', { headers: buildHeaders(false) });
      if (!res.ok) return;
      const pData = await res.json();
      setProjectDirectory(Array.isArray(pData) ? pData : pData.projects || []);
    } catch {
      // Best effort
    }
  }, [isAdmin, hasAuth, propProjects.length, buildHeaders]);

  useEffect(() => {
    if (isClient) return;
    if (propTargets === undefined && !isTestEnv && hasAuth) {
      void fetchTargetsFromApi();
    }
    if (isAdmin && !isTestEnv && hasAuth) {
      void fetchTeamDirectory();
      void fetchProjectsDirectory();
    }
  }, [isClient, isAdmin, propTargets, hasAuth, fetchTargetsFromApi, fetchTeamDirectory, fetchProjectsDirectory]);

  useRealtimeSync(
    ['targets', 'users'],
    () => {
      if (!isClient && !isTestEnv && hasAuth) {
        void fetchTargetsFromApi();
        if (isAdmin) void fetchTeamDirectory();
      }
    },
    !isClient,
  );

  const staffOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of teamDirectory) {
      if (s.id) map.set(s.id, `${s.fullName} · ${formatRoleShort(s.role)}`);
    }
    for (const tgt of targetList) {
      for (const s of tgt.assignedStaff || []) {
        if (s.id && !map.has(s.id)) {
          map.set(s.id, s.fullName || s.username || 'Team Member');
        }
      }
    }
    return Array.from(map.entries())
      .map(([id, label]) => ({ value: id, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [teamDirectory, targetList]);

  const projectOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of projectDirectory) {
      if (p.id) map.set(p.id, p.projectCode ? `${p.projectCode} · ${p.name}` : p.name);
    }
    for (const tgt of targetList) {
      for (const p of tgt.assignedProjects || []) {
        if (p.id && !map.has(p.id)) {
          map.set(p.id, p.projectCode ? `${p.projectCode} · ${p.name}` : p.name);
        }
      }
    }
    return Array.from(map.entries())
      .map(([id, label]) => ({ value: id, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [projectDirectory, targetList]);

  const { filtered: filteredTargets } = useMemo(() => {
    const tabFiltered = targetList.filter((t) => {
      if (activeFilter === 'ALL') return true;
      if (activeFilter === 'IN_PROGRESS') {
        return t.status === 'IN_PROGRESS' || t.status === 'PENDING' || t.status === 'OVERDUE';
      }
      return t.status === activeFilter;
    });
    const effectiveFilters: TargetFilterState = dateFilter
      ? { ...filters, datePreset: 'CUSTOM', customFrom: dateFilter, customTo: dateFilter }
      : filters;
    return filterAndGroupTargets(tabFiltered, effectiveFilters, searchQuery);
  }, [targetList, activeFilter, filters, dateFilter, searchQuery]);

  if (isClient) {
    return (
      <div className="unified-page-wrap" data-testid="targets-restricted-shell">
        <div className="unified-page-body">
          {onBack && (
            <div className="fig-sub-head unified-only-mobile">
              <div className="fig-sub-head-left">
                <button type="button" className="fig-back-arrow" onClick={onBack} aria-label="Go Back">
                  <ArrowLeft size={20} />
                </button>
                <h2 className="fig-sub-title">Targets</h2>
              </div>
            </div>
          )}
          <div className="desktop-access-restricted" data-testid="targets-restricted-card">
            <div className="desktop-access-restricted-icon">
              <ShieldX size={36} color="#D92D20" />
            </div>
            <h2 className="desktop-access-restricted-title">Access Restricted</h2>
            <p className="desktop-access-restricted-desc">
              Operational studio milestones, drawing deliverables, and staff targets are internal
              studio management data.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const inProgressCount = targetList.filter(
    (t) => t.status === 'IN_PROGRESS' || t.status === 'PENDING' || t.status === 'OVERDUE',
  ).length;
  const submittedCount = targetList.filter((t) => t.status === 'SUBMITTED').length;
  const completedCount = targetList.filter((t) => t.status === 'COMPLETED').length;

  const refreshAfterMutation = async () => {
    if (onRefresh) await onRefresh();
    else await fetchTargetsFromApi();
  };

  const handleOpenCreate = () => {
    setCreateTitle('');
    setCreateDesc('');
    setCreateCategory('');
    setCreatePriority('MEDIUM');
    setCreateStartDate(getTodayIstYmd());
    setCreateDueDate(getDefaultDueDate());
    setSelectedProjectIds([]);
    setSelectedStaffIds([]);
    setCreateAttachments([]);
    setShowLinkInput(false);
    setLinkDraft('');
    setModalError(null);
    setIsCreateOpen(true);
    if (isAdmin && hasAuth && teamDirectory.length === 0) {
      void fetchTeamDirectory();
    }
  };

  const handleCreateUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setCreateUploading(true);
    setModalError(null);
    try {
      const uploaded: WorkUpdateAttachment[] = [];
      for (const file of Array.from(files).slice(0, Math.max(0, 5 - createAttachments.length))) {
        uploaded.push(await uploadTargetAttachment(file, authHeadersSource));
      }
      setCreateAttachments((prev) => [...prev, ...uploaded].slice(0, 5));
    } catch (err: any) {
      setModalError(err?.message || 'Failed to upload attachment.');
    } finally {
      setCreateUploading(false);
    }
  };

  const handleInsertLink = () => {
    const clean = linkDraft.trim();
    if (!clean) return;
    setCreateDesc((prev) => (prev ? `${prev}\n${clean}` : clean));
    setLinkDraft('');
    setShowLinkInput(false);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createTitle.trim()) {
      setModalError('Target title is required.');
      return;
    }
    if (createStartDate && createDueDate && createDueDate < createStartDate) {
      setModalError('Due date cannot be earlier than start date.');
      return;
    }

    const firstProject = projectDirectory.find((p) => selectedProjectIds.includes(p.id));

    if (hasAuth) {
      if (selectedStaffIds.length === 0) {
        setModalError('Please assign at least one team member.');
        return;
      }
      setSubmitting(true);
      setModalError(null);
      try {
        const res = await fetch('/api/targets', {
          method: 'POST',
          headers: buildHeaders(true),
          body: JSON.stringify({
            title: createTitle.trim(),
            description: createDesc.trim() || undefined,
            category: createCategory || undefined,
            priority: createPriority,
            startDate: createStartDate || undefined,
            dueDate: createDueDate || getDefaultDueDate(),
            staffIds: selectedStaffIds,
            projectIds: selectedProjectIds,
            attachments: createAttachments,
          }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'Failed to assign target');
        }
        setIsCreateOpen(false);
        setFeedback({ type: 'success', text: 'Target assigned successfully.' });
        await refreshAfterMutation();
      } catch (err: any) {
        setModalError(err?.message || 'Unable to assign target.');
      } finally {
        setSubmitting(false);
      }
    } else {
      const assignedStaffObjs = teamDirectory.filter((s) => selectedStaffIds.includes(s.id));
      const assignedProjectObjs = projectDirectory.filter((p) => selectedProjectIds.includes(p.id));
      const newTarget: StaffTargetItem = {
        id: `tgt-${Date.now()}`,
        title: createTitle.trim(),
        description: createDesc.trim(),
        category: createCategory || undefined,
        priority: createPriority,
        startDate: createStartDate || undefined,
        dueDate: createDueDate || getDefaultDueDate(),
        status: 'PENDING',
        createdBy: effectiveUser.fullName,
        assignedStaff:
          assignedStaffObjs.length > 0
            ? assignedStaffObjs
            : [
                {
                  id: 'st-cur',
                  fullName: effectiveUser.fullName,
                  username: effectiveUser.fullName.toLowerCase().replace(/\s+/g, ''),
                  role: effectiveUser.role,
                },
              ],
        assignedProjects: assignedProjectObjs.map((p) => ({
          id: p.id,
          projectCode: p.projectCode,
          name: p.name,
        })),
      };
      setTargetList((prev) => [newTarget, ...prev]);
      setIsCreateOpen(false);
    }

    if (onCreateTarget) {
      onCreateTarget({
        title: createTitle.trim(),
        description: createDesc.trim(),
        dueDate: createDueDate || getDefaultDueDate(),
        assignedStaffId: selectedStaffIds[0],
        projectCode: firstProject?.projectCode,
      });
    }
  };

  const handleStatusTransition = async (
    targetId: string,
    nextStatus: 'IN_PROGRESS' | 'SUBMITTED' | 'COMPLETED',
    notes?: string,
    attachments?: WorkUpdateAttachment[],
  ) => {
    if (hasAuth) {
      setSubmitting(true);
      setFeedback(null);
      try {
        const res = await fetch(`/api/targets/${encodeURIComponent(targetId)}/status`, {
          method: 'PATCH',
          headers: buildHeaders(true),
          body: JSON.stringify({
            status: nextStatus,
            ...(notes !== undefined ? { submissionNotes: notes } : {}),
            ...(attachments !== undefined ? { attachments } : {}),
          }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'Failed to update target status');
        }
        setFeedback({
          type: 'success',
          text:
            nextStatus === 'COMPLETED'
              ? 'Target approved and completed.'
              : nextStatus === 'SUBMITTED'
                ? 'Target submitted for Admin review.'
                : 'Target status updated.',
        });
        setDetailTarget(null);
        await refreshAfterMutation();
      } catch (err: any) {
        setFeedback({ type: 'error', text: err?.message || 'Unable to update target.' });
      } finally {
        setSubmitting(false);
      }
    } else {
      setTargetList((prev) =>
        prev.map((t) =>
          t.id === targetId
            ? {
                ...t,
                status: nextStatus,
                ...(notes !== undefined ? { submissionNotes: notes } : {}),
                ...(attachments !== undefined ? { attachments } : {}),
                ...(nextStatus === 'COMPLETED' ? { completedAt: new Date().toISOString() } : {}),
              }
            : t,
        ),
      );
      setDetailTarget(null);
    }

    if (nextStatus === 'SUBMITTED' && onSubmitReview && notes !== undefined) {
      onSubmitReview(targetId, notes);
    }
    if (nextStatus === 'COMPLETED' && onApproveTarget) {
      onApproveTarget(targetId);
    }
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTarget) return;
    if (!noteText.trim()) {
      setNoteError('Please enter a note.');
      return;
    }
    setSubmitting(true);
    setNoteError(null);
    try {
      const res = await fetch(`/api/targets/${encodeURIComponent(noteTarget.id)}/notes`, {
        method: 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify({ note: noteText.trim() }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to save note');
      }
      const data = await res.json();
      const added: TargetNoteItem = data.note || {
        id: `n-${Date.now()}`,
        note: noteText.trim(),
        authorId: 'me',
        authorName: effectiveUser.fullName,
        authorRole: effectiveUser.role,
        createdAt: new Date().toISOString(),
      };
      setTargetList((prev) =>
        prev.map((t) =>
          t.id === noteTarget.id ? { ...t, notes: [added, ...(t.notes || [])] } : t,
        ),
      );
      if (detailTarget?.id === noteTarget.id) {
        setDetailTarget((cur) =>
          cur ? { ...cur, notes: [added, ...(cur.notes || [])] } : cur,
        );
      }
      setNoteTarget(null);
      setNoteText('');
      setFeedback({ type: 'success', text: 'Note added to target.' });
    } catch (err: any) {
      setNoteError(err?.message || 'Unable to save note.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleTarget) return;
    if (!rescheduleDueDate) {
      setRescheduleError('Please select a new due date.');
      return;
    }
    if (rescheduleStartDate && rescheduleDueDate < rescheduleStartDate) {
      setRescheduleError('Due date cannot be earlier than start date.');
      return;
    }
    setSubmitting(true);
    setRescheduleError(null);
    try {
      const res = await fetch(`/api/targets/${encodeURIComponent(rescheduleTarget.id)}`, {
        method: 'PATCH',
        headers: buildHeaders(true),
        body: JSON.stringify({
          startDate: rescheduleStartDate || null,
          dueDate: rescheduleDueDate,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to reschedule target');
      }
      setRescheduleTarget(null);
      setFeedback({ type: 'success', text: 'Target rescheduled.' });
      await refreshAfterMutation();
    } catch (err: any) {
      setRescheduleError(err?.message || 'Unable to reschedule target.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteTarget = async (targetId: string) => {
    if (hasAuth) {
      setSubmitting(true);
      setFeedback(null);
      try {
        const res = await fetch(`/api/targets/${encodeURIComponent(targetId)}`, {
          method: 'DELETE',
          headers: buildHeaders(false),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'Failed to delete target');
        }
        setDetailTarget(null);
        setDeleteConfirmId(null);
        setRowDeleteTarget(null);
        setFeedback({ type: 'success', text: 'Target deleted.' });
        await refreshAfterMutation();
      } catch (err: any) {
        setFeedback({ type: 'error', text: err?.message || 'Unable to delete target.' });
      } finally {
        setSubmitting(false);
      }
    } else {
      setTargetList((prev) => prev.filter((t) => t.id !== targetId));
      setDetailTarget(null);
      setDeleteConfirmId(null);
      setRowDeleteTarget(null);
    }
  };

  const handleOpenSubmit = (targetId: string) => {
    const existing = targetList.find((t) => t.id === targetId);
    setModalError(null);
    setSubmitTargetId(targetId);
    setSubmitNotes(existing?.submissionNotes || '');
    setSubmitAttachments([]);
  };

  const handleConfirmSubmit = async () => {
    if (!submitTargetId) return;
    if (!submitNotes.trim()) {
      setModalError('Please enter completion notes before submitting.');
      return;
    }
    if (submitAttachments.length < 1) {
      setModalError('Please attach at least 1 photo or PDF before submitting.');
      return;
    }
    const id = submitTargetId;
    await handleStatusTransition(id, 'SUBMITTED', submitNotes.trim(), [...submitAttachments]);
    setSubmitTargetId(null);
    setSubmitNotes('');
    setSubmitAttachments([]);
    setModalError(null);
  };

  return (
    <div className="unified-page-wrap" data-testid="desktop-targets-container">
      <div className="unified-page-body fig-page-stack">
        {/* Mobile-only Breadcrumb + Header matching Figma 09 · Targets */}
        <div>
          <div className="fig-breadcrumb-row unified-only-mobile">
            <span className="fig-breadcrumb-dot" aria-hidden="true" />
            <span className="fig-breadcrumb-link" onClick={onBack}>Home</span>
            <ChevronRight size={13} />
            <span className="fig-breadcrumb-current">Targets</span>
          </div>

          <div className="fig-sub-head">
            <div className="fig-sub-head-left">
              {onBack && (
                <button type="button" className="fig-back-arrow" onClick={onBack} aria-label="Go Back">
                  <ArrowLeft size={20} />
                </button>
              )}
              <h2 className="fig-sub-title unified-only-mobile">Targets</h2>
            </div>

            {isAdmin && (
              <button
                type="button"
                data-testid="targets-create-btn"
                onClick={handleOpenCreate}
                className="fig-primary-btn"
              >
                <Plus size={15} />
                <span>Assign</span>
              </button>
            )}
          </div>
        </div>

        <ToastBanner message={feedback?.text} type={feedback?.type} onDismiss={dismissFeedback} />

        {/* 4 Underline Tabs */}
        <div className="fig-underline-tabs" style={{ width: '100%' }}>
          {(
            [
              { id: 'ALL', label: `All (${targetList.length})` },
              { id: 'IN_PROGRESS', label: `In progress (${inProgressCount})` },
              { id: 'SUBMITTED', label: `Submitted (${submittedCount})` },
              { id: 'COMPLETED', label: `Completed (${completedCount})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={activeFilter === item.id}
              className={`fig-underline-tab ${activeFilter === item.id ? 'active' : ''}`}
              onClick={() => setActiveFilter(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Search Pill + 3 Dropdown Filters */}
        <div className="fig-tgt-controls-row">
          <div className="fig-search-pill">
            <Search size={16} color="#8E8E93" aria-hidden="true" />
            <input
              type="text"
              placeholder="Search targets"
              aria-label="Search targets"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                style={{ border: 'none', background: 'transparent', padding: 0, cursor: 'pointer', display: 'inline-flex', color: '#8E8E93' }}
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="fig-tgt-filters-3">
            <div style={{ minWidth: 0 }}>
              <CalendarDatePicker
                compact
                allowClear
                ariaLabel="Filter targets by date"
                placeholder="All dates"
                value={dateFilter}
                onChange={(val) => setDateFilter(val || '')}
              />
            </div>

            {isAdmin && (
              <div style={{ minWidth: 0 }}>
                <SearchableSelect
                  compact
                  ariaLabel="Filter targets by staff"
                  value={filters.staffId}
                  onChange={(val) => setFilters((f) => ({ ...f, staffId: val }))}
                  placeholder="All staff"
                  searchPlaceholder="Search member..."
                  options={[{ value: 'ALL', label: 'All staff' }, ...staffOptions]}
                />
              </div>
            )}

            <div style={{ minWidth: 0 }}>
              <SearchableSelect
                compact
                ariaLabel="Filter targets by project"
                value={filters.projectId}
                onChange={(val) => setFilters((f) => ({ ...f, projectId: val }))}
                placeholder="All projects"
                searchPlaceholder="Search project..."
                options={[{ value: 'ALL', label: 'All projects' }, ...projectOptions]}
              />
            </div>
          </div>
        </div>

        <div style={{ fontSize: 12.5, color: '#686869', fontWeight: 500 }}>
          {filteredTargets.length} {filteredTargets.length === 1 ? 'target' : 'targets'}
        </div>

        {/* 2-Column Responsive Card Grid (Desktop) / 1-Column Stack (Mobile) */}
        {isLoading && filteredTargets.length === 0 ? (
          <div className="desk-empty-card">Loading studio targets...</div>
        ) : filteredTargets.length === 0 ? (
          <div className="fig-clean-card" style={{ alignItems: 'center', textAlign: 'center', padding: '44px 20px' }}>
            <span
              aria-hidden="true"
              style={{
                width: 48,
                height: 48,
                borderRadius: '50%',
                background: '#F7F1E9',
                color: '#886840',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Target size={22} />
            </span>
            <div style={{ fontWeight: 700, fontSize: 15, color: '#1D1D1F' }}>No targets found</div>
            <p style={{ margin: 0, fontSize: 13, color: '#686869' }}>
              {searchQuery || dateFilter || filters.staffId !== 'ALL' || filters.projectId !== 'ALL'
                ? 'Try clearing your filters or search query.'
                : isAdmin
                  ? 'Tap Assign to create a new studio target.'
                  : 'No targets assigned to you match this view.'}
            </p>
          </div>
        ) : (
          <div className="fig-tgt-grid" data-testid="targets-card-grid">
            {filteredTargets.map((tgt) => {
              const badge = getStatusBadge(tgt.status);
              const attCount = normalizeTargetAttachments(tgt.attachments).length;
              const projEyebrow =
                tgt.assignedProjects && tgt.assignedProjects.length > 0
                  ? tgt.assignedProjects
                      .map((p) => (p.name && p.projectCode ? `${p.name} · ${p.projectCode}` : p.name || p.projectCode))
                      .join(', ')
                  : 'Studio';
              const assignedLine =
                tgt.assignedStaff && tgt.assignedStaff.length > 0
                  ? tgt.assignedStaff
                      .map((s) => `${s.fullName} · ${formatRoleShort(s.role)}`)
                      .join(', ')
                  : 'Unassigned';

              return (
                <div key={tgt.id} className="fig-tgt-card" data-testid={`target-card-${tgt.id}`}>
                  <div className="fig-card-top" style={{ alignItems: 'center' }}>
                    <span
                      style={{
                        fontSize: 12.5,
                        color: '#686869',
                        fontWeight: 500,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        minWidth: 0,
                      }}
                    >
                      {projEyebrow}
                    </span>
                    <span className={`fig-status-pill ${badge.cls}`}>{badge.label}</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setDeleteConfirmId(null);
                      setDetailTarget(tgt);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      background: 'transparent',
                      border: 'none',
                      padding: 0,
                      textAlign: 'left',
                      cursor: 'pointer',
                      width: '100%',
                    }}
                  >
                    <span style={{ fontSize: 16, fontWeight: 700, color: '#1D1D1F', lineHeight: 1.3 }}>
                      {tgt.title}
                    </span>
                    <ChevronRight size={17} color="#686869" style={{ flexShrink: 0 }} />
                  </button>

                  {tgt.description && (
                    <div style={{ fontSize: 13, color: '#686869', lineHeight: 1.45 }}>
                      {tgt.description}
                    </div>
                  )}

                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 12, color: '#686869' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <Calendar size={13} color="#886840" />
                      Due {formatDateDDMMYYYY(tgt.dueDate)}
                    </span>
                    {tgt.category && <span className="fig-status-pill neutral" style={{ padding: '2px 8px', fontSize: 10.5 }}>{tgt.category}</span>}
                    {attCount > 0 && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#503E26', fontWeight: 600 }}>
                        <Paperclip size={12} /> {attCount} {attCount === 1 ? 'file' : 'files'}
                      </span>
                    )}
                    {(tgt.notes?.length || 0) > 0 && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#503E26', fontWeight: 600 }}>
                        <MessageSquare size={12} /> {tgt.notes!.length}
                      </span>
                    )}
                  </div>

                  <div style={{ fontSize: 12, lineHeight: 1.4 }}>
                    <div style={{ color: '#686869', marginBottom: 2 }}>Assigned to</div>
                    <div style={{ color: '#1D1D1F', fontWeight: 600 }}>{assignedLine}</div>
                  </div>

                  <div className="fig-tgt-actions">
                    {isAdmin && tgt.status !== 'COMPLETED' && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleStatusTransition(tgt.id, 'COMPLETED')}
                        className="fig-tgt-approve-btn"
                      >
                        Approve
                      </button>
                    )}

                    {isStaff && tgt.status === 'PENDING' && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleStatusTransition(tgt.id, 'IN_PROGRESS')}
                        className="fig-outline-btn"
                      >
                        <Play size={13} />
                        <span>Start</span>
                      </button>
                    )}

                    {isStaff &&
                      (tgt.status === 'IN_PROGRESS' || tgt.status === 'PENDING' || tgt.status === 'OVERDUE') && (
                        <button
                          type="button"
                          data-testid={`target-submit-btn-${tgt.id}`}
                          disabled={submitting}
                          onClick={() => handleOpenSubmit(tgt.id)}
                          className="fig-primary-btn"
                          style={{ padding: '9px 14px', fontSize: 13 }}
                        >
                          Submit Update
                        </button>
                      )}

                    <button
                      type="button"
                      className="fig-outline-btn"
                      onClick={() => {
                        setNoteTarget(tgt);
                        setNoteText('');
                        setNoteError(null);
                      }}
                    >
                      Note
                    </button>

                    {isAdmin && tgt.status !== 'COMPLETED' && (
                      <button
                        type="button"
                        className="fig-outline-btn"
                        onClick={() => {
                          setRescheduleTarget(tgt);
                          setRescheduleStartDate(tgt.startDate || '');
                          setRescheduleDueDate(tgt.dueDate || getDefaultDueDate());
                          setRescheduleError(null);
                        }}
                      >
                        Reschedule
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal: Assign Target (Figma 07.09) */}
      {isCreateOpen && (
        <div
          className="fig-modal-backdrop"
          role="dialog"
          aria-modal="true"
          data-testid="targets-create-modal"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsCreateOpen(false);
          }}
        >
          <form onSubmit={handleCreateSubmit} className="fig-modal-sheet" style={{ maxWidth: 540 }}>
            <div className="fig-sheet-handle" aria-hidden="true" />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#1D1D1F' }}>
                Assign target
              </h3>
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 4 }}
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            {modalError && (
              <div role="alert" style={{ background: '#FEF3F2', color: '#B42318', padding: '8px 12px', borderRadius: 10, fontSize: 12.5, fontWeight: 600 }}>
                {modalError}
              </div>
            )}

            <div className="desk-form-group" style={{ marginBottom: 0 }}>
              <label>Target title <RequiredMark /></label>
              <input
                type="text"
                className="desk-form-input"
                placeholder="Enter target title"
                value={createTitle}
                onChange={(e) => setCreateTitle(e.target.value)}
                maxLength={120}
              />
            </div>

            <div className="desk-form-group" style={{ marginBottom: 0 }}>
              <label>Project (optional)</label>
              <MultiSelectDropdown
                placeholder="Select project"
                emptyText="No studio projects available."
                options={projectDirectory.map((p) => ({
                  value: p.id,
                  label: `${p.projectCode} — ${p.name}`,
                }))}
                selectedValues={selectedProjectIds}
                onChange={setSelectedProjectIds}
              />
            </div>

            <div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
                <div className="desk-form-group" style={{ marginBottom: 0 }}>
                  <label>Start date <RequiredMark /></label>
                  <CalendarDatePicker
                    allowClear
                    value={createStartDate}
                    max={createDueDate || undefined}
                    onChange={setCreateStartDate}
                    placeholder="Select date"
                    ariaLabel="Target start date"
                  />
                </div>
                <div className="desk-form-group" style={{ marginBottom: 0 }}>
                  <label>Due date <RequiredMark /></label>
                  <CalendarDatePicker
                    value={createDueDate}
                    min={createStartDate || getTodayIstYmd()}
                    onChange={setCreateDueDate}
                    placeholder="Select date"
                    ariaLabel="Target due date"
                  />
                </div>
              </div>
              <div style={{ fontSize: 11.5, color: '#686869', marginTop: 4 }}>
                Choose today or a future date.
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
              <div className="desk-form-group" style={{ marginBottom: 0 }}>
                <label>Category</label>
                <select
                  className="desk-form-select"
                  value={createCategory}
                  onChange={(e) => setCreateCategory(e.target.value)}
                >
                  <option value="">Select category</option>
                  {TARGET_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="desk-form-group" style={{ marginBottom: 0 }}>
                <label>Priority</label>
                <select
                  className="desk-form-select"
                  value={createPriority}
                  onChange={(e) => setCreatePriority(e.target.value as 'LOW' | 'MEDIUM' | 'HIGH')}
                >
                  <option value="LOW">Low</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="HIGH">High</option>
                </select>
              </div>
            </div>

            <div className="desk-form-group" style={{ marginBottom: 0 }}>
              <label>Assign staff / admins <RequiredMark /></label>
              <MultiSelectDropdown
                placeholder="Select team members"
                emptyText="No active team members loaded."
                options={teamDirectory.map((s) => ({
                  value: s.id,
                  label: `${s.fullName} · ${formatRoleShort(s.role)}`,
                }))}
                selectedValues={selectedStaffIds}
                onChange={setSelectedStaffIds}
              />
            </div>

            <div className="desk-form-group" style={{ marginBottom: 0 }}>
              <label>Description (optional)</label>
              <div
                style={{
                  background: '#F5F4F2',
                  border: '1px solid #EAE6E1',
                  borderRadius: 12,
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <textarea
                  rows={3}
                  placeholder="Write a description..."
                  value={createDesc}
                  onChange={(e) => setCreateDesc(e.target.value)}
                  maxLength={1000}
                  style={{
                    border: 'none',
                    outline: 'none',
                    background: 'transparent',
                    fontSize: 13.5,
                    color: '#1D1D1F',
                    resize: 'vertical',
                    width: '100%',
                    fontFamily: 'inherit',
                  }}
                />
                {showLinkInput && (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      type="url"
                      placeholder="https://..."
                      value={linkDraft}
                      onChange={(e) => setLinkDraft(e.target.value)}
                      className="desk-form-input"
                      style={{ height: 34, padding: '0 10px', fontSize: 12.5 }}
                    />
                    <button type="button" className="fig-outline-btn" style={{ padding: '4px 10px', fontSize: 12 }} onClick={handleInsertLink}>
                      Add
                    </button>
                  </div>
                )}
                {createAttachments.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {createAttachments.map((att) => (
                      <span
                        key={att.key}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          background: '#FFFFFF',
                          border: '1px solid #EAEAEA',
                          borderRadius: 999,
                          padding: '3px 9px',
                          fontSize: 11.5,
                        }}
                      >
                        <Paperclip size={11} /> {att.name}
                        <button
                          type="button"
                          onClick={() => setCreateAttachments((prev) => prev.filter((x) => x.key !== att.key))}
                          style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 0, color: '#D92D20' }}
                        >
                          <X size={11} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 12.5, fontWeight: 600, color: '#886840', flexWrap: 'wrap' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                    <Paperclip size={13} /> Attach file
                    <input
                      type="file"
                      multiple
                      accept=".pdf,image/png,image/jpeg"
                      style={{ display: 'none' }}
                      onChange={(e) => void handleCreateUpload(e.target.files)}
                    />
                  </label>
                  <span>·</span>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                    <ImageIcon size={13} /> Add image
                    <input
                      type="file"
                      multiple
                      accept="image/png,image/jpeg"
                      style={{ display: 'none' }}
                      onChange={(e) => void handleCreateUpload(e.target.files)}
                    />
                  </label>
                  <span>·</span>
                  <button
                    type="button"
                    onClick={() => setShowLinkInput((p) => !p)}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: '#886840',
                      fontWeight: 600,
                      fontSize: 12.5,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      padding: 0,
                    }}
                  >
                    <Link2 size={13} /> Add link
                  </button>
                </div>
              </div>
            </div>

            <button
              type="submit"
              className="fig-primary-btn"
              style={{ width: '100%', padding: '12px 18px', fontSize: 14 }}
              disabled={submitting || createUploading}
            >
              {submitting ? 'Assigning...' : createUploading ? 'Uploading...' : 'Assign target'}
            </button>
          </form>
        </div>
      )}

      {/* Quick Note Modal */}
      {noteTarget && (
        <div
          className="fig-modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setNoteTarget(null);
          }}
        >
          <form onSubmit={handleSaveNote} className="fig-modal-sheet">
            <div className="fig-sheet-handle" aria-hidden="true" />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>Add Note</h3>
              <button type="button" onClick={() => setNoteTarget(null)} style={{ border: 'none', background: 'transparent', cursor: 'pointer' }} aria-label="Close modal">
                <X size={18} />
              </button>
            </div>
            <div style={{ fontSize: 13, color: '#686869' }}>{noteTarget.title}</div>
            {noteError && (
              <div role="alert" style={{ background: '#FEF3F2', color: '#B42318', padding: '8px 12px', borderRadius: 10, fontSize: 12.5, fontWeight: 600 }}>
                {noteError}
              </div>
            )}
            <textarea
              className="desk-form-textarea"
              rows={4}
              placeholder="Write a review comment or update note..."
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              maxLength={2000}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="fig-outline-btn" onClick={() => setNoteTarget(null)}>Cancel</button>
              <button type="submit" className="fig-primary-btn" disabled={submitting}>
                {submitting ? 'Saving...' : 'Save Note'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Quick Reschedule Modal (Admin) */}
      {rescheduleTarget && (
        <div
          className="fig-modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setRescheduleTarget(null);
          }}
        >
          <form onSubmit={handleSaveReschedule} className="fig-modal-sheet">
            <div className="fig-sheet-handle" aria-hidden="true" />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>Reschedule Target</h3>
              <button type="button" onClick={() => setRescheduleTarget(null)} style={{ border: 'none', background: 'transparent', cursor: 'pointer' }} aria-label="Close modal">
                <X size={18} />
              </button>
            </div>
            <div style={{ fontSize: 13, color: '#686869' }}>{rescheduleTarget.title}</div>
            {rescheduleError && (
              <div role="alert" style={{ background: '#FEF3F2', color: '#B42318', padding: '8px 12px', borderRadius: 10, fontSize: 12.5, fontWeight: 600 }}>
                {rescheduleError}
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
              <div className="desk-form-group" style={{ marginBottom: 0 }}>
                <label>Start Date</label>
                <CalendarDatePicker
                  allowClear
                  value={rescheduleStartDate}
                  max={rescheduleDueDate || undefined}
                  onChange={setRescheduleStartDate}
                />
              </div>
              <div className="desk-form-group" style={{ marginBottom: 0 }}>
                <label>New Due Date <RequiredMark /></label>
                <CalendarDatePicker
                  value={rescheduleDueDate}
                  min={rescheduleStartDate || getTodayIstYmd()}
                  onChange={setRescheduleDueDate}
                />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="fig-outline-btn" onClick={() => setRescheduleTarget(null)}>Cancel</button>
              <button type="submit" className="fig-primary-btn" disabled={submitting}>
                {submitting ? 'Saving...' : 'Save Schedule'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Submit Update Modal (Staff) */}
      {submitTargetId && (
        <div
          className="fig-modal-backdrop"
          role="dialog"
          aria-modal="true"
          data-testid="target-submit-modal"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSubmitTargetId(null);
          }}
        >
          <div className="fig-modal-sheet" style={{ maxWidth: 540 }}>
            <div className="fig-sheet-handle" aria-hidden="true" />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>Submit Deliverable Update</h3>
              <button type="button" onClick={() => setSubmitTargetId(null)} style={{ border: 'none', background: 'transparent', cursor: 'pointer' }} aria-label="Close modal">
                <X size={18} />
              </button>
            </div>
            {modalError && (
              <div role="alert" style={{ background: '#FEF3F2', color: '#B42318', padding: '8px 12px', borderRadius: 10, fontSize: 12.5, fontWeight: 600 }}>
                {modalError}
              </div>
            )}
            <div className="desk-form-group" style={{ marginBottom: 0 }}>
              <label>Completion Notes <RequiredMark /></label>
              <textarea
                required
                className="desk-form-textarea"
                data-testid="target-submit-notes"
                rows={4}
                placeholder="e.g. All DWG layouts finalized..."
                value={submitNotes}
                onChange={(e) => setSubmitNotes(e.target.value)}
                maxLength={1000}
              />
            </div>
            <WorkUpdateAttachmentPicker
              attachments={submitAttachments}
              onChange={setSubmitAttachments}
              headers={authHeadersSource}
              disabled={submitting}
              uploadFile={uploadTargetAttachment}
              onError={setModalError}
              requiredHint="At least 1 photo or PDF is required to submit this target."
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="fig-outline-btn" onClick={() => setSubmitTargetId(null)}>Cancel</button>
              <button
                type="button"
                data-testid="target-submit-confirm"
                disabled={!submitNotes.trim() || submitAttachments.length < 1 || submitting}
                onClick={() => void handleConfirmSubmit()}
                className="fig-primary-btn"
              >
                {submitting ? 'Submitting...' : 'Confirm Submission'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Target Detail Modal */}
      {detailTarget && (
        <div
          className="fig-modal-backdrop"
          role="dialog"
          aria-modal="true"
          data-testid="target-detail-modal"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setDetailTarget(null);
              setDeleteConfirmId(null);
            }
          }}
        >
          <div className="fig-modal-sheet" style={{ maxWidth: 560 }}>
            <div className="fig-sheet-handle" aria-hidden="true" />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>Target Detail</h3>
              <button
                type="button"
                aria-label="Close target detail modal"
                onClick={() => {
                  setDetailTarget(null);
                  setDeleteConfirmId(null);
                }}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
              <div>
                <div style={{ fontSize: 16.5, fontWeight: 700, color: '#1D1D1F' }}>{detailTarget.title}</div>
                <div style={{ fontSize: 12.5, color: '#686869', marginTop: 2 }}>
                  {detailTarget.assignedProjects?.map((p) => p.name || p.projectCode).join(', ') || 'Studio Deliverable'}
                </div>
              </div>
              <span className={`fig-status-pill ${getStatusBadge(detailTarget.status).cls}`}>
                {getStatusBadge(detailTarget.status).label}
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #F1F1F3', paddingBottom: 6 }}>
                <span style={{ color: '#686869' }}>Assigned To</span>
                <span style={{ fontWeight: 600 }}>
                  {detailTarget.assignedStaff?.map((s) => `${s.fullName} · ${formatRoleShort(s.role)}`).join(', ') || 'Unassigned'}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #F1F1F3', paddingBottom: 6 }}>
                <span style={{ color: '#686869' }}>Due Date</span>
                <span style={{ fontWeight: 600 }}>{formatDateDDMMYYYY(detailTarget.dueDate)}</span>
              </div>
              {detailTarget.category && (
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #F1F1F3', paddingBottom: 6 }}>
                  <span style={{ color: '#686869' }}>Category</span>
                  <span style={{ fontWeight: 600 }}>{detailTarget.category}</span>
                </div>
              )}
              {detailTarget.priority && (
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #F1F1F3', paddingBottom: 6 }}>
                  <span style={{ color: '#686869' }}>Priority</span>
                  <span style={{ fontWeight: 600 }}>{detailTarget.priority}</span>
                </div>
              )}
            </div>

            {detailTarget.description && (
              <div style={{ padding: 12, borderRadius: 10, border: '1px solid #EAEAEA', fontSize: 13, background: '#FAF9F7' }}>
                {detailTarget.description}
              </div>
            )}

            {detailTarget.submissionNotes && (
              <div style={{ padding: 12, borderRadius: 10, border: '1px solid #D1E9FF', fontSize: 13, color: '#175CD3', background: '#EFF8FF' }}>
                <strong>Submission Notes:</strong> {detailTarget.submissionNotes}
              </div>
            )}

            <AttachmentGalleryLightbox
              attachments={normalizeTargetAttachments(detailTarget.attachments)}
              headers={authHeadersSource}
              buildFileUrl={buildTargetFileUrl}
              title="Attached Deliverables"
              emptyText="No attachments submitted yet."
            />

            {(detailTarget.notes?.length || 0) > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: '#1D1D1F' }}>Notes</div>
                {detailTarget.notes!.map((n) => (
                  <div key={n.id} style={{ padding: '8px 10px', borderRadius: 10, background: '#FAF8F5', border: '1px solid #EAE6E1', fontSize: 12.5 }}>
                    <div style={{ fontWeight: 600, color: '#503E26', marginBottom: 2 }}>
                      {n.authorName} · {formatDateTimeDDMMYYYY(n.createdAt, '')}
                    </div>
                    <div style={{ color: '#1D1D1F' }}>{n.note}</div>
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, paddingTop: 6, borderTop: '1px solid #EAEAEA' }}>
              <div>
                {isAdmin &&
                  (deleteConfirmId === detailTarget.id ? (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        data-testid="target-delete-confirm-btn"
                        disabled={submitting}
                        onClick={() => void handleDeleteTarget(detailTarget.id)}
                        className="fig-danger-outline-btn"
                        style={{ background: '#D92D20', color: '#FFFFFF' }}
                      >
                        Confirm Delete
                      </button>
                      <button type="button" className="fig-outline-btn" onClick={() => setDeleteConfirmId(null)}>
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      data-testid="target-delete-btn"
                      onClick={() => setDeleteConfirmId(detailTarget.id)}
                      className="fig-danger-outline-btn"
                    >
                      <Trash2 size={14} /> Delete
                    </button>
                  ))}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {isAdmin && detailTarget.status === 'SUBMITTED' && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleStatusTransition(detailTarget.id, 'IN_PROGRESS')}
                    className="fig-outline-btn"
                  >
                    <AlertTriangle size={14} /> Request Update
                  </button>
                )}
                {isAdmin && detailTarget.status !== 'COMPLETED' && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleStatusTransition(detailTarget.id, 'COMPLETED')}
                    className="fig-tgt-approve-btn"
                  >
                    <Check size={14} /> Approve &amp; Complete
                  </button>
                )}
                {isStaff && detailTarget.status !== 'COMPLETED' && detailTarget.status !== 'SUBMITTED' && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      const id = detailTarget.id;
                      setDetailTarget(null);
                      handleOpenSubmit(id);
                    }}
                    className="fig-primary-btn"
                  >
                    <Send size={14} /> Update Work
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={Boolean(rowDeleteTarget)}
        title="Delete Target"
        message={`Are you sure you want to delete "${rowDeleteTarget?.title ?? ''}"? This cannot be undone.`}
        confirmLabel="Delete Target"
        cancelLabel="Cancel"
        variant="danger"
        busy={submitting}
        onConfirm={() => {
          if (rowDeleteTarget) void handleDeleteTarget(rowDeleteTarget.id);
        }}
        onCancel={() => setRowDeleteTarget(null)}
      />
    </div>
  );
};
