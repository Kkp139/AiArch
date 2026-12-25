import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { UserRole } from '../../context/AuthContext';
import { isClientViewerLikeRole } from '../../utils/roleLabels';
import type { ProjectSummary } from '../../App';
import { MultiSelectDropdown } from './MultiSelectDropdown';
import { CalendarDatePicker } from './CalendarDatePicker';
import { SearchableSelect } from './SearchableSelect';
import { ToastBanner } from './ToastBanner';
import { AuthHeadersInput, resolveAuthHeaders } from '../mobile/mobileAuth';
import { useRealtimeSync } from '../../hooks/useRealtimeSync';
import { addDaysYmd, formatDateDDMMYYYY, getTodayIstYmd, toIstYmd } from '../../utils/dateFormat';
import {
  Clock,
  Plus,
  CheckCircle2,
  XCircle,
  X,
  MapPin,
  Calendar,
  Building2,
  Users,
  RotateCcw,
  ShieldAlert,
  FileText,
  Info,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Check,
  LayoutGrid,
  List,
  Loader2,
  MoreHorizontal,
  CalendarOff,
  Trash2,
} from 'lucide-react';
import './unified-meetings.css';

export const FIXED_DAILY_SLOTS = [
  { id: 'slot-1', time: '12:00–12:30', label: 'Afternoon Slot' },
  { id: 'slot-2', time: '16:00–16:30', label: 'Evening Slot 1' },
  { id: 'slot-3', time: '18:00–18:30', label: 'Evening Slot 2' },
] as const;

export function normalizeMeetingSlot(slot?: string): string {
  const s = (slot || '').replace(/\s+/g, '');
  if (!s) return '12:00–12:30';
  if (s.includes('12:00') || s === 'SLOT_12_00_13_30' || s === 'SLOT_12_00_12_30') {
    return '12:00–12:30';
  }
  if (s.includes('16:00') || s === 'SLOT_16_00_17_30' || s === 'SLOT_16_00_16_30') {
    return '16:00–16:30';
  }
  if (s.includes('18:00') || s === 'SLOT_18_00_19_30' || s === 'SLOT_18_00_18_30') {
    return '18:00–18:30';
  }
  return (slot || '').trim() || '12:00–12:30';
}

function isWeekendDate(dateStr: string): boolean {
  if (!dateStr) return false;
  const day = new Date(`${dateStr}T12:00:00Z`).getUTCDay();
  return day === 0 || day === 6;
}

export interface ApprovalProgressInfo {
  approvedCount: number;
  totalCount: number;
  pendingAdminIds: string[];
  approvedAdminIds: string[];
}

export interface AdminUnavailabilityItem {
  id: string;
  adminId: string;
  adminName: string;
  date: string;
  slot: string | null;
  slotTime: string;
  reason?: string | null;
  createdAt?: string;
}

export interface ScheduledMeeting {
  id: string;
  projectCode: string;
  projectName: string;
  clientName: string;
  date: string;
  bookingDate?: string;
  slot?: string;
  slotTime: string;
  agenda: string;
  type: 'VIRTUAL' | 'STUDIO';
  rawType?: 'OFFICE_MEETING';
  status: 'CONFIRMED' | 'PENDING_APPROVAL' | 'RESCHEDULED' | 'CANCELLED' | 'REJECTED';
  rawStatus?: string;
  location?: string;
  attendees?: string[];
  requestedBy?: string;
  approvedBy?: string | null;
  hostAdminId?: string | null;
  hostAdminIds?: string[];
  hostAdminName?: string | null;
  hostAdminNames?: Record<string, string> | string[];
  adminApprovals?: Record<string, any> | Array<any>;
  approvalProgress?: ApprovalProgressInfo;
  canCurrentAdminApprove?: boolean;
  meetUrl?: string;
}

export type DesktopMeeting = ScheduledMeeting;
export type MobileMeeting = ScheduledMeeting;

export interface UnifiedMeetingsViewProps {
  userRole?: UserRole;
  userName?: string;
  userFullName?: string;
  currentUserId?: string;
  projectCode?: string;
  selectedProjectCode?: string;
  projects?: ProjectSummary[];
  meetings?: any[];
  allowMeetings?: boolean;
  authHeaders?: Record<string, string>;
  getAuthHeaders?: AuthHeadersInput;
  onRefresh?: () => Promise<void> | void;
  onBack?: () => void;
  onScheduleSuccess?: (meeting: ScheduledMeeting) => void;
  onArrangeMeeting?: (data: any) => Promise<void> | void;
  onRequestMeeting?: (data: any) => Promise<void> | void;
  onRescheduleMeeting?: (id: string, payload: any) => Promise<void> | void;
  onApproveMeeting?: (id: string) => Promise<void> | void;
  onRejectMeeting?: (id: string, reason?: string) => Promise<void> | void;
  onCancelMeeting?: (id: string) => Promise<void> | void;
  onRsvpMeeting?: (id: string, rsvp: 'IN' | 'OUT') => Promise<void> | void;
}

type MeetingFilterTab = 'ALL' | 'PENDING' | 'CONFIRMED' | 'RESCHEDULED' | 'CANCELLED';

const isTestEnv = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';

function formatLocalDateISO(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getWeekDaysForDate(anchorIsoDate: string): Array<{ name: string; date: string }> {
  const parsed = new Date(`${anchorIsoDate}T00:00:00`);
  const base = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const dayOfWeek = base.getDay();
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(base);
  monday.setDate(base.getDate() + diffToMonday);

  const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  return dayNames.map((name, idx) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + idx);
    return { name, date: formatLocalDateISO(d) };
  });
}

function getNext7Days(anchorIsoDate: string): Array<{ name: string; date: string }> {
  const parsed = new Date(`${anchorIsoDate}T00:00:00`);
  const base = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const shortNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return Array.from({ length: 7 }, (_, idx) => {
    const d = new Date(base);
    d.setDate(base.getDate() + idx);
    return { name: shortNames[d.getDay()], date: formatLocalDateISO(d) };
  });
}

function normalizeStatus(rawStatus: string | undefined): ScheduledMeeting['status'] {
  switch (rawStatus) {
    case 'CONFIRMED':
      return 'CONFIRMED';
    case 'REQUESTED':
    case 'PENDING_APPROVAL':
      return 'PENDING_APPROVAL';
    case 'RESCHEDULE_PENDING':
    case 'RESCHEDULED':
      return 'RESCHEDULED';
    case 'CANCELLED':
      return 'CANCELLED';
    case 'REJECTED':
      return 'REJECTED';
    default:
      return 'CONFIRMED';
  }
}

function normalizeApprovalProgress(
  rawProgress: any,
  hostAdminIds: string[]
): ApprovalProgressInfo | undefined {
  if (!rawProgress) return undefined;
  if (typeof rawProgress === 'string') {
    const match = rawProgress.match(/(\d+)\s*\/\s*(\d+)/);
    if (!match) return undefined;
    return {
      approvedCount: Number(match[1]),
      totalCount: Number(match[2]),
      pendingAdminIds: [],
      approvedAdminIds: [],
    };
  }
  if (typeof rawProgress === 'object') {
    const approvedCount = rawProgress.approvedCount ?? rawProgress.approved ?? 0;
    const totalCount = rawProgress.totalCount ?? rawProgress.total ?? hostAdminIds.length;
    if (!totalCount && totalCount !== 0) return undefined;
    return {
      approvedCount,
      totalCount,
      pendingAdminIds: Array.isArray(rawProgress.pendingAdminIds)
        ? rawProgress.pendingAdminIds
        : [],
      approvedAdminIds: Array.isArray(rawProgress.approvedAdminIds)
        ? rawProgress.approvedAdminIds
        : [],
    };
  }
  return undefined;
}

export function mapRawMeeting(raw: any, fallbackProjectCode = ''): ScheduledMeeting {
  const rawType = 'OFFICE_MEETING' as const;
  const mappedType: 'VIRTUAL' | 'STUDIO' = raw?.type === 'VIRTUAL' ? 'VIRTUAL' : 'STUDIO';
  const hostAdminIds: string[] = Array.isArray(raw?.hostAdminIds)
    ? raw.hostAdminIds.filter((id: unknown): id is string => typeof id === 'string' && id.trim().length > 0)
    : raw?.hostAdminId
      ? [String(raw.hostAdminId)]
      : [];

  const normalizedDate = toIstYmd(raw?.bookingDate || raw?.date);
  const normalizedSlot = normalizeMeetingSlot(raw?.slotTime || raw?.slot);

  return {
    id: String(raw?.id || `m-${Date.now()}`),
    projectCode: raw?.projectCode || raw?.project?.projectCode || fallbackProjectCode,
    projectName: raw?.projectName || raw?.project?.name || raw?.projectCode || 'Studio Consultation',
    clientName: raw?.requestedBy || raw?.clientName || 'Client Representative',
    date: normalizedDate,
    bookingDate: normalizedDate,
    slot: normalizedSlot,
    slotTime: normalizedSlot,
    agenda: raw?.agenda || 'Architectural Design Review',
    type: mappedType,
    rawType,
    status: normalizeStatus(raw?.status),
    rawStatus: raw?.status,
    location: raw?.location || 'Studio HQ Boardroom',
    attendees: Array.isArray(raw?.attendees) ? raw.attendees : [],
    requestedBy: raw?.requestedBy,
    approvedBy: raw?.approvedBy || null,
    hostAdminId: raw?.hostAdminId || hostAdminIds[0] || null,
    hostAdminIds,
    hostAdminName:
      raw?.hostAdminName ||
      (Array.isArray(raw?.hostAdminNames) ? raw.hostAdminNames.join(', ') : null) ||
      raw?.approvedBy ||
      null,
    hostAdminNames:
      raw?.hostAdminNames && typeof raw.hostAdminNames === 'object' ? raw.hostAdminNames : undefined,
    adminApprovals:
      raw?.adminApprovals && typeof raw.adminApprovals === 'object' ? raw.adminApprovals : undefined,
    approvalProgress: normalizeApprovalProgress(raw?.approvalProgress, hostAdminIds),
    canCurrentAdminApprove:
      typeof raw?.canCurrentAdminApprove === 'boolean' ? raw.canCurrentAdminApprove : undefined,
  };
}

function getStatusPillStyle(status: ScheduledMeeting['status']) {
  switch (status) {
    case 'CONFIRMED':
      return { bg: 'rgba(40, 199, 111, 0.16)', color: '#027A48', label: 'Confirmed' };
    case 'PENDING_APPROVAL':
      return { bg: 'rgba(255, 159, 67, 0.16)', color: '#D97706', label: 'Pending Approval' };
    case 'RESCHEDULED':
      return { bg: 'rgba(191, 147, 90, 0.18)', color: '#695132', label: 'Reschedule Pending' };
    case 'CANCELLED':
      return { bg: 'rgba(223, 51, 68, 0.12)', color: '#DF3344', label: 'Cancelled' };
    case 'REJECTED':
      return { bg: 'rgba(223, 51, 68, 0.12)', color: '#DF3344', label: 'Rejected' };
  }
}

function normalizeBusySlotsResponse(
  data: any,
  fallbackDate: string
): Array<{ date: string; slot: string; hostAdminId: string; unavailable?: boolean }> {
  const result: Array<{ date: string; slot: string; hostAdminId: string; unavailable?: boolean }> = [];
  const rawList = Array.isArray(data)
    ? data
    : Array.isArray(data?.busySlots)
      ? data.busySlots
      : Array.isArray(data?.slots)
        ? data.slots
        : null;

  if (rawList) {
    for (const item of rawList) {
      if (typeof item === 'string') {
        result.push({ date: fallbackDate, slot: normalizeMeetingSlot(item), hostAdminId: '*' });
      } else if (item && typeof item === 'object') {
        const slotVal = String(item.slotTime || item.slot || '');
        if (!slotVal) continue;
        const itemDate = toIstYmd(item.date || item.bookingDate || fallbackDate);
        const isUnavail = Boolean(item.unavailable);
        const ids: string[] = Array.isArray(item.hostAdminIds)
          ? item.hostAdminIds.filter((id: unknown): id is string => typeof id === 'string' && id.trim().length > 0)
          : item.hostAdminId
            ? [String(item.hostAdminId)]
            : ['*'];
        for (const hid of ids) {
          result.push({ date: itemDate, slot: normalizeMeetingSlot(slotVal), hostAdminId: hid, unavailable: isUnavail });
        }
      }
    }
    return result;
  }

  if (data?.busySlots && typeof data.busySlots === 'object') {
    for (const [rawSlot, val] of Object.entries(data.busySlots)) {
      const slotNorm = normalizeMeetingSlot(rawSlot);
      if (Array.isArray(val)) {
        for (const id of val) {
          if (typeof id === 'string' && id.trim().length > 0) {
            result.push({ date: fallbackDate, slot: slotNorm, hostAdminId: id });
          }
        }
      } else if (val === true) {
        result.push({ date: fallbackDate, slot: slotNorm, hostAdminId: '*' });
      }
    }
  }
  return result;
}

export const UnifiedMeetingsView: React.FC<UnifiedMeetingsViewProps> = ({
  userRole = 'STAFF',
  userName,
  userFullName,
  currentUserId,
  projectCode,
  selectedProjectCode,
  projects = [],
  meetings: propMeetings,
  allowMeetings = true,
  authHeaders,
  getAuthHeaders,
  onRefresh,
  onBack,
  onScheduleSuccess,
  onArrangeMeeting,
  onRequestMeeting,
  onRescheduleMeeting,
  onApproveMeeting,
  onRejectMeeting,
  onCancelMeeting,
}) => {
  const resolvedUserName = userFullName || userName || 'Studio Member';
  const resolvedProjectCode =
    (selectedProjectCode && selectedProjectCode !== 'ALL' ? selectedProjectCode : projectCode) ||
    'AF-VILLA';

  const isAdmin = userRole === 'ADMIN';
  const isClient = userRole === 'CLIENT_LEADER';
  const isRestrictedRole = userRole === 'STAFF' || isClientViewerLikeRole(userRole);

  const bookableProjects = useMemo(
    () => (isClient ? projects.filter((p) => p.allowClientMeetings !== false) : projects),
    [isClient, projects]
  );

  const [hostAdmins, setHostAdmins] = useState<Array<{ id: string; fullName: string }>>([]);
  const [selectedHostAdminIds, setSelectedHostAdminIds] = useState<string[]>([]);
  const [formHostAdminIds, setFormHostAdminIds] = useState<string[]>([]);
  const [hasCheckedSlots, setHasCheckedSlots] = useState<boolean>(false);
  const [busySlots, setBusySlots] = useState<Array<{ date: string; slot: string; hostAdminId: string; unavailable?: boolean }>>([]);
  const [unavailabilityBlocks, setUnavailabilityBlocks] = useState<AdminUnavailabilityItem[]>([]);
  const [isUnavailableModalOpen, setIsUnavailableModalOpen] = useState(false);
  const [unavailDate, setUnavailDate] = useState(() => (isTestEnv && !propMeetings ? '2026-11-04' : getTodayIstYmd()));
  const [unavailSlot, setUnavailSlot] = useState<string>('FULL_DAY');
  const [unavailReason, setUnavailReason] = useState('');
  const [unavailBusy, setUnavailBusy] = useState(false);
  const [unavailError, setUnavailError] = useState<string | null>(null);
  const [unavailWarning, setUnavailWarning] = useState<string | null>(null);
  const [isMobileMoreOpen, setIsMobileMoreOpen] = useState(false);
  const mobileMoreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isMobileMoreOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (mobileMoreRef.current && !mobileMoreRef.current.contains(e.target as Node)) {
        setIsMobileMoreOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMobileMoreOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isMobileMoreOpen]);

  useEffect(() => {
    if (!isUnavailableModalOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsUnavailableModalOpen(false);
        setUnavailReason('');
        setUnavailError(null);
        setUnavailWarning(null);
      }
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [isUnavailableModalOpen]);

  const testOnlyFallbackMeetings: ScheduledMeeting[] = useMemo(
    () =>
      isTestEnv
        ? [
            {
              id: 'm-101',
              projectCode: 'AF-VILLA',
              projectName: 'Courtyard Villa',
              clientName: 'Dr. Sameer Mehta',
              date: '2026-11-04',
              bookingDate: '2026-11-04',
              slot: '12:00–12:30',
              slotTime: '12:00–12:30',
              agenda: 'Ground floor layout approval & travertine stone selection review',
              type: 'STUDIO',
              rawType: 'OFFICE_MEETING',
              status: 'CONFIRMED',
              location: 'Studio HQ Boardroom',
              attendees: ['Dr. Sameer Mehta', 'Farhan Admani', 'Priya Patel'],
            },
            {
              id: 'm-102',
              projectCode: 'AF-INN',
              projectName: 'Artilla Boutique Inn',
              clientName: 'Vikram Singhania',
              date: '2026-11-04',
              bookingDate: '2026-11-04',
              slot: '16:00–16:30',
              slotTime: '16:00–16:30',
              agenda: 'Facade lighting & MEP coordinate conflict resolution',
              type: 'STUDIO',
              rawType: 'OFFICE_MEETING',
              status: 'PENDING_APPROVAL',
              location: 'Studio HQ Boardroom',
            },
            {
              id: 'm-103',
              projectCode: 'AF-CORP',
              projectName: 'Zenith HQ',
              clientName: 'Priya Sharma',
              date: '2026-11-05',
              bookingDate: '2026-11-05',
              slot: '18:00–18:30',
              slotTime: '18:00–18:30',
              agenda: 'Auditorium acoustics and false ceiling elevation review',
              type: 'STUDIO',
              rawType: 'OFFICE_MEETING',
              status: 'CONFIRMED',
              location: 'Studio HQ Boardroom',
            },
          ]
        : [],
    []
  );

  const initialMeetings: ScheduledMeeting[] =
    propMeetings && propMeetings.length > 0
      ? propMeetings.map((raw) => mapRawMeeting(raw, resolvedProjectCode))
      : isTestEnv && !propMeetings
        ? testOnlyFallbackMeetings
        : [];

  const defaultSelectedDate = isTestEnv && !propMeetings ? '2026-11-04' : getTodayIstYmd();
  const maxClientDate = useMemo(() => addDaysYmd(defaultSelectedDate, 6), [defaultSelectedDate]);

  // Core State
  const [selectedDate, setSelectedDate] = useState(defaultSelectedDate);
  const [meetings, setMeetings] = useState<ScheduledMeeting[]>(initialMeetings);
  const [loading, setLoading] = useState(false);
  const [activeFilter, setActiveFilter] = useState<MeetingFilterTab>('ALL');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const dismissBanner = useCallback(() => setBanner(null), []);

  // Modals State
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [isRescheduleModalOpen, setIsRescheduleModalOpen] = useState(false);
  const [activeRescheduleMeeting, setActiveRescheduleMeeting] = useState<ScheduledMeeting | null>(null);
  const [activeDetailMeeting, setActiveDetailMeeting] = useState<ScheduledMeeting | null>(null);
  const [adminFeedback, setAdminFeedback] = useState('');

  // Form Fields
  const [formProjectCode, setFormProjectCode] = useState(
    (selectedProjectCode && selectedProjectCode !== 'ALL' ? selectedProjectCode : projectCode) ||
      bookableProjects[0]?.projectCode ||
      ''
  );
  const [formDate, setFormDate] = useState(defaultSelectedDate);
  const [formSlot, setFormSlot] = useState<string>('12:00–12:30');
  const [formAgenda, setFormAgenda] = useState('');
  const [formAttendeesText, setFormAttendeesText] = useState('');
  const [formLocation, setFormLocation] = useState('Studio HQ Boardroom');
  const [rescheduleReason, setRescheduleReason] = useState('');
  const [historyProjectFilter, setHistoryProjectFilter] = useState<string>(
    selectedProjectCode && selectedProjectCode !== 'ALL' ? selectedProjectCode : 'ALL'
  );
  const [historyDateFilter, setHistoryDateFilter] = useState<string>('');

  const buildHeaders = useCallback(
    (withJson = false): Record<string, string> => {
      if (authHeaders || getAuthHeaders) {
        return resolveAuthHeaders(authHeaders ?? getAuthHeaders, withJson);
      }
      const token =
        typeof window !== 'undefined' ? localStorage.getItem('pronex_auth_token') || '' : '';
      return {
        ...(withJson ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      };
    },
    [authHeaders, getAuthHeaders]
  );

  // Sync propMeetings when parent refreshes
  useEffect(() => {
    if (propMeetings !== undefined) {
      setMeetings(propMeetings.map((raw) => mapRawMeeting(raw, resolvedProjectCode)));
    }
  }, [propMeetings, resolvedProjectCode]);

  const fetchMeetings = useCallback(async () => {
    if (isTestEnv || isRestrictedRole || propMeetings !== undefined) return;
    setLoading(true);
    try {
      const headers = buildHeaders(false);
      const query =
        historyProjectFilter && historyProjectFilter !== 'ALL'
          ? `?projectCode=${encodeURIComponent(historyProjectFilter)}`
          : '';
      const res = await fetch(`/api/meetings${query}`, { headers });
      if (res.ok) {
        const data = await res.json();
        const rows = Array.isArray(data) ? data : data.meetings || [];
        setMeetings(rows.map((raw: any) => mapRawMeeting(raw, resolvedProjectCode)));
      }
    } catch {
      // Handled gracefully
    } finally {
      setLoading(false);
    }
  }, [buildHeaders, historyProjectFilter, isRestrictedRole, propMeetings, resolvedProjectCode]);

  useEffect(() => {
    if (propMeetings === undefined && !isTestEnv && !isRestrictedRole) {
      void fetchMeetings();
    }
  }, [propMeetings, isRestrictedRole, fetchMeetings]);

  const fetchBusySlotsForDate = useCallback(
    async (dateStr: string) => {
      if (isTestEnv || isRestrictedRole || !dateStr) return;
      if (!authHeaders && !getAuthHeaders) return;
      try {
        const headers = buildHeaders(false);
        const res = await fetch(`/api/meetings/busy-slots?date=${encodeURIComponent(dateStr)}`, {
          headers,
        });
        if (!res.ok) return;
        const data = await res.json();
        const normalized = normalizeBusySlotsResponse(data, dateStr);
        setBusySlots((prev) => [...prev.filter((b) => b.date !== dateStr), ...normalized]);
      } catch {
        // Ignore gracefully
      }
    },
    [authHeaders, getAuthHeaders, buildHeaders, isRestrictedRole]
  );

  useEffect(() => {
    if (selectedDate) {
      void fetchBusySlotsForDate(selectedDate);
    }
  }, [selectedDate, fetchBusySlotsForDate]);

  useEffect(() => {
    if ((isScheduleModalOpen || isRescheduleModalOpen) && formDate && formDate !== selectedDate) {
      void fetchBusySlotsForDate(formDate);
    }
  }, [isScheduleModalOpen, isRescheduleModalOpen, formDate, selectedDate, fetchBusySlotsForDate]);

  useEffect(() => {
    if (isTestEnv || isRestrictedRole) return;
    let active = true;
    const headers = buildHeaders(false);
    fetch('/api/meetings/admins', { headers })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.admins) return;
        setHostAdmins(data.admins);
        if (data.admins.length > 0) {
          setSelectedHostAdminIds((prev) => (prev.length > 0 ? prev : [data.admins[0].id]));
          setFormHostAdminIds((prev) => (prev.length > 0 ? prev : [data.admins[0].id]));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [buildHeaders, isRestrictedRole]);

  const fetchUnavailability = useCallback(async () => {
    if (isTestEnv || !isAdmin) return;
    try {
      const headers = buildHeaders(false);
      const res = await fetch('/api/meetings/unavailability', { headers });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data?.unavailability)) {
        setUnavailabilityBlocks(data.unavailability);
      }
    } catch {
      // Handled gracefully
    }
  }, [buildHeaders, isAdmin]);

  useEffect(() => {
    if (!isTestEnv && isAdmin) {
      void fetchUnavailability();
    }
  }, [isAdmin, fetchUnavailability]);

  const refreshData = useCallback(async () => {
    if (onRefresh) await onRefresh();
    if (propMeetings === undefined) await fetchMeetings();
    if (selectedDate) await fetchBusySlotsForDate(selectedDate);
    if (isAdmin) await fetchUnavailability();
  }, [onRefresh, propMeetings, fetchMeetings, selectedDate, fetchBusySlotsForDate, isAdmin, fetchUnavailability]);

  useRealtimeSync(
    ['meetings'],
    () => {
      void refreshData();
    },
    !isTestEnv && !isRestrictedRole
  );

  useEffect(() => {
    if (selectedProjectCode && selectedProjectCode !== 'ALL') {
      setHistoryProjectFilter(selectedProjectCode);
    }
    const targetCode =
      selectedProjectCode && selectedProjectCode !== 'ALL' ? selectedProjectCode : projectCode;
    if (targetCode && (!isClient || bookableProjects.some((p) => p.projectCode === targetCode))) {
      setFormProjectCode(targetCode);
    } else if (
      bookableProjects.length > 0 &&
      !bookableProjects.some((p) => p.projectCode === formProjectCode)
    ) {
      setFormProjectCode(bookableProjects[0].projectCode);
    }
  }, [selectedProjectCode, projectCode, bookableProjects, isClient, formProjectCode]);

  // Interactive Month / Week Calendar State (UTC noon math avoids local-TZ drift vs IST)
  const [calendarViewMode, setCalendarViewMode] = useState<'month' | 'week'>('month');
  const [calendarCursor, setCalendarCursor] = useState<string>(defaultSelectedDate);

  const calendarMeta = useMemo(() => {
    const safeYmd = /^\d{4}-\d{2}-\d{2}$/.test(calendarCursor)
      ? calendarCursor
      : defaultSelectedDate;
    const base = new Date(`${safeYmd}T12:00:00Z`);
    const year = base.getUTCFullYear();
    const month = base.getUTCMonth();
    const monthLabel = base.toLocaleString('en-US', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
    const toYmdUtc = (d: Date) =>
      `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
        d.getUTCDate()
      ).padStart(2, '0')}`;

    const firstOfMonth = new Date(Date.UTC(year, month, 1, 12, 0, 0));
    const startOffset = firstOfMonth.getUTCDay(); // Sunday = 0
    const daysInMonth = new Date(Date.UTC(year, month + 1, 0, 12, 0, 0)).getUTCDate();
    const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;

    const monthCells: Array<{ date: string; dayNum: number; inMonth: boolean }> = [];
    for (let i = 0; i < totalCells; i++) {
      const d = new Date(Date.UTC(year, month, 1 + (i - startOffset), 12, 0, 0));
      monthCells.push({
        date: toYmdUtc(d),
        dayNum: d.getUTCDate(),
        inMonth: d.getUTCMonth() === month,
      });
    }

    const weekStart = new Date(base);
    weekStart.setUTCDate(base.getUTCDate() - base.getUTCDay());
    const weekCells = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(weekStart);
      d.setUTCDate(weekStart.getUTCDate() + i);
      return {
        date: toYmdUtc(d),
        dayNum: d.getUTCDate(),
        inMonth: d.getUTCMonth() === month,
      };
    });

    return { monthLabel, cells: calendarViewMode === 'week' ? weekCells : monthCells };
  }, [calendarCursor, calendarViewMode, defaultSelectedDate]);

  const meetingDotsByDate = useMemo(() => {
    const map: Record<string, Set<'confirmed' | 'pending' | 'rescheduled'>> = {};
    for (const m of meetings) {
      if (!m.date || m.status === 'CANCELLED' || m.status === 'REJECTED') continue;
      if (!map[m.date]) map[m.date] = new Set();
      if (m.status === 'CONFIRMED') map[m.date].add('confirmed');
      else if (m.status === 'PENDING_APPROVAL') map[m.date].add('pending');
      else if (m.status === 'RESCHEDULED') map[m.date].add('rescheduled');
    }
    return map;
  }, [meetings]);

  const shiftCalendar = (dir: -1 | 1) => {
    const safeYmd = /^\d{4}-\d{2}-\d{2}$/.test(calendarCursor)
      ? calendarCursor
      : defaultSelectedDate;
    const base = new Date(`${safeYmd}T12:00:00Z`);
    if (calendarViewMode === 'week') {
      base.setUTCDate(base.getUTCDate() + dir * 7);
    } else {
      base.setUTCMonth(base.getUTCMonth() + dir);
    }
    const nextYmd = `${base.getUTCFullYear()}-${String(base.getUTCMonth() + 1).padStart(
      2,
      '0'
    )}-${String(base.getUTCDate()).padStart(2, '0')}`;
    setCalendarCursor(nextYmd);
  };

  const weekDays = useMemo(
    () => (isAdmin ? getWeekDaysForDate(selectedDate) : getNext7Days(defaultSelectedDate)),
    [isAdmin, selectedDate, defaultSelectedDate]
  );

  const scopedMeetings = useMemo(() => {
    return meetings.filter((m) => {
      const matchesProject =
        historyProjectFilter === 'ALL' ||
        (m.projectCode && m.projectCode.toUpperCase() === historyProjectFilter.toUpperCase());
      const matchesDate = !historyDateFilter || m.date === historyDateFilter;
      return matchesProject && matchesDate;
    });
  }, [meetings, historyProjectFilter, historyDateFilter]);

  const filteredMeetings = useMemo(() => {
    return scopedMeetings.filter((m) => {
      if (activeFilter === 'ALL') return true;
      if (activeFilter === 'PENDING') return m.status === 'PENDING_APPROVAL';
      if (activeFilter === 'CONFIRMED') return m.status === 'CONFIRMED';
      if (activeFilter === 'RESCHEDULED') return m.status === 'RESCHEDULED';
      if (activeFilter === 'CANCELLED') return m.status === 'CANCELLED' || m.status === 'REJECTED';
      return true;
    });
  }, [scopedMeetings, activeFilter]);

  const counts = useMemo(
    () => ({
      ALL: scopedMeetings.length,
      PENDING: scopedMeetings.filter((m) => m.status === 'PENDING_APPROVAL').length,
      CONFIRMED: scopedMeetings.filter((m) => m.status === 'CONFIRMED').length,
      RESCHEDULED: scopedMeetings.filter((m) => m.status === 'RESCHEDULED').length,
      CANCELLED: scopedMeetings.filter((m) => m.status === 'CANCELLED' || m.status === 'REJECTED')
        .length,
    }),
    [scopedMeetings]
  );

  // ==================== ROLE & GOVERNANCE GATES (after all hooks) ====================

  if (isRestrictedRole) {
    return (
      <div className="umtg-restricted-wrapper" data-testid="meetings-staff-restricted">
        {onBack && (
          <div className="umtg-header" style={{ marginBottom: '12px' }}>
            <div className="umtg-title-group">
              <button type="button" className="umtg-back-btn" onClick={onBack} aria-label="Go Back">
                <ChevronLeft size={20} />
              </button>
              <h2 className="umtg-title">Meetings</h2>
            </div>
          </div>
        )}
        <div className="umtg-restricted-card">
          <div className="umtg-restricted-icon-box">
            <ShieldAlert size={34} style={{ color: '#DF3344' }} />
          </div>
          <h2 className="umtg-restricted-title">Meetings Access Restricted</h2>
          <p className="umtg-restricted-desc">
            Meetings are available to Studio Admins and Client Leaders.
          </p>
        </div>
      </div>
    );
  }

  const selectedProjectObj = projects.find(
    (p) => p.projectCode.toUpperCase() === historyProjectFilter.toUpperCase()
  );
  const projectMeetingsDisabled =
    isClient &&
    ((historyProjectFilter !== 'ALL' && selectedProjectObj?.allowClientMeetings === false) ||
      (projects.length > 0 && bookableProjects.length === 0));

  if (isClient && (allowMeetings === false || projectMeetingsDisabled)) {
    return (
      <div className="umtg-restricted-wrapper" data-testid="meetings-disabled-notice">
        {onBack && (
          <div className="umtg-header" style={{ marginBottom: '12px' }}>
            <div className="umtg-title-group">
              <button type="button" className="umtg-back-btn" onClick={onBack} aria-label="Go Back">
                <ChevronLeft size={20} />
              </button>
              <h2 className="umtg-title">Meetings</h2>
            </div>
          </div>
        )}
        <div className="umtg-restricted-card">
          <div className="umtg-restricted-icon-box">
            <ShieldAlert size={34} style={{ color: '#B54708' }} />
          </div>
          <h2 className="umtg-restricted-title">Meetings Disabled by Studio</h2>
          <p className="umtg-restricted-desc">
            Consultation bookings are currently disabled for your account or project by the studio
            administrator.
          </p>
        </div>
      </div>
    );
  }

  // ==================== HELPERS ====================

  const isPendingApprovalState = (m: ScheduledMeeting) =>
    m.status === 'PENDING_APPROVAL' ||
    m.status === 'RESCHEDULED' ||
    m.rawStatus === 'REQUESTED' ||
    m.rawStatus === 'RESCHEDULE_PENDING';

  const isHostAdminApproved = (m: ScheduledMeeting, adminId: string): boolean => {
    if (!adminId) return m.status === 'CONFIRMED';
    const approvals = m.adminApprovals;
    if (Array.isArray(approvals)) {
      const found = approvals.find((a: any) => a?.adminId === adminId);
      if (found) {
        return Boolean(found.approved || found.status === 'APPROVED' || found.approvedAt);
      }
    } else if (approvals && typeof approvals === 'object') {
      const entry = (approvals as Record<string, any>)[adminId];
      if (typeof entry === 'boolean') return entry;
      if (typeof entry === 'string') return entry === 'APPROVED';
      if (entry && typeof entry === 'object') {
        return Boolean(entry.approved || entry.status === 'APPROVED' || entry.approvedAt);
      }
    }
    if (m.approvalProgress?.approvedAdminIds?.includes(adminId)) return true;
    return m.status === 'CONFIRMED';
  };

  const hasCurrentAdminApproved = (m: ScheduledMeeting): boolean => {
    if (currentUserId && isHostAdminApproved(m, currentUserId)) return true;
    if (resolvedUserName && m.approvedBy && m.approvedBy === resolvedUserName) return true;
    return false;
  };

  const isCurrentAdminApprovedAwaitingCoHost = (m: ScheduledMeeting) =>
    isAdmin &&
    isPendingApprovalState(m) &&
    m.canCurrentAdminApprove === false &&
    hasCurrentAdminApproved(m);

  const getHostAdminEntries = (m: ScheduledMeeting) => {
    const ids =
      m.hostAdminIds && m.hostAdminIds.length > 0
        ? m.hostAdminIds
        : m.hostAdminId
          ? [m.hostAdminId]
          : [];
    const nameMap =
      m.hostAdminNames && !Array.isArray(m.hostAdminNames) ? m.hostAdminNames : undefined;
    const nameArr = Array.isArray(m.hostAdminNames) ? m.hostAdminNames : undefined;

    return ids.map((hid, idx) => {
      const name =
        nameMap?.[hid] ||
        nameArr?.[idx] ||
        hostAdmins.find((a) => a.id === hid)?.fullName ||
        (ids.length === 1 && m.hostAdminName ? m.hostAdminName : 'Studio Admin');
      let approval: 'APPROVED' | 'PENDING' | undefined;
      if (m.adminApprovals && !Array.isArray(m.adminApprovals)) {
        const val = m.adminApprovals[hid];
        if (val === 'APPROVED' || val === true || val?.status === 'APPROVED') {
          approval = 'APPROVED';
        } else if (val === 'PENDING' || val === false || val?.status === 'PENDING') {
          approval = 'PENDING';
        }
      } else if (m.approvalProgress?.approvedAdminIds?.includes(hid)) {
        approval = 'APPROVED';
      } else if (m.approvalProgress?.pendingAdminIds?.includes(hid)) {
        approval = 'PENDING';
      }
      return { id: hid, name, approval };
    });
  };

  const getSlotAvailability = (dateStr: string, slotTime: string, hostIds: string[]) => {
    const slotStart = slotTime.split('–')[0].trim();
    const meetingInSlot = meetings.find((m) => {
      if (m.date !== dateStr || m.status === 'CANCELLED' || m.status === 'REJECTED') {
        return false;
      }
      if (!m.slotTime.includes(slotStart)) {
        return false;
      }
      const meetingHosts =
        m.hostAdminIds && m.hostAdminIds.length > 0
          ? m.hostAdminIds
          : m.hostAdminId
            ? [m.hostAdminId]
            : [];
      if (hostIds.length === 0 || meetingHosts.length === 0) return true;
      return meetingHosts.some((hid) => hostIds.includes(hid));
    });

    const matchingBusy = busySlots.filter((b) => {
      if (b.date !== dateStr || !b.slot.includes(slotStart)) return false;
      if (b.hostAdminId === '*' || hostIds.length === 0) return true;
      return hostIds.includes(b.hostAdminId);
    });
    const isUnavailable = matchingBusy.some((b) => b.unavailable);
    const isBusy = (isClient && isWeekendDate(dateStr)) || matchingBusy.length > 0;

    return {
      meetingInSlot,
      isBusy,
      isUnavailable,
      isSlotBooked: Boolean(meetingInSlot) || isBusy,
    };
  };

  const openUnavailableModal = () => {
    setUnavailDate(selectedDate >= defaultSelectedDate ? selectedDate : defaultSelectedDate);
    setUnavailSlot('FULL_DAY');
    setUnavailReason('');
    setUnavailError(null);
    setUnavailWarning(null);
    setIsUnavailableModalOpen(true);
  };

  const closeUnavailableModal = () => {
    setIsUnavailableModalOpen(false);
    setUnavailDate(defaultSelectedDate);
    setUnavailSlot('FULL_DAY');
    setUnavailReason('');
    setUnavailError(null);
    setUnavailWarning(null);
  };

  const handleSaveUnavailability = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unavailDate) {
      setUnavailError('Please choose a date.');
      return;
    }
    if (unavailDate < defaultSelectedDate) {
      setUnavailError('Cannot mark past dates as unavailable.');
      return;
    }
    setUnavailError(null);
    setUnavailWarning(null);
    setUnavailBusy(true);

    try {
      const payload = {
        date: unavailDate,
        slot: unavailSlot === 'FULL_DAY' ? null : unavailSlot,
        reason: unavailReason.trim() || null,
      };
      if (!isTestEnv) {
        const res = await fetch('/api/meetings/unavailability', {
          method: 'POST',
          headers: buildHeaders(true),
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Could not save unavailability block.');
        }
        if (data.unavailability) {
          setUnavailabilityBlocks((prev) => [data.unavailability, ...prev]);
        }
        if (data.warning) {
          setUnavailWarning(data.warning);
        } else {
          setBanner({ type: 'success', message: 'Unavailability saved and slot blocked.' });
        }
        await refreshData();
      } else {
        const newBlock: AdminUnavailabilityItem = {
          id: `unavail-${Date.now()}`,
          adminId: currentUserId || 'admin-1',
          adminName: resolvedUserName,
          date: unavailDate,
          slot: unavailSlot === 'FULL_DAY' ? null : unavailSlot,
          slotTime: unavailSlot,
          reason: unavailReason.trim() || null,
        };
        setUnavailabilityBlocks((prev) => [newBlock, ...prev]);
        const slotsToMark = unavailSlot === 'FULL_DAY' ? FIXED_DAILY_SLOTS.map((s) => s.time) : [unavailSlot];
        setBusySlots((prev) => [
          ...prev,
          ...slotsToMark.map((slot) => ({
            date: unavailDate,
            slot,
            hostAdminId: currentUserId || '*',
            unavailable: true,
          })),
        ]);
        setBanner({ type: 'success', message: 'Unavailability saved and slot blocked.' });
      }
      setUnavailReason('');
    } catch (err: any) {
      setUnavailError(err?.message || 'Failed to mark unavailable.');
    } finally {
      setUnavailBusy(false);
    }
  };

  const handleDeleteUnavailability = async (blockId: string) => {
    setUnavailError(null);
    setUnavailBusy(true);
    const targetBlock = unavailabilityBlocks.find((b) => b.id === blockId);
    try {
      if (!isTestEnv) {
        const res = await fetch(`/api/meetings/unavailability/${encodeURIComponent(blockId)}`, {
          method: 'DELETE',
          headers: buildHeaders(false),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Could not remove unavailability block.');
        }
      }
      setUnavailabilityBlocks((prev) => prev.filter((b) => b.id !== blockId));
      if (targetBlock) {
        setBusySlots((prev) =>
          prev.filter(
            (b) =>
              !(
                b.unavailable &&
                b.date === targetBlock.date &&
                (targetBlock.slotTime === 'FULL_DAY' || b.slot === targetBlock.slotTime) &&
                (b.hostAdminId === '*' || b.hostAdminId === targetBlock.adminId)
              )
          )
        );
      }
      setBanner({ type: 'success', message: 'Unavailability block removed.' });
      if (!isTestEnv) await refreshData();
    } catch (err: any) {
      setUnavailError(err?.message || 'Failed to remove unavailability block.');
    } finally {
      setUnavailBusy(false);
    }
  };

  // ==================== ACTIONS ====================

  const handleSaveMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formAgenda.trim()) {
      setActionError('Please enter a meeting agenda.');
      return;
    }
    if (isClient && isWeekendDate(formDate)) {
      setActionError('Client consultations are not available on weekends.');
      return;
    }
    if (isClient && maxClientDate && formDate > maxClientDate) {
      setActionError('Client leaders can book meetings within the next 7 days only.');
      return;
    }

    setActionError(null);
    setActionBusy(true);

    const matchedProject = projects.find((p) => p.projectCode === formProjectCode);
    if (isClient && matchedProject?.allowClientMeetings === false) {
      setActionError('Client consultation requests are disabled for this project.');
      setActionBusy(false);
      return;
    }
    const resolvedProjectName = matchedProject?.name || formProjectCode || 'Studio Consultation';
    const apiMeetingType = 'OFFICE_MEETING' as const;
    const selectedHosts = hostAdmins.filter((a) => formHostAdminIds.includes(a.id));

    if (formHostAdminIds.length === 0 && hostAdmins.length > 0) {
      setActionError('Please select at least one person you would like to meet with.');
      setActionBusy(false);
      return;
    }

    const extraAttendees = formAttendeesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const mergedAttendees = Array.from(new Set([resolvedUserName, ...extraAttendees].filter(Boolean)));

    const newMeeting: ScheduledMeeting = {
      id: `m-${Date.now()}`,
      projectCode: formProjectCode || resolvedProjectCode,
      projectName: resolvedProjectName,
      clientName: resolvedUserName || (isAdmin ? 'Studio Admin' : 'Client Leader'),
      date: formDate,
      bookingDate: formDate,
      slot: formSlot,
      slotTime: formSlot,
      agenda: formAgenda.trim(),
      type: 'STUDIO',
      rawType: apiMeetingType,
      status: isAdmin ? 'CONFIRMED' : 'PENDING_APPROVAL',
      location: formLocation.trim() || 'Studio HQ Boardroom',
      attendees: mergedAttendees,
      hostAdminId: formHostAdminIds[0] || undefined,
      hostAdminIds: formHostAdminIds,
      hostAdminName: selectedHosts.map((h) => h.fullName).join(', ') || resolvedUserName,
    };

    const payload = {
      projectCode: formProjectCode || resolvedProjectCode,
      bookingDate: formDate,
      slot: formSlot,
      type: apiMeetingType,
      agenda: formAgenda.trim(),
      location: newMeeting.location,
      attendees: mergedAttendees,
      hostAdminId: formHostAdminIds[0] || undefined,
      hostAdminIds: formHostAdminIds.length > 0 ? formHostAdminIds : undefined,
    };

    try {
      if (isAdmin && onArrangeMeeting) {
        await onArrangeMeeting(payload);
      } else if (onRequestMeeting) {
        await onRequestMeeting(payload);
      } else if (!isTestEnv) {
        const res = await fetch('/api/meetings/request', {
          method: 'POST',
          headers: buildHeaders(true),
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Could not schedule meeting.');
        }
      }

      setMeetings((prev) => [...prev, newMeeting]);
      if (onScheduleSuccess) onScheduleSuccess(newMeeting);
      setIsScheduleModalOpen(false);
      setFormAgenda('');
      setFormAttendeesText('');
      setFormLocation('Studio HQ Boardroom');
      setActionError(null);
      setBanner({
        type: 'success',
        message: isAdmin
          ? 'Meeting scheduled and attendees notified.'
          : 'Meeting request submitted for Studio Admin approval.',
      });
      if (!isTestEnv) await refreshData();
    } catch (err: any) {
      setActionError(err?.message || 'Failed to save meeting.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRescheduleMeeting) return;
    if (isClient && isWeekendDate(formDate)) {
      setActionError('Client consultations are not available on weekends.');
      return;
    }
    setActionError(null);
    setActionBusy(true);

    try {
      if (onRescheduleMeeting) {
        await onRescheduleMeeting(activeRescheduleMeeting.id, {
          bookingDate: formDate,
          slot: formSlot,
          notes: rescheduleReason || undefined,
        });
      } else if (!isTestEnv) {
        const res = await fetch(
          `/api/meetings/${encodeURIComponent(activeRescheduleMeeting.id)}/reschedule`,
          {
            method: 'POST',
            headers: buildHeaders(true),
            body: JSON.stringify({
              bookingDate: formDate,
              slot: formSlot,
              notes: rescheduleReason.trim() || undefined,
            }),
          }
        );
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'Could not reschedule meeting.');
        }
      }

      setMeetings((prev) =>
        prev.map((m) =>
          m.id === activeRescheduleMeeting.id
            ? {
                ...m,
                date: formDate,
                bookingDate: formDate,
                slot: formSlot,
                slotTime: formSlot,
                status: 'RESCHEDULED',
                agenda: rescheduleReason
                  ? `${m.agenda} (Rescheduled: ${rescheduleReason})`
                  : m.agenda,
              }
            : m
        )
      );

      setIsRescheduleModalOpen(false);
      setActiveRescheduleMeeting(null);
      setActiveDetailMeeting(null);
      setRescheduleReason('');
      setBanner({ type: 'success', message: 'Meeting reschedule submitted.' });
      if (!isTestEnv) await refreshData();
    } catch (err: any) {
      setActionError(err?.message || 'Failed to reschedule meeting.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleApprove = async (meeting: ScheduledMeeting) => {
    setActionError(null);
    setActionBusy(true);
    try {
      let approvalMessage = 'Meeting confirmed.';
      if (onApproveMeeting) {
        await onApproveMeeting(meeting.id);
      } else if (!isTestEnv) {
        const res = await fetch(`/api/meetings/${encodeURIComponent(meeting.id)}/approve`, {
          method: 'POST',
          headers: buildHeaders(true),
          body: JSON.stringify({}),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Unable to approve meeting.');
        }
        if (data.allApproved === false && data.approvalProgress) {
          const approvedCount =
            data.approvalProgress.approvedCount ?? data.approvalProgress.approved ?? 1;
          const totalCount = data.approvalProgress.totalCount ?? data.approvalProgress.total ?? 2;
          approvalMessage = `Your approval recorded (${approvedCount}/${totalCount}). Awaiting co-host approval.`;
        }
      }

      setMeetings((prev) =>
        prev.map((m) => {
          if (m.id !== meeting.id) return m;
          if (
            m.approvalProgress &&
            m.approvalProgress.totalCount > 1 &&
            m.approvalProgress.approvedCount + 1 < m.approvalProgress.totalCount &&
            currentUserId
          ) {
            const nextApproved = Array.from(
              new Set([...m.approvalProgress.approvedAdminIds, currentUserId])
            );
            const nextPending = m.approvalProgress.pendingAdminIds.filter(
              (id) => id !== currentUserId
            );
            return {
              ...m,
              canCurrentAdminApprove: false,
              adminApprovals: {
                ...((m.adminApprovals as Record<string, any>) || {}),
                [currentUserId]: 'APPROVED',
              },
              approvalProgress: {
                ...m.approvalProgress,
                approvedCount: nextApproved.length,
                approvedAdminIds: nextApproved,
                pendingAdminIds: nextPending,
              },
            };
          }
          return { ...m, status: 'CONFIRMED', canCurrentAdminApprove: false };
        })
      );
      setActiveDetailMeeting(null);
      setAdminFeedback('');
      setBanner({ type: 'success', message: approvalMessage });
      if (!isTestEnv) await refreshData();
    } catch (err: any) {
      setActionError(err?.message || 'Failed to approve meeting.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleReject = async (meeting: ScheduledMeeting) => {
    setActionError(null);
    setActionBusy(true);
    try {
      const reason = adminFeedback.trim() || undefined;
      if (onRejectMeeting) {
        await onRejectMeeting(meeting.id, reason);
      } else if (!isTestEnv) {
        const res = await fetch(`/api/meetings/${encodeURIComponent(meeting.id)}/reject`, {
          method: 'POST',
          headers: buildHeaders(true),
          body: JSON.stringify(reason ? { reason } : {}),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'Unable to reject meeting.');
        }
      }
      setMeetings((prev) =>
        prev.map((m) => (m.id === meeting.id ? { ...m, status: 'REJECTED' } : m))
      );
      setActiveDetailMeeting(null);
      setAdminFeedback('');
      setBanner({ type: 'success', message: 'Meeting request declined.' });
      if (!isTestEnv) await refreshData();
    } catch (err: any) {
      setActionError(err?.message || 'Failed to reject meeting.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleCancel = async (meeting: ScheduledMeeting) => {
    setActionError(null);
    setActionBusy(true);
    try {
      if (onCancelMeeting) {
        await onCancelMeeting(meeting.id);
      } else if (!isTestEnv) {
        const res = await fetch(`/api/meetings/${encodeURIComponent(meeting.id)}/cancel`, {
          method: 'POST',
          headers: buildHeaders(true),
          body: JSON.stringify({}),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'Unable to cancel meeting.');
        }
      }
      setMeetings((prev) =>
        prev.map((m) => (m.id === meeting.id ? { ...m, status: 'CANCELLED' } : m))
      );
      setActiveDetailMeeting(null);
      setBanner({ type: 'success', message: 'Meeting cancelled.' });
      if (!isTestEnv) await refreshData();
    } catch (err: any) {
      setActionError(err?.message || 'Failed to cancel meeting.');
    } finally {
      setActionBusy(false);
    }
  };

  // ==================== RENDER ====================

  return (
    <div className="umtg-root" data-testid="unified-meetings-view">
      {/* Unified Responsive Header */}
      <div className="umtg-header">
        {onBack && (
          <div className="umtg-breadcrumbs">
            <span className="umtg-breadcrumb-dot" aria-hidden="true" />
            <span className="umtg-breadcrumb-link" onClick={onBack}>
              Home
            </span>
            <span className="umtg-breadcrumb-sep">›</span>
            <span className="umtg-breadcrumb-active">Meetings</span>
          </div>
        )}

        <div className="umtg-header-row">
          <div className="umtg-title-group">
            {onBack && (
              <button
                type="button"
                className="umtg-back-btn"
                onClick={onBack}
                aria-label="Go Back"
              >
                <ChevronLeft size={22} />
              </button>
            )}
            <div className="umtg-desktop-heading">
              <h2 className="umtg-title">Meeting Schedule</h2>
              <div className="umtg-subtitle">
                {filteredMeetings.length} consultation{filteredMeetings.length === 1 ? '' : 's'}
                {weekDays.length > 0 ? ` • ${weekDays.length}-day window` : ''}
              </div>
            </div>
          </div>

          {isAdmin && (
            <>
              <div className="umtg-desktop-actions">
                <button
                  type="button"
                  className="umtg-btn-secondary"
                  onClick={openUnavailableModal}
                  data-testid="admin-mark-unavailable-btn"
                >
                  <CalendarOff size={15} />
                  <span>Mark Unavailable</span>
                </button>
                <button
                  type="button"
                  className="umtg-primary-cta"
                  onClick={() => {
                    setActionError(null);
                    setFormDate(selectedDate);
                    setIsScheduleModalOpen(true);
                  }}
                  data-testid="admin-schedule-meeting-btn"
                >
                  <Plus size={16} />
                  <span>Schedule Consultation</span>
                </button>
              </div>

              <div className="umtg-mobile-more-wrap" ref={mobileMoreRef}>
                <button
                  type="button"
                  className="umtg-more-icon-btn"
                  aria-label="More meeting actions"
                  aria-expanded={isMobileMoreOpen}
                  data-testid="meetings-mobile-more-btn"
                  onClick={() => setIsMobileMoreOpen((prev) => !prev)}
                >
                  <MoreHorizontal size={18} />
                </button>
                {isMobileMoreOpen && (
                  <div className="umtg-more-popover" role="menu">
                    <button
                      type="button"
                      role="menuitem"
                      className="umtg-more-popover-item"
                      data-testid="mobile-menu-unavailable-btn"
                      onClick={() => {
                        setIsMobileMoreOpen(false);
                        openUnavailableModal();
                      }}
                    >
                      <CalendarOff size={15} />
                      <span>Unavailable</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="umtg-more-popover-item is-primary"
                      data-testid="mobile-menu-schedule-btn"
                      onClick={() => {
                        setIsMobileMoreOpen(false);
                        setActionError(null);
                        setFormDate(selectedDate);
                        setIsScheduleModalOpen(true);
                      }}
                    >
                      <Plus size={15} />
                      <span>Schedule</span>
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          {isClient && (
            <button
              type="button"
              className="umtg-primary-cta"
              onClick={() => {
                setActionError(null);
                setFormDate(selectedDate);
                setIsScheduleModalOpen(true);
              }}
              data-testid="client-request-meeting-btn"
            >
              <Plus size={16} />
              <span>Request Meeting</span>
            </button>
          )}
        </div>
      </div>

      <ToastBanner message={banner?.message} type={banner?.type} onDismiss={dismissBanner} />

      {actionError && (
        <div className="umtg-error-banner">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            style={{ background: 'none', border: 'none', color: '#DF3344', cursor: 'pointer' }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Interactive Month / Week Calendar Card (Figma 02.01 / 02.02) */}
      <div className="umtg-calendar-wrap">
        <div className="umtg-calendar-card" data-testid="meetings-calendar-card">
          <div className="umtg-calendar-top">
            <h3 className="umtg-calendar-month">{calendarMeta.monthLabel}</h3>
            <div className="umtg-calendar-controls">
              <button
                type="button"
                className="umtg-cal-text-btn"
                onClick={() => {
                  const today = getTodayIstYmd();
                  setCalendarCursor(today);
                  setSelectedDate(today);
                  setFormDate(today);
                  setHistoryDateFilter('');
                }}
                data-testid="meetings-calendar-today-btn"
              >
                Today
              </button>
              <button
                type="button"
                className="umtg-cal-arrow-btn"
                aria-label={calendarViewMode === 'week' ? 'Previous week' : 'Previous month'}
                onClick={() => shiftCalendar(-1)}
              >
                <ChevronLeft size={15} />
              </button>
              <button
                type="button"
                className="umtg-cal-arrow-btn"
                aria-label={calendarViewMode === 'week' ? 'Next week' : 'Next month'}
                onClick={() => shiftCalendar(1)}
              >
                <ChevronRight size={15} />
              </button>
            </div>
          </div>

          <div className="umtg-calendar-grid">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((wd) => (
              <div key={wd} className="umtg-cal-weekday">
                <span className="umtg-weekday-short">{wd.charAt(0)}</span>
                <span className="umtg-weekday-full">{wd}</span>
              </div>
            ))}
            {calendarMeta.cells.map((cell) => {
              const isSelected = cell.date === selectedDate;
              const isToday = cell.date === getTodayIstYmd();
              const dots = meetingDotsByDate[cell.date];
              const isFiltered = historyDateFilter === cell.date;
              const isClientDisabled =
                isClient &&
                (cell.date < defaultSelectedDate ||
                  cell.date > maxClientDate ||
                  isWeekendDate(cell.date));
              return (
                <button
                  key={cell.date}
                  type="button"
                  disabled={isClientDisabled}
                  onClick={() => {
                    if (isClientDisabled) return;
                    if (isFiltered) {
                      setHistoryDateFilter('');
                    } else {
                      setSelectedDate(cell.date);
                      setFormDate(cell.date);
                      setHistoryDateFilter(cell.date);
                    }
                  }}
                  className={`umtg-cal-day ${cell.inMonth ? '' : 'is-outside'} ${isToday ? 'is-today' : ''} ${isSelected && !isClientDisabled ? 'is-selected' : ''}`}
                  aria-label={formatDateDDMMYYYY(cell.date)}
                  aria-pressed={isFiltered}
                  aria-current={isToday ? 'date' : undefined}
                >
                  <span className="umtg-cal-day-num">{cell.dayNum}</span>
                  <span className="umtg-cal-dots">
                    {dots?.has('confirmed') && <span className="umtg-cal-dot confirmed" />}
                    {dots?.has('pending') && <span className="umtg-cal-dot pending" />}
                    {dots?.has('rescheduled') && <span className="umtg-cal-dot rescheduled" />}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="umtg-cal-footer">
            <button
              type="button"
              className="umtg-cal-collapse-btn"
              data-testid="meetings-calendar-mode-toggle"
              aria-label={calendarViewMode === 'month' ? 'Switch to week view' : 'Switch to month view'}
              onClick={() => setCalendarViewMode((prev) => (prev === 'month' ? 'week' : 'month'))}
            >
              {calendarViewMode === 'month' ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              <span className="umtg-sr-only">
                {calendarViewMode === 'month' ? 'Week view' : 'Month view'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Date Summary Row (Exact Figma 02.01 / 02.04) */}
      <div className="umtg-mobile-date-summary">
        <div>
          <div className="umtg-mobile-date-title">
            {new Date(`${selectedDate}T12:00:00Z`).toLocaleDateString('en-US', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              timeZone: 'UTC',
            })}
          </div>
          <div className="umtg-mobile-date-sub">
            {historyDateFilter
              ? `${counts.ALL} meeting${counts.ALL === 1 ? '' : 's'}`
              : `All dates • ${counts.ALL} meeting${counts.ALL === 1 ? '' : 's'}`}
          </div>
        </div>
        {counts.PENDING > 0 && (
          <button
            type="button"
            className="umtg-request-count-pill"
            onClick={() => setActiveFilter('PENDING')}
          >
            {counts.PENDING} Request{counts.PENDING === 1 ? '' : 's'}
          </button>
        )}
      </div>

      {/* Responsive Split Grid: History first on mobile (<1024px) matching Figma 02.01; 2 cols on >=1024px */}
      <div className="umtg-split-grid">
        {/* LEFT ON DESKTOP / BELOW HISTORY ON MOBILE: Booking & Progressive Slot Check */}
        <div className="umtg-panel umtg-panel-booking" data-testid="figma-meeting-panel">
          <div>
            <h2 className="umtg-section-title">
              {isAdmin ? 'Schedule a Consultation' : 'Book a Studio Consultation'}
            </h2>
            <p className="umtg-section-subtitle">
              1. Choose Project, Host &amp; Date • 2. Check Available Slots • 3. Confirm Booking
            </p>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {bookableProjects.length > 0 && (
              <div className="umtg-form-group">
                <label htmlFor="meeting-project-picker" className="umtg-label">
                  Select Project *
                </label>
                <SearchableSelect
                  id="meeting-project-picker"
                  ariaLabel="Select Project"
                  value={formProjectCode}
                  onChange={(nextVal) => {
                    setFormProjectCode(nextVal);
                    setHasCheckedSlots(false);
                  }}
                  placeholder="Select project..."
                  searchPlaceholder="Search project..."
                  options={bookableProjects.map((p) => ({
                    value: p.projectCode,
                    label: `${p.name} (${p.projectCode})`,
                    subLabel: p.projectCode,
                  }))}
                />
              </div>
            )}

            <div className="umtg-field-grid">
              {hostAdmins.length > 0 && (
                <div className="umtg-form-group">
                  <label htmlFor="meeting-host-picker" className="umtg-label">
                    Meet With *
                  </label>
                  <MultiSelectDropdown
                    id="meeting-host-picker"
                    testId="meeting-host-select"
                    placeholder="Select person to meet..."
                    options={hostAdmins.map((adm) => ({ value: adm.id, label: adm.fullName }))}
                    selectedValues={selectedHostAdminIds}
                    onChange={(next) => {
                      setSelectedHostAdminIds(next);
                      setFormHostAdminIds(next);
                      setHasCheckedSlots(false);
                    }}
                  />
                </div>
              )}

              <div className="umtg-form-group">
                <label htmlFor="meeting-date-picker" className="umtg-label">
                  Select Date * {!isAdmin ? '(Next 7 Days)' : ''}
                </label>
                <CalendarDatePicker
                  id="meeting-date-picker"
                  testId="meeting-date-picker"
                  value={selectedDate}
                  min={defaultSelectedDate}
                  max={!isAdmin ? maxClientDate : undefined}
                  onChange={(nextVal) => {
                    setSelectedDate(nextVal);
                    setFormDate(nextVal);
                    setHasCheckedSlots(false);
                  }}
                />
              </div>
            </div>

            <button
              type="button"
              className="umtg-check-slots-btn"
              onClick={() => {
                setFormDate(selectedDate);
                if (selectedHostAdminIds.length > 0) setFormHostAdminIds(selectedHostAdminIds);
                setHasCheckedSlots(true);
              }}
            >
              Check Available Slots
            </button>
          </div>

          {!hasCheckedSlots ? (
            <div className="umtg-slots-placeholder" data-testid="figma-meeting-slots">
              Select Project, Meet With, and Date above, then click{' '}
              <strong>Check Available Slots</strong> to see open studio times.
            </div>
          ) : (
            <div
              style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
              data-testid="figma-meeting-slots"
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '8px',
                }}
              >
                <div style={{ fontSize: '14px', fontWeight: 700, color: '#1D1D1F' }}>
                  Available Slots — {formatDateDDMMYYYY(selectedDate)}
                </div>
                <span style={{ fontSize: '12px', color: '#027A48', fontWeight: 600 }}>
                  Click any open slot to book
                </span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {FIXED_DAILY_SLOTS.map((slot) => {
                  const {
                    meetingInSlot,
                    isBusy: isBusySlot,
                    isUnavailable,
                    isSlotBooked,
                  } = getSlotAvailability(selectedDate, slot.time, selectedHostAdminIds);

                  return (
                    <button
                      key={slot.id}
                      type="button"
                      className="umtg-slot-btn"
                      data-testid={`reserve-slot-${slot.id}`}
                      onClick={() => {
                        setFormDate(selectedDate);
                        setFormSlot(slot.time);
                        if (selectedHostAdminIds.length > 0) {
                          setFormHostAdminIds(selectedHostAdminIds);
                        }
                        if (meetingInSlot) {
                          setAdminFeedback('');
                          setActionError(null);
                          setActiveDetailMeeting(meetingInSlot);
                        } else if (!isBusySlot) {
                          setActionError(null);
                          setIsScheduleModalOpen(true);
                        }
                      }}
                      style={{
                        background: isSlotBooked ? '#F9F9FB' : '#ECFDF3',
                        border: `1px solid ${isSlotBooked ? '#E5E7EB' : '#ABEFC6'}`,
                        cursor: !meetingInSlot && isBusySlot ? 'not-allowed' : 'pointer',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '10px',
                          flexWrap: 'wrap',
                        }}
                      >
                        <Clock
                          size={16}
                          style={{ color: isSlotBooked ? '#686869' : '#027A48' }}
                        />
                        <span style={{ fontSize: '14px', fontWeight: 700, color: '#1D1D1F' }}>
                          {slot.time}
                        </span>
                        <span style={{ fontSize: '12px', color: '#686869' }}>
                          ({slot.label})
                        </span>
                        {meetingInSlot && (
                          <span style={{ fontSize: '12px', color: '#4A4A4C', fontWeight: 500 }}>
                            • {meetingInSlot.projectName}
                          </span>
                        )}
                      </div>
                      {meetingInSlot ? (
                        <span
                          style={{
                            fontSize: '12px',
                            fontWeight: 700,
                            color: '#686869',
                            background: '#E5E7EB',
                            padding: '4px 10px',
                            borderRadius: '999px',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          Booked • View
                        </span>
                      ) : isUnavailable ? (
                        <span
                          className="umtg-unavail-badge"
                          data-testid={`slot-unavailable-badge-${slot.id}`}
                        >
                          Unavailable
                        </span>
                      ) : isBusySlot ? (
                        <span
                          style={{
                            fontSize: '12px',
                            fontWeight: 700,
                            color: '#686869',
                            background: '#E5E7EB',
                            padding: '4px 10px',
                            borderRadius: '999px',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          Taken
                        </span>
                      ) : (
                        <span
                          style={{
                            fontSize: '12px',
                            fontWeight: 700,
                            color: '#FFFFFF',
                            background: '#027A48',
                            padding: '5px 12px',
                            borderRadius: '999px',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          + {isAdmin ? 'Schedule' : 'Request'}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* RIGHT ON DESKTOP / TOP ON MOBILE: Full Meeting History & Status Filters */}
        <div className="umtg-panel umtg-panel-history" data-testid="meetings-directory-section">
          <div className="umtg-history-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <h2 className="umtg-section-title" style={{ margin: 0 }}>
                All Meetings History
              </h2>
              <div
                style={{
                  display: 'inline-flex',
                  border: '1px solid #E1E1E4',
                  borderRadius: '8px',
                  overflow: 'hidden',
                }}
              >
                <button
                  type="button"
                  data-testid="meetings-view-grid-btn"
                  aria-label="Grid view"
                  onClick={() => setViewMode('grid')}
                  style={{
                    padding: '5px 8px',
                    border: 'none',
                    background: viewMode === 'grid' ? '#F9F4EF' : '#FFFFFF',
                    color: viewMode === 'grid' ? '#695132' : '#686869',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                  }}
                >
                  <LayoutGrid size={14} />
                </button>
                <button
                  type="button"
                  data-testid="meetings-view-list-btn"
                  aria-label="List view"
                  onClick={() => setViewMode('list')}
                  style={{
                    padding: '5px 8px',
                    border: 'none',
                    borderLeft: '1px solid #E1E1E4',
                    background: viewMode === 'list' ? '#F9F4EF' : '#FFFFFF',
                    color: viewMode === 'list' ? '#695132' : '#686869',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                  }}
                >
                  <List size={14} />
                </button>
              </div>
            </div>

            <div className="umtg-history-filters">
              {projects.length > 0 && (
                <div className="umtg-history-filter-item">
                  <SearchableSelect
                    compact
                    ariaLabel="Filter history by project"
                    testId="history-project-filter"
                    value={historyProjectFilter}
                    onChange={(nextVal) => setHistoryProjectFilter(nextVal)}
                    placeholder="All Projects"
                    searchPlaceholder="Search project..."
                    options={[
                      { value: 'ALL', label: 'All Projects' },
                      ...projects.map((p) => ({
                        value: p.projectCode,
                        label: `${p.name} (${p.projectCode})`,
                        subLabel: p.projectCode,
                      })),
                    ]}
                  />
                </div>
              )}
              <div className="umtg-history-filter-item">
                <CalendarDatePicker
                  testId="history-date-filter"
                  value={historyDateFilter}
                  onChange={(nextVal) => setHistoryDateFilter(nextVal)}
                />
              </div>
              {(historyProjectFilter !== 'ALL' || historyDateFilter !== '') && (
                <button
                  type="button"
                  onClick={() => {
                    setHistoryProjectFilter('ALL');
                    setHistoryDateFilter('');
                  }}
                  data-testid="clear-history-filters"
                  style={{
                    padding: '7px 10px',
                    borderRadius: '8px',
                    border: '1px solid #E1E1E4',
                    background: '#FFFFFF',
                    color: '#686869',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="umtg-filter-tabs" data-testid="meetings-filter-tabs">
            {(
              [
                { key: 'ALL', label: `All (${counts.ALL})` },
                { key: 'PENDING', label: `Pending (${counts.PENDING})` },
                { key: 'CONFIRMED', label: `Confirmed (${counts.CONFIRMED})` },
                { key: 'RESCHEDULED', label: `Rescheduled (${counts.RESCHEDULED})` },
                { key: 'CANCELLED', label: `Cancelled (${counts.CANCELLED})` },
              ] as const
            ).map((tab) => {
              const active = activeFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveFilter(tab.key)}
                  data-testid={`filter-tab-${tab.key.toLowerCase()}`}
                  className={`umtg-underline-tab ${active ? 'is-active' : ''}`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {loading && meetings.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '44px 20px', color: '#686869' }}>
              <Loader2
                size={26}
                color="#BF935A"
                className="animate-spin"
                style={{ margin: '0 auto 10px' }}
              />
              <div style={{ fontSize: '13px' }}>Loading meetings...</div>
            </div>
          ) : filteredMeetings.length === 0 ? (
            <div
              style={{
                backgroundColor: '#FFFFFF',
                borderRadius: '12px',
                border: '1px solid #EAEAED',
                padding: '32px',
                textAlign: 'center',
                color: '#686869',
                fontSize: '14px',
              }}
              data-testid="meetings-empty-state"
            >
              No consultation meetings found for this filter.
            </div>
          ) : (
            <div
              className={`umtg-cards-grid ${viewMode === 'list' ? 'umtg-list-mode' : ''}`}
              data-testid="meetings-cards-grid"
            >
              {filteredMeetings.map((m) => {
                const pill = getStatusPillStyle(m.status);
                const hostEntries = getHostAdminEntries(m);
                const showProgress =
                  Boolean(m.approvalProgress) &&
                  (m.approvalProgress?.totalCount ?? 0) > 1 &&
                  m.status !== 'CONFIRMED' &&
                  m.rawStatus !== 'COMPLETED';

                return (
                  <div
                    key={m.id}
                    className="umtg-card"
                    data-testid={`meeting-card-${m.id}`}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                      {/* Figma 02.01 Card Top Row: Time Range + Status Pill */}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#886840', fontSize: '12.5px', fontWeight: 600 }}>
                          <Clock size={14} />
                          <span>{m.slotTime}</span>
                        </div>
                        <span
                          style={{
                            backgroundColor: pill.bg,
                            color: pill.color,
                            fontSize: '11.5px',
                            fontWeight: 600,
                            padding: '4px 10px',
                            borderRadius: '8px',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {pill.label}
                        </span>
                      </div>

                      {/* Title & Project Subtitle */}
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: '15px', fontWeight: 700, color: '#1D1D1F', lineHeight: 1.3 }}>
                            {m.projectName}
                          </div>
                          <div style={{ fontSize: '12.5px', color: '#686869', marginTop: '3px' }}>
                            {formatDateDDMMYYYY(m.date)} • {m.location || 'Studio HQ Boardroom'}
                          </div>
                        </div>
                      </div>

                      {/* Divider + Attendee Row (with Admin Quick Actions on pending Request cards!) */}
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '10px',
                          paddingTop: '10px',
                          borderTop: '1px solid #F1F1F3',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '9px', minWidth: 0 }}>
                          <span className="umtg-card-avatar" aria-hidden="true">
                            {(m.clientName || 'CL')
                              .trim()
                              .split(/\s+/)
                              .slice(0, 2)
                              .map((p) => p[0] || '')
                              .join('')
                              .toUpperCase()}
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: '13px', fontWeight: 600, color: '#1D1D1F', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {m.clientName}
                            </div>
                            <div style={{ fontSize: '11.5px', color: '#686869' }}>Office Meeting</div>
                          </div>
                        </div>

                        {isAdmin && isPendingApprovalState(m) && m.canCurrentAdminApprove !== false && (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                            <button
                              type="button"
                              disabled={actionBusy}
                              className="umtg-quick-action-btn approve"
                              aria-label={`Approve meeting for ${m.projectName}`}
                              title="Approve"
                              onClick={() => {
                                setAdminFeedback('');
                                setActionError(null);
                                void handleApprove(m);
                              }}
                            >
                              <Check size={15} strokeWidth={2.5} />
                            </button>
                            <button
                              type="button"
                              disabled={actionBusy}
                              className="umtg-quick-action-btn reject"
                              aria-label={`Review and reject meeting for ${m.projectName}`}
                              title="Review & Reject"
                              onClick={() => {
                                setAdminFeedback('');
                                setActionError(null);
                                setActiveDetailMeeting(m);
                              }}
                            >
                              <X size={15} strokeWidth={2.5} />
                            </button>
                            <button
                              type="button"
                              disabled={actionBusy}
                              className="umtg-quick-action-btn reschedule"
                              aria-label={`Reschedule meeting for ${m.projectName}`}
                              title="Reschedule"
                              onClick={() => {
                                setActiveRescheduleMeeting(m);
                                setRescheduleReason('');
                                setActionError(null);
                                setFormDate(m.date >= defaultSelectedDate ? m.date : defaultSelectedDate);
                                setFormSlot(normalizeMeetingSlot(m.slotTime));
                                setIsRescheduleModalOpen(true);
                              }}
                            >
                              <Clock size={14} />
                            </button>
                          </div>
                        )}
                      </div>

                      {(hostEntries.length > 0 || m.hostAdminName || showProgress) && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '8px',
                              flexWrap: 'wrap',
                            }}
                          >
                            <span style={{ fontSize: '11px', color: '#686869', fontWeight: 600 }}>
                              Host Admins
                            </span>
                            {showProgress && m.approvalProgress && (
                              <span
                                data-testid={`approval-progress-${m.id}`}
                                style={{
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  padding: '2px 8px',
                                  borderRadius: '999px',
                                  backgroundColor: 'rgba(191, 147, 90, 0.16)',
                                  color: '#695132',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {m.approvalProgress.approvedCount}/
                                {m.approvalProgress.totalCount} Approved
                              </span>
                            )}
                          </div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                            {hostEntries.length > 0 ? (
                              hostEntries.map((h) => (
                                <span
                                  key={h.id}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '5px',
                                    fontSize: '11.5px',
                                    fontWeight: 600,
                                    padding: '3px 8px',
                                    borderRadius: '999px',
                                    backgroundColor:
                                      h.approval === 'APPROVED'
                                        ? 'rgba(40, 199, 111, 0.14)'
                                        : h.approval === 'PENDING'
                                          ? 'rgba(255, 159, 67, 0.16)'
                                          : '#F4F4F6',
                                    color:
                                      h.approval === 'APPROVED'
                                        ? '#027A48'
                                        : h.approval === 'PENDING'
                                          ? '#D97706'
                                          : '#4A4A4C',
                                  }}
                                >
                                  <span>{h.name}</span>
                                  {h.approval === 'APPROVED' && <span>✓ Approved</span>}
                                  {h.approval === 'PENDING' && <span>⏳ Pending</span>}
                                </span>
                              ))
                            ) : (
                              <span style={{ fontSize: '12px', fontWeight: 600, color: '#1D1D1F' }}>
                                {m.hostAdminName}
                              </span>
                            )}
                          </div>
                        </div>
                      )}

                      {isCurrentAdminApprovedAwaitingCoHost(m) && (
                        <div
                          data-testid={`you-approved-badge-${m.id}`}
                          style={{
                            fontSize: '12px',
                            fontWeight: 600,
                            color: '#027A48',
                            backgroundColor: 'rgba(40, 199, 111, 0.12)',
                            border: '1px solid rgba(40, 199, 111, 0.35)',
                            padding: '6px 10px',
                            borderRadius: '8px',
                            textAlign: 'center',
                          }}
                        >
                          You Approved • Awaiting Co-Host
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setAdminFeedback('');
                        setActionError(null);
                        setActiveDetailMeeting(m);
                      }}
                      data-testid={`view-details-btn-${m.id}`}
                      style={{
                        width: '100%',
                        height: '40px',
                        borderRadius: '10px',
                        backgroundColor: '#886840',
                        color: '#FFFFFF',
                        border: 'none',
                        fontSize: '13.5px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      {isAdmin && isPendingApprovalState(m) && m.canCurrentAdminApprove !== false
                        ? 'Review Request'
                        : 'View Details'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Schedule / Request Modal */}
      {isScheduleModalOpen && (
        <div className="umtg-modal-overlay" data-testid="schedule-meeting-modal">
          <div className="umtg-modal-dialog">
            <div className="umtg-sheet-handle" aria-hidden="true" />
            <div className="umtg-modal-header">
              <h2 className="umtg-modal-title">
                {isAdmin ? 'Schedule Architectural Consultation' : 'Request Studio Consultation'}
              </h2>
              <button
                type="button"
                className="umtg-btn-close"
                onClick={() => {
                  setIsScheduleModalOpen(false);
                  setFormAgenda('');
                  setFormAttendeesText('');
                  setActionError(null);
                }}
                data-testid="close-schedule-modal"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveMeeting} className="umtg-modal-body">
              {actionError && (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: '8px',
                    background: '#FEF2F2',
                    color: '#B91C1C',
                    fontSize: '12.5px',
                    fontWeight: 600,
                  }}
                >
                  {actionError}
                </div>
              )}

              {bookableProjects.length > 0 && (
                <div className="umtg-form-group">
                  <label className="umtg-label">Project *</label>
                  <SearchableSelect
                    testId="select-meeting-project"
                    ariaLabel="Project"
                    value={formProjectCode}
                    onChange={(nextVal) => setFormProjectCode(nextVal)}
                    placeholder="Select project..."
                    searchPlaceholder="Search project..."
                    options={bookableProjects.map((p) => ({
                      value: p.projectCode,
                      label: `${p.name} (${p.projectCode})`,
                      subLabel: p.projectCode,
                    }))}
                  />
                </div>
              )}

              <div className="umtg-form-group">
                <label className="umtg-label">
                  Date * {!isAdmin ? '(Next 7 Days)' : ''}
                </label>
                <CalendarDatePicker
                  testId="input-meeting-date"
                  value={formDate}
                  min={defaultSelectedDate}
                  max={!isAdmin ? maxClientDate : undefined}
                  onChange={(nextVal) => setFormDate(nextVal)}
                />
              </div>

              <div className="umtg-form-group">
                <label className="umtg-label">Studio Daily Slot (Fixed 3 Slots) *</label>
                <select
                  className="umtg-select"
                  value={formSlot}
                  onChange={(e) => setFormSlot(e.target.value)}
                  data-testid="select-meeting-slot"
                >
                  {FIXED_DAILY_SLOTS.map((slot) => {
                    const { isSlotBooked: taken, isUnavailable } = getSlotAvailability(
                      formDate,
                      slot.time,
                      formHostAdminIds
                    );
                    return (
                      <option key={slot.id} value={slot.time}>
                        {slot.time} ({slot.label}){isUnavailable ? ' (Unavailable)' : taken ? ' (Taken)' : ''}
                      </option>
                    );
                  })}
                </select>
              </div>

              {hostAdmins.length > 0 && (
                <div className="umtg-form-group">
                  <label className="umtg-label">Meet With *</label>
                  <MultiSelectDropdown
                    testId="modal-host-admin-select"
                    placeholder="Select person to meet..."
                    options={hostAdmins.map((adm) => ({ value: adm.id, label: adm.fullName }))}
                    selectedValues={formHostAdminIds}
                    onChange={setFormHostAdminIds}
                  />
                </div>
              )}

              <div className="umtg-form-group">
                <label className="umtg-label">Location</label>
                <input
                  type="text"
                  className="umtg-input"
                  value={formLocation}
                  onChange={(e) => setFormLocation(e.target.value)}
                  placeholder="Studio HQ Boardroom"
                  data-testid="input-meeting-location"
                />
              </div>

              <div className="umtg-form-group">
                <label className="umtg-label">Attendees (comma separated, optional)</label>
                <input
                  type="text"
                  className="umtg-input"
                  value={formAttendeesText}
                  onChange={(e) => setFormAttendeesText(e.target.value)}
                  placeholder="e.g. Priya Sharma, Rohan Patel"
                  data-testid="input-meeting-attendees"
                />
              </div>

              <div className="umtg-form-group">
                <label className="umtg-label">Consultation Agenda &amp; Notes *</label>
                <textarea
                  className="umtg-textarea"
                  rows={3}
                  placeholder="Add a brief agenda to help participants prepare for the meeting..."
                  value={formAgenda}
                  onChange={(e) => setFormAgenda(e.target.value)}
                  required
                  data-testid="textarea-meeting-agenda"
                />
              </div>

              <div className="umtg-modal-footer">
                <button
                  type="button"
                  className="umtg-btn-secondary"
                  onClick={() => {
                    setIsScheduleModalOpen(false);
                    setFormAgenda('');
                    setFormAttendeesText('');
                    setActionError(null);
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="umtg-primary-cta"
                  disabled={actionBusy}
                  data-testid="confirm-schedule-btn"
                >
                  {isAdmin ? 'Confirm & Book Slot' : 'Submit Consultation Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Review / Detail Modal */}
      {activeDetailMeeting && (
        <div className="umtg-modal-overlay" data-testid="meeting-detail-modal">
          <div className="umtg-modal-dialog umtg-modal-wide">
            <div className="umtg-sheet-handle" aria-hidden="true" />
            <div className="umtg-modal-header">
              <h2 className="umtg-modal-title">
                {isAdmin &&
                isPendingApprovalState(activeDetailMeeting) &&
                activeDetailMeeting.canCurrentAdminApprove !== false
                  ? 'Review Request'
                  : 'Meeting Details'}
              </h2>
              <button
                type="button"
                className="umtg-btn-close"
                onClick={() => {
                  setActiveDetailMeeting(null);
                  setAdminFeedback('');
                  setActionError(null);
                }}
                data-testid="close-detail-modal"
              >
                <X size={18} />
              </button>
            </div>

            <div className="umtg-modal-body">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  paddingBottom: '14px',
                  borderBottom: '1px solid #E8E8E9',
                }}
              >
                <div>
                  <div style={{ fontSize: '18px', fontWeight: 600, color: '#1D1D1F' }}>
                    {activeDetailMeeting.projectName}
                  </div>
                  <div style={{ fontSize: '13px', color: '#686869' }}>
                    Meeting ({activeDetailMeeting.projectCode})
                  </div>
                </div>
                <span
                  style={{
                    backgroundColor: getStatusPillStyle(activeDetailMeeting.status).bg,
                    color: getStatusPillStyle(activeDetailMeeting.status).color,
                    fontSize: '13px',
                    fontWeight: 600,
                    padding: '5px 12px',
                    borderRadius: '8px',
                  }}
                >
                  {getStatusPillStyle(activeDetailMeeting.status).label}
                </span>
              </div>

              <div className="umtg-detail-grid">
                <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
                  <Calendar size={18} style={{ color: '#BF935A', marginTop: '2px' }} />
                  <div>
                    <div style={{ fontSize: '12px', color: '#686869' }}>Date &amp; Time</div>
                    <div style={{ fontSize: '14px', fontWeight: 600, color: '#1D1D1F' }}>
                      {formatDateDDMMYYYY(activeDetailMeeting.date)},{' '}
                      {activeDetailMeeting.slotTime}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
                  <MapPin size={18} style={{ color: '#BF935A', marginTop: '2px' }} />
                  <div>
                    <div style={{ fontSize: '12px', color: '#686869' }}>Location</div>
                    <div style={{ fontSize: '14px', fontWeight: 600, color: '#1D1D1F' }}>
                      {activeDetailMeeting.location || 'Studio HQ Boardroom'}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
                  <Users size={18} style={{ color: '#BF935A', marginTop: '2px' }} />
                  <div>
                    <div style={{ fontSize: '12px', color: '#686869' }}>
                      Client / Requested By
                    </div>
                    <div style={{ fontSize: '14px', fontWeight: 600, color: '#1D1D1F' }}>
                      {activeDetailMeeting.clientName}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
                  <FileText size={18} style={{ color: '#BF935A', marginTop: '2px' }} />
                  <div>
                    <div style={{ fontSize: '12px', color: '#686869' }}>Agenda</div>
                    <div style={{ fontSize: '14px', color: '#1D1D1F' }}>
                      {activeDetailMeeting.agenda}
                    </div>
                  </div>
                </div>
              </div>

              {(() => {
                const hostEntries = getHostAdminEntries(activeDetailMeeting);
                const showProgress =
                  Boolean(activeDetailMeeting.approvalProgress) &&
                  (activeDetailMeeting.approvalProgress?.totalCount ?? 0) > 1 &&
                  activeDetailMeeting.status !== 'CONFIRMED' &&
                  activeDetailMeeting.rawStatus !== 'COMPLETED';
                if (
                  hostEntries.length === 0 &&
                  !activeDetailMeeting.hostAdminName &&
                  !showProgress
                ) {
                  return null;
                }
                return (
                  <div
                    style={{
                      padding: '12px 14px',
                      borderRadius: '10px',
                      backgroundColor: '#FAF8F5',
                      border: '1px solid #EAE6E1',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <span style={{ fontSize: '12px', fontWeight: 600, color: '#686869' }}>
                        Host Admins
                      </span>
                      {showProgress && activeDetailMeeting.approvalProgress && (
                        <span
                          data-testid="detail-approval-progress"
                          style={{
                            fontSize: '11.5px',
                            fontWeight: 700,
                            padding: '3px 9px',
                            borderRadius: '999px',
                            backgroundColor: 'rgba(191, 147, 90, 0.16)',
                            color: '#695132',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {activeDetailMeeting.approvalProgress.approvedCount}/
                          {activeDetailMeeting.approvalProgress.totalCount} Approved
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                      {hostEntries.length > 0 ? (
                        hostEntries.map((h) => (
                          <span
                            key={h.id}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              fontSize: '12.5px',
                              fontWeight: 600,
                              padding: '4px 10px',
                              borderRadius: '999px',
                              backgroundColor:
                                h.approval === 'APPROVED'
                                  ? 'rgba(40, 199, 111, 0.14)'
                                  : h.approval === 'PENDING'
                                    ? 'rgba(255, 159, 67, 0.16)'
                                    : '#FFFFFF',
                              border: '1px solid #EAEAED',
                              color:
                                h.approval === 'APPROVED'
                                  ? '#027A48'
                                  : h.approval === 'PENDING'
                                    ? '#D97706'
                                    : '#1D1D1F',
                            }}
                          >
                            <span>{h.name}</span>
                            {h.approval === 'APPROVED' && <span>✓ Approved</span>}
                            {h.approval === 'PENDING' && <span>⏳ Pending</span>}
                          </span>
                        ))
                      ) : (
                        <span style={{ fontSize: '13px', fontWeight: 600, color: '#1D1D1F' }}>
                          {activeDetailMeeting.hostAdminName}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })()}

              {isAdmin && isPendingApprovalState(activeDetailMeeting) && (
                <>
                  <div className="umtg-form-group">
                    <label className="umtg-label">Admin feedback</label>
                    <textarea
                      className="umtg-textarea"
                      rows={2}
                      placeholder="Add feedback or rejection reason for the Client Leader..."
                      value={adminFeedback}
                      onChange={(e) => setAdminFeedback(e.target.value)}
                      data-testid="admin-feedback-textarea"
                    />
                  </div>
                  <div
                    style={{
                      backgroundColor: '#F9F4EF',
                      padding: '14px 16px',
                      borderRadius: '10px',
                      display: 'flex',
                      gap: '10px',
                      alignItems: 'flex-start',
                      color: '#695132',
                    }}
                  >
                    <Info size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: 600 }}>
                        Approve only if the slot is available
                      </div>
                      <div style={{ fontSize: '12px', marginTop: '2px' }}>
                        We’ll recheck slot availability immediately before confirmation.
                      </div>
                    </div>
                  </div>
                </>
              )}

              {actionError && (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: '8px',
                    backgroundColor: '#FEF3F2',
                    color: '#B42318',
                    fontSize: '13px',
                    fontWeight: 600,
                  }}
                >
                  {actionError}
                </div>
              )}

              <div className="umtg-modal-footer">
                {isAdmin && isPendingApprovalState(activeDetailMeeting) && (
                  <>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => handleReject(activeDetailMeeting)}
                      data-testid="reject-meeting-btn"
                      style={{
                        padding: '10px 16px',
                        borderRadius: '8px',
                        border: '1px solid #DF3344',
                        backgroundColor: '#FFFFFF',
                        color: '#DF3344',
                        fontWeight: 600,
                        fontSize: '13.5px',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      <XCircle size={15} /> Reject Request
                    </button>
                    {activeDetailMeeting.canCurrentAdminApprove !== false ? (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => handleApprove(activeDetailMeeting)}
                        data-testid="approve-meeting-btn"
                        style={{
                          padding: '10px 16px',
                          borderRadius: '8px',
                          border: 'none',
                          backgroundColor: '#50A164',
                          color: '#FFFFFF',
                          fontWeight: 600,
                          fontSize: '13.5px',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                        }}
                      >
                        <CheckCircle2 size={15} /> Approve Request
                      </button>
                    ) : (
                      isCurrentAdminApprovedAwaitingCoHost(activeDetailMeeting) && (
                        <span
                          data-testid="detail-you-approved-badge"
                          style={{
                            padding: '9px 14px',
                            borderRadius: '8px',
                            backgroundColor: 'rgba(40, 199, 111, 0.14)',
                            border: '1px solid rgba(40, 199, 111, 0.35)',
                            color: '#027A48',
                            fontWeight: 600,
                            fontSize: '13px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                          }}
                        >
                          You Approved • Awaiting Co-Host
                        </span>
                      )
                    )}
                  </>
                )}

                {activeDetailMeeting.status !== 'CANCELLED' &&
                  activeDetailMeeting.status !== 'REJECTED' &&
                  !(isClient && activeDetailMeeting.status === 'CONFIRMED') && (
                    <>
                      <button
                        type="button"
                        className="umtg-btn-secondary"
                        onClick={() => {
                          setActiveRescheduleMeeting(activeDetailMeeting);
                          setRescheduleReason('');
                          setActionError(null);
                          setFormDate(
                            activeDetailMeeting.date >= defaultSelectedDate
                              ? activeDetailMeeting.date
                              : defaultSelectedDate
                          );
                          setFormSlot(normalizeMeetingSlot(activeDetailMeeting.slotTime));
                          setIsRescheduleModalOpen(true);
                        }}
                      >
                        <RotateCcw size={14} /> Reschedule
                      </button>
                      {(isAdmin || activeDetailMeeting.requestedBy === resolvedUserName) && (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => handleCancel(activeDetailMeeting)}
                          data-testid="cancel-meeting-btn"
                          style={{
                            padding: '10px 16px',
                            borderRadius: '8px',
                            border: '1px solid #DF3344',
                            backgroundColor: '#FFFFFF',
                            color: '#DF3344',
                            fontWeight: 600,
                            fontSize: '13px',
                            cursor: 'pointer',
                          }}
                        >
                          Cancel Meeting
                        </button>
                      )}
                    </>
                  )}

                <button
                  type="button"
                  className="umtg-primary-cta"
                  onClick={() => {
                    setActiveDetailMeeting(null);
                    setAdminFeedback('');
                    setActionError(null);
                  }}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Reschedule Modal */}
      {isRescheduleModalOpen && activeRescheduleMeeting && (
        <div className="umtg-modal-overlay" data-testid="reschedule-meeting-modal">
          <div className="umtg-modal-dialog">
            <div className="umtg-sheet-handle" aria-hidden="true" />
            <div className="umtg-modal-header">
              <h2 className="umtg-modal-title">Reschedule Consultation</h2>
              <button
                type="button"
                className="umtg-btn-close"
                onClick={() => {
                  setIsRescheduleModalOpen(false);
                  setRescheduleReason('');
                  setActionError(null);
                }}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleConfirmReschedule} className="umtg-modal-body">
              <p style={{ fontSize: '13px', color: '#686869', margin: 0 }}>
                Rescheduling: <strong>{activeRescheduleMeeting.projectName}</strong> with{' '}
                {activeRescheduleMeeting.clientName}
              </p>

              {actionError && (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: '8px',
                    backgroundColor: '#FEF3F2',
                    color: '#B42318',
                    fontSize: '13px',
                    fontWeight: 600,
                  }}
                >
                  {actionError}
                </div>
              )}

              <div className="umtg-form-group">
                <label className="umtg-label">
                  New Date {!isAdmin ? '(From Today — Next 7 Days)' : '(From Today Onwards)'}
                </label>
                <CalendarDatePicker
                  value={formDate}
                  min={defaultSelectedDate}
                  max={!isAdmin ? maxClientDate : undefined}
                  onChange={(nextVal) => setFormDate(nextVal)}
                />
              </div>

              <div className="umtg-form-group">
                <label className="umtg-label">New Slot</label>
                <select
                  className="umtg-select"
                  value={formSlot}
                  onChange={(e) => setFormSlot(e.target.value)}
                >
                  {FIXED_DAILY_SLOTS.map((slot) => (
                    <option key={slot.id} value={slot.time}>
                      {slot.time} ({slot.label})
                    </option>
                  ))}
                </select>
              </div>

              <div className="umtg-form-group">
                <label className="umtg-label">Reschedule Reason</label>
                <input
                  type="text"
                  className="umtg-input"
                  placeholder="Client requested later evening slot..."
                  value={rescheduleReason}
                  onChange={(e) => setRescheduleReason(e.target.value)}
                />
              </div>

              <div className="umtg-modal-footer">
                <button
                  type="button"
                  className="umtg-btn-secondary"
                  onClick={() => {
                    setIsRescheduleModalOpen(false);
                    setRescheduleReason('');
                    setActionError(null);
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="umtg-primary-cta"
                  disabled={actionBusy}
                  data-testid="confirm-reschedule-btn"
                >
                  Confirm Reschedule
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Admin Mark Unavailable Modal (Desktop Dialog / Mobile Bottom Sheet) */}
      {isAdmin && isUnavailableModalOpen && (
        <div className="umtg-modal-overlay" data-testid="unavailable-modal">
          <div className="umtg-modal-dialog">
            <div className="umtg-sheet-handle" aria-hidden="true" />
            <div className="umtg-modal-header">
              <h2 className="umtg-modal-title">Mark Unavailable</h2>
              <button
                type="button"
                className="umtg-btn-close"
                aria-label="Close unavailable modal"
                onClick={closeUnavailableModal}
                data-testid="close-unavailable-modal"
              >
                <X size={18} />
              </button>
            </div>

            <div className="umtg-modal-body">
              <form onSubmit={handleSaveUnavailability} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {unavailError && (
                  <div
                    role="alert"
                    style={{
                      padding: '10px 12px',
                      borderRadius: '8px',
                      backgroundColor: '#FEF3F2',
                      color: '#B42318',
                      fontSize: '13px',
                      fontWeight: 600,
                    }}
                  >
                    {unavailError}
                  </div>
                )}

                {unavailWarning && (
                  <div className="umtg-warn-banner" role="status" data-testid="unavailable-warning-banner">
                    {unavailWarning}
                  </div>
                )}

                <div className="umtg-form-group">
                  <label htmlFor="unavail-date-picker" className="umtg-label">
                    Date *
                  </label>
                  <CalendarDatePicker
                    id="unavail-date-picker"
                    testId="unavail-date-picker"
                    value={unavailDate}
                    min={defaultSelectedDate}
                    onChange={(val) => {
                      if (val) setUnavailDate(val);
                    }}
                  />
                </div>

                <div className="umtg-form-group">
                  <label htmlFor="unavail-slot-select" className="umtg-label">
                    Time Slot *
                  </label>
                  <select
                    id="unavail-slot-select"
                    data-testid="unavail-slot-select"
                    className="umtg-select"
                    value={unavailSlot}
                    onChange={(e) => setUnavailSlot(e.target.value)}
                  >
                    <option value="FULL_DAY">Full Day (All 3 slots)</option>
                    {FIXED_DAILY_SLOTS.map((s) => (
                      <option key={s.id} value={s.time}>
                        {s.time} ({s.label})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="umtg-form-group">
                  <label htmlFor="unavail-reason-input" className="umtg-label">
                    Reason (optional)
                  </label>
                  <textarea
                    id="unavail-reason-input"
                    data-testid="unavail-reason-input"
                    className="umtg-textarea"
                    rows={2}
                    maxLength={240}
                    placeholder="e.g. Site visit, out of studio, client travel..."
                    value={unavailReason}
                    onChange={(e) => setUnavailReason(e.target.value)}
                  />
                </div>

                <div className="umtg-modal-footer">
                  <button
                    type="button"
                    className="umtg-btn-secondary"
                    onClick={closeUnavailableModal}
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    className="umtg-primary-cta"
                    disabled={unavailBusy}
                    data-testid="save-unavailable-btn"
                  >
                    {unavailBusy ? 'Saving...' : 'Block Slot'}
                  </button>
                </div>
              </form>

              <div className="umtg-unavail-section">
                <div className="umtg-label" style={{ marginBottom: '8px' }}>
                  Active Unavailable Blocks ({unavailabilityBlocks.length})
                </div>
                {unavailabilityBlocks.length === 0 ? (
                  <div className="umtg-slots-placeholder" style={{ padding: '12px' }}>
                    No unavailable dates or slots blocked.
                  </div>
                ) : (
                  <div className="umtg-unavail-list" data-testid="unavailable-blocks-list">
                    {unavailabilityBlocks.map((blk) => (
                      <div key={blk.id} className="umtg-unavail-item" data-testid={`unavail-item-${blk.id}`}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#1D1D1F' }}>
                            {formatDateDDMMYYYY(blk.date)} •{' '}
                            <span style={{ color: '#886840' }}>
                              {blk.slotTime === 'FULL_DAY' ? 'Full Day' : blk.slotTime}
                            </span>
                          </div>
                          <div style={{ fontSize: '12px', color: '#686869', marginTop: '2px' }}>
                            {blk.adminName}
                            {blk.reason ? ` — ${blk.reason}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="umtg-unavail-delete-btn"
                          disabled={unavailBusy}
                          aria-label={`Remove unavailability on ${formatDateDDMMYYYY(blk.date)}`}
                          data-testid={`delete-unavail-${blk.id}`}
                          onClick={() => void handleDeleteUnavailability(blk.id)}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
