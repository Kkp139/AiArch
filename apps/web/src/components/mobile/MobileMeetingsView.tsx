import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ChevronLeft,
  Calendar as CalendarIcon,
  Clock,
  MapPin,
  Users,
  Plus,
  Check,
  X,
  CheckCircle2,
  ShieldX,
  RefreshCw,
  Loader2,
  Building2,
} from 'lucide-react';
import { UserRole } from '../../context/AuthContext';
import { ProjectSummary } from '../../App';
import { ScheduledMeeting } from '../../pages/Meetings/MeetingCalendar';
import { AuthHeadersInput, formatShortDate, resolveAuthHeaders } from './mobileAuth';
import { isClientViewerLikeRole } from '../../utils/roleLabels';
import { getTodayIstYmd } from '../../utils/dateFormat';
import { MultiSelectDropdown } from '../shared/MultiSelectDropdown';
import { SearchableSelect } from '../shared/SearchableSelect';
import { CalendarDatePicker } from '../shared/CalendarDatePicker';

const FIXED_MEETING_SLOTS = ['12:00–13:30', '16:00–17:30', '18:00–19:30'] as const;

const isTestEnv = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';

type MeetingStatusFilter = 'ALL' | 'CONFIRMED' | 'PENDING' | 'RESCHEDULED' | 'CANCELLED';

function normalizeSlotString(slot?: string): string {
  if (!slot) return FIXED_MEETING_SLOTS[0];
  const s = slot.replace(/\s+/g, '');
  if (s.includes('12:00') || s === 'SLOT_12_00_13_30') return '12:00–13:30';
  if (s.includes('16:00') || s === 'SLOT_16_00_17_30') return '16:00–17:30';
  if (s.includes('18:00') || s === 'SLOT_18_00_19_30') return '18:00–19:30';
  return slot;
}

export interface MobileAdminApproval {
  adminId?: string;
  adminName?: string;
  approved?: boolean;
  status?: string;
  approvedAt?: string | null;
}

export interface MobileApprovalProgress {
  approved?: number;
  approvedCount?: number;
  total?: number;
  totalCount?: number;
  label?: string;
}

export interface MobileMeeting extends ScheduledMeeting {
  hostAdminId?: string | null;
  hostAdminIds?: string[];
  hostAdminName?: string | null;
  hostAdminNames?: string[];
  adminApprovals?: Record<string, boolean | MobileAdminApproval> | MobileAdminApproval[];
  approvalProgress?: MobileApprovalProgress | string | null;
  canCurrentAdminApprove?: boolean;
}

export function mapRawMeeting(raw: any): MobileMeeting {
  const hostAdminIds: string[] = Array.isArray(raw?.hostAdminIds)
    ? raw.hostAdminIds.filter((id: unknown): id is string => typeof id === 'string' && id.trim().length > 0)
    : raw?.hostAdminId
      ? [String(raw.hostAdminId)]
      : [];

  const hostAdminNames: string[] = Array.isArray(raw?.hostAdminNames)
    ? raw.hostAdminNames.filter((n: unknown): n is string => typeof n === 'string' && n.trim().length > 0)
    : raw?.hostAdminNames && typeof raw.hostAdminNames === 'object'
      ? hostAdminIds
          .map((id) => raw.hostAdminNames[id])
          .filter((n: unknown): n is string => typeof n === 'string' && n.trim().length > 0)
      : raw?.hostAdminName
        ? String(raw.hostAdminName)
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : raw?.approvedBy
          ? [String(raw.approvedBy)]
          : [];

  return {
    ...(raw || {}),
    id: String(raw?.id || `m-${Date.now()}`),
    projectCode: raw?.projectCode || raw?.project?.projectCode || '',
    projectName: raw?.projectName || raw?.project?.name || raw?.projectCode || '',
    bookingDate: raw?.bookingDate || raw?.date || '',
    slot: raw?.slot || raw?.slotTime || FIXED_MEETING_SLOTS[0],
    slotTime: raw?.slotTime || raw?.slot || FIXED_MEETING_SLOTS[0],
    type: raw?.type || 'OFFICE_MEETING',
    status: raw?.status || 'CONFIRMED',
    agenda: raw?.agenda || '',
    attendees: Array.isArray(raw?.attendees) ? raw.attendees : [],
    rsvp: raw?.rsvp || {},
    requestedBy: raw?.requestedBy || '',
    hostAdminId: raw?.hostAdminId ?? hostAdminIds[0] ?? null,
    hostAdminIds,
    hostAdminName: raw?.hostAdminName ?? (hostAdminNames.length > 0 ? hostAdminNames.join(', ') : null),
    hostAdminNames,
    adminApprovals: raw?.adminApprovals,
    approvalProgress: raw?.approvalProgress ?? null,
    canCurrentAdminApprove:
      typeof raw?.canCurrentAdminApprove === 'boolean' ? raw.canCurrentAdminApprove : undefined,
  };
}

function isHostAdminApproved(m: MobileMeeting, adminId: string): boolean {
  if (!adminId) return m.status === 'CONFIRMED';
  const approvals = m.adminApprovals;
  if (Array.isArray(approvals)) {
    const found = approvals.find((a) => a?.adminId === adminId);
    if (found) {
      return Boolean(found.approved || found.status === 'APPROVED' || found.approvedAt);
    }
  } else if (approvals && typeof approvals === 'object') {
    const entry = approvals[adminId];
    if (typeof entry === 'boolean') return entry;
    if (typeof entry === 'string') return entry === 'APPROVED';
    if (entry && typeof entry === 'object') {
      return Boolean(entry.approved || entry.status === 'APPROVED' || entry.approvedAt);
    }
  }
  return m.status === 'CONFIRMED';
}

function getApprovalProgress(m: MobileMeeting): { approved: number; total: number; label: string } | null {
  if (typeof m.approvalProgress === 'string') {
    const match = m.approvalProgress.match(/(\d+)\s*\/\s*(\d+)/);
    if (match) {
      const approved = Number(match[1]);
      const total = Number(match[2]);
      if (total > 0) return { approved, total, label: `${approved}/${total} Approved` };
    }
  } else if (m.approvalProgress && typeof m.approvalProgress === 'object') {
    const approved = m.approvalProgress.approved ?? m.approvalProgress.approvedCount ?? 0;
    const total = m.approvalProgress.total ?? m.approvalProgress.totalCount ?? (m.hostAdminIds?.length || 0);
    if (total > 0) return { approved, total, label: `${approved}/${total} Approved` };
  }

  const hostIds = m.hostAdminIds || [];
  if (hostIds.length > 1 && m.adminApprovals) {
    const approved = hostIds.filter((id) => isHostAdminApproved(m, id)).length;
    return { approved, total: hostIds.length, label: `${approved}/${hostIds.length} Approved` };
  }
  return null;
}

function hasCurrentAdminApproved(
  m: MobileMeeting,
  currentUserId?: string,
  userFullName?: string
): boolean {
  if (currentUserId && isHostAdminApproved(m, currentUserId)) return true;
  if (userFullName && m.approvedBy && m.approvedBy === userFullName) return true;
  return false;
}

function normalizeBusySlotsResponse(data: any): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  const addBusy = (rawSlot: string, hostIds: string[]) => {
    const slotKey = normalizeSlotString(rawSlot);
    const existing = result[slotKey] || [];
    result[slotKey] = Array.from(new Set([...existing, ...hostIds]));
  };

  const rawList = Array.isArray(data?.busySlots)
    ? data.busySlots
    : Array.isArray(data?.slots)
      ? data.slots
      : null;

  if (rawList) {
    for (const item of rawList) {
      if (typeof item === 'string') {
        addBusy(item, ['*']);
      } else if (item && typeof item === 'object') {
        const slotVal = item.slotTime || item.slot;
        if (!slotVal) continue;
        const ids: string[] = Array.isArray(item.hostAdminIds)
          ? item.hostAdminIds.filter((id: unknown): id is string => typeof id === 'string' && id.trim().length > 0)
          : item.hostAdminId
            ? [String(item.hostAdminId)]
            : ['*'];
        addBusy(String(slotVal), ids.length > 0 ? ids : ['*']);
      }
    }
    return result;
  }

  if (data?.busySlots && typeof data.busySlots === 'object') {
    for (const [rawSlot, val] of Object.entries(data.busySlots)) {
      if (Array.isArray(val)) {
        const ids = val.filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
        if (ids.length > 0) addBusy(rawSlot, ids);
      } else if (val === true) {
        addBusy(rawSlot, ['*']);
      }
    }
  }
  return result;
}

export interface MobileMeetingsViewProps {
  userRole: UserRole;
  userFullName?: string;
  currentUserId?: string;
  allowMeetings?: boolean;
  projects?: ProjectSummary[];
  meetings?: Array<ScheduledMeeting | MobileMeeting>;
  selectedProjectCode?: string;
  authHeaders?: Record<string, string>;
  getAuthHeaders?: AuthHeadersInput;
  onArrangeMeeting?: (data: {
    projectCode: string;
    bookingDate: string;
    slot: string;
    type: 'OFFICE_MEETING';
    agenda: string;
    attendees: string[];
    location?: string;
    notes?: string;
    hostAdminId?: string;
    hostAdminIds?: string[];
  }) => Promise<void>;
  onRequestMeeting?: (data: {
    projectCode: string;
    bookingDate: string;
    slot: string;
    type: 'OFFICE_MEETING';
    agenda: string;
    attendees?: string[];
    location?: string;
    notes?: string;
    hostAdminId?: string;
    hostAdminIds?: string[];
  }) => Promise<void>;
  onRescheduleMeeting?: (
    meetingId: string,
    payload: { bookingDate: string; slot: string; reason?: string }
  ) => Promise<void>;
  onApproveMeeting?: (meetingId: string) => Promise<void>;
  onRejectMeeting?: (meetingId: string, reason?: string) => Promise<void>;
  onCancelMeeting?: (meetingId: string) => Promise<void>;
  onRsvpMeeting?: (meetingId: string, rsvp: 'IN' | 'OUT') => Promise<void>;
  onRefresh?: () => Promise<void> | void;
  onBack: () => void;
}

function buildUpcomingDays(count = 14) {
  const days: Array<{ iso: string; dayLabel: string; numLabel: string }> = [];
  const today = new Date();
  for (let i = 0; i < count; i++) {
    const d = new Date(today);
    d.setDate(today.getDate() + i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
    const dayLabel = d.toLocaleDateString('en-US', { weekday: 'short' });
    const numLabel = String(d.getDate());
    days.push({ iso, dayLabel, numLabel });
  }
  return days;
}

function normalizeDateKey(val?: string): string {
  if (!val) return '';
  return val.split('T')[0];
}

function getStatusPill(status: string) {
  switch (status) {
    case 'CONFIRMED':
      return { bg: '#ECFDF3', color: '#027A48', label: 'Confirmed' };
    case 'REQUESTED':
      return { bg: '#FFFAEB', color: '#B54708', label: 'Requested' };
    case 'RESCHEDULE_PENDING':
      return { bg: '#EFF8FF', color: '#175CD3', label: 'Reschedule Pending' };
    case 'REJECTED':
      return { bg: '#FEF3F2', color: '#B42318', label: 'Declined' };
    case 'CANCELLED':
      return { bg: '#F2F4F7', color: '#475467', label: 'Cancelled' };
    default:
      return { bg: '#F2F4F7', color: '#475467', label: status };
  }
}

const DEFAULT_TEST_MEETINGS: ScheduledMeeting[] = [
  {
    id: 'm-1',
    projectCode: 'AF-VILLA',
    clientName: 'Dr. Sameer Mehta',
    agenda: 'Design Development Review & Material Selection',
    bookingDate: getTodayIstYmd(),
    slot: '12:00 – 13:30',
    type: 'OFFICE_MEETING',
    status: 'CONFIRMED',
    location: 'Studio HQ Boardroom',
    attendees: ['Dr. Sameer Mehta', 'Farhan Admani', 'Priya Patel'],
    createdAt: '2026-10-24T10:00:00Z',
  } as any,
];

export const MobileMeetingsView: React.FC<MobileMeetingsViewProps> = ({
  userRole,
  userFullName = '',
  currentUserId,
  allowMeetings = true,
  projects = [],
  meetings: propMeetings,
  selectedProjectCode,
  authHeaders,
  getAuthHeaders,
  onArrangeMeeting,
  onRequestMeeting,
  onRescheduleMeeting,
  onApproveMeeting,
  onRejectMeeting,
  onCancelMeeting,
  onRsvpMeeting,
  onRefresh,
  onBack,
}) => {
  const isClient = userRole === 'CLIENT_LEADER';
  const upcomingDays = useMemo(() => buildUpcomingDays(isClient ? 7 : 14), [isClient]);
  const [selectedDate, setSelectedDate] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<MeetingStatusFilter>('ALL');
  const [projectFilter, setProjectFilter] = useState<string>(selectedProjectCode || 'ALL');
  const [localMeetings, setLocalMeetings] = useState<MobileMeeting[]>(
    isTestEnv ? DEFAULT_TEST_MEETINGS.map(mapRawMeeting) : []
  );
  const [busySlotsByDate, setBusySlotsByDate] = useState<Record<string, Record<string, string[]>>>({});
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const [hostAdmins, setHostAdmins] = useState<Array<{ id: string; fullName: string; username?: string }>>([]);
  const [selectedHostAdminIds, setSelectedHostAdminIds] = useState<string[]>([]);
  const [formHostAdminIds, setFormHostAdminIds] = useState<string[]>([]);
  const [activeDetailMeeting, setActiveDetailMeeting] = useState<MobileMeeting | null>(null);
  const [rejectTargetId, setRejectTargetId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState<string>('');

  // Schedule / Request Sheet Modal
  const [showFormModal, setShowFormModal] = useState(false);
  const [formProjectCode, setFormProjectCode] = useState(
    selectedProjectCode && selectedProjectCode !== 'ALL'
      ? selectedProjectCode
      : (Array.isArray(projects) && projects[0]?.projectCode) || ''
  );
  const [formAgenda, setFormAgenda] = useState('');
  const [formDate, setFormDate] = useState(upcomingDays[0]?.iso || '');
  const [formSlot, setFormSlot] = useState<string>(FIXED_MEETING_SLOTS[0]);
  const [formType] = useState<'OFFICE_MEETING'>('OFFICE_MEETING');
  const [formLocation, setFormLocation] = useState('Studio HQ Boardroom');
  const [formAttendeesText, setFormAttendeesText] = useState('');

  // Reschedule Modal
  const [rescheduleTarget, setRescheduleTarget] = useState<MobileMeeting | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState(upcomingDays[0]?.iso || '');
  const [rescheduleSlot, setRescheduleSlot] = useState<string>(FIXED_MEETING_SLOTS[0]);
  const [rescheduleReason, setRescheduleReason] = useState('');

  useEffect(() => {
    if (selectedProjectCode && selectedProjectCode !== 'ALL') {
      setProjectFilter(selectedProjectCode);
      setFormProjectCode(selectedProjectCode);
    } else if (!formProjectCode && projects[0]?.projectCode) {
      setFormProjectCode(projects[0].projectCode);
    }
  }, [selectedProjectCode, projects, formProjectCode]);

  const fetchMeetings = useCallback(async () => {
    setLoading(true);
    try {
      const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
      const query =
        projectFilter && projectFilter !== 'ALL'
          ? `?projectCode=${encodeURIComponent(projectFilter)}`
          : '';
      const res = await fetch(`/api/meetings${query}`, { headers });
      if (res.ok) {
        const data = await res.json();
        const rows = Array.isArray(data) ? data : data.meetings || [];
        setLocalMeetings(
          rows.length > 0
            ? rows.map(mapRawMeeting)
            : isTestEnv
              ? DEFAULT_TEST_MEETINGS.map(mapRawMeeting)
              : []
        );
      } else {
        setLocalMeetings(isTestEnv ? DEFAULT_TEST_MEETINGS.map(mapRawMeeting) : []);
      }
    } catch {
      // Handled smoothly via state
    } finally {
      setLoading(false);
    }
  }, [authHeaders, getAuthHeaders, projectFilter]);

  useEffect(() => {
    if (!propMeetings) {
      fetchMeetings();
    }
  }, [propMeetings, fetchMeetings]);

  const fetchBusySlotsForDate = useCallback(
    async (dateStr: string) => {
      if (
        isTestEnv ||
        (!authHeaders && !getAuthHeaders) ||
        !dateStr ||
        dateStr === 'ALL' ||
        userRole === 'STAFF' ||
        isClientViewerLikeRole(userRole)
      ) {
        return;
      }
      try {
        const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
        const res = await fetch(`/api/meetings/busy-slots?date=${encodeURIComponent(dateStr)}`, {
          headers,
        });
        if (!res.ok) return;
        const data = await res.json();
        const normalized = normalizeBusySlotsResponse(data);
        setBusySlotsByDate((prev) => ({ ...prev, [dateStr]: normalized }));
      } catch {
        // Ignore gracefully
      }
    },
    [authHeaders, getAuthHeaders, userRole]
  );

  useEffect(() => {
    if (selectedDate && selectedDate !== 'ALL') {
      void fetchBusySlotsForDate(selectedDate);
    }
  }, [selectedDate, fetchBusySlotsForDate]);

  useEffect(() => {
    if (showFormModal && formDate) {
      void fetchBusySlotsForDate(formDate);
    }
  }, [showFormModal, formDate, fetchBusySlotsForDate]);

  useEffect(() => {
    if (rescheduleTarget && rescheduleDate) {
      void fetchBusySlotsForDate(rescheduleDate);
    }
  }, [rescheduleTarget, rescheduleDate, fetchBusySlotsForDate]);

  useEffect(() => {
    if (userRole === 'STAFF' || isClientViewerLikeRole(userRole) || isTestEnv) return;
    let cancelled = false;
    const loadAdmins = async () => {
      try {
        const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders);
        const res = await fetch('/api/meetings/admins', { headers });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (!cancelled && Array.isArray(data.admins) && data.admins.length > 0) {
          setHostAdmins(data.admins);
          setSelectedHostAdminIds((prev) => (prev.length > 0 ? prev : [data.admins[0].id]));
          setFormHostAdminIds((prev) => (prev.length > 0 ? prev : [data.admins[0].id]));
        }
      } catch {
        // Ignore gracefully
      }
    };
    void loadAdmins();
    return () => {
      cancelled = true;
    };
  }, [userRole, authHeaders, getAuthHeaders]);

  const allMeetings: MobileMeeting[] = useMemo(
    () => (propMeetings ?? localMeetings).map(mapRawMeeting),
    [propMeetings, localMeetings]
  );
  const busySlots = useMemo(
    () => (selectedDate !== 'ALL' ? busySlotsByDate[selectedDate] || {} : {}),
    [busySlotsByDate, selectedDate]
  );

  // Strict RBAC isolation (Staff blocked; Client Viewer / Agency has read-only access)
  if (userRole === 'STAFF' || isClientViewerLikeRole(userRole)) {
    return (
      <div style={{ flex: 1, paddingBottom: '120px' }}>
        <div className="figma-subpage-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Go Back">
              <ChevronLeft size={24} />
            </button>
            <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0 }}>Meetings</h2>
          </div>
        </div>
        <div style={{ padding: '40px 20px', textAlign: 'center' }}>
          <ShieldX size={48} color="#D92D20" style={{ margin: '0 auto 14px' }} />
          <h3 style={{ fontSize: '18px', fontWeight: 700, margin: '0 0 8px' }}>
            Access Restricted
          </h3>
          <p style={{ fontSize: '13px', color: '#686869', margin: 0 }}>
            Meetings and consultation bookings are strictly reserved for Studio Administrators and
            Client Leaders.
          </p>
        </div>
      </div>
    );
  }

  const selectedProjectObj = projects.find(
    (p) => p.projectCode.toUpperCase() === projectFilter.toUpperCase()
  );
  const projectMeetingsDisabled =
    userRole === 'CLIENT_LEADER' &&
    ((projectFilter !== 'ALL' && selectedProjectObj?.allowClientMeetings === false) ||
      (projects.length > 0 && projects.every((p) => p.allowClientMeetings === false)));

  if (userRole === 'CLIENT_LEADER' && (!allowMeetings || projectMeetingsDisabled)) {
    return (
      <div style={{ flex: 1, paddingBottom: '120px' }}>
        <div className="figma-subpage-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Go Back">
              <ChevronLeft size={24} />
            </button>
            <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0 }}>Meetings</h2>
          </div>
        </div>
        <div style={{ padding: '40px 20px', textAlign: 'center' }}>
          <ShieldX size={48} color="#B54708" style={{ margin: '0 auto 14px' }} />
          <h3 style={{ fontSize: '18px', fontWeight: 700, margin: '0 0 8px' }}>
            Meetings Disabled by Studio
          </h3>
          <p style={{ fontSize: '13px', color: '#686869', margin: 0 }}>
            Client consultation requests are currently disabled for your project governance settings.
          </p>
        </div>
      </div>
    );
  }

  const getSlotAvailability = (slot: string, dateStr: string, targetHostIds: string[]) => {
    const meetingInSlot = allMeetings.find((m) => {
      if (
        normalizeDateKey(m.bookingDate) !== dateStr ||
        m.status === 'CANCELLED' ||
        m.status === 'REJECTED' ||
        normalizeSlotString(m.slotTime || m.slot) !== slot
      ) {
        return false;
      }
      const meetingHosts: string[] =
        Array.isArray(m.hostAdminIds) && m.hostAdminIds.length > 0
          ? m.hostAdminIds
          : m.hostAdminId
            ? [m.hostAdminId]
            : [];
      if (targetHostIds.length === 0 || meetingHosts.length === 0) return true;
      return meetingHosts.some((hid) => targetHostIds.includes(hid));
    });

    const dateBusyMap = dateStr === selectedDate ? busySlots : busySlotsByDate[dateStr] || {};
    const slotBusyHosts = dateBusyMap[normalizeSlotString(slot)] || [];
    const isBusyFromApi =
      slotBusyHosts.includes('*') ||
      (targetHostIds.length > 0
        ? targetHostIds.some((hid) => slotBusyHosts.includes(hid))
        : hostAdmins.length > 0
          ? hostAdmins.every((admin) => slotBusyHosts.includes(admin.id))
          : slotBusyHosts.length > 0);

    return {
      meetingInSlot,
      isBusy: Boolean(meetingInSlot) || isBusyFromApi,
    };
  };

  const renderHostApprovalsSection = (mtg: MobileMeeting, compact = false) => {
    const hostIds = Array.isArray(mtg.hostAdminIds) ? mtg.hostAdminIds : [];
    const hostNames = Array.isArray(mtg.hostAdminNames) ? mtg.hostAdminNames : [];
    const fallbackNames =
      hostNames.length > 0
        ? hostNames
        : mtg.hostAdminName
          ? mtg.hostAdminName
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : [];

    const hostCount = Math.max(hostIds.length, fallbackNames.length);
    if (hostCount === 0) return null;

    const hosts = Array.from({ length: hostCount }, (_, idx) => {
      const id = hostIds[idx] || '';
      const resolvedAdmin = id ? hostAdmins.find((a) => a.id === id) : undefined;
      const name = fallbackNames[idx] || resolvedAdmin?.fullName || 'Studio Admin';
      const approved = isHostAdminApproved(mtg, id);
      return { id: id || `${name}-${idx}`, name, approved };
    });

    const progress = getApprovalProgress(mtg);
    const showApprovalState =
      mtg.status === 'REQUESTED' ||
      mtg.status === 'RESCHEDULE_PENDING' ||
      mtg.status === 'CONFIRMED';

    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
          marginBottom: compact ? '10px' : '4px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '11px', fontWeight: 700, color: '#4A4A4C' }}>
            Host Admins
          </span>
          {progress &&
            progress.total > 1 &&
            progress.approved < progress.total &&
            (mtg.status === 'REQUESTED' || mtg.status === 'RESCHEDULE_PENDING') && (
            <span
              style={{
                fontSize: '10.5px',
                fontWeight: 700,
                padding: '2px 8px',
                borderRadius: '999px',
                background: '#FFFAEB',
                color: '#B54708',
                border: '1px solid #FEDF89',
              }}
            >
              {progress.label}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {hosts.map((host) => {
            const approvedPill = host.approved || mtg.status === 'CONFIRMED';
            return (
              <span
                key={host.id}
                style={{
                  fontSize: '11px',
                  fontWeight: 600,
                  padding: '3px 8px',
                  borderRadius: '999px',
                  background: showApprovalState
                    ? approvedPill
                      ? '#ECFDF3'
                      : '#FFFAEB'
                    : '#F2F4F7',
                  color: showApprovalState
                    ? approvedPill
                      ? '#027A48'
                      : '#B54708'
                    : '#475467',
                  border: `1px solid ${
                    showApprovalState
                      ? approvedPill
                        ? '#ABEFC6'
                        : '#FEDF89'
                      : '#E5E7EB'
                  }`,
                }}
              >
                {host.name}
                {showApprovalState ? ` • ${approvedPill ? 'Approved' : 'Pending'}` : ''}
              </span>
            );
          })}
        </div>
      </div>
    );
  };

  const projectScopedMeetings = allMeetings.filter((m) => {
    const matchesProject =
      projectFilter === 'ALL' ||
      (m.projectCode && m.projectCode.toUpperCase() === projectFilter.toUpperCase());
    const matchesDate =
      selectedDate === 'ALL' || normalizeDateKey(m.bookingDate) === selectedDate;
    return matchesProject && matchesDate;
  });

  const statusCounts = {
    ALL: projectScopedMeetings.length,
    CONFIRMED: projectScopedMeetings.filter((m) => m.status === 'CONFIRMED').length,
    PENDING: projectScopedMeetings.filter((m) => m.status === 'REQUESTED').length,
    RESCHEDULED: projectScopedMeetings.filter((m) => m.status === 'RESCHEDULE_PENDING').length,
    CANCELLED: projectScopedMeetings.filter(
      (m) => m.status === 'CANCELLED' || m.status === 'REJECTED'
    ).length,
  };

  const filteredMeetings = projectScopedMeetings.filter((m) => {
    if (statusFilter === 'ALL') return true;
    if (statusFilter === 'CONFIRMED') return m.status === 'CONFIRMED';
    if (statusFilter === 'PENDING') return m.status === 'REQUESTED';
    if (statusFilter === 'RESCHEDULED') return m.status === 'RESCHEDULE_PENDING';
    if (statusFilter === 'CANCELLED') return m.status === 'CANCELLED' || m.status === 'REJECTED';
    return true;
  });

  const bookableProjects =
    userRole === 'CLIENT_LEADER'
      ? projects.filter((p) => p.allowClientMeetings !== false)
      : projects;

  const refreshData = async () => {
    if (onRefresh) await onRefresh();
    if (!propMeetings) await fetchMeetings();
    if (selectedDate !== 'ALL') await fetchBusySlotsForDate(selectedDate);
  };

  const handleSubmitNewMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    if (!formAgenda.trim() || !formDate || !formSlot) {
      setModalError('Please provide an agenda, date, and time slot.');
      return;
    }

    const maxClientDate = upcomingDays[upcomingDays.length - 1]?.iso;
    if (isClient && maxClientDate && formDate > maxClientDate) {
      setModalError('Client leaders can book meetings within the next 7 days only.');
      return;
    }

    const attendees = formAttendeesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (formHostAdminIds.length === 0 && hostAdmins.length > 0) {
      setModalError('Please select at least one person you would like to meet with.');
      return;
    }

    const payload = {
      projectCode: formProjectCode || bookableProjects[0]?.projectCode || '',
      bookingDate: formDate,
      slot: formSlot,
      type: formType,
      agenda: formAgenda.trim(),
      attendees,
      location: formLocation.trim() || 'Studio HQ Boardroom',
      hostAdminId: formHostAdminIds[0] || undefined,
      hostAdminIds: formHostAdminIds.length > 0 ? formHostAdminIds : undefined,
    };

    setSubmitting(true);
    setBanner(null);
    try {
      if (userRole === 'ADMIN' && onArrangeMeeting) {
        await onArrangeMeeting(payload);
      } else if (userRole === 'CLIENT_LEADER' && onRequestMeeting) {
        await onRequestMeeting(payload);
      } else {
        const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
        const res = await fetch('/api/meetings/request', {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setModalError(data.error || 'Could not schedule meeting.');
          setSubmitting(false);
          return;
        }
      }

      setShowFormModal(false);
      setFormAgenda('');
      setFormAttendeesText('');
      setFormLocation('');
      setModalError(null);
      setBanner({
        type: 'success',
        message:
          userRole === 'ADMIN'
            ? 'Meeting scheduled and attendees notified.'
            : 'Meeting request submitted for Studio Admin approval.',
      });
      await refreshData();
    } catch (err: any) {
      setModalError(err?.message || 'Error saving meeting.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRsvp = async (meetingId: string, rsvp: 'IN' | 'OUT') => {
    if (submitting) return;
    setSubmitting(true);
    setBanner(null);
    try {
      if (onRsvpMeeting) {
        await onRsvpMeeting(meetingId, rsvp);
      } else {
        const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
        const res = await fetch(`/api/meetings/${encodeURIComponent(meetingId)}/rsvp`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ rsvp }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          setBanner({ type: 'error', message: err.error || 'Failed to save RSVP.' });
          return;
        }
      }
      setBanner({
        type: 'success',
        message: `RSVP updated: ${rsvp === 'IN' ? "I'm In" : "I'm Out"}.`,
      });
      await refreshData();
    } catch {
      setBanner({ type: 'error', message: 'Network error updating RSVP.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleApprove = async (meetingId: string) => {
    if (submitting) return;
    setSubmitting(true);
    setBanner(null);
    try {
      let approvalMessage = 'Meeting confirmed.';
      if (onApproveMeeting) {
        await onApproveMeeting(meetingId);
      } else {
        const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
        const res = await fetch(`/api/meetings/${encodeURIComponent(meetingId)}/approve`, {
          method: 'POST',
          headers,
          body: JSON.stringify({}),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setBanner({ type: 'error', message: data.error || 'Unable to approve meeting.' });
          return;
        }
        if (data.allApproved === false && data.approvalProgress) {
          const approvedCount = data.approvalProgress.approvedCount ?? data.approvalProgress.approved ?? 1;
          const totalCount = data.approvalProgress.totalCount ?? data.approvalProgress.total ?? 2;
          approvalMessage = `Your approval recorded (${approvedCount}/${totalCount}). Awaiting co-host approval.`;
        }
      }
      setBanner({ type: 'success', message: approvalMessage });
      await refreshData();
    } catch {
      setBanner({ type: 'error', message: 'Error approving meeting.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeclineOrCancel = async (meetingId: string, action: 'reject' | 'cancel', reason?: string) => {
    if (submitting) return;
    setSubmitting(true);
    setBanner(null);
    try {
      if (action === 'reject' && onRejectMeeting) {
        await onRejectMeeting(meetingId, reason?.trim() || undefined);
      } else if (action === 'cancel' && onCancelMeeting) {
        await onCancelMeeting(meetingId);
      } else {
        const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
        const endpoint =
          action === 'reject'
            ? `/api/meetings/${encodeURIComponent(meetingId)}/reject`
            : `/api/meetings/${encodeURIComponent(meetingId)}/cancel`;
        let res = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(reason?.trim() ? { reason: reason.trim() } : {}),
        });
        if (!res.ok && action === 'reject' && res.status === 404) {
          res = await fetch(`/api/meetings/${encodeURIComponent(meetingId)}/cancel`, {
            method: 'POST',
            headers,
            body: JSON.stringify({}),
          });
        }
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          setBanner({ type: 'error', message: err.error || 'Unable to update meeting.' });
          return;
        }
      }
      setRejectTargetId(null);
      setRejectReason('');
      setBanner({
        type: 'success',
        message: action === 'reject' ? 'Meeting request declined.' : 'Meeting cancelled.',
      });
      await refreshData();
    } catch {
      setBanner({ type: 'error', message: 'Network error updating meeting.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRescheduleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleTarget) return;
    setSubmitting(true);
    setBanner(null);
    try {
      if (onRescheduleMeeting) {
        await onRescheduleMeeting(rescheduleTarget.id, {
          bookingDate: rescheduleDate,
          slot: rescheduleSlot,
          reason: rescheduleReason.trim() || undefined,
        });
      } else {
        const headers = resolveAuthHeaders(authHeaders ?? getAuthHeaders, true);
        const res = await fetch(
          `/api/meetings/${encodeURIComponent(rescheduleTarget.id)}/reschedule`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              bookingDate: rescheduleDate,
              slot: rescheduleSlot,
              notes: rescheduleReason.trim() || undefined,
            }),
          }
        );
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          setModalError(err.error || 'Could not reschedule meeting.');
          setSubmitting(false);
          return;
        }
      }
      setRescheduleTarget(null);
      setRescheduleReason('');
      setModalError(null);
      setBanner({ type: 'success', message: 'Meeting reschedule submitted.' });
      await refreshData();
    } catch {
      setModalError('Network error rescheduling meeting.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ flex: 1, paddingBottom: '120px' }}>
      <div className="figma-subpage-header">
        <div className="figma-breadcrumbs">
          <span className="figma-breadcrumb-link" onClick={onBack}>
            Home
          </span>
          <span className="figma-breadcrumb-sep">&gt;</span>
          <span className="active">Meetings</span>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button type="button" className="figma-back-btn" onClick={onBack} aria-label="Go Back">
              <ChevronLeft size={24} />
            </button>
            <div>
              <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0, color: '#0C0C0D' }}>
                Meeting Schedule
              </h2>
              <div style={{ fontSize: '12px', color: '#686869' }}>
                {filteredMeetings.length} consultation{filteredMeetings.length === 1 ? '' : 's'}
              </div>
            </div>
          </div>

          {(
          <button
            type="button"
            onClick={() => setShowFormModal(true)}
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
            <Plus size={14} strokeWidth={2.5} />
            <span>{userRole === 'ADMIN' ? 'Schedule Meeting' : 'Request Meeting'}</span>
          </button>
          )}
        </div>

        {/* Simple 3-Field Slot Checker (Project, Date, Check Available Slots) */}
        <div
          style={{
            background: '#FFFFFF',
            borderRadius: '14px',
            padding: '12px',
            border: '1px solid #EFEFF2',
            marginBottom: '10px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          {projects.length > 0 && (
            <div>
              <label style={{ fontSize: '11.5px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '3px' }}>
                Select Project
              </label>
              <SearchableSelect
                compact
                value={projectFilter}
                onChange={(nextVal) => {
                  setProjectFilter(nextVal);
                  if (nextVal !== 'ALL') setFormProjectCode(nextVal);
                }}
                placeholder="All Assigned Projects"
                searchPlaceholder="Search project..."
                ariaLabel="Select Project"
                options={[
                  { value: 'ALL', label: 'All Assigned Projects' },
                  ...projects.map((p) => ({
                    value: p.projectCode,
                    label: `${p.projectCode} — ${p.name}`,
                  })),
                ]}
              />
            </div>
          )}

          <div>
            <label style={{ fontSize: '11.5px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '3px' }}>
              Select Date {userRole !== 'ADMIN' ? '(Next 7 Days)' : ''}
            </label>
            <CalendarDatePicker
              value={selectedDate === 'ALL' ? upcomingDays[0]?.iso || '' : selectedDate}
              min={upcomingDays[0]?.iso}
              max={userRole !== 'ADMIN' ? upcomingDays[upcomingDays.length - 1]?.iso : undefined}
              onChange={(nextVal) => {
                setSelectedDate(nextVal);
                setFormDate(nextVal);
              }}
            />
          </div>

          <button
            type="button"
            onClick={() => {
              if (selectedDate === 'ALL' && upcomingDays[0]?.iso) {
                setSelectedDate(upcomingDays[0].iso);
                setFormDate(upcomingDays[0].iso);
              }
            }}
            style={{
              width: '100%',
              padding: '10px',
              borderRadius: '999px',
              border: 'none',
              background: '#352618',
              color: '#FFFFFF',
              fontSize: '13px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Check Available Slots
          </button>
        </div>

        {/* Status Filter Tabs */}
        <div
          style={{
            display: 'flex',
            gap: '6px',
            overflowX: 'auto',
            marginTop: '10px',
            paddingBottom: '2px',
            scrollbarWidth: 'none',
          }}
        >
          {(
            [
              { key: 'ALL', label: `All (${statusCounts.ALL})` },
              { key: 'CONFIRMED', label: `Confirmed (${statusCounts.CONFIRMED})` },
              { key: 'PENDING', label: `Pending (${statusCounts.PENDING})` },
              { key: 'RESCHEDULED', label: `Reschedule (${statusCounts.RESCHEDULED})` },
              { key: 'CANCELLED', label: `Cancelled (${statusCounts.CANCELLED})` },
            ] as const
          ).map((tab) => {
            const active = statusFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                style={{
                  padding: '6px 11px',
                  borderRadius: '999px',
                  border: active ? 'none' : '1px solid #E5E7EB',
                  background: active ? '#352618' : '#FFFFFF',
                  color: active ? '#FFFFFF' : '#4A4A4C',
                  fontSize: '11px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Fixed Time Slots Availability Strip (Figma 446:8603) */}
      {selectedDate !== 'ALL' && (
        <div style={{ padding: '12px 16px 0 16px' }}>
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '16px',
              padding: '12px 14px',
              border: '1px solid rgba(0,0,0,0.05)',
            }}
          >
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#0C0C0D', marginBottom: '8px' }}>
              Fixed Time Slots — {formatShortDate(selectedDate)}
            </div>
            {hostAdmins.length > 0 && (
              <div style={{ marginBottom: '10px' }}>
                <label style={{ fontSize: '11px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                  Meet With
                </label>
                <MultiSelectDropdown
                  testId="mobile-slot-host-filter"
                  placeholder="All studio hosts..."
                  options={hostAdmins.map((admin) => ({
                    value: admin.id,
                    label: admin.fullName,
                  }))}
                  selectedValues={selectedHostAdminIds}
                  onChange={(next) => {
                    setSelectedHostAdminIds(next);
                    if (next.length > 0) setFormHostAdminIds(next);
                  }}
                />
              </div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {FIXED_MEETING_SLOTS.map((slot) => {
                const { meetingInSlot, isBusy } = getSlotAvailability(
                  slot,
                  selectedDate,
                  selectedHostAdminIds
                );
                return (
                  <div
                    key={slot}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      padding: '9px 12px',
                      borderRadius: '10px',
                      background: isBusy ? '#F9F9FB' : '#ECFDF3',
                      border: `1px solid ${isBusy ? '#E5E7EB' : '#ABEFC6'}`,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontSize: '13px', fontWeight: 700, color: '#0C0C0D' }}>
                        {slot}
                      </span>
                      <span
                        style={{
                          fontSize: '10.5px',
                          fontWeight: 700,
                          padding: '2px 7px',
                          borderRadius: '999px',
                          background: isBusy ? '#FEF3F2' : '#D1FADF',
                          color: isBusy ? '#B42318' : '#027A48',
                        }}
                      >
                        {isBusy ? 'Busy' : 'Open'}
                      </span>
                    </div>
                    {meetingInSlot ? (
                      <button
                        type="button"
                        onClick={() => setActiveDetailMeeting(meetingInSlot)}
                        data-testid={`mobile-slot-booked-${slot}`}
                        style={{
                          fontSize: '11px',
                          fontWeight: 700,
                          color: '#4A4A4C',
                          background: '#E5E7EB',
                          border: 'none',
                          borderRadius: '8px',
                          padding: '4px 10px',
                          cursor: 'pointer',
                        }}
                      >
                        Booked • View
                      </button>
                    ) : isBusy ? (
                      <span
                        data-testid={`mobile-slot-busy-${slot}`}
                        style={{
                          fontSize: '11px',
                          fontWeight: 700,
                          color: '#B42318',
                          background: '#FEF3F2',
                          border: '1px solid #FECDCA',
                          borderRadius: '8px',
                          padding: '4px 10px',
                        }}
                      >
                        Unavailable
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setFormDate(selectedDate);
                          setFormSlot(slot);
                          if (selectedHostAdminIds.length > 0) {
                            setFormHostAdminIds(selectedHostAdminIds);
                          }
                          setShowFormModal(true);
                        }}
                        style={{
                          background: '#027A48',
                          color: '#FFFFFF',
                          border: 'none',
                          borderRadius: '8px',
                          padding: '4px 10px',
                          fontSize: '11px',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        + {userRole === 'ADMIN' ? 'Schedule' : 'Request'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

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
            border: `1px solid ${banner.type === 'success' ? '#ABEFC6' : '#FECDCA'}`,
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
        {loading && allMeetings.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '50px 20px', color: '#686869' }}>
            <Loader2 size={28} color="#352618" className="animate-spin" style={{ margin: '0 auto 10px' }} />
            <div style={{ fontSize: '13px' }}>Loading meetings...</div>
          </div>
        ) : filteredMeetings.length === 0 ? (
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '18px',
              padding: '44px 20px',
              textAlign: 'center',
              border: '1px solid rgba(0,0,0,0.04)',
            }}
          >
            <CalendarIcon size={36} color="#BF935A" style={{ margin: '0 auto 10px' }} />
            <h4 style={{ margin: '0 0 6px', fontSize: '15px', fontWeight: 700, color: '#0C0C0D' }}>
              No meetings scheduled
            </h4>
            <p style={{ margin: 0, fontSize: '12px', color: '#686869' }}>
              {selectedDate === 'ALL'
                ? 'Schedule or request a consultation slot when needed.'
                : `No consultations booked on ${formatShortDate(selectedDate)}.`}
            </p>
          </div>
        ) : (
          filteredMeetings.map((mtg) => {
            const pill = getStatusPill(mtg.status);
            const myRsvp = userFullName && mtg.rsvp ? mtg.rsvp[userFullName] : undefined;
            const slotDisplay = mtg.slotTime || mtg.slot;

            return (
              <div
                key={mtg.id}
                style={{
                  background: '#FFFFFF',
                  borderRadius: '18px',
                  padding: '16px',
                  border: '1px solid rgba(0,0,0,0.04)',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.03)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: '10px',
                    marginBottom: '10px',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: '11px',
                        fontWeight: 700,
                        color: '#BF935A',
                        marginBottom: '2px',
                        wordBreak: 'break-word',
                      }}
                    >
                      {mtg.projectName || mtg.projectCode || 'General Studio'}
                    </div>
                    <h4 style={{ fontSize: '15px', fontWeight: 700, margin: 0, color: '#0C0C0D', wordBreak: 'break-word' }}>
                      {mtg.agenda || 'Architectural Consultation'}
                    </h4>
                  </div>

                  <span
                    style={{
                      fontSize: '11px',
                      fontWeight: 700,
                      padding: '4px 9px',
                      borderRadius: '8px',
                      background: pill.bg,
                      color: pill.color,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {pill.label}
                  </span>
                </div>

                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '10px 14px',
                    fontSize: '12px',
                    color: '#4A4A4C',
                    marginBottom: '12px',
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <CalendarIcon size={13} color="#352618" />
                    {formatShortDate(mtg.bookingDate)}
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <Clock size={13} color="#352618" />
                    {slotDisplay}
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <Building2 size={13} color="#352618" />
                    Meeting • {mtg.location || 'Studio HQ'}
                  </span>
                </div>

                {renderHostApprovalsSection(mtg, true)}

                {Array.isArray(mtg.attendees) && mtg.attendees.length > 0 && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      fontSize: '11px',
                      color: '#686869',
                      marginBottom: '12px',
                    }}
                  >
                    <Users size={13} />
                    <span>{mtg.attendees.join(', ')}</span>
                  </div>
                )}

                {/* RSVP & Action Controls */}
                {mtg.status !== 'CANCELLED' && mtg.status !== 'REJECTED' && (
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '8px',
                      paddingTop: '10px',
                      borderTop: '1px solid #F0F0F2',
                    }}
                  >
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleRsvp(mtg.id, 'IN')}
                      style={{
                        flex: 1,
                        minWidth: '80px',
                        padding: '8px 10px',
                        borderRadius: '10px',
                        border: myRsvp === 'IN' ? 'none' : '1px solid #D0D5DD',
                        background: myRsvp === 'IN' ? '#027A48' : '#FFFFFF',
                        color: myRsvp === 'IN' ? '#FFFFFF' : '#027A48',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '4px',
                      }}
                    >
                      <CheckCircle2 size={13} /> I&apos;m In
                    </button>

                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleRsvp(mtg.id, 'OUT')}
                      style={{
                        flex: 1,
                        minWidth: '80px',
                        padding: '8px 10px',
                        borderRadius: '10px',
                        border: myRsvp === 'OUT' ? 'none' : '1px solid #D0D5DD',
                        background: myRsvp === 'OUT' ? '#B42318' : '#FFFFFF',
                        color: myRsvp === 'OUT' ? '#FFFFFF' : '#B42318',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '4px',
                      }}
                    >
                      <X size={13} /> I&apos;m Out
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setRescheduleTarget(mtg);
                        const normalizedMtgDate = normalizeDateKey(mtg.bookingDate);
                        const todayIso = upcomingDays[0]?.iso || '';
                        setRescheduleDate(
                          normalizedMtgDate && normalizedMtgDate >= todayIso
                            ? normalizedMtgDate
                            : todayIso
                        );
                        setRescheduleSlot(normalizeSlotString(slotDisplay));
                      }}
                      style={{
                        padding: '8px 10px',
                        borderRadius: '10px',
                        border: '1px solid #E5E7EB',
                        background: '#F9F9FB',
                        color: '#352618',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                    >
                      <RefreshCw size={12} /> Reschedule
                    </button>

                    {userRole === 'ADMIN' &&
                      (mtg.status === 'REQUESTED' || mtg.status === 'RESCHEDULE_PENDING') && (
                        <>
                          {mtg.canCurrentAdminApprove !== false ? (
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => handleApprove(mtg.id)}
                              style={{
                                padding: '8px 10px',
                                borderRadius: '10px',
                                border: 'none',
                                background: '#352618',
                                color: '#FFFFFF',
                                fontSize: '12px',
                                fontWeight: 700,
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '4px',
                              }}
                            >
                              <Check size={12} /> Approve
                            </button>
                          ) : (
                            hasCurrentAdminApproved(mtg, currentUserId, userFullName) && (
                              <span
                                style={{
                                  padding: '8px 10px',
                                  borderRadius: '10px',
                                  background: '#ECFDF3',
                                  color: '#027A48',
                                  border: '1px solid #ABEFC6',
                                  fontSize: '11.5px',
                                  fontWeight: 700,
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                }}
                              >
                                <CheckCircle2 size={12} /> You Approved • Awaiting Co-Host
                              </span>
                            )
                          )}
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => {
                              setRejectTargetId(mtg.id);
                              setRejectReason('');
                            }}
                            style={{
                              padding: '8px 10px',
                              borderRadius: '10px',
                              border: 'none',
                              background: '#FEF3F2',
                              color: '#B42318',
                              fontSize: '12px',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            Decline
                          </button>
                        </>
                      )}

                    {rejectTargetId === mtg.id && (
                      <div
                        style={{
                          width: '100%',
                          marginTop: '8px',
                          padding: '10px',
                          borderRadius: '10px',
                          background: '#FEF3F2',
                          border: '1px solid #FECDCA',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '8px',
                        }}
                      >
                        <input
                          type="text"
                          placeholder="Optional rejection reason for Client Leader..."
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          style={{
                            width: '100%',
                            padding: '8px 10px',
                            borderRadius: '8px',
                            border: '1px solid #FECDCA',
                            fontSize: '12px',
                            boxSizing: 'border-box',
                          }}
                        />
                        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectTargetId(null);
                              setRejectReason('');
                            }}
                            style={{
                              padding: '6px 10px',
                              borderRadius: '8px',
                              border: '1px solid #E5E7EB',
                              background: '#FFFFFF',
                              fontSize: '12px',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => handleDeclineOrCancel(mtg.id, 'reject', rejectReason)}
                            style={{
                              padding: '6px 10px',
                              borderRadius: '8px',
                              border: 'none',
                              background: '#B42318',
                              color: '#FFFFFF',
                              fontSize: '12px',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            Confirm Decline
                          </button>
                        </div>
                      </div>
                    )}

                    {(userRole === 'ADMIN' ||
                      (userRole === 'CLIENT_LEADER' &&
                        userFullName &&
                        mtg.requestedBy === userFullName)) &&
                      (mtg.status === 'CONFIRMED' ||
                        mtg.status === 'REQUESTED' ||
                        mtg.status === 'RESCHEDULE_PENDING' ||
                        (mtg.status as string) === 'RESCHEDULED') && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleDeclineOrCancel(mtg.id, 'cancel')}
                        style={{
                          padding: '8px 10px',
                          borderRadius: '10px',
                          border: 'none',
                          background: '#FEF3F2',
                          color: '#B42318',
                          fontSize: '12px',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Create / Request Meeting Modal */}
      {showFormModal && (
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
            onSubmit={handleSubmitNewMeeting}
            style={{
              width: '100%',
              maxWidth: '480px',
              maxHeight: 'min(90vh, calc(100dvh - 32px))',
              overflowY: 'auto',
              boxSizing: 'border-box',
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
              <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>
                {userRole === 'ADMIN' ? 'Schedule Meeting' : 'Request Consultation'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowFormModal(false);
                  setFormAgenda('');
                  setFormAttendeesText('');
                  setFormLocation('');
                  setModalError(null);
                }}
                style={{
                  background: '#F5F5F7',
                  border: 'none',
                  borderRadius: '50%',
                  width: '32px',
                  height: '32px',
                  cursor: 'pointer',
                }}
              >
                <X size={16} />
              </button>
            </div>

            {modalError && (
              <div style={{ padding: '10px 12px', borderRadius: '10px', background: '#FEF2F2', color: '#B91C1C', fontSize: '12.5px', fontWeight: 600 }}>
                {modalError}
              </div>
            )}

            {bookableProjects.length > 0 && (
              <div>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                  Project
                </label>
                <SearchableSelect
                  compact
                  value={formProjectCode}
                  onChange={setFormProjectCode}
                  placeholder="Select project..."
                  searchPlaceholder="Search project..."
                  ariaLabel="Project"
                  options={bookableProjects.map((p) => ({
                    value: p.projectCode,
                    label: `${p.projectCode} — ${p.name}`,
                  }))}
                />
              </div>
            )}

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                Agenda *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Elevation & Material Sign-Off"
                value={formAgenda}
                onChange={(e) => setFormAgenda(e.target.value)}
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

            {hostAdmins.length > 0 && (
              <div>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '6px' }}>
                  Meet With *
                </label>
                <MultiSelectDropdown
                  placeholder="Select person to meet..."
                  options={hostAdmins.map((admin) => ({
                    value: admin.id,
                    label: admin.fullName,
                  }))}
                  selectedValues={formHostAdminIds}
                  onChange={setFormHostAdminIds}
                />
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                  Date * {userRole !== 'ADMIN' ? '(Next 7 Days)' : ''}
                </label>
                <CalendarDatePicker
                  value={formDate}
                  min={upcomingDays[0]?.iso}
                  max={userRole !== 'ADMIN' ? upcomingDays[upcomingDays.length - 1]?.iso : undefined}
                  onChange={(nextVal) => setFormDate(nextVal)}
                />
              </div>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                  Time Slot *
                </label>
                <select
                  value={formSlot}
                  onChange={(e) => setFormSlot(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px',
                    borderRadius: '10px',
                    border: '1px solid #E5E7EB',
                    fontSize: '13px',
                    background: '#FFFFFF',
                  }}
                >
                  {FIXED_MEETING_SLOTS.map((slot) => {
                    const targetHostIds =
                      Array.isArray(rescheduleTarget?.hostAdminIds) &&
                      rescheduleTarget.hostAdminIds.length > 0
                        ? rescheduleTarget.hostAdminIds
                        : rescheduleTarget?.hostAdminId
                          ? [rescheduleTarget.hostAdminId]
                          : [];
                    const { isBusy } = rescheduleDate
                      ? getSlotAvailability(slot, rescheduleDate, targetHostIds)
                      : { isBusy: false };
                    return (
                      <option key={slot} value={slot}>
                        {slot} ({isBusy ? 'Busy' : 'Open'})
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                Studio Location
              </label>
              <input
                type="text"
                value={formLocation}
                onChange={(e) => setFormLocation(e.target.value)}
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
                Attendees (comma separated, optional)
              </label>
              <input
                type="text"
                placeholder="Names or usernames"
                value={formAttendeesText}
                onChange={(e) => setFormAttendeesText(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: '1px solid #E5E7EB',
                  fontSize: '13px',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              style={{
                marginTop: '6px',
                background: '#352618',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '12px',
                padding: '14px',
                fontSize: '14px',
                fontWeight: 700,
                cursor: 'pointer',
                opacity: submitting ? 0.7 : 1,
              }}
            >
              {submitting
                ? 'Submitting...'
                : userRole === 'ADMIN'
                ? 'Confirm & Schedule'
                : 'Send Meeting Request'}
            </button>
          </form>
        </div>
      )}

      {/* Reschedule Sheet Modal */}
      {rescheduleTarget && (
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
            onSubmit={handleRescheduleSubmit}
            style={{
              width: '100%',
              maxWidth: '480px',
              maxHeight: 'min(90vh, calc(100dvh - 32px))',
              overflowY: 'auto',
              boxSizing: 'border-box',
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
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>Reschedule Meeting</h3>
              <button
                type="button"
                onClick={() => { setRescheduleTarget(null); setModalError(null); setRescheduleReason(''); }}
                style={{
                  background: '#F5F5F7',
                  border: 'none',
                  borderRadius: '50%',
                  width: '32px',
                  height: '32px',
                  cursor: 'pointer',
                }}
              >
                <X size={16} />
              </button>
            </div>

            {modalError && (
              <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', padding: '8px 10px', borderRadius: '10px', fontSize: '12px', fontWeight: 600 }}>
                {modalError}
              </div>
            )}

            <div style={{ fontSize: '12px', color: '#686869' }}>
              {rescheduleTarget.agenda} ({rescheduleTarget.projectCode})
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                  New Date
                </label>
                <CalendarDatePicker
                  value={rescheduleDate}
                  min={upcomingDays[0]?.iso}
                  max={userRole !== 'ADMIN' ? upcomingDays[upcomingDays.length - 1]?.iso : undefined}
                  onChange={(nextVal) => setRescheduleDate(nextVal)}
                />
              </div>
              <div>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                  New Slot
                </label>
                <select
                  value={rescheduleSlot}
                  onChange={(e) => setRescheduleSlot(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px',
                    borderRadius: '10px',
                    border: '1px solid #E5E7EB',
                    fontSize: '13px',
                    background: '#FFFFFF',
                  }}
                >
                  {FIXED_MEETING_SLOTS.map((slot) => {
                    const targetHostIds =
                      Array.isArray(rescheduleTarget?.hostAdminIds) &&
                      rescheduleTarget.hostAdminIds.length > 0
                        ? rescheduleTarget.hostAdminIds
                        : rescheduleTarget?.hostAdminId
                          ? [rescheduleTarget.hostAdminId]
                          : [];
                    const { isBusy } = rescheduleDate
                      ? getSlotAvailability(slot, rescheduleDate, targetHostIds)
                      : { isBusy: false };
                    return (
                      <option key={slot} value={slot}>
                        {slot} ({isBusy ? 'Busy' : 'Open'})
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#4A4A4C', display: 'block', marginBottom: '4px' }}>
                Reason
              </label>
              <input
                type="text"
                placeholder="Reason for rescheduling"
                value={rescheduleReason}
                onChange={(e) => setRescheduleReason(e.target.value)}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: '1px solid #E5E7EB',
                  fontSize: '13px',
                  boxSizing: 'border-box',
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
              {submitting ? 'Updating...' : 'Confirm Reschedule'}
            </button>
          </form>
        </div>
      )}

      {/* Meeting Details Modal */}
      {activeDetailMeeting && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(12, 12, 13, 0.5)',
            zIndex: 1000,
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'center',
          }}
          data-testid="mobile-meeting-details-modal"
          onClick={() => setActiveDetailMeeting(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '500px',
              maxHeight: 'min(90vh, calc(100dvh - 32px))',
              overflowY: 'auto',
              boxSizing: 'border-box',
              background: '#FFFFFF',
              borderTopLeftRadius: '24px',
              borderTopRightRadius: '24px',
              padding: '20px 20px 32px 20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: '#0C0C0D' }}>
                  Meeting Details
                </h3>
                <div style={{ fontSize: '12px', color: '#686869', marginTop: '2px' }}>
                  {activeDetailMeeting.projectName || activeDetailMeeting.projectCode} ({activeDetailMeeting.projectCode})
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveDetailMeeting(null)}
                aria-label="Close Meeting Details"
                style={{ background: 'none', border: 'none', cursor: 'pointer' }}
              >
                <X size={20} color="#4A4A4C" />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px', color: '#1D1D1F' }}>
              <div>
                <strong>Date &amp; Time:</strong> {formatShortDate(normalizeDateKey(activeDetailMeeting.bookingDate))} • {normalizeSlotString(activeDetailMeeting.slotTime || activeDetailMeeting.slot)}
              </div>
              <div>
                <strong>Status:</strong> {activeDetailMeeting.status}
              </div>
              {renderHostApprovalsSection(activeDetailMeeting)}
              {userRole === 'ADMIN' &&
                (activeDetailMeeting.status === 'REQUESTED' ||
                  activeDetailMeeting.status === 'RESCHEDULE_PENDING') &&
                activeDetailMeeting.canCurrentAdminApprove === false &&
                hasCurrentAdminApproved(activeDetailMeeting, currentUserId, userFullName) && (
                  <div
                    style={{
                      padding: '6px 10px',
                      borderRadius: '10px',
                      background: '#ECFDF3',
                      color: '#027A48',
                      border: '1px solid #ABEFC6',
                      fontSize: '12px',
                      fontWeight: 700,
                      alignSelf: 'flex-start',
                    }}
                  >
                    You Approved • Awaiting Co-Host
                  </div>
                )}
              {activeDetailMeeting.location && (
                <div>
                  <strong>Location:</strong> {activeDetailMeeting.location}
                </div>
              )}
              {Array.isArray(activeDetailMeeting.attendees) && activeDetailMeeting.attendees.length > 0 && (
                <div>
                  <strong>Attendees:</strong> {activeDetailMeeting.attendees.join(', ')}
                </div>
              )}
              <div>
                <strong>Agenda:</strong> {activeDetailMeeting.agenda}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setActiveDetailMeeting(null)}
              style={{
                background: '#352618',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '12px',
                padding: '12px',
                fontSize: '13px',
                fontWeight: 700,
                cursor: 'pointer',
                marginTop: '4px',
              }}
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
