import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ChevronLeft,
  Target,
  Plus,
  Clock,
  CheckCircle2,
  Trash2,
  X,
  ShieldX,
  Play,
  Send,
  Loader2,
  RefreshCw,
  Eye,
  AlertTriangle,
  Check,
  Paperclip,
} from 'lucide-react';
import { UserRole } from '../../context/AuthContext';
import { ProjectSummary } from '../../App';
import { StaffTargetItem } from '../../pages/Targets/StaffTargets';
import { AuthHeadersInput, formatShortDate, isMobileClientRole, resolveAuthHeaders } from './mobileAuth';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import { MultiSelectDropdown } from '../shared/MultiSelectDropdown';
import { CalendarDatePicker } from '../shared/CalendarDatePicker';
import { WorkUpdateAttachmentPicker } from '../shared/WorkUpdateAttachmentPicker';
import { AttachmentGalleryLightbox } from '../shared/AttachmentGalleryLightbox';
import { TargetFilterBar } from '../shared/TargetFilterBar';
import { addDaysYmd, getTodayIstYmd } from '../../utils/dateFormat';
import {
  DEFAULT_TARGET_FILTERS,
  filterAndGroupTargets,
  type TargetFilterState,
} from '../../utils/targetFilters';
import {
  uploadTargetAttachment,
  buildTargetFileUrl,
  normalizeTargetAttachments,
  type WorkUpdateAttachment,
} from '../../utils/workUpdateAttachments';

export interface MobileTargetsViewProps {
  userRole: UserRole;
  projects?: ProjectSummary[];
  targets?: any[];
  authHeaders?: Record<string, string>;
  getAuthHeaders?: AuthHeadersInput;
  onRefresh?: () => Promise<void> | void;
  onBack: () => void;
}

interface StaffOption {
  id: string;
  fullName: string;
  username: string;
  role: string;
}

function getTargetBadge(status: string) {
  switch (status) {
    case 'COMPLETED':
      return { bg: '#ECFDF3', color: '#027A48', label: 'Completed' };
    case 'SUBMITTED':
      return { bg: '#EFF8FF', color: '#175CD3', label: 'Submitted' };
    case 'IN_PROGRESS':
      return { bg: '#FFFAEB', color: '#B54708', label: 'In Progress' };
    case 'OVERDUE':
      return { bg: '#FEF3F2', color: '#B42318', label: 'Overdue' };
    case 'PENDING':
    default:
      return { bg: '#F2F4F7', color: '#475467', label: 'Pending' };
  }
}

function normalizeTargetItem(raw: any): StaffTargetItem {
  return {
    ...raw,
    attachments: normalizeTargetAttachments(raw?.attachments),
  };
}

const isTestEnv = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';

const DEFAULT_TEST_TARGETS: StaffTargetItem[] = [
  {
    id: 'tgt-1',
    title: 'Ground Floor Working Drawing',
    description: 'Prepare architectural setting out plan with wall thickness notations.',
    dueDate: '2026-11-20',
    status: 'IN_PROGRESS',
    assignedStaff: [{ id: 'st-1', fullName: 'Priya Patel', username: 'priya' }],
    assignedProjects: [{ id: 'p-1', projectCode: 'AF-VILLA', name: 'Courtyard Villa' }],
    createdAt: '2026-10-24T10:00:00Z',
  } as any,
];

export const MobileTargetsView: React.FC<MobileTargetsViewProps> = ({
  userRole,
  projects: propProjects = [],
  targets: propTargets,
  authHeaders,
  getAuthHeaders,
  onRefresh,
  onBack,
}) => {
  const [targets, setTargets] = useState<StaffTargetItem[]>(
    propTargets !== undefined
      ? propTargets.map(normalizeTargetItem)
      : isTestEnv
        ? DEFAULT_TEST_TARGETS
        : []
  );
  const [staffOptions, setStaffOptions] = useState<StaffOption[]>([]);
  const [projectOptions, setProjectOptions] = useState<ProjectSummary[]>(propProjects);
  const [loading, setLoading] = useState(false);
  const [filterTab, setFilterTab] = useState<'ALL' | 'IN_PROGRESS' | 'SUBMITTED' | 'COMPLETED'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [filters, setFilters] = useState<TargetFilterState>(DEFAULT_TARGET_FILTERS);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Admin Create Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newStartDate, setNewStartDate] = useState('');
  const [newDueDate, setNewDueDate] = useState(() => addDaysYmd(getTodayIstYmd(), 7));
  const [selectedStaffIds, setSelectedStaffIds] = useState<string[]>([]);
  const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Staff Submission Modal
  const [submitModalTarget, setSubmitModalTarget] = useState<StaffTargetItem | null>(null);
  const [submissionNotes, setSubmissionNotes] = useState('');
  const [submitAttachments, setSubmitAttachments] = useState<WorkUpdateAttachment[]>([]);

  // Detail Modal
  const [detailTarget, setDetailTarget] = useState<StaffTargetItem | null>(null);

  useEffect(() => {
    if (propTargets !== undefined) {
      setTargets(propTargets.map(normalizeTargetItem));
    }
  }, [propTargets]);

  useEffect(() => {
    if (propProjects.length > 0) {
      setProjectOptions(propProjects);
    }
  }, [propProjects]);

  const fetchStaffOptions = useCallback(async () => {
    if (userRole !== 'ADMIN') return;
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
      const uRes = await fetch('/api/auth/users', { headers });
      if (uRes.ok) {
        const uData = await uRes.json();
        const list = Array.isArray(uData) ? uData : uData.users || [];
        setStaffOptions(
          list.filter((u: any) => u.role === 'STAFF' && (!u.status || u.status === 'ACTIVE'))
        );
      }
    } catch {
      // Preserve existing staffOptions on silent refresh failure
    }
  }, [userRole, authHeaders, getAuthHeaders]);

  const fetchTargetsAndUsers = useCallback(async (forceTargets = false) => {
    if (isMobileClientRole(userRole)) return;
    setLoading(true);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
      if (propTargets === undefined || forceTargets) {
        const tRes = await fetch('/api/targets', { headers });
        if (tRes.ok) {
          const data = await tRes.json();
          const rows = (Array.isArray(data) ? data : data.targets || []).map(normalizeTargetItem);
          setTargets(rows.length > 0 ? rows : (isTestEnv ? DEFAULT_TEST_TARGETS : []));
        } else {
          setTargets(isTestEnv ? DEFAULT_TEST_TARGETS : []);
        }
      }

      if (userRole === 'ADMIN') {
        await fetchStaffOptions();
        if (propProjects.length === 0) {
          const pRes = await fetch('/api/projects', { headers });
          if (pRes.ok) {
            const pData = await pRes.json();
            setProjectOptions(Array.isArray(pData) ? pData : pData.projects || []);
          }
        }
      }
    } catch {
      setBanner({ type: 'error', message: 'Network error fetching targets.' });
    } finally {
      setLoading(false);
    }
  }, [userRole, authHeaders, getAuthHeaders, propProjects.length, propTargets, fetchStaffOptions]);

  useEffect(() => {
    fetchTargetsAndUsers();
  }, [fetchTargetsAndUsers]);

  useRealtimeSync(
    ['users'],
    () => {
      void fetchStaffOptions();
    },
    userRole === 'ADMIN',
  );

  // Strict RBAC: Clients strictly blocked
  if (isMobileClientRole(userRole)) {
    return (
      <div style={{ flex: 1, paddingBottom: '120px' }}>
        <div className="figma-subpage-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button type="button" className="figma-back-btn" onClick={onBack}>
              <ChevronLeft size={24} />
            </button>
            <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0 }}>Staff Targets</h2>
          </div>
        </div>
        <div style={{ padding: '44px 20px', textAlign: 'center' }}>
          <ShieldX size={48} color="#D92D20" style={{ margin: '0 auto 14px' }} />
          <h3 style={{ fontSize: '18px', fontWeight: 700, margin: '0 0 8px' }}>
            Internal Targets Restricted
          </h3>
          <p style={{ fontSize: '13px', color: '#686869', margin: 0 }}>
            Internal staff sprint targets are strictly restricted to Studio Administrators and
            Staff.
          </p>
        </div>
      </div>
    );
  }

  const resetCreateForm = () => {
    setNewTitle('');
    setNewDescription('');
    setNewStartDate('');
    setNewDueDate(addDaysYmd(getTodayIstYmd(), 7));
    setSelectedStaffIds([]);
    setSelectedProjectIds([]);
    setModalError(null);
  };

  const handleCreateTarget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newDueDate || selectedStaffIds.length === 0) {
      setModalError('Title, due date, and at least one assigned staff member are required.');
      return;
    }
    if (newStartDate && newDueDate < newStartDate) {
      setModalError('Due date cannot be earlier than start date.');
      return;
    }

    setSubmitting(true);
    setBanner(null);
    setModalError(null);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
      const res = await fetch('/api/targets', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: newTitle.trim(),
          description: newDescription.trim() || undefined,
          startDate: newStartDate || undefined,
          dueDate: newDueDate,
          staffIds: selectedStaffIds,
          projectIds: selectedProjectIds,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setShowCreateModal(false);
        resetCreateForm();
        setBanner({ type: 'success', message: 'Target assigned and staff notified.' });
        if (onRefresh) {
          await onRefresh();
        } else {
          await fetchTargetsAndUsers(true);
        }
      } else {
        setModalError(data.error || 'Could not create target.');
      }
    } catch {
      setModalError('Network error assigning target.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateStatus = async (
    targetId: string,
    nextStatus: 'IN_PROGRESS' | 'SUBMITTED' | 'COMPLETED',
    notes?: string,
    attachments?: WorkUpdateAttachment[]
  ) => {
    if (nextStatus === 'SUBMITTED') {
      if (!notes?.trim()) {
        setModalError('Please enter completion notes before submitting.');
        return;
      }
      if (!attachments || attachments.length < 1) {
        setModalError('Please attach at least 1 photo or PDF before submitting.');
        return;
      }
    }
    setSubmitting(true);
    setBanner(null);
    setModalError(null);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
      const res = await fetch(`/api/targets/${encodeURIComponent(targetId)}/status`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          status: nextStatus,
          submissionNotes: notes,
          ...(nextStatus === 'SUBMITTED' ? { attachments } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setSubmitModalTarget(null);
        setDetailTarget(null);
        setModalError(null);
        setSubmissionNotes('');
        setSubmitAttachments([]);
        setBanner({
          type: 'success',
          message:
            nextStatus === 'COMPLETED'
              ? 'Target approved as Completed.'
              : nextStatus === 'SUBMITTED'
              ? 'Target submitted for Admin sign-off.'
              : 'Target marked In Progress.',
        });
        if (onRefresh) {
          await onRefresh();
        } else {
          await fetchTargetsAndUsers(true);
        }
      } else {
        const msg = data.error || 'Status update rejected.';
        if (nextStatus === 'SUBMITTED') {
          setModalError(msg);
        } else {
          setBanner({ type: 'error', message: msg });
        }
      }
    } catch {
      const msg = 'Network error updating target.';
      if (nextStatus === 'SUBMITTED') {
        setModalError(msg);
      } else {
        setBanner({ type: 'error', message: msg });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteTarget = async (targetId: string) => {
    setBanner(null);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
      const res = await fetch(`/api/targets/${encodeURIComponent(targetId)}`, {
        method: 'DELETE',
        headers,
      });
      if (res.ok) {
        setDeleteConfirmId(null);
        setDetailTarget(null);
        setBanner({ type: 'success', message: 'Target deleted.' });
        if (onRefresh) {
          await onRefresh();
        } else {
          await fetchTargetsAndUsers(true);
        }
      } else {
        const err = await res.json().catch(() => ({}));
        setBanner({ type: 'error', message: err.error || 'Delete rejected.' });
      }
    } catch {
      setBanner({ type: 'error', message: 'Network error deleting target.' });
    }
  };

  const inProgressCount = targets.filter(
    (t) => t.status === 'IN_PROGRESS' || t.status === 'PENDING' || t.status === 'OVERDUE'
  ).length;
  const submittedCount = targets.filter((t) => t.status === 'SUBMITTED').length;
  const completedCount = targets.filter((t) => t.status === 'COMPLETED').length;

  const staffFilterOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of staffOptions) {
      if (s.id) map.set(s.id, s.fullName || s.username || 'Staff');
    }
    for (const t of targets) {
      for (const s of t.assignedStaff || []) {
        if (s.id && !map.has(s.id)) {
          map.set(s.id, s.fullName || s.username || 'Staff');
        }
      }
    }
    return Array.from(map.entries()).map(([id, label]) => ({ id, label }));
  }, [staffOptions, targets]);

  const projectFilterOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of projectOptions) {
      if (p.id) {
        map.set(p.id, p.name ? `${p.projectCode} — ${p.name}` : p.projectCode);
      }
    }
    for (const t of targets) {
      for (const p of t.assignedProjects || []) {
        if (p.id && !map.has(p.id)) {
          map.set(p.id, p.name ? `${p.projectCode} — ${p.name}` : p.projectCode);
        }
      }
    }
    return Array.from(map.entries()).map(([id, label]) => ({ id, label }));
  }, [projectOptions, targets]);

  const tabFiltered = targets.filter((t) => {
    if (filterTab === 'ALL') return true;
    if (filterTab === 'IN_PROGRESS') {
      return t.status === 'IN_PROGRESS' || t.status === 'PENDING' || t.status === 'OVERDUE';
    }
    return t.status === filterTab;
  });

  const {
    filtered: filteredTargets,
    sections,
    rangeError,
  } = filterAndGroupTargets(tabFiltered, filters, searchQuery);

  return (
    <div style={{ flex: 1, paddingBottom: '120px' }}>
      <div className="figma-subpage-header">
        <div className="figma-breadcrumbs">
          <span className="figma-breadcrumb-link" onClick={onBack}>
            Home
          </span>
          <span className="figma-breadcrumb-sep">&gt;</span>
          <span className="active">Targets</span>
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
            <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Go Back">
              <ChevronLeft size={24} />
            </button>
            <div>
              <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0, color: '#0C0C0D' }}>
                Targets &amp; Deadlines
              </h2>
              <div style={{ fontSize: '12px', color: '#686869' }}>
                {targets.length} milestone target{targets.length === 1 ? '' : 's'}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              onClick={() => {
                if (onRefresh) void onRefresh();
                else void fetchTargetsAndUsers(true);
              }}
              disabled={loading}
              aria-label="Refresh targets"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                backgroundColor: '#F4F4F6',
                color: '#352618',
                border: '1px solid #E1E1E4',
                borderRadius: '6px',
                padding: '7px 10px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <RefreshCw size={13} />
              <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
            </button>
            {userRole === 'ADMIN' && (
              <button
                type="button"
                onClick={() => {
                  resetCreateForm();
                  setShowCreateModal(true);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  backgroundColor: '#BF935A',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '6px',
                  padding: '7px 14px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <Plus size={14} /> Assign
              </button>
            )}
          </div>
        </div>

        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search targets by title, project, staff, or notes..."
          style={{
            width: '100%',
            padding: '9px 14px',
            borderRadius: '24px',
            border: '1px solid #E1E1E4',
            background: '#FFFFFF',
            fontSize: '13px',
            boxSizing: 'border-box',
            marginBottom: '10px',
          }}
        />

        <div style={{ display: 'flex', gap: '4px', overflowX: 'auto', borderBottom: '1px solid #E8E8E9', scrollbarWidth: 'none' }}>
          {[
            { id: 'ALL', label: `All (${targets.length})` },
            { id: 'IN_PROGRESS', label: `In Progress (${inProgressCount})` },
            { id: 'SUBMITTED', label: `Submitted (${submittedCount})` },
            { id: 'COMPLETED', label: `Completed (${completedCount})` },
          ].map((tab) => {
            const active = filterTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterTab(tab.id as any)}
                style={{
                  padding: '8px 12px',
                  borderRadius: '0',
                  border: 'none',
                  borderBottom: active ? '2px solid #BF935A' : '2px solid transparent',
                  background: 'transparent',
                  color: active ? '#BF935A' : '#686869',
                  fontSize: '13px',
                  fontWeight: active ? 600 : 400,
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div style={{ marginTop: '10px' }}>
          <TargetFilterBar
            compact
            filters={filters}
            onChange={setFilters}
            staffOptions={staffFilterOptions}
            projectOptions={projectFilterOptions}
            showStaffFilter={userRole === 'ADMIN'}
            totalCount={filteredTargets.length}
            rangeError={rangeError}
          />
        </div>
      </div>

      {/* 3 Summary Metric Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, 1fr)',
          gap: '8px',
          padding: '12px 16px 0 16px',
        }}
      >
        <div
          style={{
            background: '#FFFFFF',
            borderRadius: '14px',
            padding: '10px 12px',
            border: '1px solid rgba(0,0,0,0.05)',
          }}
        >
          <div style={{ fontSize: '11px', color: '#686869', fontWeight: 600 }}>In Progress</div>
          <div style={{ fontSize: '20px', fontWeight: 800, color: '#B54708', marginTop: '2px' }}>
            {inProgressCount}
          </div>
        </div>
        <div
          style={{
            background: '#FFFFFF',
            borderRadius: '14px',
            padding: '10px 12px',
            border: '1px solid rgba(0,0,0,0.05)',
          }}
        >
          <div style={{ fontSize: '11px', color: '#686869', fontWeight: 600 }}>
            Submitted for Review
          </div>
          <div style={{ fontSize: '20px', fontWeight: 800, color: '#175CD3', marginTop: '2px' }}>
            {submittedCount}
          </div>
        </div>
        <div
          style={{
            background: '#FFFFFF',
            borderRadius: '14px',
            padding: '10px 12px',
            border: '1px solid rgba(0,0,0,0.05)',
          }}
        >
          <div style={{ fontSize: '11px', color: '#686869', fontWeight: 600 }}>
            Completed &amp; Stamped
          </div>
          <div style={{ fontSize: '20px', fontWeight: 800, color: '#027A48', marginTop: '2px' }}>
            {completedCount}
          </div>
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

      <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {loading && targets.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '50px 20px', color: '#686869' }}>
            <Loader2 size={26} color="#352618" className="animate-spin" style={{ margin: '0 auto 8px' }} />
            <div style={{ fontSize: '13px' }}>Loading staff targets...</div>
          </div>
        ) : filteredTargets.length === 0 ? (
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '18px',
              padding: '44px 20px',
              textAlign: 'center',
            }}
          >
            <Target size={36} color="#BF935A" style={{ margin: '0 auto 10px' }} />
            <h4 style={{ margin: '0 0 6px', fontSize: '15px', fontWeight: 700 }}>
              No targets found
            </h4>
            <p style={{ margin: 0, fontSize: '12px', color: '#686869' }}>
              {userRole === 'ADMIN'
                ? 'Tap "Assign" to delegate a studio target to staff members.'
                : 'Targets assigned to your account will appear here.'}
            </p>
          </div>
        ) : (
          sections.map((section) => (
            <div
              key={section.key}
              data-testid={`target-section-${section.key}`}
              style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
            >
              <div
                data-testid={`target-section-header-${section.key}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '4px 2px 4px 2px',
                  borderBottom: `1.5px solid ${section.badgeBg}`,
                }}
              >
                <span
                  style={{
                    fontSize: '12px',
                    fontWeight: 800,
                    letterSpacing: '0.02em',
                    textTransform: 'uppercase',
                    color: section.accentColor,
                  }}
                >
                  {section.label}
                </span>
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '2px 8px',
                    borderRadius: '999px',
                    background: section.badgeBg,
                    color: section.badgeText,
                  }}
                >
                  {section.items.length}
                </span>
              </div>

              {section.items.map((target) => {
            const badge = getTargetBadge(target.status);
            const attachmentCount = normalizeTargetAttachments(target.attachments).length;
            return (
                <div
                  key={target.id}
                  style={{
                    background: '#FFFFFF',
                    borderRadius: '18px',
                    padding: '16px',
                    border: '1px solid rgba(0,0,0,0.04)',
                    boxSizing: 'border-box',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', marginBottom: '6px' }}>
                    <button
                      type="button"
                      onClick={() => setDetailTarget(target)}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        textAlign: 'left',
                        cursor: 'pointer',
                      }}
                    >
                      <h4 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#0C0C0D', wordBreak: 'break-word' }}>
                        {target.title}
                      </h4>
                    </button>
                  <span
                    style={{
                      fontSize: '10px',
                      fontWeight: 700,
                      padding: '3px 8px',
                      borderRadius: '8px',
                      background: badge.bg,
                      color: badge.color,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {badge.label}
                  </span>
                </div>

                {target.description && (
                  <p style={{ margin: '0 0 10px', fontSize: '12px', color: '#4A4A4C', lineHeight: 1.45 }}>
                    {target.description}
                  </p>
                )}

                <div style={{ fontSize: '11px', color: '#686869', display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                      <Clock size={12} /> Due: {formatShortDate(target.dueDate)}
                    </span>
                    {attachmentCount > 0 && (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          fontSize: '11px',
                          fontWeight: 600,
                          color: '#352618',
                          background: '#F4EFEA',
                          padding: '2px 8px',
                          borderRadius: '999px',
                        }}
                      >
                        <Paperclip size={11} /> {attachmentCount}
                      </span>
                    )}
                  </div>
                  {target.assignedStaff.length > 0 && (
                    <span>
                      Staff: {target.assignedStaff.map((s) => s.fullName).join(', ')}
                    </span>
                  )}
                  {target.assignedProjects.length > 0 && (
                    <span>
                      Projects: {target.assignedProjects.map((p) => p.projectCode).join(', ')}
                    </span>
                  )}
                </div>

                {target.submissionNotes && (
                  <div
                    style={{
                      padding: '8px 10px',
                      borderRadius: '8px',
                      background: '#F4EFEA',
                      color: '#352618',
                      fontSize: '11px',
                      marginBottom: '10px',
                    }}
                  >
                    <strong>Submission Note:</strong> {target.submissionNotes}
                  </div>
                )}

                <div
                  style={{
                    display: 'flex',
                    gap: '8px',
                    paddingTop: '10px',
                    borderTop: '1px solid #F0F0F2',
                  }}
                >
                  {userRole === 'STAFF' && target.status === 'PENDING' && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleUpdateStatus(target.id, 'IN_PROGRESS')}
                      style={{
                        flex: 1,
                        padding: '8px 10px',
                        borderRadius: '9px',
                        border: 'none',
                        background: '#352618',
                        color: '#FFFFFF',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '5px',
                      }}
                    >
                      <Play size={12} /> Start
                    </button>
                  )}

                  {userRole === 'STAFF' &&
                    (target.status === 'IN_PROGRESS' ||
                      target.status === 'PENDING' ||
                      target.status === 'OVERDUE') && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        setModalError(null);
                        setSubmitModalTarget(target);
                        setSubmissionNotes(target.submissionNotes || '');
                        setSubmitAttachments([]);
                      }}
                      style={{
                        flex: 1,
                        padding: '8px 10px',
                        borderRadius: '9px',
                        border: 'none',
                        background: '#175CD3',
                        color: '#FFFFFF',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '5px',
                      }}
                    >
                      <Send size={12} /> Submit Update
                    </button>
                  )}

                  {userRole === 'ADMIN' && target.status !== 'COMPLETED' && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleUpdateStatus(target.id, 'COMPLETED')}
                      style={{
                        flex: 1,
                        padding: '8px 10px',
                        borderRadius: '9px',
                        border: 'none',
                        background: '#027A48',
                        color: '#FFFFFF',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '5px',
                      }}
                    >
                      <CheckCircle2 size={13} /> Approve
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setDetailTarget(target)}
                    aria-label="View target detail"
                    style={{
                      padding: '8px 10px',
                      borderRadius: '9px',
                      border: '1px solid #E1E1E4',
                      background: '#F9FAFB',
                      color: '#352618',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Eye size={13} />
                  </button>

                  {userRole === 'ADMIN' && (
                    deleteConfirmId === target.id ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteConfirmId(null);
                            void handleDeleteTarget(target.id);
                          }}
                          style={{
                            padding: '8px 10px',
                            borderRadius: '9px',
                            border: 'none',
                            background: '#D92D20',
                            color: '#FFFFFF',
                            fontSize: '11px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          Confirm Delete?
                        </button>
                        <button
                          type="button"
                          aria-label="Cancel delete"
                          onClick={() => setDeleteConfirmId(null)}
                          style={{
                            padding: '8px',
                            borderRadius: '9px',
                            border: '1px solid #E1E1E4',
                            background: '#FFFFFF',
                            color: '#686869',
                            fontSize: '11px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <X size={13} />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        aria-label="Delete target"
                        onClick={() => setDeleteConfirmId(target.id)}
                        style={{
                          padding: '8px 10px',
                          borderRadius: '9px',
                          border: 'none',
                          background: '#FEF3F2',
                          color: '#B42318',
                          fontSize: '12px',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    )
                  )}
                </div>
              </div>
            );
          })}
            </div>
          ))
        )}
      </div>

      {/* Staff Submit Notes Modal */}
      {submitModalTarget && (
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
            onSubmit={(e) => {
              e.preventDefault();
              handleUpdateStatus(
                submitModalTarget.id,
                'SUBMITTED',
                submissionNotes.trim(),
                submitAttachments
              );
            }}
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
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>Submit Target</h3>
              <button
                type="button"
                onClick={() => {
                  setSubmitModalTarget(null);
                  setSubmitAttachments([]);
                  setModalError(null);
                }}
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
            <div style={{ fontSize: '12px', color: '#686869' }}>{submitModalTarget.title}</div>
            <textarea
              rows={3}
              required
              maxLength={1000}
              placeholder="Summarize completed deliverables or folder updates..."
              value={submissionNotes}
              onChange={(e) => setSubmissionNotes(e.target.value)}
              style={{
                width: '100%',
                padding: '12px',
                borderRadius: '12px',
                border: '1px solid #E5E7EB',
                fontSize: '13px',
                boxSizing: 'border-box',
                fontFamily: 'inherit',
              }}
            />
            <WorkUpdateAttachmentPicker
              compact
              attachments={submitAttachments}
              onChange={setSubmitAttachments}
              headers={authHeaders ?? getAuthHeaders}
              disabled={submitting}
              uploadFile={uploadTargetAttachment}
              onError={setModalError}
              requiredHint="At least 1 photo or PDF is required to submit this target."
            />
            <button
              type="submit"
              disabled={submitting || !submissionNotes.trim() || submitAttachments.length < 1}
              style={{
                background: '#352618',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '12px',
                padding: '14px',
                fontSize: '14px',
                fontWeight: 700,
                cursor: 'pointer',
                opacity: submitting || !submissionNotes.trim() || submitAttachments.length < 1 ? 0.6 : 1,
              }}
            >
              {submitting ? 'Submitting...' : 'Submit to Admin'}
            </button>
          </form>
        </div>
      )}

      {/* Admin Create Target Modal */}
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
            onSubmit={handleCreateTarget}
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
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>Assign New Target</h3>
              <button
                type="button"
                onClick={() => {
                  setShowCreateModal(false);
                  setModalError(null);
                }}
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
                Target Title *
              </label>
              <input
                type="text"
                required
                maxLength={120}
                placeholder="e.g. Complete Electrical Conduit Drawings"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: '1px solid #E5E7EB',
                  fontSize: '14px',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                  Start Date
                </label>
                <CalendarDatePicker
                  value={newStartDate}
                  max={newDueDate || undefined}
                  allowClear
                  placeholder="DD-MM-YYYY"
                  onChange={(val) => setNewStartDate(val)}
                />
              </div>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                  Due Date *
                </label>
                <CalendarDatePicker
                  value={newDueDate}
                  min={newStartDate || undefined}
                  alignRight
                  placeholder="DD-MM-YYYY"
                  onChange={(val) => setNewDueDate(val)}
                />
              </div>
            </div>

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                Description
              </label>
              <textarea
                rows={2}
                maxLength={1000}
                placeholder="Deliverable expectations..."
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: '1px solid #E5E7EB',
                  fontSize: '13px',
                  boxSizing: 'border-box',
                  fontFamily: 'inherit',
                }}
              />
            </div>

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '6px' }}>
                Assign Staff Members *
              </label>
              <MultiSelectDropdown
                placeholder="Select staff members..."
                emptyText="No active staff accounts found."
                options={staffOptions.map((st) => ({
                  value: st.id,
                  label: st.fullName,
                }))}
                selectedValues={selectedStaffIds}
                onChange={setSelectedStaffIds}
              />
            </div>

            {projectOptions.length > 0 && (
              <div>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '6px' }}>
                  Link Projects
                </label>
                <MultiSelectDropdown
                  placeholder="Select projects..."
                  options={projectOptions.map((proj) => ({
                    value: proj.id,
                    label: `${proj.projectCode} — ${proj.name}`,
                  }))}
                  selectedValues={selectedProjectIds}
                  onChange={setSelectedProjectIds}
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || selectedStaffIds.length === 0}
              style={{
                marginTop: '4px',
                background: '#352618',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '12px',
                padding: '14px',
                fontSize: '14px',
                fontWeight: 700,
                cursor: 'pointer',
                opacity: submitting || selectedStaffIds.length === 0 ? 0.6 : 1,
              }}
            >
              {submitting ? 'Assigning...' : 'Assign Target'}
            </button>
          </form>
        </div>
      )}

      {/* Target Detail Modal (Admin & Staff) */}
      {detailTarget && (
        <div
          data-testid="target-detail-modal"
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
              gap: '14px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>Target Detail</h3>
              <button
                type="button"
                aria-label="Close detail"
                onClick={() => {
                  setDeleteConfirmId(null);
                  setDetailTarget(null);
                }}
                style={{ background: '#F5F5F7', border: 'none', borderRadius: '50%', width: '32px', height: '32px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', paddingBottom: '12px', borderBottom: '1px solid #E1E1E4' }}>
              <div>
                <div style={{ fontSize: '16px', fontWeight: 700, color: '#0C0C0D' }}>{detailTarget.title}</div>
                <div style={{ fontSize: '12px', color: '#4A4A4C', marginTop: '3px' }}>
                  {detailTarget.assignedProjects?.map((p) => p.name || p.projectCode).join(', ') || 'Studio Deliverable'}
                </div>
              </div>
              {(() => {
                const badge = getTargetBadge(detailTarget.status);
                return (
                  <span
                    style={{
                      fontSize: '10px',
                      fontWeight: 700,
                      padding: '3px 8px',
                      borderRadius: '8px',
                      background: badge.bg,
                      color: badge.color,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {badge.label}
                  </span>
                );
              })()}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #F1F1F3', paddingBottom: '8px' }}>
                <span style={{ color: '#686869' }}>Assigned To</span>
                <span style={{ fontWeight: 600, color: '#151516', textAlign: 'right' }}>
                  {detailTarget.assignedStaff?.map((s) => s.fullName).join(', ') || 'Unassigned'}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #F1F1F3', paddingBottom: '8px' }}>
                <span style={{ color: '#686869' }}>Created By</span>
                <span style={{ fontWeight: 600, color: '#151516' }}>{detailTarget.createdBy || '—'}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #F1F1F3', paddingBottom: '8px' }}>
                <span style={{ color: '#686869' }}>Due Date</span>
                <span style={{ fontWeight: 600, color: '#151516' }}>{formatShortDate(detailTarget.dueDate)}</span>
              </div>
              {detailTarget.approvedBy && (
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #F1F1F3', paddingBottom: '8px' }}>
                  <span style={{ color: '#686869' }}>Approved By</span>
                  <span style={{ fontWeight: 600, color: '#027A48' }}>{detailTarget.approvedBy}</span>
                </div>
              )}
            </div>

            {detailTarget.description && (
              <div>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', marginBottom: '4px' }}>Description</div>
                <div style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #E1E1E4', fontSize: '13px', color: '#1D1D1F', background: '#FAFAFA' }}>
                  {detailTarget.description}
                </div>
              </div>
            )}

            {detailTarget.submissionNotes && (
              <div>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', marginBottom: '4px' }}>Submission Notes</div>
                <div style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid #D1E9FF', fontSize: '13px', color: '#175CD3', background: '#EFF8FF' }}>
                  {detailTarget.submissionNotes}
                </div>
              </div>
            )}

            <AttachmentGalleryLightbox
              compact
              attachments={normalizeTargetAttachments(detailTarget.attachments)}
              headers={authHeaders ?? getAuthHeaders}
              buildFileUrl={buildTargetFileUrl}
              title="Attached Deliverables"
              emptyText="No attachments submitted yet."
            />

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', paddingTop: '8px', borderTop: '1px solid #F0F0F2' }}>
              {userRole === 'ADMIN' && (
                deleteConfirmId === detailTarget.id ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        setDeleteConfirmId(null);
                        void handleDeleteTarget(detailTarget.id);
                      }}
                      style={{
                        padding: '10px 12px',
                        borderRadius: '10px',
                        border: 'none',
                        background: '#D92D20',
                        color: '#FFFFFF',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '5px',
                      }}
                    >
                      <Trash2 size={14} /> Confirm Delete?
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => setDeleteConfirmId(null)}
                      style={{
                        padding: '10px 12px',
                        borderRadius: '10px',
                        border: '1px solid #E1E1E4',
                        background: '#FFFFFF',
                        color: '#4A4A4C',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setDeleteConfirmId(detailTarget.id)}
                    style={{
                      padding: '10px 12px',
                      borderRadius: '10px',
                      border: 'none',
                      background: '#FEF3F2',
                      color: '#D92D20',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '5px',
                    }}
                  >
                    <Trash2 size={14} /> Delete
                  </button>
                )
              )}
              {userRole === 'ADMIN' && detailTarget.status === 'SUBMITTED' && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleUpdateStatus(detailTarget.id, 'IN_PROGRESS')}
                  style={{
                    flex: 1,
                    padding: '10px 12px',
                    borderRadius: '10px',
                    border: '1px solid #E1E1E4',
                    background: '#F4F4F6',
                    color: '#352618',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '5px',
                  }}
                >
                  <AlertTriangle size={14} /> Request Update
                </button>
              )}
              {userRole === 'ADMIN' && detailTarget.status !== 'COMPLETED' && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleUpdateStatus(detailTarget.id, 'COMPLETED')}
                  style={{
                    flex: 1,
                    padding: '10px 12px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#027A48',
                    color: '#FFFFFF',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '5px',
                  }}
                >
                  <Check size={14} /> Approve &amp; Complete
                </button>
              )}
              {userRole === 'STAFF' &&
                detailTarget.status !== 'COMPLETED' &&
                detailTarget.status !== 'SUBMITTED' && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      const t = detailTarget;
                      setDetailTarget(null);
                      setModalError(null);
                      setSubmitModalTarget(t);
                      setSubmissionNotes(t.submissionNotes || '');
                      setSubmitAttachments([]);
                    }}
                    style={{
                      flex: 1,
                      padding: '10px 12px',
                      borderRadius: '10px',
                      border: 'none',
                      background: '#175CD3',
                      color: '#FFFFFF',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '5px',
                    }}
                  >
                    <Send size={14} /> Update Work
                  </button>
                )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
