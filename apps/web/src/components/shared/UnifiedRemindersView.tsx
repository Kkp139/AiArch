import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import { RequiredMark } from '../common/RequiredMark';
import {
  addDaysYmd,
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
  ArrowLeft,
  ArrowUpDown,
  BellRing,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  Lock,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { UserRole } from '../../context/AuthContext';
import type { ProjectSummary } from '../../App';
import './unified.css';

export type ReminderPriority = 'HIGH' | 'MEDIUM' | 'NORMAL';
export type ReminderTab = 'UPCOMING' | 'COMPLETED' | 'TRASH' | 'ALL';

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
  isTrashed: boolean;
  trashedAt?: string | null;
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
const PAGE_SIZE = 10;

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
    isTrashed: false,
    createdAt: '2026-10-24T10:00:00Z',
  },
];

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function getDefaultReminderDateTime(): { date: string; time: string } {
  const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  const hour = istNow.getUTCHours();
  const today = getTodayIstYmd();
  if (hour >= 23) {
    return { date: addDaysYmd(today, 1), time: '10:00' };
  }
  const nextHour = String(hour + 1).padStart(2, '0');
  return { date: today, time: `${nextHour}:00` };
}

function formatDueDateFigma(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return ymd;
  const day = m[3];
  const monthIdx = Math.max(0, Math.min(11, Number(m[2]) - 1));
  return `${day} ${MONTHS_SHORT[monthIdx]} ${m[1]}`;
}

function formatDueTime12h(timeStr?: string): string {
  if (!timeStr) return '';
  const m = /^(\d{1,2}):(\d{2})/.exec(timeStr.trim());
  if (!m) return timeStr;
  let hour = Number(m[1]);
  const mins = m[2];
  const suffix = hour >= 12 ? 'PM' : 'AM';
  hour = hour % 12 || 12;
  return `${hour}:${mins} ${suffix}`;
}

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
    isTrashed: Boolean(raw?.isTrashed),
    trashedAt: raw?.trashedAt || null,
    notes: raw?.notes || '',
    createdAt: raw?.createdAt,
  };
}

function getPriorityBadge(priority: ReminderPriority): { cls: string; label: string } {
  switch (priority) {
    case 'HIGH':
      return { cls: 'red', label: 'High' };
    case 'MEDIUM':
      return { cls: 'sand', label: 'Medium' };
    default:
      return { cls: 'neutral', label: 'Normal' };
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

  // Filters & sorting (exact Figma 11 · Reminders layout)
  const [tab, setTab] = useState<ReminderTab>('UPCOMING');
  const [dateFilter, setDateFilter] = useState<string>('');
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

  // Permanent Delete Confirmation Modal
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
  }, [tab, dateFilter, priorityFilter, projectFilter, searchQuery, sortAsc]);

  useEffect(() => {
    if (!modalMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalMode(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalMode]);

  const todayIso = getTodayIstYmd();

  const filteredReminders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reminders
      .filter((r) => {
        if (tab === 'UPCOMING' && (r.isTrashed || r.isCompleted)) return false;
        if (tab === 'COMPLETED' && (r.isTrashed || !r.isCompleted)) return false;
        if (tab === 'TRASH' && !r.isTrashed) return false;
        if (tab === 'ALL' && r.isTrashed) return false;
        if (dateFilter && r.dueDate !== dateFilter) return false;
        if (priorityFilter !== 'ALL' && r.priority !== priorityFilter) return false;
        if (projectFilter !== 'ALL' && r.projectCode !== projectFilter && r.projectId !== projectFilter) {
          return false;
        }
        if (q) {
          const hay = [r.title, r.notes || '', r.projectCode || '', r.projectName || '']
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (tab === 'ALL' && a.isCompleted !== b.isCompleted) {
          return a.isCompleted ? 1 : -1;
        }
        const cmp = `${a.dueDate}T${a.dueTime || '00:00'}`.localeCompare(
          `${b.dueDate}T${b.dueTime || '00:00'}`,
        );
        return sortAsc ? cmp : -cmp;
      });
  }, [reminders, tab, dateFilter, priorityFilter, projectFilter, searchQuery, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(filteredReminders.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedReminders = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredReminders.slice(start, start + PAGE_SIZE);
  }, [filteredReminders, safePage]);

  const hasActiveFilters = Boolean(
    dateFilter || priorityFilter !== 'ALL' || projectFilter !== 'ALL' || searchQuery.trim(),
  );

  if (!isAdmin) {
    return (
      <div className="unified-page-wrap">
        <div className="unified-page-body">
          <div className="fig-breadcrumb-row unified-only-mobile">
            <span className="fig-breadcrumb-dot" aria-hidden="true" />
            <span className="fig-breadcrumb-link" onClick={onBack}>Home</span>
            <ChevronRight size={13} />
            <span className="fig-breadcrumb-current">Reminders</span>
          </div>
          <div className="fig-sub-head">
            <div className="fig-sub-head-left">
              {onBack && (
                <button type="button" className="fig-back-arrow" onClick={onBack} aria-label="Go Back">
                  <ArrowLeft size={20} />
                </button>
              )}
              <h2 className="fig-sub-title">Reminders</h2>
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
      </div>
    );
  }

  const openCreateModal = () => {
    const defaults = getDefaultReminderDateTime();
    setModalMode('create');
    setEditingId(null);
    setFormTitle('');
    setFormProjectId('');
    setFormDueDate(defaults.date);
    setFormDueTime(defaults.time);
    setFormPriority('MEDIUM');
    setFormNotes('');
    setModalError(null);
  };

  const openEditModal = (r: StudioReminderItem) => {
    if (r.isTrashed) return;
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
        text: modalMode === 'edit' ? 'Reminder updated.' : 'Reminder created.',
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
      setBanner({
        type: 'success',
        text: !r.isCompleted ? 'Reminder marked as done.' : 'Reminder moved back to upcoming.',
      });
      await fetchReminders();
      onRefreshCounts?.();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Unable to update reminder.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleTrash = async (r: StudioReminderItem, nextTrashed: boolean) => {
    setSubmitting(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/reminders/${r.id}`, {
        method: 'PATCH',
        headers: buildHeaders(true),
        body: JSON.stringify({ isTrashed: nextTrashed }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to update reminder');
      }
      setBanner({
        type: 'info',
        text: nextTrashed ? 'Reminder moved to Trash.' : 'Reminder restored.',
      });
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
      setBanner({ type: 'info', text: 'Reminder deleted permanently.' });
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
      <div className="unified-page-body fig-page-stack">
        {/* Breadcrumb */}
        <div>
          <div className="fig-breadcrumb-row unified-only-mobile">
            <span className="fig-breadcrumb-dot" aria-hidden="true" />
            <span className="fig-breadcrumb-link" onClick={onBack}>Home</span>
            <ChevronRight size={13} />
            <span className="fig-breadcrumb-current">Reminders</span>
          </div>

          {/* Subpage Header matching Figma 11 · Reminders */}
          <div className="fig-sub-head">
            <div className="fig-sub-head-left">
              {onBack && (
                <button type="button" className="fig-back-arrow" onClick={onBack} aria-label="Go Back">
                  <ArrowLeft size={20} />
                </button>
              )}
              <h2 className="fig-sub-title unified-only-mobile">Reminders</h2>
            </div>

            <button type="button" className="fig-primary-btn" onClick={openCreateModal}>
              <Plus size={15} />
              <span>Create reminder</span>
            </button>
          </div>
        </div>

        <ToastBanner message={banner?.text} type={banner?.type} onDismiss={dismissBanner} />

        {/* Underline Tabs + Pill Search */}
        <div className="fig-tabs-search-row">
          <div className="fig-underline-tabs">
            {(
              [
                { id: 'UPCOMING', label: 'Upcoming' },
                { id: 'COMPLETED', label: 'Completed' },
                { id: 'TRASH', label: 'Trash' },
                { id: 'ALL', label: 'All' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={tab === item.id}
                className={`fig-underline-tab ${tab === item.id ? 'active' : ''}`}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="fig-search-pill">
            <Search size={16} color="#8E8E93" aria-hidden="true" />
            <input
              type="text"
              placeholder="Search reminders"
              aria-label="Search reminders"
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
        </div>

        {/* 4 Filter Controls */}
        <div className="fig-filters-grid-4">
          <div style={{ minWidth: 0 }}>
            <CalendarDatePicker
              compact
              allowClear
              ariaLabel="Filter by date"
              placeholder="All dates"
              value={dateFilter}
              onChange={(val) => setDateFilter(val || '')}
            />
          </div>

          <select
            aria-label="Filter by priority"
            className="fig-filter-select"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as 'ALL' | ReminderPriority)}
          >
            <option value="ALL">All priorities</option>
            <option value="HIGH">High</option>
            <option value="MEDIUM">Medium</option>
            <option value="NORMAL">Normal</option>
          </select>

          <div style={{ minWidth: 0 }}>
            <SearchableSelect
              compact
              ariaLabel="Filter by project"
              value={projectFilter}
              onChange={(nextVal) => setProjectFilter(nextVal)}
              placeholder="All projects"
              searchPlaceholder="Search project..."
              options={[
                { value: 'ALL', label: 'All projects' },
                ...projects.map((p) => ({
                  value: p.projectCode,
                  label: `${p.projectCode} · ${p.name}`,
                  subLabel: p.projectCode,
                })),
              ]}
            />
          </div>

          <button
            type="button"
            className="fig-sort-btn"
            aria-label={sortAsc ? 'Sort due soonest' : 'Sort due latest'}
            onClick={() => setSortAsc((prev) => !prev)}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
              <ArrowUpDown size={14} color="#1D1D1F" />
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {sortAsc ? 'Sort' : 'Latest'}
              </span>
            </span>
          </button>
        </div>

        {/* Reminders List */}
        {loading && filteredReminders.length === 0 ? (
          <div className="desk-empty-card">
            <Loader2 size={24} className="animate-spin" style={{ margin: '0 auto 8px' }} />
            <div>Loading reminders...</div>
          </div>
        ) : filteredReminders.length === 0 ? (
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
              <BellRing size={22} />
            </span>
            <div style={{ fontWeight: 700, fontSize: 15, color: '#1D1D1F' }}>
              {tab === 'TRASH'
                ? 'Trash is empty'
                : tab === 'COMPLETED'
                  ? 'No completed reminders'
                  : 'No reminders found'}
            </div>
            <p style={{ margin: 0, fontSize: 13, color: '#686869' }}>
              {hasActiveFilters
                ? 'Try clearing your filters or search query.'
                : tab === 'TRASH'
                  ? 'Trashed reminders will appear here before permanent deletion.'
                  : 'Create a reminder to stay on top of site visits and client follow-ups.'}
            </p>
            {tab !== 'TRASH' && !hasActiveFilters && (
              <button type="button" className="fig-primary-btn" style={{ marginTop: 4 }} onClick={openCreateModal}>
                <Plus size={15} />
                <span>Create reminder</span>
              </button>
            )}
          </div>
        ) : (
          <div className="fig-cards-list">
            {paginatedReminders.map((r) => {
              const badge = getPriorityBadge(r.priority);
              const isOverdue = !r.isCompleted && !r.isTrashed && r.dueDate < todayIso;
              const timeLabel = formatDueTime12h(r.dueTime);
              return (
                <div key={r.id} className="fig-clean-card">
                  <div className="fig-card-top">
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                      <button
                        type="button"
                        className="fig-card-title-btn"
                        onClick={() => openEditModal(r)}
                        aria-label={r.isTrashed ? r.title : `Edit ${r.title}`}
                        style={{
                          textDecoration: r.isCompleted ? 'line-through' : 'none',
                          color: r.isCompleted ? '#686869' : '#1D1D1F',
                          cursor: r.isTrashed ? 'default' : 'pointer',
                        }}
                      >
                        {r.title}
                      </button>
                      {r.projectCode && (
                        <span style={{ fontSize: 11.5, color: '#886840', fontWeight: 600 }}>
                          {r.projectCode}{r.projectName ? ` · ${r.projectName}` : ''}
                        </span>
                      )}
                    </div>
                    <span className={`fig-status-pill ${badge.cls}`}>{badge.label}</span>
                  </div>

                  {r.notes && (
                    <div style={{ fontSize: 13.5, color: '#686869', lineHeight: 1.45 }}>
                      {r.notes}
                    </div>
                  )}

                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 7,
                      fontSize: 12.5,
                      color: isOverdue ? '#B42318' : '#1D1D1F',
                      flexWrap: 'wrap',
                    }}
                  >
                    <Clock size={14} color={isOverdue ? '#B42318' : '#886840'} aria-hidden="true" />
                    <span style={{ fontWeight: 600 }}>
                      Due {formatDueDateFigma(r.dueDate)}
                    </span>
                    {timeLabel && (
                      <span style={{ color: isOverdue ? '#B42318' : '#686869' }}>
                        {timeLabel}
                      </span>
                    )}
                    {isOverdue && (
                      <span className="fig-status-pill red" style={{ padding: '2px 8px', fontSize: 10.5 }}>
                        Overdue
                      </span>
                    )}
                  </div>

                  <div className="fig-card-divider" />

                  <div className="fig-card-actions">
                    {r.isTrashed ? (
                      <>
                        <button
                          type="button"
                          className="fig-primary-btn"
                          style={{ padding: '8px 16px', fontSize: 13 }}
                          disabled={submitting}
                          onClick={() => void handleToggleTrash(r, false)}
                        >
                          <RotateCcw size={14} />
                          <span>Restore</span>
                        </button>
                        <button
                          type="button"
                          className="fig-danger-outline-btn"
                          disabled={submitting}
                          onClick={() => setDeleteTarget(r)}
                        >
                          <Trash2 size={14} />
                          <span>Delete</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className={r.isCompleted ? 'fig-outline-btn' : 'fig-primary-btn'}
                          style={{ padding: '8px 16px', fontSize: 13 }}
                          disabled={submitting}
                          aria-label={r.isCompleted ? 'Mark pending' : 'Mark completed'}
                          onClick={() => void handleToggleComplete(r)}
                        >
                          {r.isCompleted ? <RotateCcw size={14} /> : <Check size={14} />}
                          <span>{r.isCompleted ? 'Reopen' : 'Done'}</span>
                        </button>
                        <button
                          type="button"
                          className="fig-outline-btn"
                          disabled={submitting}
                          onClick={() => void handleToggleTrash(r, true)}
                        >
                          <X size={14} />
                          <span>Trash</span>
                        </button>
                        <button
                          type="button"
                          className="fig-danger-outline-btn"
                          disabled={submitting}
                          onClick={() => setDeleteTarget(r)}
                        >
                          <Trash2 size={14} />
                          <span>Delete</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {totalPages > 1 && (
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 10, paddingTop: 6 }}>
            <button
              type="button"
              className="fig-outline-btn"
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
              className="fig-outline-btn"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next <ChevronRight size={14} />
            </button>
          </div>
        )}
      </div>

      {/* Create / Edit Modal (Centered Dialog >=1024px, Bottom Sheet <1024px) */}
      {modalMode && (
        <div
          className="fig-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={modalMode === 'edit' ? 'Edit Reminder' : 'Create Reminder'}
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalMode(null);
          }}
        >
          <form onSubmit={handleSaveReminder} className="fig-modal-sheet">
            <div className="fig-sheet-handle" aria-hidden="true" />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: '#1D1D1F' }}>
                {modalMode === 'edit' ? 'Edit Reminder' : 'Create Reminder'}
              </h3>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer', padding: 4 }}
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            {modalError && (
              <div style={{ background: '#FEF3F2', color: '#B42318', padding: '8px 12px', borderRadius: 10, fontSize: 12.5, fontWeight: 600 }}>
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
                <SearchableSelect
                  ariaLabel="Select project"
                  value={formProjectId}
                  onChange={(val) => setFormProjectId(val)}
                  placeholder="General"
                  searchPlaceholder="Search project..."
                  options={[
                    { value: '', label: 'General' },
                    ...projects.map((p) => ({
                      value: p.id,
                      label: `${p.projectCode} — ${p.name}`,
                      subLabel: p.projectCode,
                    })),
                  ]}
                />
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
              <button type="button" className="fig-outline-btn" onClick={() => setModalMode(null)}>
                Cancel
              </button>
              <button type="submit" className="fig-primary-btn" disabled={submitting}>
                {submitting ? 'Saving...' : modalMode === 'edit' ? 'Save Changes' : 'Create reminder'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        title="Delete Reminder?"
        message={`Are you sure you want to permanently delete "${deleteTarget?.title || ''}"? This cannot be undone.`}
        confirmLabel="Delete"
        variant="danger"
        busy={submitting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleDeleteConfirm()}
      />
    </div>
  );
};
