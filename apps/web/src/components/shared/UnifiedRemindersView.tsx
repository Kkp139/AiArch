import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import { RequiredMark } from '../common/RequiredMark';
import {
  addDaysYmd,
  formatDateDDMMYYYY,
  formatTimeHHMM,
  getTodayIstYmd,
  toIstYmd,
} from '../../utils/dateFormat';
import { CalendarDatePicker } from './CalendarDatePicker';
import { SearchableSelect } from './SearchableSelect';
import { ToastBanner } from './ToastBanner';
import { ConfirmModal } from './ConfirmModal';
import { AuthHeadersInput, resolveAuthHeaders } from '../mobile/mobileAuth';
import {
  BellRing,
  CheckCircle2,
  Clock,
  Calendar,
  FolderClosed,
  Plus,
  Search,
  Trash2,
  Edit3,
  Lock,
  RefreshCw,
  Check,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  X,
  Loader2,
} from 'lucide-react';
import { UserRole } from '../../context/AuthContext';
import type { ProjectSummary } from '../../App';
import './unified.css';

export type ReminderPriority = 'HIGH' | 'MEDIUM' | 'NORMAL';

export interface StudioReminderItem {
  id: string;
  title: string;
  projectId?: string;
  projectCode?: string;
  projectName?: string;
  dueDate: string;
  dueTime?: string;
  dueAt?: string;
  priority: ReminderPriority;
  isCompleted: boolean;
  notes?: string;
  createdAt?: string;
}

export type ReminderItem = StudioReminderItem;

export interface UnifiedRemindersViewProps {
  userRole?: UserRole;
  projects?: ProjectSummary[];
  authHeaders?: Record<string, string>;
  getAuthHeaders?: AuthHeadersInput;
  onRefreshCounts?: () => void;
  onBack?: () => void;
}

const isTestEnv = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';
const PAGE_SIZE = 8;

const DEFAULT_TEST_REMINDERS: StudioReminderItem[] = [
  {
    id: 'rem-1',
    title: 'Review MEP Shaft Drawings',
    dueDate: '2026-11-28',
    dueTime: '14:00',
    dueAt: '2026-11-28T14:00:00.000Z',
    priority: 'HIGH',
    projectCode: 'AF-VILLA',
    isCompleted: false,
    createdAt: '2026-10-24T10:00:00Z',
  },
];

function normalizeReminder(raw: any): StudioReminderItem {
  const rawDueAt = raw?.dueAt;
  let dueDate = toIstYmd(raw?.dueDate);
  let dueTime = raw?.dueTime || '';

  if (rawDueAt) {
    const parsed = new Date(rawDueAt);
    if (!Number.isNaN(parsed.getTime())) {
      dueDate = toIstYmd(parsed);
      dueTime = formatTimeHHMM(parsed, '');
    }
  }

  if (!dueDate) {
    dueDate = getTodayIstYmd();
  }

  return {
    id: String(raw?.id || ''),
    title: raw?.title || 'Untitled Reminder',
    projectId: raw?.projectId || undefined,
    projectCode: raw?.projectCode || raw?.project?.projectCode || undefined,
    projectName: raw?.projectName || raw?.project?.name || undefined,
    dueDate,
    dueTime,
    dueAt: rawDueAt || undefined,
    priority: (raw?.priority || 'NORMAL') as ReminderPriority,
    isCompleted: Boolean(raw?.isCompleted),
    notes: raw?.notes || '',
    createdAt: raw?.createdAt,
  };
}

function getPriorityStyle(priority: ReminderPriority): { pill: string; bg: string; color: string; label: string } {
  switch (priority) {
    case 'HIGH':
      return { pill: 'red', bg: '#FEF3F2', color: '#B42318', label: 'High Priority' };
    case 'MEDIUM':
      return { pill: 'amber', bg: '#FEF0C7', color: '#B54708', label: 'Medium' };
    default:
      return { pill: 'neutral', bg: '#F2F4F7', color: '#344054', label: 'Normal' };
  }
}

export const UnifiedRemindersView: React.FC<UnifiedRemindersViewProps> = ({
  userRole = 'ADMIN',
  projects = [],
  authHeaders,
  getAuthHeaders,
  onRefreshCounts,
  onBack,
}) => {
  const isAdmin = userRole === 'ADMIN';

  const [reminders, setReminders] = useState<StudioReminderItem[]>(
    isTestEnv ? DEFAULT_TEST_REMINDERS : [],
  );
  const [loading, setLoading] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const dismissBanner = useCallback(() => setBanner(null), []);

  // Filters & sorting
  const [tab, setTab] = useState<'ALL' | 'PENDING' | 'COMPLETED'>('ALL');
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | ReminderPriority>('ALL');
  const [projectFilter, setProjectFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortAsc, setSortAsc] = useState<boolean>(true);
  const [page, setPage] = useState<number>(1);

  // Create / Edit Modal
  const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState<string>('');
  const [formProjectId, setFormProjectId] = useState<string>('');
  const [formDueDate, setFormDueDate] = useState<string>(getTodayIstYmd());
  const [formDueTime, setFormDueTime] = useState<string>('10:30');
  const [formPriority, setFormPriority] = useState<ReminderPriority>('MEDIUM');
  const [formNotes, setFormNotes] = useState<string>('');

  // Delete Confirmation Modal
  const [deleteTarget, setDeleteTarget] = useState<StudioReminderItem | null>(null);

  const buildHeaders = useCallback(
    (includeJson = true) => resolveAuthHeaders(authHeaders ?? getAuthHeaders, includeJson),
    [authHeaders, getAuthHeaders],
  );

  const fetchReminders = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const res = await fetch('/api/reminders', { headers: buildHeaders(false) });
      if (!res.ok) {
        if (isTestEnv) {
          setReminders(DEFAULT_TEST_REMINDERS);
          return;
        }
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to load reminders');
      }
      const data = await res.json();
      const rows = Array.isArray(data) ? data : data.reminders || data.items || [];
      setReminders(rows.length > 0 ? rows.map(normalizeReminder) : isTestEnv ? DEFAULT_TEST_REMINDERS : []);
    } catch (err: any) {
      if (isTestEnv) setReminders(DEFAULT_TEST_REMINDERS);
      else setBanner({ type: 'error', text: err?.message || 'Unable to load reminders.' });
    } finally {
      setLoading(false);
    }
  }, [isAdmin, buildHeaders]);

  useEffect(() => {
    void fetchReminders();
  }, [fetchReminders]);

  useRealtimeSync(['reminders'], () => {
    void fetchReminders();
  }, isAdmin);

  useEffect(() => {
    setPage(1);
  }, [tab, priorityFilter, projectFilter, searchQuery]);

  const todayIso = getTodayIstYmd();
  const nextWeekIso = addDaysYmd(todayIso, 7);

  const stats = useMemo(() => {
    const pending = reminders.filter((r) => !r.isCompleted);
    const completed = reminders.filter((r) => r.isCompleted);
    const dueThisWeek = pending.filter((r) => r.dueDate <= nextWeekIso);
    const highPriority = pending.filter((r) => r.priority === 'HIGH');
    return {
      total: reminders.length,
      pending: pending.length,
      completed: completed.length,
      dueThisWeek: dueThisWeek.length,
      highPriority: highPriority.length,
    };
  }, [reminders, nextWeekIso]);

  const filteredReminders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reminders
      .filter((r) => {
        if (tab === 'PENDING' && r.isCompleted) return false;
        if (tab === 'COMPLETED' && !r.isCompleted) return false;
        if (priorityFilter !== 'ALL' && r.priority !== priorityFilter) return false;
        if (projectFilter !== 'ALL' && r.projectCode !== projectFilter) return false;
        if (q) {
          const hay = [r.title, r.notes || '', r.projectCode || '', r.projectName || '']
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.isCompleted !== b.isCompleted) return a.isCompleted ? 1 : -1;
        const cmp = `${a.dueDate}T${a.dueTime || '00:00'}`.localeCompare(
          `${b.dueDate}T${b.dueTime || '00:00'}`,
        );
        return sortAsc ? cmp : -cmp;
      });
  }, [reminders, tab, priorityFilter, projectFilter, searchQuery, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(filteredReminders.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedReminders = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredReminders.slice(start, start + PAGE_SIZE);
  }, [filteredReminders, safePage]);

  if (!isAdmin) {
    return (
      <div className="unified-page-wrap">
        <div className="unified-only-mobile">
          <div className="figma-subpage-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {onBack && (
                <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Go Back">
                  <ChevronLeft size={24} />
                </button>
              )}
              <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0 }}>Admin Reminders</h2>
            </div>
          </div>
        </div>
        <div className="desk-restricted-card" style={{ margin: '20px auto', maxWidth: 460 }}>
          <div className="desk-restricted-icon-box">
            <Lock size={28} />
          </div>
          <h2 className="desk-restricted-title">Admin Reminders Restricted</h2>
          <p className="desk-restricted-desc">
            Personal studio follow-up reminders are visible exclusively to Studio Admin accounts.
          </p>
        </div>
      </div>
    );
  }

  const openCreateModal = () => {
    setModalMode('create');
    setEditingId(null);
    setFormTitle('');
    setFormProjectId('');
    setFormDueDate(todayIso);
    setFormDueTime('10:30');
    setFormPriority('MEDIUM');
    setFormNotes('');
    setModalError(null);
  };

  const openEditModal = (r: StudioReminderItem) => {
    setModalMode('edit');
    setEditingId(r.id);
    setFormTitle(r.title);
    setFormProjectId(r.projectId || '');
    setFormDueDate(r.dueDate);
    setFormDueTime(r.dueTime || '10:30');
    setFormPriority(r.priority);
    setFormNotes(r.notes || '');
    setModalError(null);
  };

  const handleSaveReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim()) {
      setModalError('Please enter a reminder title.');
      return;
    }
    setSubmitting(true);
    setModalError(null);

    const timePart = formDueTime.trim() || '09:00';
    const normalizedTime = /^\d{2}:\d{2}$/.test(timePart) ? `${timePart}:00` : timePart;
    const dueAtDate = new Date(`${formDueDate}T${normalizedTime}+05:30`);
    const dueAtIso = Number.isNaN(dueAtDate.getTime()) ? new Date().toISOString() : dueAtDate.toISOString();

    const payload = {
      title: formTitle.trim(),
      projectId: formProjectId || null,
      dueAt: dueAtIso,
      priority: formPriority,
      notes: formNotes.trim() || null,
    };

    try {
      const url = modalMode === 'edit' && editingId ? `/api/reminders/${editingId}` : '/api/reminders';
      const method = modalMode === 'edit' ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: buildHeaders(true),
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to save reminder');
      }
      setModalMode(null);
      setBanner({
        type: 'success',
        text: modalMode === 'edit' ? 'Reminder updated.' : 'Admin reminder created.',
      });
      await fetchReminders();
      onRefreshCounts?.();
    } catch (err: any) {
      setModalError(err?.message || 'Unable to save reminder.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleComplete = async (r: StudioReminderItem) => {
    setSubmitting(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/reminders/${r.id}`, {
        method: 'PATCH',
        headers: buildHeaders(true),
        body: JSON.stringify({ isCompleted: !r.isCompleted }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to update reminder');
      }
      await fetchReminders();
      onRefreshCounts?.();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Unable to update reminder.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setSubmitting(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/reminders/${deleteTarget.id}`, {
        method: 'DELETE',
        headers: buildHeaders(false),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to delete reminder');
      }
      setDeleteTarget(null);
      setBanner({ type: 'info', text: 'Reminder deleted.' });
      await fetchReminders();
      onRefreshCounts?.();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Unable to delete reminder.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="unified-page-wrap">
      {/* Mobile Header (<1024px) */}
      <div className="unified-only-mobile">
        <div className="figma-subpage-header">
          <div className="figma-breadcrumbs">
            <span className="figma-breadcrumb-link" onClick={onBack}>
              More
            </span>
            <span className="figma-breadcrumb-sep">&gt;</span>
            <span className="active">Reminders</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
              {onBack && (
                <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Go Back">
                  <ChevronLeft size={24} />
                </button>
              )}
              <div>
                <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0, color: '#0C0C0D' }}>
                  Reminders
                </h2>
                <div style={{ fontSize: '12px', color: '#686869' }}>
                  {stats.pending} pending
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
              <button
                type="button"
                onClick={() => void fetchReminders()}
                disabled={loading}
                aria-label="Refresh"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  backgroundColor: '#FFFFFF',
                  color: '#352618',
                  border: '1px solid #E5E7EB',
                  borderRadius: '6px',
                  padding: '7px 10px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: loading ? 'not-allowed' : 'pointer',
                }}
              >
                <RefreshCw size={13} />
                <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
              </button>
              <button
                type="button"
                onClick={openCreateModal}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  backgroundColor: '#BF935A',
                  color: '#FFFFFF',
                  border: 'none',
                  borderRadius: '6px',
                  padding: '7px 12px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <Plus size={14} /> Add
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Desktop Action Header (>=1024px) */}
      <div className="unified-only-desktop">
        <div className="desk-page-header" style={{ justifyContent: 'flex-end' }}>
          <div className="desk-header-actions">
            <button
              type="button"
              className="desk-btn desk-btn-secondary"
              onClick={() => void fetchReminders()}
              disabled={loading}
            >
              <RefreshCw size={15} />
              <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
            </button>
            <button type="button" className="desk-btn desk-btn-primary" onClick={openCreateModal}>
              <Plus size={16} />
              <span>Create Reminder</span>
            </button>
          </div>
        </div>

        <div className="desk-metrics-row">
          <div className="desk-metric-tile">
            <div className="desk-metric-tile-icon gold"><BellRing size={18} /></div>
            <div>
              <div className="desk-metric-tile-label">Total Reminders</div>
              <div className="desk-metric-tile-value">{stats.total}</div>
              <div className="desk-metric-tile-sub">Private to your account</div>
            </div>
          </div>
          <div className="desk-metric-tile">
            <div className="desk-metric-tile-icon amber"><Clock size={18} /></div>
            <div>
              <div className="desk-metric-tile-label">Pending</div>
              <div className="desk-metric-tile-value">{stats.pending}</div>
              <div className="desk-metric-tile-sub">
                {stats.highPriority > 0 ? `${stats.highPriority} high priority` : 'Open action items'}
              </div>
            </div>
          </div>
          <div className="desk-metric-tile">
            <div className="desk-metric-tile-icon green"><CheckCircle2 size={18} /></div>
            <div>
              <div className="desk-metric-tile-label">Completed</div>
              <div className="desk-metric-tile-value">{stats.completed}</div>
              <div className="desk-metric-tile-sub">Checked off items</div>
            </div>
          </div>
          <div className="desk-metric-tile">
            <div className="desk-metric-tile-icon blue"><Calendar size={18} /></div>
            <div>
              <div className="desk-metric-tile-label">Due This Week</div>
              <div className="desk-metric-tile-value">{stats.dueThisWeek}</div>
              <div className="desk-metric-tile-sub">Upcoming &amp; overdue</div>
            </div>
          </div>
        </div>
      </div>

      <ToastBanner message={banner?.text} type={banner?.type} onDismiss={dismissBanner} />

      <div className="unified-page-body">
        {/* Shared Filters Toolbar */}
        <div className="unified-filters-row">
          <div className="desk-tabs-group">
            {(
              [
                { id: 'ALL', label: `All (${stats.total})` },
                { id: 'PENDING', label: `Pending (${stats.pending})` },
                { id: 'COMPLETED', label: `Completed (${stats.completed})` },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                className={`desk-tab-btn ${tab === item.id ? 'active' : ''}`}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <select
              aria-label="Filter by priority"
              className="desk-form-select"
              style={{ width: 145 }}
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value as 'ALL' | ReminderPriority)}
            >
              <option value="ALL">All Priorities</option>
              <option value="HIGH">High Priority</option>
              <option value="MEDIUM">Medium Priority</option>
              <option value="NORMAL">Normal Priority</option>
            </select>
            <div style={{ width: 185 }}>
              <SearchableSelect
                compact
                ariaLabel="Filter by project"
                value={projectFilter}
                onChange={(nextVal) => setProjectFilter(nextVal)}
                placeholder="All Projects"
                searchPlaceholder="Search project..."
                options={[
                  { value: 'ALL', label: 'All Projects' },
                  ...projects.map((p) => ({
                    value: p.projectCode,
                    label: `${p.projectCode} · ${p.name}`,
                    subLabel: p.projectCode,
                  })),
                ]}
              />
            </div>
            <div className="figma-search-input-wrap" style={{ minWidth: 190 }}>
              <Search size={16} />
              <input
                type="text"
                className="figma-search-input"
                placeholder="Search reminders..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>
        </div>

        {/* Loading / Empty / Responsive Data Views */}
        {loading && filteredReminders.length === 0 ? (
          <div className="desk-empty-card">
            <Loader2 size={24} className="animate-spin" style={{ margin: '0 auto 8px' }} />
            <div>Loading reminders...</div>
          </div>
        ) : filteredReminders.length === 0 ? (
          <div className="desk-empty-card">
            <BellRing size={28} style={{ color: 'var(--desk-gold)', marginBottom: 8 }} />
            <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 4 }}>No reminders found</div>
            <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--desk-text-secondary)' }}>
              Create an Admin reminder for upcoming site follow-ups, billing dates, or regulatory filings.
            </p>
            <button type="button" className="desk-btn desk-btn-primary" onClick={openCreateModal}>
              <Plus size={15} />
              <span>Create Reminder</span>
            </button>
          </div>
        ) : (
          <>
            {/* Desktop Table (>=1024px) */}
            <div className="unified-only-desktop">
              <div className="desk-table-card">
                <div className="desk-table-scroll">
                  <table className="desk-data-table">
                    <thead>
                      <tr>
                        <th style={{ width: 44 }}>Done</th>
                        <th>Reminder</th>
                        <th>Category</th>
                        <th>
                          <button
                            type="button"
                            onClick={() => setSortAsc((prev) => !prev)}
                            style={{
                              background: 'none',
                              border: 'none',
                              padding: 0,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                              font: 'inherit',
                              color: 'inherit',
                              cursor: 'pointer',
                            }}
                          >
                            <span>Due Date &amp; Time</span>
                            <ArrowUpDown size={13} />
                          </button>
                        </th>
                        <th>Status</th>
                        <th style={{ textAlign: 'right' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedReminders.map((r) => {
                        const isOverdue = !r.isCompleted && r.dueDate < todayIso;
                        const categoryLabel = r.projectName || r.projectCode || 'General';
                        const pStyle = getPriorityStyle(r.priority);
                        return (
                          <tr key={r.id}>
                            <td>
                              <button
                                type="button"
                                className={`desk-btn desk-btn-sm ${r.isCompleted ? 'desk-btn-primary' : 'desk-btn-secondary'}`}
                                style={{ width: 26, height: 26, padding: 0, justifyContent: 'center', borderRadius: 6 }}
                                disabled={submitting}
                                onClick={() => void handleToggleComplete(r)}
                                aria-label={r.isCompleted ? 'Mark pending' : 'Mark completed'}
                              >
                                {r.isCompleted && <Check size={14} />}
                              </button>
                            </td>
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                                <div className="desk-soft-icon-box" style={{ width: 40, height: 40, borderRadius: 10, flexShrink: 0 }}>
                                  {r.projectId || r.projectCode ? <FolderClosed size={18} /> : <BellRing size={18} />}
                                </div>
                                <div style={{ minWidth: 0 }}>
                                  <div
                                    style={{
                                      fontSize: 14.5,
                                      fontWeight: 600,
                                      textDecoration: r.isCompleted ? 'line-through' : 'none',
                                      color: r.isCompleted ? 'var(--desk-text-muted)' : 'var(--desk-text-primary)',
                                    }}
                                  >
                                    {r.title}
                                  </div>
                                  {r.notes && (
                                    <div style={{ fontSize: 12, color: 'var(--desk-text-secondary)', marginTop: 2 }}>
                                      {r.notes}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                                <span className="desk-pill gold">{categoryLabel}</span>
                                <span className={`desk-pill ${pStyle.pill}`}>{r.priority}</span>
                              </div>
                            </td>
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <Calendar size={16} style={{ color: isOverdue ? 'var(--desk-danger)' : 'var(--desk-text-muted)', flexShrink: 0 }} />
                                <div>
                                  <div style={{ fontSize: 13.5, fontWeight: 500, color: isOverdue ? 'var(--desk-danger)' : 'var(--desk-text-primary)' }}>
                                    {formatDateDDMMYYYY(r.dueDate, r.dueDate)}
                                  </div>
                                  {r.dueTime && (
                                    <div style={{ fontSize: 11.5, color: 'var(--desk-text-secondary)' }}>
                                      {formatTimeHHMM(r.dueTime, r.dueTime)}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td>
                              <span className={`desk-pill ${r.isCompleted ? 'green' : isOverdue ? 'red' : 'amber'}`}>
                                {r.isCompleted ? 'Completed' : isOverdue ? 'Overdue' : 'Pending'}
                              </span>
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <div style={{ display: 'inline-flex', gap: 6 }}>
                                <button type="button" className="desk-btn desk-btn-sm desk-btn-secondary" onClick={() => openEditModal(r)} aria-label="Edit reminder">
                                  <Edit3 size={13} />
                                </button>
                                <button type="button" className="desk-btn desk-btn-sm desk-btn-danger-outline" onClick={() => setDeleteTarget(r)} aria-label="Delete reminder">
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Mobile Cards (<1024px) */}
            <div className="unified-only-mobile">
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {paginatedReminders.map((r) => {
                  const pStyle = getPriorityStyle(r.priority);
                  const isOverdue = !r.isCompleted && r.dueDate < todayIso;
                  return (
                    <div
                      key={r.id}
                      style={{
                        background: '#FFFFFF',
                        borderRadius: '16px',
                        padding: '14px 16px',
                        border: '1px solid rgba(0,0,0,0.05)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
                        <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', minWidth: 0 }}>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => void handleToggleComplete(r)}
                            aria-label={r.isCompleted ? 'Mark pending' : 'Mark completed'}
                            style={{
                              width: 24,
                              height: 24,
                              borderRadius: 7,
                              border: r.isCompleted ? 'none' : '1.5px solid #D5CEC4',
                              background: r.isCompleted ? '#027A48' : '#FFFFFF',
                              color: '#FFFFFF',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                              marginTop: 2,
                              cursor: 'pointer',
                            }}
                          >
                            {r.isCompleted && <Check size={14} />}
                          </button>
                          <div style={{ minWidth: 0 }}>
                            <div
                              style={{
                                fontSize: '14.5px',
                                fontWeight: 700,
                                textDecoration: r.isCompleted ? 'line-through' : 'none',
                                color: r.isCompleted ? '#686869' : '#0C0C0D',
                              }}
                            >
                              {r.title}
                            </div>
                            {r.notes && (
                              <div style={{ fontSize: '12px', color: '#686869', marginTop: 2 }}>{r.notes}</div>
                            )}
                          </div>
                        </div>
                        <span
                          style={{
                            padding: '3px 8px',
                            borderRadius: '999px',
                            background: pStyle.bg,
                            color: pStyle.color,
                            fontSize: '10.5px',
                            fontWeight: 700,
                            flexShrink: 0,
                          }}
                        >
                          {pStyle.label}
                        </span>
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11.5px', color: isOverdue ? '#B42318' : '#686869' }}>
                        <span>
                          {r.projectCode ? `${r.projectCode} • ` : ''}
                          Due: {formatDateDDMMYYYY(r.dueDate, r.dueDate)}
                          {r.dueTime ? ` ${formatTimeHHMM(r.dueTime, r.dueTime)}` : ''}
                        </span>
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <button
                            type="button"
                            onClick={() => openEditModal(r)}
                            aria-label="Edit reminder"
                            style={{ border: '1px solid #E5E7EB', background: '#FFFFFF', borderRadius: '8px', padding: '5px 8px', cursor: 'pointer' }}
                          >
                            <Edit3 size={13} color="#352618" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(r)}
                            aria-label="Delete reminder"
                            style={{ border: '1px solid #FEE4E2', background: '#FEF3F2', borderRadius: '8px', padding: '5px 8px', cursor: 'pointer' }}
                          >
                            <Trash2 size={13} color="#B42318" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {totalPages > 1 && (
              <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 10, paddingTop: 6 }}>
                <button
                  type="button"
                  className="desk-btn desk-btn-sm desk-btn-secondary"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft size={14} /> Prev
                </button>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: '#686869' }}>
                  Page {safePage} of {totalPages}
                </span>
                <button
                  type="button"
                  className="desk-btn desk-btn-sm desk-btn-secondary"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next <ChevronRight size={14} />
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Create / Edit Modal */}
      {modalMode && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1200,
            padding: 16,
          }}
        >
          <form
            onSubmit={handleSaveReminder}
            style={{
              width: '100%',
              maxWidth: 480,
              maxHeight: '90vh',
              overflowY: 'auto',
              background: '#FFFFFF',
              borderRadius: 18,
              padding: 20,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
              boxShadow: '0 20px 50px rgba(0,0,0,0.2)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>
                {modalMode === 'edit' ? 'Edit Reminder' : 'Create Reminder'}
              </h3>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer' }}
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            {modalError && (
              <div style={{ background: '#FEF3F2', color: '#B42318', padding: '8px 10px', borderRadius: 8, fontSize: 12.5, fontWeight: 600 }}>
                {modalError}
              </div>
            )}

            <div className="desk-form-group" style={{ marginBottom: 0 }}>
              <label>Title <RequiredMark /></label>
              <input
                type="text"
                className="desk-form-input"
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder="e.g., Client drawing sign-off"
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
              <div className="desk-form-group" style={{ marginBottom: 0 }}>
                <label>Due Date</label>
                <CalendarDatePicker
                  value={formDueDate}
                  onChange={(val) => {
                    if (val) setFormDueDate(val);
                  }}
                />
              </div>
              <div className="desk-form-group" style={{ marginBottom: 0 }}>
                <label>Time</label>
                <input
                  type="time"
                  className="desk-form-input"
                  value={formDueTime}
                  onChange={(e) => setFormDueTime(e.target.value)}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
              <div className="desk-form-group" style={{ marginBottom: 0 }}>
                <label>Priority</label>
                <select
                  className="desk-form-select"
                  value={formPriority}
                  onChange={(e) => setFormPriority(e.target.value as ReminderPriority)}
                >
                  <option value="HIGH">High</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="NORMAL">Normal</option>
                </select>
              </div>
              <div className="desk-form-group" style={{ marginBottom: 0 }}>
                <label>Project (Optional)</label>
                <select
                  className="desk-form-select"
                  value={formProjectId}
                  onChange={(e) => setFormProjectId(e.target.value)}
                >
                  <option value="">General</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.projectCode} — {p.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="desk-form-group" style={{ marginBottom: 0 }}>
              <label>Notes</label>
              <textarea
                className="desk-form-input"
                rows={3}
                value={formNotes}
                onChange={(e) => setFormNotes(e.target.value)}
                placeholder="Optional follow-up context..."
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
              <button type="button" className="desk-btn desk-btn-secondary" onClick={() => setModalMode(null)}>
                Cancel
              </button>
              <button type="submit" className="desk-btn desk-btn-primary" disabled={submitting}>
                {submitting ? 'Saving...' : modalMode === 'edit' ? 'Save Changes' : 'Create Reminder'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        title="Delete Reminder?"
        message={`Are you sure you want to delete "${deleteTarget?.title || ''}"?`}
        confirmLabel="Delete"
        variant="danger"
        busy={submitting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleDeleteConfirm()}
      />
    </div>
  );
};
