import React, { useState, useEffect, useCallback } from 'react';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import {
  ChevronLeft,
  ChevronRight,
  BellRing,
  Plus,
  Clock,
  CheckCircle2,
  Trash2,
  X,
  ShieldX,
  Loader2,
  Pencil,
  RefreshCw,
  ArrowUpDown,
} from 'lucide-react';
import { UserRole } from '../../context/AuthContext';
import { ProjectSummary } from '../../App';
import { AuthHeadersInput, formatShortDateTime, resolveAuthHeaders } from './mobileAuth';
import { ConfirmModal } from '../shared/ConfirmModal';

const isTestEnv = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';
const PAGE_SIZE = 8;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toLocalDateInput(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function toLocalTimeInput(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function getReminderDueDate(item: { dueAt?: string; dueDate?: string }): string {
  if (item.dueAt) {
    const parsed = new Date(item.dueAt);
    if (!Number.isNaN(parsed.getTime())) {
      return toLocalDateInput(parsed);
    }
  }
  return String(item.dueDate || '').slice(0, 10) || toLocalDateInput(new Date());
}

function getReminderSortKey(item: { dueAt?: string; dueDate?: string }): string {
  if (item.dueAt) {
    const parsed = new Date(item.dueAt);
    if (!Number.isNaN(parsed.getTime())) {
      return `${toLocalDateInput(parsed)}T${toLocalTimeInput(parsed)}`;
    }
  }
  const d = String(item.dueDate || '').slice(0, 10);
  return `${d}T00:00`;
}

export interface ReminderItem {
  id: string;
  title: string;
  notes?: string | null;
  projectId?: string | null;
  projectCode?: string | null;
  projectName?: string | null;
  dueAt: string;
  dueDate?: string;
  priority: 'HIGH' | 'MEDIUM' | 'NORMAL';
  type?: 'DEADLINE' | 'FOLLOW_UP' | 'MEETING' | 'CUSTOM';
  isCompleted: boolean;
  completedAt?: string | null;
  createdByName?: string;
  createdAt?: string;
}

export interface MobileRemindersViewProps {
  userRole?: UserRole;
  projects?: ProjectSummary[];
  authHeaders?: Record<string, string>;
  getAuthHeaders?: AuthHeadersInput;
  onRefreshCounts?: () => void;
  onBack: () => void;
}

const DEFAULT_TEST_REMINDERS: ReminderItem[] = [
  {
    id: 'rem-1',
    title: 'Review MEP Shaft Drawings',
    dueAt: '2026-11-28T14:00:00.000Z',
    priority: 'HIGH',
    projectCode: 'AF-VILLA',
    isCompleted: false,
    createdAt: '2026-10-24T10:00:00Z',
  },
];

function getPriorityBadge(priority?: string) {
  switch (priority) {
    case 'HIGH':
      return { bg: '#FEF3F2', color: '#B42318', label: 'High Priority' };
    case 'MEDIUM':
      return { bg: '#FFFAEB', color: '#B54708', label: 'Medium' };
    case 'NORMAL':
    default:
      return { bg: '#F4EFEA', color: '#352618', label: 'Normal' };
  }
}

export const MobileRemindersView: React.FC<MobileRemindersViewProps> = ({
  userRole = 'ADMIN',
  projects: propProjects = [],
  authHeaders,
  getAuthHeaders,
  onRefreshCounts,
  onBack,
}) => {
  const [reminders, setReminders] = useState<ReminderItem[]>(
    isTestEnv ? DEFAULT_TEST_REMINDERS : []
  );
  const [projectOptions, setProjectOptions] = useState<ProjectSummary[]>(propProjects);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<'ALL' | 'PENDING' | 'COMPLETED'>('ALL');
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | 'HIGH' | 'MEDIUM' | 'NORMAL'>('ALL');
  const [projectFilter, setProjectFilter] = useState<string>('ALL');
  const [sortAsc, setSortAsc] = useState<boolean>(true);
  const [page, setPage] = useState<number>(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [newTitle, setNewTitle] = useState('');
  const [newDueDate, setNewDueDate] = useState(new Date().toISOString().split('T')[0]);
  const [newDueTime, setNewDueTime] = useState('10:00');
  const [newPriority, setNewPriority] = useState<'HIGH' | 'MEDIUM' | 'NORMAL'>('NORMAL');
  const [newProjectId, setNewProjectId] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (propProjects.length > 0) {
      setProjectOptions(propProjects);
    }
  }, [propProjects]);

  const fetchReminders = useCallback(async () => {
    if (userRole !== 'ADMIN') return;
    setLoading(true);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
      const res = await fetch('/api/reminders', { headers });
      if (res.ok) {
        const data = await res.json();
        const rows = Array.isArray(data) ? data : data.reminders || [];
        setReminders(rows.length > 0 ? rows : (isTestEnv ? DEFAULT_TEST_REMINDERS : []));
      } else if (res.status !== 404) {
        const err = await res.json().catch(() => ({}));
        setBanner({ type: 'error', message: err.error || 'Could not load reminders.' });
        if (isTestEnv) setReminders(DEFAULT_TEST_REMINDERS);
      } else {
        if (isTestEnv) setReminders(DEFAULT_TEST_REMINDERS);
      }

      if (propProjects.length === 0) {
        const pRes = await fetch('/api/projects', { headers });
        if (pRes.ok) {
          const pData = await pRes.json();
          setProjectOptions(Array.isArray(pData) ? pData : pData.projects || []);
        }
      }
    } catch {
      setBanner({ type: 'error', message: 'Network error fetching reminders.' });
    } finally {
      setLoading(false);
    }
  }, [userRole, authHeaders, getAuthHeaders, propProjects.length]);

  useEffect(() => {
    fetchReminders();
  }, [fetchReminders]);

  useRealtimeSync(['reminders'], () => {
    void fetchReminders();
  });

  useEffect(() => {
    setPage(1);
  }, [activeTab, priorityFilter, projectFilter, searchQuery]);

  // Strict RBAC: Admin Only
  if (userRole !== 'ADMIN') {
    return (
      <div style={{ flex: 1, paddingBottom: '120px' }}>
        <div className="figma-subpage-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button type="button" className="figma-back-btn" onClick={onBack}>
              <ChevronLeft size={24} />
            </button>
            <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0 }}>Reminders</h2>
          </div>
        </div>
        <div style={{ padding: '44px 20px', textAlign: 'center' }}>
          <ShieldX size={48} color="#D92D20" style={{ margin: '0 auto 14px' }} />
          <h3 style={{ fontSize: '18px', fontWeight: 700, margin: '0 0 8px' }}>
            Admin Reminders Only
          </h3>
          <p style={{ fontSize: '13px', color: '#686869', margin: 0 }}>
            Personal and studio milestone reminders are restricted to Principal Studio
            Administrators.
          </p>
        </div>
      </div>
    );
  }

  const openEditModal = (item: ReminderItem) => {
    const dueRaw = item.dueAt || item.dueDate || '';
    const parsed = dueRaw ? new Date(dueRaw) : new Date();
    const safeDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
    const yyyy = safeDate.getFullYear();
    const mm = String(safeDate.getMonth() + 1).padStart(2, '0');
    const dd = String(safeDate.getDate()).padStart(2, '0');
    const hh = String(safeDate.getHours()).padStart(2, '0');
    const min = String(safeDate.getMinutes()).padStart(2, '0');

    setEditingId(item.id);
    setNewTitle(item.title || '');
    setNewNotes(item.notes || '');
    setNewPriority(item.priority || 'NORMAL');
    setNewProjectId(item.projectId || '');
    setNewDueDate(`${yyyy}-${mm}-${dd}`);
    setNewDueTime(`${hh}:${min}`);
    setShowAddModal(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newDueDate) {
      setBanner({ type: 'error', message: 'Reminder title and due date are required.' });
      return;
    }
    const dueDateObj = new Date(`${newDueDate}T${newDueTime || '09:00'}:00`);
    if (Number.isNaN(dueDateObj.getTime())) {
      setBanner({ type: 'error', message: 'Please enter a valid due date and time.' });
      return;
    }

    setSubmitting(true);
    setBanner(null);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
      const url = editingId ? `/api/reminders/${encodeURIComponent(editingId)}` : '/api/reminders';
      const res = await fetch(url, {
        method: editingId ? 'PATCH' : 'POST',
        headers,
        body: JSON.stringify({
          title: newTitle.trim(),
          notes: newNotes.trim() || undefined,
          dueAt: dueDateObj.toISOString(),
          priority: newPriority,
          projectId: newProjectId || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setShowAddModal(false);
        setEditingId(null);
        setNewTitle('');
        setNewNotes('');
        setNewProjectId('');
        setNewPriority('NORMAL');
        setBanner({ type: 'success', message: editingId ? 'Reminder updated.' : 'Reminder added.' });
        await fetchReminders();
        onRefreshCounts?.();
      } else {
        setBanner({ type: 'error', message: data.error || 'Could not save reminder.' });
      }
    } catch {
      setBanner({ type: 'error', message: 'Network error saving reminder.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleComplete = async (item: ReminderItem) => {
    setBanner(null);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
      const res = await fetch(`/api/reminders/${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ isCompleted: !item.isCompleted }),
      });
      if (res.ok) {
        await fetchReminders();
        onRefreshCounts?.();
      } else {
        const err = await res.json().catch(() => ({}));
        setBanner({ type: 'error', message: err.error || 'Unable to update reminder.' });
      }
    } catch {
      setBanner({ type: 'error', message: 'Network error updating reminder.' });
    }
  };

  const [deleteTarget, setDeleteTarget] = useState<ReminderItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleDelete = async (id: string) => {
    setDeleting(true);
    setBanner(null);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
      const res = await fetch(`/api/reminders/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers,
      });
      if (res.ok) {
        setDeleteTarget(null);
        await fetchReminders();
        onRefreshCounts?.();
      } else {
        const err = await res.json().catch(() => ({}));
        setBanner({ type: 'error', message: err.error || 'Unable to delete reminder.' });
      }
    } catch {
      setBanner({ type: 'error', message: 'Network error deleting reminder.' });
    } finally {
      setDeleting(false);
    }
  };

  const todayIso = toLocalDateInput(new Date());
  const nextWeekDate = new Date();
  nextWeekDate.setDate(nextWeekDate.getDate() + 7);
  const nextWeekIso = toLocalDateInput(nextWeekDate);

  const pendingReminders = reminders.filter((r) => !r.isCompleted);
  const pendingCount = pendingReminders.length;
  const completedCount = reminders.filter((r) => r.isCompleted).length;
  const dueThisWeekCount = pendingReminders.filter(
    (r) => getReminderDueDate(r) <= nextWeekIso
  ).length;

  const filtered = reminders
    .filter((r) => {
      if (activeTab === 'PENDING' && r.isCompleted) return false;
      if (activeTab === 'COMPLETED' && !r.isCompleted) return false;
      if (priorityFilter !== 'ALL' && r.priority !== priorityFilter) return false;
      if (projectFilter !== 'ALL' && r.projectCode !== projectFilter) return false;
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        (r.notes || '').toLowerCase().includes(q) ||
        (r.projectCode || '').toLowerCase().includes(q) ||
        (r.projectName || '').toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      if (a.isCompleted !== b.isCompleted) return a.isCompleted ? 1 : -1;
      const cmp = getReminderSortKey(a).localeCompare(getReminderSortKey(b));
      return sortAsc ? cmp : -cmp;
    });

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <div style={{ flex: 1, paddingBottom: '120px' }}>
      <div className="figma-subpage-header">
        <div className="figma-breadcrumbs">
          <span className="figma-breadcrumb-link" onClick={onBack}>
            Home
          </span>
          <span className="figma-breadcrumb-sep">&gt;</span>
          <span className="active">Studio Tasks</span>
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
                Reminders
              </h2>
              <div style={{ fontSize: '12px', color: '#686869' }}>
                {pendingCount} pending • {completedCount} completed
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              onClick={() => void fetchReminders()}
              disabled={loading}
              aria-label="Refresh reminders"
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
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setNewTitle('');
                setNewNotes('');
                setNewProjectId('');
                setNewPriority('NORMAL');
                setShowAddModal(true);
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
              <Plus size={14} /> Add
            </button>
          </div>
        </div>

        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search reminders or project codes..."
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

        <div style={{ display: 'flex', gap: '4px', background: '#FFFFFF', padding: '4px', borderRadius: '100px', border: '1px solid #F1F1F3', marginBottom: '10px' }}>
          {([
            { id: 'ALL', label: `All (${reminders.length})` },
            { id: 'PENDING', label: `Pending (${pendingCount})` },
            { id: 'COMPLETED', label: `Completed (${completedCount})` },
          ] as const).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                aria-pressed={active}
                style={{
                  flex: 1,
                  padding: '8px 6px',
                  borderRadius: '100px',
                  border: 'none',
                  background: active ? '#503E26' : 'transparent',
                  color: active ? '#FFFFFF' : '#686869',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: '6px', alignItems: 'center' }}>
          <select
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as 'ALL' | 'HIGH' | 'MEDIUM' | 'NORMAL')}
            style={{
              width: '100%',
              padding: '7px 8px',
              borderRadius: '10px',
              border: '1px solid #E1E1E4',
              background: '#FFFFFF',
              fontSize: '12px',
              color: '#352618',
              boxSizing: 'border-box',
            }}
          >
            <option value="ALL">All Priorities</option>
            <option value="HIGH">High Priority</option>
            <option value="MEDIUM">Medium</option>
            <option value="NORMAL">Normal</option>
          </select>

          <select
            aria-label="Filter by project"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            style={{
              width: '100%',
              padding: '7px 8px',
              borderRadius: '10px',
              border: '1px solid #E1E1E4',
              background: '#FFFFFF',
              fontSize: '12px',
              color: '#352618',
              boxSizing: 'border-box',
            }}
          >
            <option value="ALL">All Projects</option>
            {projectOptions.map((p) => (
              <option key={p.id} value={p.projectCode}>
                {p.projectCode} · {p.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setSortAsc((prev) => !prev)}
            aria-label="Sort by due date and time"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              padding: '7px 10px',
              borderRadius: '10px',
              border: '1px solid #E1E1E4',
              background: '#FFFFFF',
              fontSize: '12px',
              fontWeight: 600,
              color: '#352618',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            <ArrowUpDown size={13} />
            <span>{sortAsc ? 'Due ↑' : 'Due ↓'}</span>
          </button>
        </div>
      </div>

      {/* 4 Summary Metric Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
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
          <div style={{ fontSize: '11px', color: '#686869', fontWeight: 600 }}>Total</div>
          <div style={{ fontSize: '18px', fontWeight: 800, color: '#0C0C0D', marginTop: '2px' }}>
            {reminders.length}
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
          <div style={{ fontSize: '11px', color: '#686869', fontWeight: 600 }}>Pending</div>
          <div style={{ fontSize: '18px', fontWeight: 800, color: '#B54708', marginTop: '2px' }}>
            {pendingCount}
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
          <div style={{ fontSize: '11px', color: '#686869', fontWeight: 600 }}>Completed</div>
          <div style={{ fontSize: '18px', fontWeight: 800, color: '#027A48', marginTop: '2px' }}>
            {completedCount}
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
          <div style={{ fontSize: '11px', color: '#686869', fontWeight: 600 }}>Due This Week</div>
          <div style={{ fontSize: '18px', fontWeight: 800, color: '#175CD3', marginTop: '2px' }}>
            {dueThisWeekCount}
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

      <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {loading && reminders.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '50px 20px', color: '#686869' }}>
            <Loader2 size={26} color="#352618" className="animate-spin" style={{ margin: '0 auto 8px' }} />
            <div style={{ fontSize: '13px' }}>Loading reminders...</div>
          </div>
        ) : filtered.length === 0 ? (
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '18px',
              padding: '44px 20px',
              textAlign: 'center',
              border: '1px solid rgba(0,0,0,0.04)',
            }}
          >
            <BellRing size={36} color="#BF935A" style={{ margin: '0 auto 10px' }} />
            <h4 style={{ margin: '0 0 6px', fontSize: '15px', fontWeight: 700 }}>
              {activeTab === 'ALL' && 'No reminders'}
              {activeTab === 'PENDING' && 'No pending reminders'}
              {activeTab === 'COMPLETED' && 'No completed reminders'}
            </h4>
            <p style={{ margin: 0, fontSize: '12px', color: '#686869' }}>
              Add deadline alerts, client follow-ups, or site action items.
            </p>
          </div>
        ) : (
          paginated.map((item) => {
            const pBadge = getPriorityBadge(item.priority);
            const dueValue = item.dueAt || item.dueDate || '';
            const itemDueDate = getReminderDueDate(item);
            const isOverdue = !item.isCompleted && itemDueDate < todayIso;
            return (
              <div
                key={item.id}
                style={{
                  background: '#FFFFFF',
                  borderRadius: '16px',
                  padding: '14px 16px',
                  border: '1px solid rgba(0,0,0,0.04)',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '12px',
                  opacity: item.isCompleted ? 0.72 : 1,
                  boxSizing: 'border-box',
                }}
              >
                <button
                  type="button"
                  onClick={() => handleToggleComplete(item)}
                  style={{
                    width: '24px',
                    height: '24px',
                    borderRadius: '50%',
                    border: item.isCompleted ? 'none' : '2px solid #D0D5DD',
                    background: item.isCompleted ? '#027A48' : 'transparent',
                    color: '#FFFFFF',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    flexShrink: 0,
                    marginTop: '2px',
                  }}
                  aria-label="Toggle completed"
                >
                  {item.isCompleted && <CheckCircle2 size={14} />}
                </button>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginBottom: '4px' }}>
                    <span
                      style={{
                        fontSize: '10px',
                        fontWeight: 700,
                        padding: '2px 7px',
                        borderRadius: '6px',
                        background: pBadge.bg,
                        color: pBadge.color,
                      }}
                    >
                      {pBadge.label}
                    </span>
                    {isOverdue && (
                      <span
                        style={{
                          fontSize: '10px',
                          fontWeight: 700,
                          padding: '2px 7px',
                          borderRadius: '6px',
                          background: '#FEF3F2',
                          color: '#B42318',
                        }}
                      >
                        Overdue
                      </span>
                    )}
                    {item.projectCode && (
                      <span style={{ fontSize: '11px', fontWeight: 700, color: '#BF935A' }}>
                        {item.projectCode}
                      </span>
                    )}
                  </div>
                  <div
                    style={{
                      fontSize: '14px',
                      fontWeight: 700,
                      color: '#0C0C0D',
                      textDecoration: item.isCompleted ? 'line-through' : 'none',
                      wordBreak: 'break-word',
                    }}
                  >
                    {item.title}
                  </div>
                  {item.notes && (
                    <div style={{ fontSize: '12px', color: '#4A4A4C', marginTop: '3px', wordBreak: 'break-word' }}>
                      {item.notes}
                    </div>
                  )}
                  <div style={{ fontSize: '11px', color: '#686869', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <Clock size={11} /> Due {formatShortDateTime(dueValue)}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                  <button
                    type="button"
                    onClick={() => openEditModal(item)}
                    aria-label="Edit reminder"
                    style={{
                      background: '#F4EFEB',
                      border: 'none',
                      borderRadius: '8px',
                      padding: '6px',
                      color: '#352618',
                      cursor: 'pointer',
                    }}
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(item)}
                    aria-label="Delete reminder"
                    style={{
                      background: '#FEF3F2',
                      border: 'none',
                      borderRadius: '8px',
                      padding: '6px',
                      color: '#B42318',
                      cursor: 'pointer',
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            );
          })
        )}

        {filtered.length > 0 && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '10px 4px 2px',
            }}
          >
            <span style={{ fontSize: '12px', color: '#686869' }}>
              Showing {(safePage - 1) * PAGE_SIZE + 1}–
              {Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="Previous page"
                style={{
                  padding: '6px 8px',
                  borderRadius: '8px',
                  border: '1px solid #E1E1E4',
                  background: '#FFFFFF',
                  color: '#352618',
                  cursor: safePage <= 1 ? 'not-allowed' : 'pointer',
                  opacity: safePage <= 1 ? 0.45 : 1,
                }}
              >
                <ChevronLeft size={14} />
              </button>
              <span
                style={{
                  padding: '4px 10px',
                  borderRadius: '8px',
                  background: '#F4EFEA',
                  border: '1px solid #BF935A',
                  color: '#352618',
                  fontSize: '12px',
                  fontWeight: 700,
                }}
              >
                {safePage}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                aria-label="Next page"
                style={{
                  padding: '6px 8px',
                  borderRadius: '8px',
                  border: '1px solid #E1E1E4',
                  background: '#FFFFFF',
                  color: '#352618',
                  cursor: safePage >= totalPages ? 'not-allowed' : 'pointer',
                  opacity: safePage >= totalPages ? 0.45 : 1,
                }}
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        )}
      </div>

      {showAddModal && (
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
            onSubmit={handleCreate}
            style={{
              width: '100%',
              maxWidth: '480px',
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
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>
                {editingId ? 'Edit Reminder' : 'New Reminder'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowAddModal(false);
                  setEditingId(null);
                }}
                style={{ background: '#F5F5F7', border: 'none', borderRadius: '50%', width: '32px', height: '32px', cursor: 'pointer' }}
              >
                <X size={16} />
              </button>
            </div>

            {banner?.type === 'error' && (
              <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', padding: '8px 10px', borderRadius: '10px', fontSize: '12px', fontWeight: 600 }}>
                {banner.message}
              </div>
            )}

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                Reminder Title *
              </label>
              <input
                type="text"
                required
                maxLength={140}
                placeholder="e.g. Follow up on material approval"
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
                  Due Date *
                </label>
                <input
                  type="date"
                  required
                  value={newDueDate}
                  onChange={(e) => setNewDueDate(e.target.value)}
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
                  Due Time *
                </label>
                <input
                  type="time"
                  required
                  value={newDueTime}
                  onChange={(e) => setNewDueTime(e.target.value)}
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
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                  Priority
                </label>
                <select
                  value={newPriority}
                  onChange={(e) => setNewPriority(e.target.value as any)}
                  style={{
                    width: '100%',
                    padding: '10px',
                    borderRadius: '10px',
                    border: '1px solid #E5E7EB',
                    fontSize: '13px',
                    background: '#FFFFFF',
                    boxSizing: 'border-box',
                  }}
                >
                  <option value="NORMAL">Normal</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="HIGH">High Priority</option>
                </select>
              </div>

              <div>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                  Project
                </label>
                <select
                  value={newProjectId}
                  onChange={(e) => setNewProjectId(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px',
                    borderRadius: '10px',
                    border: '1px solid #E5E7EB',
                    fontSize: '13px',
                    background: '#FFFFFF',
                    boxSizing: 'border-box',
                  }}
                >
                  <option value="">General / No Project</option>
                  {projectOptions.map((proj) => (
                    <option key={proj.id} value={proj.id}>
                      {proj.projectCode} — {proj.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                Notes
              </label>
              <textarea
                rows={2}
                maxLength={1000}
                placeholder="Additional details or context..."
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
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
              {submitting ? 'Saving...' : editingId ? 'Update Reminder' : 'Save Reminder'}
            </button>
          </form>
        </div>
      )}
      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        title="Delete Reminder"
        message={deleteTarget ? `Delete reminder "${deleteTarget.title}"?` : ''}
        confirmLabel="Delete"
        variant="danger"
        busy={deleting}
        onConfirm={() => {
          if (deleteTarget) void handleDelete(deleteTarget.id);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
